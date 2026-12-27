import { db, pool } from "@/db";
import type { PoolClient } from "pg";
import { marketingCampaigns, campaignAudiences, customers, locations, organizations } from "@/db/schema";
import { eq, sql, inArray, and } from "drizzle-orm";
import { sendWhatsAppTemplate, type TemplateHeaderMedia } from "@/lib/whatsapp";
import {
  legacyParamsToBindings,
  resolveParamBindings,
  type TemplateParamBinding,
} from "./templateParams";

// Meta WhatsApp standard marketing conversation cost in INR
const ESTIMATED_COST_PER_MSG = 0.86;

// Safe default pacing (~4 msgs/sec) to avoid Meta Cloud API 130429 burst rate limits
const DEFAULT_BATCH_SIZE = Number(process.env.WHATSAPP_CAMPAIGN_BATCH_SIZE) || 25;
const DEFAULT_CONCURRENCY = Number(process.env.WHATSAPP_CAMPAIGN_CONCURRENCY) || 2;
const DEFAULT_CHUNK_DELAY_MS = Number(process.env.WHATSAPP_CAMPAIGN_CHUNK_DELAY_MS) || 500;
const DEFAULT_BATCH_DELAY_MS = Number(process.env.WHATSAPP_CAMPAIGN_BATCH_DELAY_MS) || 1000;
const DEFAULT_COOLDOWN_MS = Number(process.env.WHATSAPP_CAMPAIGN_COOLDOWN_MS) || 45000;

// Track in-process background loops to avoid duplicate runners for the same campaign
const activeCampaignLoops = new Set<string>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isRateLimitError = (status?: number, errorCode?: number) =>
  status === 429 || errorCode === 130429 || errorCode === 131056 || errorCode === 80007;

export interface CampaignPacingConfig {
  batchSize: number;
  concurrency: number;
  chunkDelayMs: number;
  batchDelayMs: number;
  cooldownMs: number;
}

