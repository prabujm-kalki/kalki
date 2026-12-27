"use server";

import { db } from "@/db";
import { marketingCampaigns, campaignAudiences, customers, crmCustomerProfiles, whatsappTemplates } from "@/db/schema";
import { eq, and, ilike, gte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { formatWhatsAppMobile } from "@/lib/whatsapp";
import { runCampaignQueueInBackground } from "./campaignDispatcher";
import {
  extractTemplateSchema,
  legacyParamsToBindings,
  validateTemplatePayload,
  type TemplateParamBinding,
} from "./templateParams";
import {
  extractCustomSegmentId,
  getRfmSegmentForAudience,
  normalizeAudienceType,
  type CampaignAudienceType,
} from "./audienceTypes";
import {
  buildSegmentProfileConditions,
  getMarketingSegmentById,
} from "./segmentService";

export interface LaunchCampaignParams {
  organizationId: string;
  locationId?: string | null;
  name: string;
  templateName: string;
  templateLanguage?: string;
  channel?: string;
  audienceType: CampaignAudienceType;
  customNumbers?: string[];
  excludeMessagedInDays?: number | null;
  templateParams?: string[];
  paramMappings?: TemplateParamBinding[];
  headerMediaType?: "IMAGE" | "VIDEO" | "DOCUMENT" | null;
  headerMediaId?: string | null;
  headerMediaUrl?: string | null;
}

export interface LaunchCampaignResult {
  success: boolean;
  campaignId?: string;
  status?: string;
  queued?: boolean;
  totalRecipients?: number;
  sentCount?: number;
  failedCount?: number;
  estimatedApiCost?: string;
  error?: string;
}

export interface PreviewAudienceParams {
  organizationId: string;
  locationId?: string | null;
  audienceType: CampaignAudienceType;
  customNumbers?: string[];
  excludeMessagedInDays?: number | null;
}

interface ResolvedRecipient {
  customerId?: string | null;
  phone: string;
  name?: string;
}

async function resolveCampaignAudience(
  params: PreviewAudienceParams
): Promise<ResolvedRecipient[]> {
  const {
    organizationId,
    locationId,
    audienceType,
    customNumbers,
    excludeMessagedInDays,
  } = params;

  const normalizedType = normalizeAudienceType(audienceType);
  const audienceList: ResolvedRecipient[] = [];

  if (normalizedType === "CUSTOM_LIST") {
    if (!customNumbers || !Array.isArray(customNumbers)) return [];
    const sanitized = customNumbers
      .map((p) => formatWhatsAppMobile(p.trim()))
      .filter((p) => p.length >= 10);

    const uniquePhones = Array.from(new Set(sanitized));
    const customerPhoneMap = new Map<string, string>();
    const optedOutPhones = new Set<string>();
    if (uniquePhones.length > 0) {
      const matchedCusts = await db
        .select({
          id: customers.id,
          phone: customers.phone,
          whatsappConsent: crmCustomerProfiles.whatsappConsent,
        })
        .from(customers)
        .leftJoin(crmCustomerProfiles, eq(customers.id, crmCustomerProfiles.customerId))
        .where(eq(customers.organizationId, organizationId));

      for (const c of matchedCusts) {
        if (c.phone) {
          const clean = c.phone.replace(/\D/g, "").slice(-10);
          if (c.whatsappConsent === false) {
            optedOutPhones.add(clean);
          } else {
            customerPhoneMap.set(clean, c.id);
          }
        }
      }
    }

    return uniquePhones
      .filter((p) => !optedOutPhones.has(p.slice(-10)))
      .map((p) => ({
        customerId: customerPhoneMap.get(p.slice(-10)) || null,
        phone: p,
      }));
  }

  const conditions = [eq(customers.organizationId, organizationId)];
  const customSegmentId = extractCustomSegmentId(normalizedType);

  if (customSegmentId) {
    const segment = await getMarketingSegmentById(customSegmentId, organizationId);
    if (!segment) return [];

    const effectiveLocationId =
      locationId && locationId !== "ALL" ? locationId : segment.locationId;
    if (effectiveLocationId && effectiveLocationId !== "ALL") {
      conditions.push(eq(crmCustomerProfiles.preferredLocationId, effectiveLocationId));
    }
    conditions.push(...buildSegmentProfileConditions(segment.rules));
  } else {
    const rfmSegment = getRfmSegmentForAudience(normalizedType);
    if (locationId && locationId !== "ALL") {
      conditions.push(eq(crmCustomerProfiles.preferredLocationId, locationId));
    }
    if (rfmSegment) {
      conditions.push(eq(crmCustomerProfiles.rfmSegment, rfmSegment));
    }
  }

  const custs = await db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      whatsappConsent: crmCustomerProfiles.whatsappConsent,
    })
    .from(customers)
    .leftJoin(crmCustomerProfiles, eq(customers.id, crmCustomerProfiles.customerId))
    .where(and(...conditions));

  const recentlyMessagedPhones = new Set<string>();
  if (excludeMessagedInDays && excludeMessagedInDays > 0) {
    const cutoff = new Date(Date.now() - excludeMessagedInDays * 24 * 60 * 60 * 1000);
    const recentRows = await db
      .select({ recipientPhone: campaignAudiences.recipientPhone })
      .from(campaignAudiences)
      .innerJoin(marketingCampaigns, eq(campaignAudiences.campaignId, marketingCampaigns.id))
      .where(
        and(
          eq(marketingCampaigns.organizationId, organizationId),
          inArray(campaignAudiences.deliveryStatus, ["SENT", "DELIVERED", "READ"]),
          gte(campaignAudiences.sentAt, cutoff)
        )
      );

    for (const row of recentRows) {
      const clean = row.recipientPhone.replace(/\D/g, "").slice(-10);
      if (clean.length >= 10) {
        recentlyMessagedPhones.add(clean);
      }
    }
  }

  // Suppress numbers that previously failed permanently with Meta 131026 ("Message Undeliverable.")
  const undeliverablePhones = new Set<string>();
  const undeliverableRows = await db
    .select({ recipientPhone: campaignAudiences.recipientPhone })
    .from(campaignAudiences)
    .innerJoin(marketingCampaigns, eq(campaignAudiences.campaignId, marketingCampaigns.id))
    .where(
      and(
        eq(marketingCampaigns.organizationId, organizationId),
        eq(campaignAudiences.deliveryStatus, "FAILED"),
        ilike(campaignAudiences.errorMessage, "Message Undeliverable%")
      )
    );

  for (const row of undeliverableRows) {
    const clean = row.recipientPhone.replace(/\D/g, "").slice(-10);
    if (clean.length >= 10) {
      undeliverablePhones.add(clean);
    }
  }

  const seenPhones = new Set<string>();
  for (const c of custs) {
    if (c.whatsappConsent === false) continue;
    if (!c.phone) continue;
    const formatted = formatWhatsAppMobile(c.phone.trim());
    if (formatted.length < 10) continue;

    const clean = formatted.slice(-10);
    if (undeliverablePhones.has(clean)) continue;
    if (recentlyMessagedPhones.has(clean)) continue;
    if (seenPhones.has(clean)) continue;

    seenPhones.add(clean);
    audienceList.push({
      customerId: c.id,
      phone: c.phone.trim(),
      name: c.name || undefined,
    });
  }

  return audienceList;
}

