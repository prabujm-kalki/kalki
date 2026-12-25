"use server";

import { db } from "@/db";
import { marketingCampaigns, campaignAudiences, customers, crmCustomerProfiles, whatsappTemplates } from "@/db/schema";
import { eq, and, ilike } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { runCampaignQueueInBackground } from "./campaignDispatcher";

export interface LaunchCampaignParams {
  organizationId: string;
  locationId?: string | null;
  name: string;
  templateName: string;
  templateLanguage?: string;
  channel?: string;
  audienceType: "ALL_CUSTOMERS" | "CUSTOM_LIST";
  customNumbers?: string[];
  templateParams?: string[];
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

/**
 * Server Action: launchMarketingCampaign
 * 
 * 1. Creates parent marketing_campaigns record (status: 'RUNNING', launchedAt: now).
 * 2. Populates campaign_audiences ledger based on audienceType:
 *    - ALL_CUSTOMERS: Queries customer database for 10+ digit phones.
 *    - CUSTOM_LIST: Sanitizes provided phone list.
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
      templateParams = [],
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

    if (matchedTemplate) {
      const normalizedParams = Array.isArray(templateParams)
        ? templateParams.map((p) => String(p ?? "").trim()).filter(Boolean)
        : [];
      const expectedVars = matchedTemplate.variableCount ?? 0;

      if (normalizedParams.length !== expectedVars) {
        return {
          success: false,
          error:
            expectedVars === 0
              ? `Template "${templateName}" does not accept body parameters, but ${normalizedParams.length} were provided.`
              : `Template "${templateName}" requires ${expectedVars} body parameter(s) ({{1}}${expectedVars > 1 ? `..{{${expectedVars}}}` : ""}), but ${normalizedParams.length} were provided.`,
        };
      }

      const requiredHeader = matchedTemplate.headerType || "NONE";
      if (["IMAGE", "VIDEO", "DOCUMENT"].includes(requiredHeader)) {
        if (headerMediaType && headerMediaType !== requiredHeader) {
          return {
            success: false,
            error: `Template "${templateName}" requires a ${requiredHeader} header, but ${headerMediaType} was selected.`,
          };
        }
        if (!headerMediaId && !headerMediaUrl?.trim()) {
          return {
            success: false,
            error: `Template "${templateName}" requires a ${requiredHeader} header. Please upload a file or provide a public HTTPS URL.`,
          };
        }
      }
    }

    // 1. Resolve Target Recipients
    let audienceList: Array<{ customerId?: string | null; phone: string; name?: string }> = [];

    if (audienceType === "CUSTOM_LIST" && customNumbers && Array.isArray(customNumbers)) {
      const sanitized = customNumbers
        .map((p) => p.trim().replace(/\D/g, ""))
        .filter((p) => p.length >= 10);
      
      const uniquePhones = Array.from(new Set(sanitized));
      
      // Optionally try matching customerId if phone exists in DB
      let customerPhoneMap = new Map<string, string>();
      if (uniquePhones.length > 0) {
        const matchedCusts = await db
          .select({ id: customers.id, phone: customers.phone })
          .from(customers)
          .where(eq(customers.organizationId, organizationId));
        
        for (const c of matchedCusts) {
          if (c.phone) {
            const clean = c.phone.replace(/\D/g, "").slice(-10);
            customerPhoneMap.set(clean, c.id);
          }
        }
      }

      audienceList = uniquePhones.map((p) => ({
        customerId: customerPhoneMap.get(p.slice(-10)) || null,
        phone: p,
      }));
    } else {
      // ALL_CUSTOMERS mode
      let custsQuery = db
        .select({
          id: customers.id,
          phone: customers.phone,
          name: customers.name,
        })
        .from(customers);

      let custs: { id: string; phone: string | null; name: string | null }[];

      if (locationId && locationId !== "ALL") {
        custs = await custsQuery
          .innerJoin(crmCustomerProfiles, eq(customers.id, crmCustomerProfiles.customerId))
          .where(
            and(
              eq(customers.organizationId, organizationId),
              eq(crmCustomerProfiles.preferredLocationId, locationId)
            )
          );
      } else {
        custs = await custsQuery.where(eq(customers.organizationId, organizationId));
      }

      const validCusts = custs.filter(
        (c) => c.phone && c.phone.trim().replace(/\D/g, "").length >= 10
      );

      // Deduplicate by 10-digit normalized phone number
      const seenPhones = new Set<string>();
      for (const c of validCusts) {
        const clean = c.phone!.trim().replace(/\D/g, "").slice(-10);
        if (!seenPhones.has(clean)) {
          seenPhones.add(clean);
          audienceList.push({
            customerId: c.id,
            phone: c.phone!.trim(),
            name: c.name || undefined,
          });
        }
      }
    }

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
