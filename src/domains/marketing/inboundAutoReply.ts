import { db } from "@/db";
import { marketingAutomations, whatsappCommunications } from "@/db/schema";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  sendWhatsAppInteractiveButtons,
  sendWhatsAppMediaByReference,
  sendWhatsAppTextMessage,
} from "@/lib/whatsapp";

export interface AutoReplyMediaItem {
  type: "image" | "video" | "document";
  mediaId?: string;
  link?: string;
  caption?: string;
  filename?: string;
}

export interface InboundAutoReplyConfig {
  keywords: string[];
  matchMode?: "EXACT" | "CONTAINS";
  replyText?: string;
  mediaItems?: AutoReplyMediaItem[];
  replyButtons?: string[];
}

/**
 * Checks whether an incoming customer text or Quick Reply button label matches
 * any configured keyword for an INBOUND_KEYWORD automation rule.
 */
export function matchesAutoReplyKeywords(
  incomingText: string | null | undefined,
  config: InboundAutoReplyConfig | null | undefined
): boolean {
  if (!incomingText || !config || !Array.isArray(config.keywords)) return false;
  const normalizedInput = incomingText.trim().toLowerCase();
  if (!normalizedInput) return false;

  const mode = config.matchMode || "EXACT";
  return config.keywords.some((rawKw) => {
    const kw = String(rawKw || "").trim().toLowerCase();
    if (!kw) return false;
    return mode === "CONTAINS" ? normalizedInput.includes(kw) : normalizedInput === kw;
  });
}

/**
 * Delivers an auto-reply rule's posters, text, and optional interactive reply buttons
 * inside the 24-hour customer service window.
 */
async function deliverAutoReplyRule(params: {
  organizationId: string;
  senderNumber: string;
  config: InboundAutoReplyConfig;
}): Promise<number> {
  const { organizationId, senderNumber, config } = params;
  let sentCount = 0;

  const replyText = config.replyText?.trim();
  const mediaItems = Array.isArray(config.mediaItems) ? config.mediaItems : [];
  const replyButtons = Array.isArray(config.replyButtons)
    ? config.replyButtons.map((b) => String(b || "").trim().slice(0, 20)).filter(Boolean).slice(0, 3)
    : [];

  // Send posters first so interactive buttons appear cleanly below the menu images
  for (const item of mediaItems) {
    if (!item?.mediaId && !item?.link) continue;
    const mediaRes = await sendWhatsAppMediaByReference({
      mobileNumber: senderNumber,
      mediaType: item.type || "image",
      mediaId: item.mediaId,
      link: item.link,
      caption: item.caption,
      filename: item.filename,
      organizationId,
    });
    if (mediaRes.success) sentCount++;
  }

  if (replyButtons.length > 0) {
    const btnRes = await sendWhatsAppInteractiveButtons({
      mobileNumber: senderNumber,
      bodyText: replyText || "Please choose an option below:",
      buttons: replyButtons,
      organizationId,
    });
    if (btnRes.success) sentCount++;
  } else if (replyText) {
    const textRes = await sendWhatsAppTextMessage(senderNumber, replyText, organizationId);
    if (textRes.success) sentCount++;
  }

  return sentCount;
}

/**
 * Processes an inbound WhatsApp message or Quick Reply button click against
 * ACTIVE `INBOUND_KEYWORD` rules in `marketing_automations` and sends configured
 * posters + text + interactive buttons inside the 24-hour customer service window.
 */
export async function processInboundWhatsAppAutoReply(params: {
  organizationId: string;
  senderNumber: string;
  messageText: string | null;
}): Promise<{ matched: boolean; ruleId?: string; sentCount: number }> {
  const { organizationId, senderNumber, messageText } = params;
  if (!organizationId || !senderNumber || !messageText?.trim()) {
    return { matched: false, sentCount: 0 };
  }

  const activeRules = await db
    .select()
    .from(marketingAutomations)
    .where(
      and(
        eq(marketingAutomations.organizationId, organizationId),
        eq(marketingAutomations.triggerType, "INBOUND_KEYWORD"),
        eq(marketingAutomations.status, "ACTIVE")
      )
    );

  for (const rule of activeRules) {
    const rulesObj: any = rule.exclusionRules || {};
    const config: InboundAutoReplyConfig | undefined = rulesObj.autoReplyConfig;
    if (!matchesAutoReplyKeywords(messageText, config) || !config) continue;

    const sentCount = await deliverAutoReplyRule({
      organizationId,
      senderNumber,
      config,
    });

    await db
      .update(marketingAutomations)
      .set({
        executionCount: sql`${marketingAutomations.executionCount} + 1`,
        lastTriggeredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, rule.id));

    return { matched: true, ruleId: rule.id, sentCount };
  }

  return { matched: false, sentCount: 0 };
}

