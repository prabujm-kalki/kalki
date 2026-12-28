import { db } from "@/db";
import {
  crmCustomerProfiles,
  customers,
  marketingAutomations,
  vendors,
  whatsappCommunications,
} from "@/db/schema";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  sendWhatsAppInteractiveButtons,
  sendWhatsAppMediaByReference,
  sendWhatsAppTemplate,
  sendWhatsAppTextMessage,
} from "@/lib/whatsapp";

export const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export function normalizePhoneKey(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "").slice(-10);
}

export function compute24hWindowState(
  lastInboundAt: Date | string | null | undefined,
  nowMs: number = Date.now()
): { windowOpen: boolean; remainingMs: number; expiresAt: string | null } {
  if (!lastInboundAt) {
    return { windowOpen: false, remainingMs: 0, expiresAt: null };
  }
  const inboundMs = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(inboundMs)) {
    return { windowOpen: false, remainingMs: 0, expiresAt: null };
  }
  const expiresMs = inboundMs + WINDOW_24H_MS;
  const remainingMs = Math.max(0, expiresMs - nowMs);
  return {
    windowOpen: remainingMs > 0,
    remainingMs,
    expiresAt: new Date(expiresMs).toISOString(),
  };
}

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

export interface JourneyTriggeredLead {
  contactKey: string;
  phone: string;
  displayName: string;
  customerId: string | null;
  latestMatchAt: string;
  latestMatchedText: string;
  triggerCount: number;
  lastInboundAt: string;
  lastOutboundAt: string | null;
  windowOpen: boolean;
  remainingMs: number;
  expiresAt: string | null;
  repliedAfterTrigger: boolean;
  customerRepliedAfterTrigger: boolean;
  latestInboundAfterTriggerText: string | null;
  latestInboundAfterTriggerAt: string | null;
  searchableConversationText: string;
  optedOut: boolean;
}

export interface JourneyLeadsSummary {
  totalLeads: number;
  totalTriggers: number;
  open24hCount: number;
  expiredCount: number;
  unrepliedCount: number;
  customerRepliedCount: number;
  optedOutCount: number;
}

export interface CustomFollowUpPreset {
  id: string;
  title: string;
  text: string;
  buttons?: string[];
}

export interface FollowUpBatchRecipientRecord {
  phone: string;
  name: string;
  metaMessageId?: string;
  sendError?: string;
}

export interface FollowUpBatchRecord {
  id: string;
  createdAt: string;
  mode: "RESEND_JOURNEY" | "CUSTOM_FOLLOWUP" | "TEMPLATE";
  previewText: string;
  buttons?: string[];
  recipients: FollowUpBatchRecipientRecord[];
}

export interface FollowUpBatchRecipientStatus {
  phone: string;
  name: string;
  metaMessageId?: string;
  deliveryStatus: "SENT" | "DELIVERED" | "READ" | "FAILED";
  errorMessage?: string | null;
  replied: boolean;
  replyText?: string | null;
  repliedAt?: string | null;
}

export interface FollowUpBatchHistoryItem {
  id: string;
  createdAt: string;
  mode: "RESEND_JOURNEY" | "CUSTOM_FOLLOWUP" | "TEMPLATE";
  previewText: string;
  buttons: string[];
  summary: {
    total: number;
    delivered: number;
    read: number;
    replied: number;
    readNotReplied: number;
    failed: number;
  };
  recipients: FollowUpBatchRecipientStatus[];
}

export interface JourneyLeadsResult {
  success: boolean;
  error?: string;
  automation?: {
    id: string;
    organizationId: string;
    name: string;
    status: string;
    executionCount: number;
    keywords: string[];
    matchMode: "EXACT" | "CONTAINS";
    replyText: string;
    mediaCount: number;
    replyButtons: string[];
    customFollowUpPresets?: CustomFollowUpPreset[];
    followUpBatchCount?: number;
  };
  summary: JourneyLeadsSummary;
  leads: JourneyTriggeredLead[];
}

