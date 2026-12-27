import { db } from "@/db";
import {
  customers,
  crmCustomerProfiles,
  crmConsentLogs,
  whatsappCommunications,
} from "@/db/schema";
import { and, eq, ilike, or } from "drizzle-orm";
import { sendWhatsAppTextMessage } from "@/lib/whatsapp";

export type WhatsAppConsentAction = "OPT_OUT" | "OPT_IN";

const OPT_OUT_KEYWORDS = new Set([
  "stop",
  "stop all",
  "stop promotions",
  "stop promo",
  "unsubscribe",
  "opt out",
  "opt-out",
  "optout",
  "dnd",
  "do not disturb",
  "cancel",
  "quit",
  "end",
]);

const OPT_IN_KEYWORDS = new Set([
  "start",
  "unstop",
  "subscribe",
  "opt in",
  "opt-in",
  "optin",
  "resume",
]);

/**
 * Classifies an inbound WhatsApp message or quick-reply button label
 * as an opt-out (DND) or opt-in keyword.
 */
export function classifyWhatsAppConsentKeyword(
  messageText: string | null | undefined
): WhatsAppConsentAction | null {
  if (!messageText) return null;

  const normalized = messageText
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return null;
  if (OPT_OUT_KEYWORDS.has(normalized)) return "OPT_OUT";
  if (OPT_IN_KEYWORDS.has(normalized)) return "OPT_IN";
  return null;
}

/**
 * Processes an inbound WhatsApp STOP / START keyword:
 * 1. Matches all customer records in the organization by phone number.
 * 2. Updates `crm_customer_profiles.whatsapp_consent` (false for STOP, true for START).
 * 3. Appends an audit entry to `crm_consent_logs` (`STOP_KEYWORD` / `START_KEYWORD`).
 * 4. Sends & logs a brief confirmation reply inside the 24h window.
 */
export async function processInboundWhatsAppConsent(params: {
  organizationId: string;
  senderNumber: string;
  messageText: string;
  sendConfirmation?: boolean;
}): Promise<{
  action: WhatsAppConsentAction | null;
  matchedCustomers: number;
  confirmationSent: boolean;
}> {
  const { organizationId, senderNumber, messageText, sendConfirmation = true } = params;
  const action = classifyWhatsAppConsentKeyword(messageText);

  if (!action) {
    return { action: null, matchedCustomers: 0, confirmationSent: false };
  }

  const rawPhone = String(senderNumber || "").replace(/\D/g, "");
  const strippedPhone = rawPhone.replace(/^91/, "");
  const last10 = rawPhone.slice(-10);

  if (last10.length < 7) {
    return { action, matchedCustomers: 0, confirmationSent: false };
  }

  const matchedCustomers = await db
    .select({ id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, organizationId),
        or(
          eq(customers.phone, rawPhone),
          eq(customers.phone, strippedPhone),
          ilike(customers.phone, `%${last10}`)
        )
      )
    );

  const consentGranted = action === "OPT_IN";
  const source = action === "OPT_OUT" ? "STOP_KEYWORD" : "START_KEYWORD";
  const now = new Date();

  for (const cust of matchedCustomers) {
    await db.insert(crmConsentLogs).values({
      organizationId,
      customerId: cust.id,
      channel: "WHATSAPP",
      consentGranted,
      source,
      notes: `Inbound WhatsApp keyword: "${messageText.trim().slice(0, 120)}"`,
    });

    await db
      .insert(crmCustomerProfiles)
      .values({
        organizationId,
        customerId: cust.id,
        whatsappConsent: consentGranted,
        smsConsent: true,
        consentUpdatedAt: now,
      })
      .onConflictDoUpdate({
        target: crmCustomerProfiles.customerId,
        set: {
          whatsappConsent: consentGranted,
          consentUpdatedAt: now,
        },
      });
  }

  let confirmationSent = false;
  if (sendConfirmation) {
    const replyBody =
      action === "OPT_OUT"
        ? "You have been added to our Do Not Disturb (DND) list and will no longer receive promotional WhatsApp messages. Reply START at any time to opt back in."
        : "You have been opted back in to receive WhatsApp updates and offers. Reply STOP at any time to unsubscribe.";

    try {
      const res = await sendWhatsAppTextMessage(senderNumber, replyBody);
      if (res.success) {
        confirmationSent = true;
        await db.insert(whatsappCommunications).values({
          organizationId,
          customerId: matchedCustomers[0]?.id ?? null,
          metaMessageId: res.messageId || null,
          direction: "OUTBOUND",
          status: "SENT",
          messageType: "text",
          content: replyBody,
          senderNumber: "SYSTEM",
          recipientNumber: senderNumber,
          metadata: {
            source: "CONSENT_AUTO_CONFIRM",
            consentAction: action,
          },
        });
      }
    } catch (err) {
      console.error(`[WhatsApp Consent] Confirmation reply error for ${senderNumber}:`, err);
    }
  }

  return {
    action,
    matchedCustomers: matchedCustomers.length,
    confirmationSent,
  };
}