async function resolveCampaignPacing(
  organizationId: string,
  overrides: { batchSize?: number; concurrency?: number; chunkDelayMs?: number; batchDelayMs?: number } = {}
): Promise<CampaignPacingConfig> {
  let orgPacing: Partial<CampaignPacingConfig> = {};
  try {
    const [org] = await db
      .select({ whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    const cfg = (org?.whatsappConfig as any)?.campaignPacing;
    if (cfg && typeof cfg === "object") {
      orgPacing = cfg;
    }
  } catch {
    // Fallback to safe defaults if org config cannot be read
  }

  return {
    batchSize: Math.max(1, Math.min(100, Number(overrides.batchSize ?? orgPacing.batchSize ?? DEFAULT_BATCH_SIZE))),
    concurrency: Math.max(1, Math.min(10, Number(overrides.concurrency ?? orgPacing.concurrency ?? DEFAULT_CONCURRENCY))),
    chunkDelayMs: Math.max(100, Number(overrides.chunkDelayMs ?? orgPacing.chunkDelayMs ?? DEFAULT_CHUNK_DELAY_MS)),
    batchDelayMs: Math.max(250, Number(overrides.batchDelayMs ?? orgPacing.batchDelayMs ?? DEFAULT_BATCH_DELAY_MS)),
    cooldownMs: Math.max(5000, Number(orgPacing.cooldownMs ?? DEFAULT_COOLDOWN_MS)),
  };
}

export interface BatchProcessResult {
  campaignId: string;
  status: string;
  processed: number;
  sent: number;
  failed: number;
  requeued: number;
  remaining: number;
  cooldownActive?: boolean;
  batchDelayMs?: number;
}

/**
 * Atomically claims up to `batchSize` PENDING recipients for a RUNNING campaign
 * and dispatches WhatsApp template messages with controlled pacing.
 */
export async function processCampaignBatch(
  campaignId: string,
  options: { batchSize?: number; concurrency?: number; chunkDelayMs?: number; batchDelayMs?: number } = {}
): Promise<BatchProcessResult> {
  const [campaign] = await db
    .select()
    .from(marketingCampaigns)
    .where(eq(marketingCampaigns.id, campaignId))
    .limit(1);

  if (!campaign) {
    return { campaignId, status: "NOT_FOUND", processed: 0, sent: 0, failed: 0, requeued: 0, remaining: 0 };
  }

  if (campaign.status !== "RUNNING") {
    return { campaignId, status: campaign.status, processed: 0, sent: 0, failed: 0, requeued: 0, remaining: 0 };
  }

  const pacing = await resolveCampaignPacing(campaign.organizationId, options);
  const { batchSize, concurrency, chunkDelayMs, batchDelayMs, cooldownMs } = pacing;

  // Recover any stale PROCESSING rows left behind by a crashed worker (>5 min old)
  await db.execute(sql`
    UPDATE campaign_audiences
    SET delivery_status = 'PENDING', sent_at = NULL
    WHERE campaign_id = ${campaignId}
      AND delivery_status = 'PROCESSING'
      AND sent_at < NOW() - INTERVAL '5 minutes'
  `);

  // Respect webhook-triggered rate-limit cooldown: if any PENDING rows have sent_at > NOW(),
  // pause claiming new rows until the cooldown window clears.
  const cooldownCheck = await db.execute(sql`
    SELECT COUNT(*)::int AS cnt
    FROM campaign_audiences
    WHERE campaign_id = ${campaignId}
      AND delivery_status = 'PENDING'
      AND sent_at > NOW()
  `);
  const coolingDownCount = Number((cooldownCheck.rows?.[0] as any)?.cnt ?? 0);
  if (coolingDownCount > 0) {
    const remaining = await getRemainingCount(campaignId);
    return {
      campaignId,
      status: "RUNNING",
      processed: 0,
      sent: 0,
      failed: 0,
      requeued: 0,
      remaining,
      cooldownActive: true,
      batchDelayMs,
    };
  }

  // Atomically claim next eligible batch using SKIP LOCKED so concurrent workers never double-send
  const claimedResult = await db.execute(sql`
    WITH claimed AS (
      SELECT id
      FROM campaign_audiences
      WHERE campaign_id = ${campaignId}
        AND delivery_status = 'PENDING'
        AND (sent_at IS NULL OR sent_at <= NOW())
      ORDER BY created_at ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE campaign_audiences ca
    SET delivery_status = 'PROCESSING', sent_at = NOW()
    FROM claimed
    WHERE ca.id = claimed.id
    RETURNING ca.id, ca.customer_id AS "customerId", ca.recipient_phone AS "recipientPhone", ca.error_message AS "errorMessage"
  `);

  const claimedRows = (claimedResult.rows || []) as Array<{
    id: string;
    customerId: string | null;
    recipientPhone: string;
    errorMessage: string | null;
  }>;

  if (claimedRows.length === 0) {
    const remaining = await getRemainingCount(campaignId);
    if (remaining === 0) {
      await markCampaignCompleted(campaignId);
      return { campaignId, status: "COMPLETED", processed: 0, sent: 0, failed: 0, requeued: 0, remaining: 0 };
    }
    return { campaignId, status: "RUNNING", processed: 0, sent: 0, failed: 0, requeued: 0, remaining };
  }

  // Batch-load customer names for {{name}} personalization
  const customerIds = Array.from(
    new Set(claimedRows.map((r) => r.customerId).filter((id): id is string => Boolean(id)))
  );
  const customerNameMap = new Map<string, string>();
  if (customerIds.length > 0) {
    const custRows = await db
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(inArray(customers.id, customerIds));
    for (const c of custRows) {
      if (c.name) customerNameMap.set(c.id, c.name);
    }
  }

  const headerMedia: TemplateHeaderMedia | undefined =
    campaign.headerMediaType && (campaign.headerMediaId || campaign.headerMediaUrl)
      ? {
          type: campaign.headerMediaType as "IMAGE" | "VIDEO" | "DOCUMENT",
          mediaId: campaign.headerMediaId || undefined,
          link: !campaign.headerMediaId ? campaign.headerMediaUrl || undefined : undefined,
        }
      : undefined;

  const templateParams = Array.isArray(campaign.templateParams) ? campaign.templateParams : [];
  const paramMappings =
    Array.isArray(campaign.paramMappings) && campaign.paramMappings.length > 0
      ? (campaign.paramMappings as TemplateParamBinding[])
      : legacyParamsToBindings(templateParams);

  let locationName: string | undefined;
  if (campaign.locationId) {
    const [loc] = await db
      .select({ name: locations.name })
      .from(locations)
      .where(eq(locations.id, campaign.locationId))
      .limit(1);
    locationName = loc?.name || undefined;
  }

  let sent = 0;
  let failed = 0;
  let requeued = 0;
  let hitRateLimit = false;

  // Dispatch in controlled concurrent chunks
  for (let i = 0; i < claimedRows.length; i += concurrency) {
    // Re-check if campaign was paused/cancelled mid-batch
    const [latest] = await db
      .select({ status: marketingCampaigns.status })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId))
      .limit(1);

    if (!latest || latest.status !== "RUNNING") {
      // Return unclaimed-in-loop rows back to PENDING
      const unstartedIds = claimedRows.slice(i).map((r) => r.id);
      if (unstartedIds.length > 0) {
        await db
          .update(campaignAudiences)
          .set({ deliveryStatus: "PENDING", sentAt: null })
          .where(inArray(campaignAudiences.id, unstartedIds));
      }
      break;
    }

    const chunk = claimedRows.slice(i, i + concurrency);

    await Promise.all(
      chunk.map(async (recipient) => {
        const now = new Date();
        const customerName = recipient.customerId ? customerNameMap.get(recipient.customerId) : undefined;
        const resolved =
          campaign.templateName === "hello_world"
            ? { headerTextParams: [], bodyParams: [], buttonParams: [] }
            : resolveParamBindings(paramMappings, {
                customerName,
                customerPhone: recipient.recipientPhone,
                locationName,
              });

        try {
          const res = await sendWhatsAppTemplate(
            recipient.recipientPhone,
            campaign.templateName,
            resolved.bodyParams,
            campaign.organizationId,
            campaign.templateLanguage,
            headerMedia,
            {
              headerTextParams: resolved.headerTextParams,
              buttonParams: resolved.buttonParams,
            }
          );

          if (res.success && res.messageId) {
            sent++;
            await db
              .update(campaignAudiences)
              .set({
                deliveryStatus: "SENT",
                metaMessageId: res.messageId,
                errorMessage:
                  recipient.errorMessage && recipient.errorMessage.startsWith("[Retry ")
                    ? recipient.errorMessage
                    : null,
                sentAt: now,
              })
              .where(eq(campaignAudiences.id, recipient.id));
          } else if (isRateLimitError(res.status, res.errorCode)) {
            hitRateLimit = true;
            requeued++;
            const retryAt = new Date(Date.now() + cooldownMs);
            await db
              .update(campaignAudiences)
              .set({
                deliveryStatus: "PENDING",
                sentAt: retryAt,
                errorMessage: res.error || "Rate limited; queued for retry",
              })
              .where(eq(campaignAudiences.id, recipient.id));
          } else {
            failed++;
            await db
              .update(campaignAudiences)
              .set({
                deliveryStatus: "FAILED",
                errorMessage: res.error || "Dispatch failed",
                sentAt: now,
              })
              .where(eq(campaignAudiences.id, recipient.id));
          }
        } catch (err: any) {
          failed++;
          await db
            .update(campaignAudiences)
            .set({
              deliveryStatus: "FAILED",
              errorMessage: err?.message || "Execution exception",
              sentAt: now,
            })
            .where(eq(campaignAudiences.id, recipient.id));
        }
      })
    );

    if (hitRateLimit) {
      await sleep(Math.min(cooldownMs, 10000));
      hitRateLimit = false;
    } else if (i + concurrency < claimedRows.length) {
      await sleep(chunkDelayMs);
    }
  }

  // Atomically update campaign counters (billable estimate excludes known failures)
  if (sent > 0 || failed > 0) {
    await db.execute(sql`
      UPDATE marketing_campaigns
      SET
        sent_count = sent_count + ${sent}::integer,
        failed_count = failed_count + ${failed}::integer,
        estimated_api_cost = ROUND((GREATEST((sent_count + ${sent}::integer) - (failed_count + ${failed}::integer), 0) * ${ESTIMATED_COST_PER_MSG}::numeric), 2),
        updated_at = NOW()
      WHERE id = ${campaignId}
    `);
  }

  const remaining = await getRemainingCount(campaignId);
  let finalStatus = campaign.status;
  if (remaining === 0) {
    await markCampaignCompleted(campaignId);
    finalStatus = "COMPLETED";
  }

  return {
    campaignId,
    status: finalStatus,
    processed: claimedRows.length,
    sent,
    failed,
    requeued,
    remaining,
    batchDelayMs,
  };
}