export interface RawJourneyMessageRow {
  direction: string;
  senderNumber: string;
  recipientNumber: string;
  content: string | null;
  createdAt: Date | string;
  customerId?: string | null;
  customerName?: string | null;
  vendorName?: string | null;
  senderName?: string | null;
  whatsappConsent?: boolean | null;
}

/**
 * Pure aggregator that filters inbound messages matching an `INBOUND_KEYWORD` config,
 * groups them by normalized 10-digit phone number, and computes each lead's live 24h
 * customer service window, outbound follow-up status, and DND opt-out flag.
 */
export function buildJourneyLeadsFromMessages(
  rows: RawJourneyMessageRow[],
  config: InboundAutoReplyConfig,
  nowMs: number = Date.now()
): { leads: JourneyTriggeredLead[]; summary: JourneyLeadsSummary } {
  type ContactBucket = {
    contactKey: string;
    phone: string;
    displayName: string;
    customerId: string | null;
    lastInboundMs: number;
    lastOutboundMs: number;
    latestMatchMs: number;
    latestMatchedText: string;
    triggerCount: number;
    optedOut: boolean;
    inboundMessages: Array<{ ts: number; content: string }>;
    allContentParts: string[];
  };

  const buckets = new Map<string, ContactBucket>();

  const getOrCreate = (key: string, rawPhone: string): ContactBucket => {
    let b = buckets.get(key);
    if (!b) {
      b = {
        contactKey: key,
        phone: rawPhone,
        displayName: rawPhone,
        customerId: null,
        lastInboundMs: 0,
        lastOutboundMs: 0,
        latestMatchMs: 0,
        latestMatchedText: "",
        triggerCount: 0,
        optedOut: false,
        inboundMessages: [],
        allContentParts: [],
      };
      buckets.set(key, b);
    }
    return b;
  };

  for (const row of rows) {
    const isInbound = row.direction === "INBOUND";
    const rawPhone = isInbound ? row.senderNumber : row.recipientNumber;
    const key = normalizePhoneKey(rawPhone);
    if (!key) continue;

    const ts = new Date(row.createdAt).getTime();
    if (!Number.isFinite(ts)) continue;

    const bucket = getOrCreate(key, rawPhone);

    // Prefer longer/full E.164 phone representation if available
    if (rawPhone && rawPhone.length > bucket.phone.length) {
      bucket.phone = rawPhone;
    }

    const resolvedName =
      row.customerName?.trim() ||
      row.vendorName?.trim() ||
      row.senderName?.trim() ||
      "";
    if (resolvedName && bucket.displayName === bucket.phone) {
      bucket.displayName = resolvedName;
    }
    if (row.customerId && !bucket.customerId) {
      bucket.customerId = row.customerId;
    }
    if (row.whatsappConsent === false) {
      bucket.optedOut = true;
    }

    const trimmedContent = (row.content || "").trim();
    if (trimmedContent) {
      bucket.allContentParts.push(trimmedContent);
    }

    if (isInbound) {
      if (ts > bucket.lastInboundMs) {
        bucket.lastInboundMs = ts;
      }
      if (trimmedContent) {
        bucket.inboundMessages.push({ ts, content: trimmedContent });
      }
      if (matchesAutoReplyKeywords(row.content, config)) {
        bucket.triggerCount += 1;
        if (ts >= bucket.latestMatchMs) {
          bucket.latestMatchMs = ts;
          bucket.latestMatchedText = trimmedContent;
        }
      }
    } else {
      if (ts > bucket.lastOutboundMs) {
        bucket.lastOutboundMs = ts;
      }
    }
  }

  const leads: JourneyTriggeredLead[] = [];
  let totalTriggers = 0;
  let open24hCount = 0;
  let expiredCount = 0;
  let unrepliedCount = 0;
  let customerRepliedCount = 0;
  let optedOutCount = 0;

  for (const b of buckets.values()) {
    if (b.triggerCount === 0 || b.latestMatchMs === 0) continue;

    const lastInboundIso = new Date(b.lastInboundMs).toISOString();
    const win = compute24hWindowState(lastInboundIso, nowMs);
    const repliedAfterTrigger = b.lastOutboundMs > b.latestMatchMs;
    const customerRepliedAfterTrigger = b.lastInboundMs > b.latestMatchMs;

    let latestInboundAfterTriggerMs = 0;
    let latestInboundAfterTriggerText: string | null = null;
    for (const msg of b.inboundMessages) {
      if (msg.ts > b.latestMatchMs && msg.ts >= latestInboundAfterTriggerMs) {
        latestInboundAfterTriggerMs = msg.ts;
        latestInboundAfterTriggerText = msg.content;
      }
    }

    totalTriggers += b.triggerCount;
    if (win.windowOpen) open24hCount++;
    else expiredCount++;
    if (!repliedAfterTrigger) unrepliedCount++;
    if (customerRepliedAfterTrigger) customerRepliedCount++;
    if (b.optedOut) optedOutCount++;

    leads.push({
      contactKey: b.contactKey,
      phone: b.phone,
      displayName: b.displayName,
      customerId: b.customerId,
      latestMatchAt: new Date(b.latestMatchMs).toISOString(),
      latestMatchedText: b.latestMatchedText,
      triggerCount: b.triggerCount,
      lastInboundAt: lastInboundIso,
      lastOutboundAt: b.lastOutboundMs > 0 ? new Date(b.lastOutboundMs).toISOString() : null,
      windowOpen: win.windowOpen,
      remainingMs: win.remainingMs,
      expiresAt: win.expiresAt,
      repliedAfterTrigger,
      customerRepliedAfterTrigger,
      latestInboundAfterTriggerText,
      latestInboundAfterTriggerAt:
        latestInboundAfterTriggerMs > 0 ? new Date(latestInboundAfterTriggerMs).toISOString() : null,
      searchableConversationText: b.allContentParts.join(" ").toLowerCase(),
      optedOut: b.optedOut,
    });
  }

  leads.sort((a, b) => new Date(b.latestMatchAt).getTime() - new Date(a.latestMatchAt).getTime());

  return {
    leads,
    summary: {
      totalLeads: leads.length,
      totalTriggers,
      open24hCount,
      expiredCount,
      unrepliedCount,
      customerRepliedCount,
      optedOutCount,
    },
  };
}

