"use server";

import { db } from "@/db";
import { marketingCampaigns, marketingAutomations, kuabTasks, marketingTemplates, marketingTemplateAudiences } from "@/db/schema";
import { eq, desc, and } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import {
  catchUpInboundAutoReply,
  getJourneyFollowUpHistory,
  getJourneyTriggeredLeads,
  sendJourneyBulkFollowUp,
  type InboundAutoReplyConfig,
} from "./inboundAutoReply";

/**
 * Kill switch: pause or resume active marketing campaign workers
 */
export async function toggleCampaignStatus(
  campaignId: string,
  newStatus: "RUNNING" | "PAUSED" | "CANCELLED"
) {
  try {
    await db
      .update(marketingCampaigns)
      .set({
        status: newStatus,
        updatedAt: new Date(),
      })
      .where(eq(marketingCampaigns.id, campaignId));

    revalidatePath("/marketing/dashboard");
    revalidatePath("/marketing/campaigns");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update campaign status" };
  }
}

/**
 * Marketing Automations Server Actions
 */
export async function toggleAutomationStatus(
  automationId: string,
  newStatus: "ACTIVE" | "PAUSED"
) {
  try {
    await db
      .update(marketingAutomations)
      .set({
        status: newStatus,
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, automationId));

    revalidatePath("/marketing/automations");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to toggle automation status" };
  }
}

export async function runInboundAutoReplyCatchUp(automationId: string) {
  try {
    const res = await catchUpInboundAutoReply(automationId);
    revalidatePath("/marketing/automations");
    return res;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to run 24h catch-up",
      matchedSenders: 0,
      sentToCount: 0,
      skippedAlreadyReplied: 0,
    };
  }
}

export async function fetchJourneyTriggeredLeads(automationId: string, days: number = 180) {
  try {
    return await getJourneyTriggeredLeads(automationId, { days });
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to load triggered leads",
      summary: {
        totalLeads: 0,
        totalTriggers: 0,
        open24hCount: 0,
        expiredCount: 0,
        unrepliedCount: 0,
        customerRepliedCount: 0,
        optedOutCount: 0,
      },
      leads: [],
    };
  }
}

export async function executeJourneyBulkFollowUp(params: {
  automationId: string;
  recipientPhones: string[];
  recipientNames?: Record<string, string>;
  mode: "RESEND_JOURNEY" | "CUSTOM_FOLLOWUP" | "TEMPLATE";
  customText?: string;
  customButtons?: string[];
  includeJourneyMedia?: boolean;
  customMediaItems?: Array<{
    type: "image" | "video" | "document";
    mediaId?: string;
    link?: string;
    caption?: string;
    filename?: string;
  }>;
  templateName?: string;
  templateLanguage?: string;
  templateParams?: string[];
  templateHeaderMedia?: {
    type: "IMAGE" | "VIDEO" | "DOCUMENT";
    mediaId?: string;
    link?: string;
    filename?: string;
  };
}) {
  try {
    const res = await sendJourneyBulkFollowUp(params);
    revalidatePath("/marketing/automations");
    return res;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to send follow-up",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }
}

export async function fetchJourneyFollowUpHistory(automationId: string) {
  try {
    return await getJourneyFollowUpHistory(automationId);
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to load follow-up history",
      batches: [],
    };
  }
}

export async function saveJourneyCustomPreset(params: {
  automationId: string;
  title: string;
  text: string;
  buttons?: string[];
}) {
  try {
    const title = params.title.trim().slice(0, 40);
    const text = params.text.trim();
    if (!title || !text) {
      return { success: false, error: "Preset title and message text are required." };
    }

    const [rule] = await db
      .select()
      .from(marketingAutomations)
      .where(eq(marketingAutomations.id, params.automationId))
      .limit(1);

    if (!rule) {
      return { success: false, error: "Automation journey not found." };
    }

    const existingRules: any = rule.exclusionRules || {};
    const existingPresets: Array<{
      id: string;
      title: string;
      text: string;
      buttons?: string[];
    }> = Array.isArray(existingRules.customFollowUpPresets)
      ? existingRules.customFollowUpPresets
      : [];

    const cleanButtons = Array.isArray(params.buttons)
      ? params.buttons.map((b) => b.trim().slice(0, 20)).filter(Boolean).slice(0, 3)
      : [];

    const newPreset = {
      id: `preset_${Date.now()}`,
      title,
      text,
      buttons: cleanButtons,
    };

    const updatedPresets = [...existingPresets, newPreset];
    await db
      .update(marketingAutomations)
      .set({
        exclusionRules: {
          ...existingRules,
          customFollowUpPresets: updatedPresets,
        },
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, params.automationId));

    revalidatePath("/marketing/automations");
    return { success: true, presets: updatedPresets };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to save preset." };
  }
}

export async function deleteJourneyCustomPreset(params: {
  automationId: string;
  presetId: string;
}) {
  try {
    const [rule] = await db
      .select()
      .from(marketingAutomations)
      .where(eq(marketingAutomations.id, params.automationId))
      .limit(1);

    if (!rule) {
      return { success: false, error: "Automation journey not found." };
    }

    const existingRules: any = rule.exclusionRules || {};
    const existingPresets: Array<{
      id: string;
      title: string;
      text: string;
      buttons?: string[];
    }> = Array.isArray(existingRules.customFollowUpPresets)
      ? existingRules.customFollowUpPresets
      : [];

    const updatedPresets = existingPresets.filter((p) => p.id !== params.presetId);
    await db
      .update(marketingAutomations)
      .set({
        exclusionRules: {
          ...existingRules,
          customFollowUpPresets: updatedPresets,
        },
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, params.automationId));

    revalidatePath("/marketing/automations");
    return { success: true, presets: updatedPresets };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete preset." };
  }
}