/**
 * Server Action: previewCampaignAudienceCount
 * Returns the deduplicated, opted-in recipient count for the selected audience & filters.
 */
export async function previewCampaignAudienceCount(
  params: PreviewAudienceParams
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    if (!params.organizationId) {
      return { success: false, count: 0, error: "organizationId is required" };
    }
    const list = await resolveCampaignAudience(params);
    return { success: true, count: list.length };
  } catch (error: any) {
    console.error("[previewCampaignAudienceCount Error]:", error);
    return { success: false, count: 0, error: error?.message || "Failed to preview audience" };
  }
}

/**
 * Server Action: launchMarketingCampaign
 * 
 * 1. Creates parent marketing_campaigns record (status: 'RUNNING', launchedAt: now).
 * 2. Populates campaign_audiences ledger based on audienceType (ALL_CUSTOMERS, SEGMENT_*, CUSTOM_LIST).
 * 3. Dispatches Meta pre-approved WhatsApp templates to each audience member.
 * 4. Records metaMessageId, delivery_status: 'SENT', sentAt: now (or 'FAILED' on error).
 * 5. Atomically increments sentCount/failedCount and sets status to 'COMPLETED'.
 * 6. Calculates estimatedApiCost (sentCount * ₹0.86).
 */
export async function launchMarketingCampaign(
  params: LaunchCampaignParams
): Promise<LaunchCampaignResult> {
  try {
    const {
      organizationId,
      locationId,
      name,
      templateName,
      templateLanguage = "en_US",
      channel = "WHATSAPP",
      audienceType,
      customNumbers,
      excludeMessagedInDays = null,
      templateParams = [],
      paramMappings,
      headerMediaType = null,
      headerMediaId = null,
      headerMediaUrl = null,
    } = params;

    if (!organizationId || !name || !templateName) {
      return { success: false, error: "organizationId, name, and templateName are required." };
    }

    // 0. Validate template parameters and media against synced WhatsApp template metadata (if present)
    const [exactTemplate] = await db
      .select({
        variableCount: whatsappTemplates.variableCount,
        headerType: whatsappTemplates.headerType,
        headerText: whatsappTemplates.headerText,
        bodyText: whatsappTemplates.bodyText,
        components: whatsappTemplates.components,
      })
      .from(whatsappTemplates)
      .where(
        and(
          eq(whatsappTemplates.organizationId, organizationId),
          eq(whatsappTemplates.name, templateName),
          eq(whatsappTemplates.language, templateLanguage)
        )
      )
      .limit(1);

    const matchedTemplate =
      exactTemplate ||
      (
        await db
          .select({
            variableCount: whatsappTemplates.variableCount,
            headerType: whatsappTemplates.headerType,
            headerText: whatsappTemplates.headerText,
            bodyText: whatsappTemplates.bodyText,
            components: whatsappTemplates.components,
          })
          .from(whatsappTemplates)
          .where(
            and(
              eq(whatsappTemplates.organizationId, organizationId),
              eq(whatsappTemplates.name, templateName)
            )
          )
          .limit(1)
      )[0];

    let normalizedBindings: TemplateParamBinding[] =
      Array.isArray(paramMappings) && paramMappings.length > 0
        ? paramMappings
        : legacyParamsToBindings(
            Array.isArray(templateParams)
              ? templateParams.map((p) => String(p ?? "").trim()).filter(Boolean)
              : []
          );

    if (matchedTemplate) {
      const schema = extractTemplateSchema(matchedTemplate);
      const validation = validateTemplatePayload({
        templateName,
        schema,
        bindings: paramMappings,
        legacyParams: templateParams,
        headerMediaType,
        headerMediaId,
        headerMediaUrl,
      });

      if (!validation.valid) {
        return { success: false, error: validation.error };
      }
      normalizedBindings = validation.normalizedBindings;
    }

    // 1. Resolve Target Recipients
    const audienceList = await resolveCampaignAudience({
      organizationId,
      locationId,
      audienceType,
      customNumbers,
      excludeMessagedInDays,
    });

    if (audienceList.length === 0) {
      return {
        success: false,
        error: "No valid recipient phone numbers found for the selected audience.",
      };
    }

    // 2. Prevent duplicate campaign names within the same organization
    const existingName = await db
      .select({ id: marketingCampaigns.id })
      .from(marketingCampaigns)
      .where(
        and(
          eq(marketingCampaigns.organizationId, organizationId),
          ilike(marketingCampaigns.name, name.trim())
        )
      )
      .limit(1);

    if (existingName.length > 0) {
      return {
        success: false,
        error: `A campaign with the name "${name.trim()}" already exists. Please choose a unique name or add a date/batch identifier (e.g. "${name.trim()} - Part 2").`,
      };
    }

    // 3. Create Parent Campaign Record
    const [campaign] = await db
      .insert(marketingCampaigns)
      .values({
        organizationId,
        locationId: locationId || null,
        name: name.trim(),
        channel,
        templateName,
        templateLanguage,
        headerMediaType: headerMediaType || null,
        headerMediaId: headerMediaId || null,
        headerMediaUrl: headerMediaUrl || null,
        templateParams: templateParams || [],
        paramMappings: normalizedBindings,
        status: "RUNNING",
        totalRecipients: audienceList.length,
        sentCount: 0,
        deliveredCount: 0,
        readCount: 0,
        failedCount: 0,
        launchedAt: new Date(),
      })
      .returning();

    // 4. Bulk-enqueue all recipients as PENDING in chunks of 500 (scales to 10,000+ without timeout)
    const CHUNK_SIZE = 500;
    for (let i = 0; i < audienceList.length; i += CHUNK_SIZE) {
      const chunk = audienceList.slice(i, i + CHUNK_SIZE);
      await db.insert(campaignAudiences).values(
        chunk.map((recipient) => ({
          campaignId: campaign.id,
          customerId: recipient.customerId || null,
          recipientPhone: recipient.phone,
          deliveryStatus: "PENDING",
        }))
      );
    }

    // 5. Kick off non-blocking batched background dispatch (and cron sweeper backs it up)
    void runCampaignQueueInBackground(campaign.id);

    revalidatePath("/marketing");
    revalidatePath("/marketing/campaigns");

    return {
      success: true,
      campaignId: campaign.id,
      status: "RUNNING",
      queued: true,
      totalRecipients: audienceList.length,
      sentCount: 0,
      failedCount: 0,
      estimatedApiCost: "0.00",
    };
  } catch (error: any) {
    console.error("[launchMarketingCampaign Error]:", error);
    return { success: false, error: error.message || "Failed to launch campaign" };
  }
}
