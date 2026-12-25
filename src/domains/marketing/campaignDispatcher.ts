import { db } from "@/db";
import { marketingCampaigns, campaignAudiences, customers, locations } from "@/db/schema";
import { eq, sql, inArray, and } from "drizzle-orm";
import { sendWhatsAppTemplate, type TemplateHeaderMedia } from "@/lib/whatsapp";
import {
  legacyParamsToBindings,
  resolveParamBindings,
  type TemplateParamBinding,
} from "./templateParams";

// Meta WhatsApp standard marketing conversation cost in INR
const ESTIMATED_COST_PER_MSG = 0.86;

// Track in-process background loops to avoid duplicate runners for the same campaign
const activeCampaignLoops = new Set<string>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isRateLimitError = (status?: number, errorCode?: number) =>
  status === 429 || errorCode === 130429 || errorCode === 80007;

export interface BatchProcessResult {
  campaignId: string;
  status: string;
  processed: number;
  sent: number;
  failed: number;
  requeued: number;
  remaining: number;
}

/**
 * Atomically claims up to `batchSize` PENDING recipients for a RUNNING campaign
 * and dispatches WhatsApp template messages with controlled concurrency.
 */
export async function processCampaignBatch(
  campaignId: string,
  options: { batchSize?: number; concurrency?: number } = {}
): Promise<BatchProcessResult> {
  const batchSize = options.batchSize ?? 50;
  const concurrency = options.concurrency ?? 5;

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

  // Recover any stale PROCESSING rows left behind by a crashed worker (>5 min old)
  await db.execute(sql`
    UPDATE campaign_audiences
    SET delivery_status = 'PENDING', sent_at = NULL
    WHERE campaign_id = ${campaignId}
      AND delivery_status = 'PROCESSING'
      AND sent_at < NOW() - INTERVAL '5 minutes'
  `);

  // Atomically claim next batch using SKIP LOCKED so concurrent workers never double-send
  const claimedResult = await db.execute(sql`
    WITH claimed AS (
      SELECT id
      FROM campaign_audiences
      WHERE campaign_id = ${campaignId}
        AND delivery_status = 'PENDING'
      ORDER BY created_at ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE campaign_audiences ca
    SET delivery_status = 'PROCESSING', sent_at = NOW()
    FROM claimed
    WHERE ca.id = claimed.id
    RETURNING ca.id, ca.customer_id AS "customerId", ca.recipient_phone AS "recipientPhone"
  `);

  const claimedRows = (claimedResult.rows || []) as Array<{
    id: string;
    customerId: string | null;
    recipientPhone: string;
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
                errorMessage: null,
                sentAt: now,
              })
              .where(eq(campaignAudiences.id, recipient.id));
          } else if (isRateLimitError(res.status, res.errorCode)) {
            hitRateLimit = true;
            requeued++;
            await db
              .update(campaignAudiences)
              .set({
                deliveryStatus: "PENDING",
                sentAt: null,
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
      await sleep(2500);
      hitRateLimit = false;
    } else if (i + concurrency < claimedRows.length) {
      await sleep(80);
    }
  }

  // Atomically update campaign counters
  if (sent > 0 || failed > 0) {
    await db.execute(sql`
      UPDATE marketing_campaigns
      SET
        sent_count = sent_count + ${sent}::integer,
        failed_count = failed_count + ${failed}::integer,
        estimated_api_cost = ROUND(((sent_count + ${sent}::integer) * ${ESTIMATED_COST_PER_MSG}::numeric), 2),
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
 * Safe to invoke multiple times; deduplicated by `activeCampaignLoops`.
 */
export async function runCampaignQueueInBackground(campaignId: string): Promise<void> {
  if (activeCampaignLoops.has(campaignId)) return;
  activeCampaignLoops.add(campaignId);

  try {
    while (true) {
      const result = await processCampaignBatch(campaignId, { batchSize: 50, concurrency: 5 });
      if (result.status !== "RUNNING" || result.remaining === 0) {
        break;
      }
      await sleep(250);
    }
  } catch (err) {
    console.error(`[Campaign Background Runner Error] (${campaignId}):`, err);
  } finally {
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