export async function updateMarketingAutomation(params: {
  id: string;
  name: string;
  triggerType: string;
  templateName?: string;
  dripDelayMinutes?: number;
  targetSegment?: string;
  excludeIfMessagedInDays?: number;
  autoReplyConfig?: InboundAutoReplyConfig;
}) {
  try {
    const {
      id,
      name,
      triggerType,
      templateName,
      dripDelayMinutes = 0,
      targetSegment = "ALL",
      excludeIfMessagedInDays = 7,
      autoReplyConfig,
    } = params;

    await db
      .update(marketingAutomations)
      .set({
        name,
        triggerType,
        templateName: templateName || null,
        dripDelayMinutes,
        targetSegment,
        exclusionRules: {
          excludeIfMessagedInDays,
          ...(autoReplyConfig ? { autoReplyConfig } : {}),
        },
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, id));

    revalidatePath("/marketing/automations");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update automation" };
  }
}

export async function deleteMarketingAutomation(automationId: string) {
  try {
    await db
      .delete(marketingAutomations)
      .where(eq(marketingAutomations.id, automationId));

    revalidatePath("/marketing/automations");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to delete automation" };
  }
}

export async function createMarketingAutomation(params: {
  organizationId: string;
  locationId?: string;
  name: string;
  triggerType: string;
  channel?: string;
  templateName?: string;
  dripDelayMinutes?: number;
  targetSegment?: string;
  excludeIfMessagedInDays?: number;
  autoReplyConfig?: InboundAutoReplyConfig;
}) {
  try {
    const {
      organizationId,
      locationId,
      name,
      triggerType,
      channel = "WHATSAPP",
      templateName,
      dripDelayMinutes = 0,
      targetSegment = "ALL",
      excludeIfMessagedInDays = 7,
      autoReplyConfig,
    } = params;

    const [created] = await db
      .insert(marketingAutomations)
      .values({
        organizationId,
        locationId: locationId || null,
        name,
        triggerType,
        channel,
        templateName: templateName || null,
        dripDelayMinutes,
        status: "ACTIVE",
        targetSegment,
        exclusionRules: {
          excludeIfMessagedInDays,
          ...(autoReplyConfig ? { autoReplyConfig } : {}),
        },
      })
      .returning();

    // Register into KUAB task scheduler for periodic triggers (webhook triggers run in real time)
    if (triggerType !== "INBOUND_KEYWORD") {
      await db.insert(kuabTasks).values({
        organizationId,
        title: `Marketing Drip Worker: ${name}`,
        description: `Trigger: ${triggerType} - Delay: ${dripDelayMinutes}m - Segment: ${targetSegment}`,
        status: "PENDING",
        dueDate: new Date(Date.now() + dripDelayMinutes * 60 * 1000),
        metadata: {
          automationId: created.id,
          triggerType,
          targetSegment,
          dripDelayMinutes,
          excludeIfMessagedInDays,
        },
      });
    }

    revalidatePath("/marketing/automations");
    return { success: true, automation: created };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to create automation" };
  }
}

/**
 * Lifecycle Marketing Workflow Actions (Dynamic Lists Drip Engine)
 */
export async function createLifecycleAutomationWorkflow(params: {
  organizationId: string;
  locationId?: string | null;
  name: string;
  triggerRule: string; // 'DORMANT_VIPS', 'AOV_DROPS', 'CRITICAL_DEBTORS', etc.
  cycleDurationWeeks: number; // e.g., 1, 2, 3, 4
  scheduleCron?: string; // e.g., "0 9 * * 1"
  metaTemplateName?: string; // WhatsApp template to be sent
}) {
  try {
    const {
      organizationId,
      locationId,
      name,
      triggerRule,
      cycleDurationWeeks = 3,
      scheduleCron = "0 9 * * 1",
      metaTemplateName,
    } = params;

    const [created] = await db
      .insert(marketingTemplates)
      .values({
        organizationId,
        locationId: locationId || null,
        targetEntityType: "CUSTOMER",
        name: metaTemplateName ? `${name} [${metaTemplateName}]` : name,
        cycleDurationWeeks,
        status: "ACTIVE",
        isAutomated: true,
        triggerRule,
        scheduleCron,
      })
      .returning();

    // Register recurring worker heartbeat task into KUAB
    await db.insert(kuabTasks).values({
      organizationId,
      title: `KUAB Drip Sync: ${created.name}`,
      description: `Rule: ${triggerRule} | Cycle: ${cycleDurationWeeks}w | Schedule: ${scheduleCron}`,
      status: "PENDING",
      dueDate: new Date(Date.now() + 60 * 60 * 1000),
      metadata: {
        templateId: created.id,
        triggerRule,
        cycleDurationWeeks,
        scheduleCron,
      },
    });

    revalidatePath("/marketing/automations");
    revalidatePath("/crm/intelligence");
    return { success: true, workflow: created };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to create workflow" };
  }
}

export async function toggleLifecycleAutomationWorkflow(
  templateId: string,
  newStatus: "ACTIVE" | "PAUSED"
) {
  try {
    await db
      .update(marketingTemplates)
      .set({
        status: newStatus,
      })
      .where(eq(marketingTemplates.id, templateId));

    revalidatePath("/marketing/automations");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to toggle workflow status" };
  }
}

export async function deleteLifecycleAutomationWorkflow(templateId: string) {
  try {
    // Delete audience links first, then template
    await db
      .delete(marketingTemplateAudiences)
      .where(eq(marketingTemplateAudiences.templateId, templateId));

    await db
      .delete(marketingTemplates)
      .where(eq(marketingTemplates.id, templateId));

    revalidatePath("/marketing/automations");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to delete workflow" };
  }
}
