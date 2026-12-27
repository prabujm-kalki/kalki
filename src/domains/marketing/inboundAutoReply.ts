import { db } from "@/db";
import { marketingAutomations } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { sendWhatsAppMediaByReference, sendWhatsAppTextMessage } from "@/lib/whatsapp";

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
 * Processes an inbound WhatsApp message or Quick Reply button click against
 * ACTIVE `INBOUND_KEYWORD` rules in `marketing_automations` and sends configured
 * text + poster replies inside the 24-hour customer service window.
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
    if (!matchesAutoReplyKeywords(messageText, config)) continue;

    let sentCount = 0;
    const replyText = config?.replyText?.trim();
    const mediaItems = Array.isArray(config?.mediaItems) ? config.mediaItems : [];

    if (replyText) {
      const textRes = await sendWhatsAppTextMessage(senderNumber, replyText, organizationId);
      if (textRes.success) sentCount++;
    }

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