/**
 * Queries `whatsapp_communications` for all leads that triggered a specific `INBOUND_KEYWORD`
 * journey and computes their live 24-hour customer service window status.
 */
export async function getJourneyTriggeredLeads(
  automationId: string,
  options?: { days?: number }
): Promise<JourneyLeadsResult> {
  const emptySummary: JourneyLeadsSummary = {
    totalLeads: 0,
    totalTriggers: 0,
    open24hCount: 0,
    expiredCount: 0,
    unrepliedCount: 0,
    customerRepliedCount: 0,
    optedOutCount: 0,
  };

  const [rule] = await db
    .select()
    .from(marketingAutomations)
    .where(eq(marketingAutomations.id, automationId))
    .limit(1);

  if (!rule) {
    return { success: false, error: "Automation journey not found", summary: emptySummary, leads: [] };
  }

  const rulesObj: any = rule.exclusionRules || {};
  const config: InboundAutoReplyConfig | undefined = rulesObj.autoReplyConfig;

  if (rule.triggerType !== "INBOUND_KEYWORD" || !config || !Array.isArray(config.keywords)) {
    return {
      success: false,
      error: "Lead filtering is only available for Inbound Keyword / Button journeys.",
      summary: emptySummary,
      leads: [],
    };
  }

  const lookbackDays = options?.days ?? 180;
  const conditions = [eq(whatsappCommunications.organizationId, rule.organizationId)];
  if (lookbackDays > 0) {
    const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
    conditions.push(gte(whatsappCommunications.createdAt, since));
  }

  const rows = await db
    .select({
      direction: whatsappCommunications.direction,
      senderNumber: whatsappCommunications.senderNumber,
      recipientNumber: whatsappCommunications.recipientNumber,
      content: whatsappCommunications.content,
      createdAt: whatsappCommunications.createdAt,
      customerId: whatsappCommunications.customerId,
      customerName: customers.name,
      vendorName: vendors.name,
      metadata: whatsappCommunications.metadata,
      whatsappConsent: crmCustomerProfiles.whatsappConsent,
    })
    .from(whatsappCommunications)
    .leftJoin(customers, eq(customers.id, whatsappCommunications.customerId))
    .leftJoin(vendors, eq(vendors.id, whatsappCommunications.vendorId))
    .leftJoin(crmCustomerProfiles, eq(crmCustomerProfiles.customerId, whatsappCommunications.customerId))
    .where(and(...conditions))
    .orderBy(desc(whatsappCommunications.createdAt));

  const normalizedRows: RawJourneyMessageRow[] = rows.map((r) => ({
    direction: r.direction,
    senderNumber: r.senderNumber,
    recipientNumber: r.recipientNumber,
    content: r.content,
    createdAt: r.createdAt,
    customerId: r.customerId,
    customerName: r.customerName,
    vendorName: r.vendorName,
    senderName: (r.metadata as any)?.senderName || null,
    whatsappConsent: r.whatsappConsent,
  }));

  const { leads, summary } = buildJourneyLeadsFromMessages(normalizedRows, config);

  return {
    success: true,
    automation: {
      id: rule.id,
      organizationId: rule.organizationId,
      name: rule.name,
      status: rule.status,
      executionCount: rule.executionCount,
      keywords: config.keywords || [],
      matchMode: config.matchMode || "EXACT",
      replyText: config.replyText || "",
      mediaCount: Array.isArray(config.mediaItems) ? config.mediaItems.length : 0,
      replyButtons: Array.isArray(config.replyButtons) ? config.replyButtons : [],
      customFollowUpPresets: Array.isArray((rule.exclusionRules as any)?.customFollowUpPresets)
        ? ((rule.exclusionRules as any).customFollowUpPresets as CustomFollowUpPreset[])
        : [],
      followUpBatchCount: Array.isArray((rule.exclusionRules as any)?.followUpBatches)
        ? ((rule.exclusionRules as any).followUpBatches as any[]).length
        : 0,
    },
    summary,
    leads,
  };
}