async function getRemainingCount(campaignId: string): Promise<number> {
  const res = await db.execute(sql`
    SELECT COUNT(*)::int AS cnt
    FROM campaign_audiences
    WHERE campaign_id = ${campaignId}
      AND delivery_status IN ('PENDING', 'PROCESSING')
  `);
  return Number((res.rows?.[0] as any)?.cnt ?? 0);
}

async function markCampaignCompleted(campaignId: string): Promise<void> {
  await db
    .update(marketingCampaigns)
    .set({
      status: "COMPLETED",
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(marketingCampaigns.id, campaignId), eq(marketingCampaigns.status, "RUNNING")));
}

/**
 * Runs batched dispatch in the background until the campaign completes or is paused.
 * Deduplicated both in-process (`activeCampaignLoops`) and across PM2 workers (`pg_try_advisory_lock`).
 */
export async function runCampaignQueueInBackground(campaignId: string): Promise<void> {
  if (activeCampaignLoops.has(campaignId)) return;
  activeCampaignLoops.add(campaignId);

  const lockKey = `campaign_dispatch_${campaignId}`;
  let lockClient: PoolClient | null = null;
  let lockAcquired = false;

  try {
    if (typeof pool?.connect === "function") {
      lockClient = await pool.connect();
      const lockRes = await lockClient.query<{ acquired: boolean }>(
        "SELECT pg_try_advisory_lock(hashtext($1)) AS acquired",
        [lockKey]
      );
      lockAcquired = Boolean(lockRes.rows?.[0]?.acquired);
      if (!lockAcquired) {
        return;
      }
    }

    while (true) {
      const result = await processCampaignBatch(campaignId);
      if (result.status !== "RUNNING" || result.remaining === 0) {
        break;
      }
      if (result.cooldownActive) {
        await sleep(15000);
      } else {
        await sleep(result.batchDelayMs ?? DEFAULT_BATCH_DELAY_MS);
      }
    }
  } catch (err) {
    console.error(`[Campaign Background Runner Error] (${campaignId}):`, err);
  } finally {
    if (lockClient) {
      try {
        if (lockAcquired) {
          await lockClient.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey]);
        }
      } catch {
        // Ignore unlock errors on closed connection
      } finally {
        lockClient.release();
      }
    }
    activeCampaignLoops.delete(campaignId);
  }
}

/**
 * Sweeper called by src/workers/cron.ts every minute to resume any RUNNING campaigns
 * (e.g. after a server restart or rate-limit backoff).
 */
export async function processAllRunningCampaigns(): Promise<{ started: number }> {
  const running = await db
    .select({ id: marketingCampaigns.id })
    .from(marketingCampaigns)
    .where(eq(marketingCampaigns.status, "RUNNING"));

  let started = 0;
  for (const c of running) {
    if (!activeCampaignLoops.has(c.id)) {
      started++;
      void runCampaignQueueInBackground(c.id);
    }
  }
  return { started };
}