/**
 * Scans inbound messages from the last 24 hours that match an `INBOUND_KEYWORD` rule
 * and sends the auto-reply to any customer who has not yet received an outbound reply after their message.
 */
export async function catchUpInboundAutoReply(automationId: string): Promise<{
  success: boolean;
  error?: string;
  matchedSenders: number;
  sentToCount: number;
  skippedAlreadyReplied: number;
}> {
  const [rule] = await db
    .select()
    .from(marketingAutomations)
    .where(eq(marketingAutomations.id, automationId))
    .limit(1);

  if (!rule) {
    return { success: false, error: "Automation rule not found", matchedSenders: 0, sentToCount: 0, skippedAlreadyReplied: 0 };
  }

  const rulesObj: any = rule.exclusionRules || {};
  const config: InboundAutoReplyConfig | undefined = rulesObj.autoReplyConfig;
  if (!config || !Array.isArray(config.keywords) || config.keywords.length === 0) {
    return { success: false, error: "No keywords configured on this rule", matchedSenders: 0, sentToCount: 0, skippedAlreadyReplied: 0 };
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentMessages = await db
    .select({
      direction: whatsappCommunications.direction,
      senderNumber: whatsappCommunications.senderNumber,
      recipientNumber: whatsappCommunications.recipientNumber,
      content: whatsappCommunications.content,
      createdAt: whatsappCommunications.createdAt,
    })
    .from(whatsappCommunications)
    .where(
      and(
        eq(whatsappCommunications.organizationId, rule.organizationId),
        gte(whatsappCommunications.createdAt, since)
      )
    )
    .orderBy(desc(whatsappCommunications.createdAt));

  // Track latest outbound reply timestamp per recipient (last 10 digits)
  const latestOutboundByPhone = new Map<string, number>();
  for (const m of recentMessages) {
    if (m.direction !== "OUTBOUND" || !m.recipientNumber) continue;
    const key = m.recipientNumber.replace(/\D/g, "").slice(-10);
    const ts = new Date(m.createdAt).getTime();
    if (!latestOutboundByPhone.has(key) || ts > latestOutboundByPhone.get(key)!) {
      latestOutboundByPhone.set(key, ts);
    }
  }

  // Find unique senders whose inbound message in the last 24h matches the rule
  const pendingSenders = new Map<string, number>();
  let skippedAlreadyReplied = 0;

  for (const m of recentMessages) {
    if (m.direction !== "INBOUND" || !m.senderNumber) continue;
    if (!matchesAutoReplyKeywords(m.content, config)) continue;

    const key = m.senderNumber.replace(/\D/g, "").slice(-10);
    if (pendingSenders.has(key)) continue;

    const inboundTs = new Date(m.createdAt).getTime();
    const lastOutTs = latestOutboundByPhone.get(key) || 0;
    if (lastOutTs > inboundTs) {
      skippedAlreadyReplied++;
      continue;
    }

    pendingSenders.set(key, 1);
    const sentCount = await deliverAutoReplyRule({
      organizationId: rule.organizationId,
      senderNumber: m.senderNumber,
      config,
    });
    if (sentCount > 0) {
      pendingSenders.set(key, 2);
    }
  }

  let sentToCount = 0;
  for (const v of pendingSenders.values()) {
    if (v === 2) sentToCount++;
  }

  if (sentToCount > 0) {
    await db
      .update(marketingAutomations)
      .set({
        executionCount: sql`${marketingAutomations.executionCount} + ${sentToCount}`,
        lastTriggeredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, rule.id));
  }

  return {
    success: true,
    matchedSenders: pendingSenders.size + skippedAlreadyReplied,
    sentToCount,
    skippedAlreadyReplied,
  };
}