export interface JourneyBulkFollowUpResult {
  success: boolean;
  error?: string;
  sentCount: number;
  skippedExpired: number;
  skippedOptedOut: number;
  failedCount: number;
}

function personalizeLeadText(template: string, leadName?: string): string {
  const cleanName = (leadName || "").trim();
  const safeName =
    cleanName && cleanName.toLowerCase() !== "unknown" && !/^\+?\d[\d\s-]+$/.test(cleanName)
      ? cleanName
      : "there";
  return template.replace(/\{\{\s*name\s*\}\}/gi, safeName);
}

/**
 * Resends the journey's configured auto-reply, sends a free-form 24h-window custom message,
 * OR sends an approved Meta WhatsApp template to selected leads (including >24h expired),
 * enforcing live 24h window (for free-form) and DND consent checks.
 */
export async function sendJourneyBulkFollowUp(params: {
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
  skipOptedOut?: boolean;
}): Promise<JourneyBulkFollowUpResult> {
  const {
    automationId,
    recipientPhones,
    recipientNames = {},
    mode,
    customText,
    customButtons,
    includeJourneyMedia = false,
    customMediaItems = [],
    templateName,
    templateLanguage = "en_US",
    templateParams = [],
    templateHeaderMedia,
    skipOptedOut = true,
  } = params;

  if (!Array.isArray(recipientPhones) || recipientPhones.length === 0) {
    return {
      success: false,
      error: "Please select at least one lead.",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }

  const [rule] = await db
    .select()
    .from(marketingAutomations)
    .where(eq(marketingAutomations.id, automationId))
    .limit(1);

  if (!rule) {
    return {
      success: false,
      error: "Automation journey not found.",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }

  const rulesObj: any = rule.exclusionRules || {};
  const config: InboundAutoReplyConfig | undefined = rulesObj.autoReplyConfig;
  if (!config) {
    return {
      success: false,
      error: "This journey does not have an auto-reply configuration.",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }

  const trimmedCustom = (customText || "").trim();
  const cleanButtons = Array.isArray(customButtons)
    ? customButtons.map((b) => String(b || "").trim().slice(0, 20)).filter(Boolean).slice(0, 3)
    : [];
  const validCustomMedia = Array.isArray(customMediaItems)
    ? customMediaItems.filter((m) => Boolean(m?.mediaId || m?.link))
    : [];

  if (
    mode === "CUSTOM_FOLLOWUP" &&
    !trimmedCustom &&
    !includeJourneyMedia &&
    validCustomMedia.length === 0
  ) {
    return {
      success: false,
      error: "Please enter a custom message or attach a poster.",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }

  if (mode === "TEMPLATE" && !(templateName || "").trim()) {
    return {
      success: false,
      error: "Please select an approved WhatsApp template.",
      sentCount: 0,
      skippedExpired: 0,
      skippedOptedOut: 0,
      failedCount: 0,
    };
  }

  // Verify live 24h window & opt-out status across the organization's recent inbound logs
  const since24h = new Date(Date.now() - WINDOW_24H_MS);
  const recentInbound = await db
    .select({
      senderNumber: whatsappCommunications.senderNumber,
      whatsappConsent: crmCustomerProfiles.whatsappConsent,
    })
    .from(whatsappCommunications)
    .leftJoin(crmCustomerProfiles, eq(crmCustomerProfiles.customerId, whatsappCommunications.customerId))
    .where(
      and(
        eq(whatsappCommunications.organizationId, rule.organizationId),
        eq(whatsappCommunications.direction, "INBOUND"),
        gte(whatsappCommunications.createdAt, since24h)
      )
    );

  const openWindowKeys = new Set<string>();
  const optedOutKeys = new Set<string>();
  for (const r of recentInbound) {
    const k = normalizePhoneKey(r.senderNumber);
    if (!k) continue;
    openWindowKeys.add(k);
    if (r.whatsappConsent === false) {
      optedOutKeys.add(k);
    }
  }

  // For TEMPLATE mode (which also reaches >24h expired leads), check DND across all org customers
  if (mode === "TEMPLATE" && skipOptedOut) {
    const optedOutCustomers = await db
      .select({
        phone: customers.phone,
      })
      .from(crmCustomerProfiles)
      .innerJoin(customers, eq(customers.id, crmCustomerProfiles.customerId))
      .where(
        and(
          eq(customers.organizationId, rule.organizationId),
          eq(crmCustomerProfiles.whatsappConsent, false)
        )
      );
    for (const c of optedOutCustomers) {
      const k = normalizePhoneKey(c.phone);
      if (k) optedOutKeys.add(k);
    }
  }

  const seenKeys = new Set<string>();
  const batchRecipients: FollowUpBatchRecipientRecord[] = [];
  let sentCount = 0;
  let skippedExpired = 0;
  let skippedOptedOut = 0;
  let failedCount = 0;

  for (const rawPhone of recipientPhones) {
    const key = normalizePhoneKey(rawPhone);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (mode !== "TEMPLATE" && !openWindowKeys.has(key)) {
      skippedExpired++;
      continue;
    }
    if (skipOptedOut && optedOutKeys.has(key)) {
      skippedOptedOut++;
      continue;
    }

    const leadName = recipientNames[key] || recipientNames[rawPhone] || "";
    let primaryMessageId: string | undefined;
    let sendError: string | undefined;

    try {
      if (mode === "RESEND_JOURNEY") {
        const delivered = await deliverAutoReplyRule({
          organizationId: rule.organizationId,
          senderNumber: rawPhone,
          config,
        });
        if (delivered > 0) sentCount++;
        else {
          failedCount++;
          sendError = "Auto-reply delivery failed";
        }
      } else if (mode === "TEMPLATE") {
        const resolvedParams = (templateParams || []).map((p) =>
          personalizeLeadText(String(p ?? ""), leadName)
        );
        const tplRes = await sendWhatsAppTemplate(
          rawPhone,
          (templateName || "").trim(),
          resolvedParams,
          rule.organizationId,
          templateLanguage,
          templateHeaderMedia
        );
        if (tplRes.success) {
          sentCount++;
          primaryMessageId = tplRes.messageId;
        } else {
          failedCount++;
          sendError = tplRes.error || "Template delivery failed";
        }
      } else {
        let anyDelivered = false;
        let lastErr: string | undefined;
        const personalizedBody = trimmedCustom
          ? personalizeLeadText(trimmedCustom, leadName)
          : "";

        for (const item of validCustomMedia) {
          const mediaRes = await sendWhatsAppMediaByReference({
            mobileNumber: rawPhone,
            mediaType: item.type || "image",
            mediaId: item.mediaId,
            link: item.link,
            caption: item.caption ? personalizeLeadText(item.caption, leadName) : undefined,
            filename: item.filename,
            organizationId: rule.organizationId,
          });
          if (mediaRes.success) {
            anyDelivered = true;
            if (!primaryMessageId && mediaRes.messageId) primaryMessageId = mediaRes.messageId;
          } else if (mediaRes.error) {
            lastErr = mediaRes.error;
          }
        }

        if (includeJourneyMedia && Array.isArray(config.mediaItems)) {
          for (const item of config.mediaItems) {
            if (!item?.mediaId && !item?.link) continue;
            const mediaRes = await sendWhatsAppMediaByReference({
              mobileNumber: rawPhone,
              mediaType: item.type || "image",
              mediaId: item.mediaId,
              link: item.link,
              caption: item.caption,
              filename: item.filename,
              organizationId: rule.organizationId,
            });
            if (mediaRes.success) {
              anyDelivered = true;
              if (!primaryMessageId && mediaRes.messageId) primaryMessageId = mediaRes.messageId;
            } else if (mediaRes.error) {
              lastErr = mediaRes.error;
            }
          }
        }

        if (cleanButtons.length > 0) {
          const btnRes = await sendWhatsAppInteractiveButtons({
            mobileNumber: rawPhone,
            bodyText: personalizedBody || "Please choose an option below:",
            buttons: cleanButtons,
            organizationId: rule.organizationId,
          });
          if (btnRes.success) {
            anyDelivered = true;
            if (btnRes.messageId) primaryMessageId = btnRes.messageId;
          } else if (btnRes.error) {
            lastErr = btnRes.error;
          }
        } else if (personalizedBody) {
          const textRes = await sendWhatsAppTextMessage(
            rawPhone,
            personalizedBody,
            rule.organizationId
          );
          if (textRes.success) {
            anyDelivered = true;
            if (textRes.messageId) primaryMessageId = textRes.messageId;
          } else if (textRes.error) {
            lastErr = textRes.error;
          }
        }

        if (anyDelivered) sentCount++;
        else {
          failedCount++;
          sendError = lastErr || "Message delivery failed";
        }
      }

      batchRecipients.push({
        phone: rawPhone,
        name: leadName || rawPhone,
        ...(primaryMessageId ? { metaMessageId: primaryMessageId } : {}),
        ...(sendError ? { sendError } : {}),
      });

      // Gentle pacing to respect Meta Cloud API throughput limits
      await new Promise((resolve) => setTimeout(resolve, 100));
    } catch (err: any) {
      failedCount++;
      batchRecipients.push({
        phone: rawPhone,
        name: leadName || rawPhone,
        sendError: err?.message || "Unexpected send error",
      });
    }
  }

  if (batchRecipients.length > 0) {
    const existingBatches: FollowUpBatchRecord[] = Array.isArray(rulesObj.followUpBatches)
      ? rulesObj.followUpBatches
      : [];
    const previewText =
      mode === "TEMPLATE"
        ? `Template: ${(templateName || "").trim()}`
        : mode === "RESEND_JOURNEY"
        ? `Resent: ${rule.name}`
        : trimmedCustom
        ? trimmedCustom.slice(0, 180)
        : "Media / Poster Follow-Up";

    const newBatch: FollowUpBatchRecord = {
      id: `batch_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode,
      previewText,
      buttons: mode === "CUSTOM_FOLLOWUP" ? cleanButtons : [],
      recipients: batchRecipients,
    };

    const updatedBatches = [newBatch, ...existingBatches].slice(0, 50);
    await db
      .update(marketingAutomations)
      .set({
        exclusionRules: {
          ...rulesObj,
          followUpBatches: updatedBatches,
        },
        ...(sentCount > 0 && mode === "RESEND_JOURNEY"
          ? {
              executionCount: sql`${marketingAutomations.executionCount} + ${sentCount}`,
              lastTriggeredAt: new Date(),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, rule.id));
  } else if (sentCount > 0 && mode === "RESEND_JOURNEY") {
    await db
      .update(marketingAutomations)
      .set({
        executionCount: sql`${marketingAutomations.executionCount} + ${sentCount}`,
        lastTriggeredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(marketingAutomations.id, rule.id));
  }

  return {
    success: true,
    sentCount,
    skippedExpired,
    skippedOptedOut,
    failedCount,
  };
}

/**
 * Fetches sent bulk follow-up batches for an automation journey, enriched with live
 * Meta webhook delivery statuses (SENT, DELIVERED, READ, FAILED) and customer replies.
 */
export async function getJourneyFollowUpHistory(automationId: string): Promise<{
  success: boolean;
  error?: string;
  batches: FollowUpBatchHistoryItem[];
}> {
  const [rule] = await db
    .select()
    .from(marketingAutomations)
    .where(eq(marketingAutomations.id, automationId))
    .limit(1);

  if (!rule) {
    return { success: false, error: "Automation journey not found.", batches: [] };
  }

  const rulesObj: any = rule.exclusionRules || {};
  const rawBatches: FollowUpBatchRecord[] = Array.isArray(rulesObj.followUpBatches)
    ? rulesObj.followUpBatches
    : [];

  if (rawBatches.length === 0) {
    return { success: true, batches: [] };
  }

  const allMetaIds: string[] = [];
  let oldestBatchMs = Date.now();
  for (const b of rawBatches) {
    const t = new Date(b.createdAt).getTime();
    if (!Number.isNaN(t) && t < oldestBatchMs) oldestBatchMs = t;
    for (const r of b.recipients || []) {
      if (r.metaMessageId) allMetaIds.push(r.metaMessageId);
    }
  }

  // 1. Live delivery status lookup by metaMessageId
  const statusByMetaId = new Map<string, { status: string; errorMsg: string | null }>();
  if (allMetaIds.length > 0) {
    const commRows = await db
      .select({
        metaMessageId: whatsappCommunications.metaMessageId,
        status: whatsappCommunications.status,
        metadata: whatsappCommunications.metadata,
      })
      .from(whatsappCommunications)
      .where(
        and(
          eq(whatsappCommunications.organizationId, rule.organizationId),
          inArray(whatsappCommunications.metaMessageId, allMetaIds)
        )
      );

    for (const c of commRows) {
      if (!c.metaMessageId) continue;
      const errObj = (c.metadata as any)?.delivery_error;
      const errMsg =
        errObj?.error_data?.details || errObj?.message || errObj?.title || null;
      statusByMetaId.set(c.metaMessageId, {
        status: String(c.status || "SENT").toUpperCase(),
        errorMsg: errMsg,
      });
    }
  }

  // 2. Customer inbound replies since the oldest batch
  const inboundRows = await db
    .select({
      senderNumber: whatsappCommunications.senderNumber,
      content: whatsappCommunications.content,
      createdAt: whatsappCommunications.createdAt,
    })
    .from(whatsappCommunications)
    .where(
      and(
        eq(whatsappCommunications.organizationId, rule.organizationId),
        eq(whatsappCommunications.direction, "INBOUND"),
        gte(whatsappCommunications.createdAt, new Date(oldestBatchMs))
      )
    )
    .orderBy(desc(whatsappCommunications.createdAt));

  const inboundByPhoneKey = new Map<
    string,
    Array<{ ts: number; iso: string; text: string }>
  >();
  for (const row of inboundRows) {
    const key = normalizePhoneKey(row.senderNumber);
    if (!key) continue;
    const d = new Date(row.createdAt);
    const ts = d.getTime();
    if (Number.isNaN(ts)) continue;
    const arr = inboundByPhoneKey.get(key) || [];
    arr.push({ ts, iso: d.toISOString(), text: row.content || "[Media]" });
    inboundByPhoneKey.set(key, arr);
  }

  const enriched: FollowUpBatchHistoryItem[] = rawBatches.map((batch) => {
    const batchTs = new Date(batch.createdAt).getTime();
    let delivered = 0;
    let read = 0;
    let replied = 0;
    let readNotReplied = 0;
    let failed = 0;

    const recipients: FollowUpBatchRecipientStatus[] = (batch.recipients || []).map((rec) => {
      const commInfo = rec.metaMessageId ? statusByMetaId.get(rec.metaMessageId) : undefined;
      let deliveryStatus: "SENT" | "DELIVERED" | "READ" | "FAILED" = "SENT";
      let errorMessage: string | null = rec.sendError || null;

      if (rec.sendError) {
        deliveryStatus = "FAILED";
      } else if (commInfo) {
        if (commInfo.status === "READ") deliveryStatus = "READ";
        else if (commInfo.status === "DELIVERED") deliveryStatus = "DELIVERED";
        else if (commInfo.status === "FAILED") {
          deliveryStatus = "FAILED";
          errorMessage = commInfo.errorMsg || "Delivery failed";
        }
      }

      const key = normalizePhoneKey(rec.phone);
      const inboundList = key ? inboundByPhoneKey.get(key) || [] : [];
      // Earliest inbound reply after this batch was sent
      const repliesAfter = inboundList.filter((m) => m.ts > batchTs);
      const latestReply = repliesAfter.length > 0 ? repliesAfter[0] : null;
      const didReply = Boolean(latestReply);

      if (deliveryStatus === "FAILED") failed++;
      if (deliveryStatus === "DELIVERED" || deliveryStatus === "READ") delivered++;
      if (deliveryStatus === "READ") read++;
      if (didReply) replied++;
      if (deliveryStatus === "READ" && !didReply) readNotReplied++;

      return {
        phone: rec.phone,
        name: rec.name,
        metaMessageId: rec.metaMessageId,
        deliveryStatus,
        errorMessage,
        replied: didReply,
        replyText: latestReply?.text || null,
        repliedAt: latestReply?.iso || null,
      };
    });

    return {
      id: batch.id,
      createdAt: batch.createdAt,
      mode: batch.mode,
      previewText: batch.previewText,
      buttons: batch.buttons || [],
      summary: {
        total: recipients.length,
        delivered,
        read,
        replied,
        readNotReplied,
        failed,
      },
      recipients,
    };
  });

  return { success: true, batches: enriched };
}
