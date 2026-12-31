import { db } from "@/db";
import { organizations, whatsappCommunications } from "@/db/schema";
import { and, eq, gte, like } from "drizzle-orm";

/**
 * WhatsApp Cloud API Client
 * Meta Graph API Integration for Kalki BOS
 */

interface SendWhatsAppTemplateResponse {
  success: boolean;
  messageId?: string;
  error?: string;
  errorCode?: number;
  status?: number;
}

export interface TemplateHeaderMedia {
  type: "IMAGE" | "VIDEO" | "DOCUMENT";
  mediaId?: string;
  link?: string;
  filename?: string;
}

/**
 * Resolves WhatsApp credentials:
 * 1. From organization configuration in DB (if organizationId provided)
 * 2. Otherwise from environment variables
 */
export async function getWhatsAppCredentials(organizationId?: string): Promise<{
  phoneNumberId?: string;
  businessAccountId?: string;
  apiToken?: string;
}> {
  if (organizationId) {
    try {
      const orgs = await db
        .select({ whatsappConfig: organizations.whatsappConfig })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const cfg: any = orgs[0]?.whatsappConfig;
      if (cfg?.phoneNumberId && cfg?.apiToken) {
        return {
          phoneNumberId: cfg.phoneNumberId.trim(),
          businessAccountId: (cfg.businessAccountId || cfg.wabaId || "").trim() || undefined,
          apiToken: cfg.apiToken.trim(),
        };
      }
    } catch (e) {
      console.error("[WhatsApp] Error fetching org credentials:", e);
    }
  }

  // Fallback: check environment or default organization
  if (process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_API_TOKEN) {
    return {
      phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
      businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID,
      apiToken: process.env.WHATSAPP_API_TOKEN,
    };
  }

  try {
    const orgs = await db
      .select({ id: organizations.id, whatsappConfig: organizations.whatsappConfig })
      .from(organizations);

    for (const org of orgs) {
      const cfg: any = org?.whatsappConfig;
      if (cfg?.phoneNumberId && cfg?.apiToken) {
        return {
          phoneNumberId: cfg.phoneNumberId.trim(),
          businessAccountId: (cfg.businessAccountId || cfg.wabaId || "").trim() || undefined,
          apiToken: cfg.apiToken.trim(),
        };
      }
    }
  } catch (e) {}

  return {};
}

/**
 * Sanitizes a WhatsApp template body parameter for Meta Cloud API:
 * Meta rejects parameters containing newlines, tabs, more than 4 consecutive spaces, or empty strings.
 */
export function sanitizeWhatsAppTemplateParam(value: unknown): string {
  const cleaned = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned) return "-";
  return cleaned.length > 1000 ? `${cleaned.slice(0, 997)}...` : cleaned;
}

/**
 * Checks whether an inbound WhatsApp message was received from the given number
 * within the last 24 hours (Meta's customer service window).
 */
export async function isWhatsApp24hWindowOpen(
  organizationId: string,
  mobileNumber: string
): Promise<boolean> {
  const formatted = formatWhatsAppMobile(mobileNumber);
  if (!formatted || formatted.length < 10) return false;
  const last10 = formatted.slice(-10);
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

  try {
    const [recentInbound] = await db
      .select({ id: whatsappCommunications.id })
      .from(whatsappCommunications)
      .where(
        and(
          eq(whatsappCommunications.organizationId, organizationId),
          eq(whatsappCommunications.direction, "INBOUND"),
          gte(whatsappCommunications.createdAt, cutoff),
          like(whatsappCommunications.senderNumber, `%${last10}`)
        )
      )
      .limit(1);
    return Boolean(recentInbound);
  } catch (e) {
    console.error("[WhatsApp] Error checking 24h service window:", e);
    return false;
  }
}

/**
 * Normalizes mobile number to E.164 without '+' or leading zeros
 * e.g., "9842771993" -> "919842771993" (defaulting to India country code 91 if 10 digits)
 */
export function formatWhatsAppMobile(mobileNumber: string, defaultCountryCode: string = "91"): string {
  // Strip all non-digit characters
  let cleaned = mobileNumber.replace(/\D/g, "");

  // Remove leading 0s
  cleaned = cleaned.replace(/^0+/, "");

  // If 10 digits (standard Indian mobile), prepend 91
  if (cleaned.length === 10) {
    return `${defaultCountryCode}${cleaned}`;
  }

  return cleaned;
}

/**
 * Sends a pre-approved WhatsApp message template using the Meta Cloud API.
 * 
 * @param mobileNumber Destination mobile number
 * @param templateName Meta pre-approved template name
 * @param parameters Optional positional text body parameters for variables ({{1}}, {{2}}, ...)
 * @param organizationId Optional organization ID to use tenant-specific credentials
 * @returns Result object with delivery status and message id or error
 */
export async function sendWhatsAppTemplate(
  mobileNumber: string,
  templateName: string,
  parameters: string[] = [],
  organizationId?: string,
  languageCode?: string,
  headerMedia?: TemplateHeaderMedia,
  extraComponents?: {
    headerTextParams?: string[];
    buttonParams?: Array<{ index: number; subType: "url" | "copy_code"; text: string }>;
  }
): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(organizationId);

  if (!token || !phoneNumberId) {
    console.warn(
      "[WhatsApp API] Missing WhatsApp Phone Number ID or Access Token. Message delivery skipped."
    );
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(mobileNumber);

  if (!recipient || recipient.length < 10) {
    console.warn(`[WhatsApp API] Invalid destination mobile number provided: '${mobileNumber}'`);
    return {
      success: false,
      error: `Invalid phone number format: ${mobileNumber}`,
    };
  }

  const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;

  // Build template components (optional media header + optional body parameters)
  const components: any[] = [];
  if (headerMedia && (headerMedia.mediaId || headerMedia.link)) {
    const mediaSource = headerMedia.mediaId
      ? { id: headerMedia.mediaId }
      : { link: headerMedia.link };

    if (headerMedia.type === "IMAGE") {
      components.push({
        type: "header",
        parameters: [{ type: "image", image: mediaSource }],
      });
    } else if (headerMedia.type === "VIDEO") {
      components.push({
        type: "header",
        parameters: [{ type: "video", video: mediaSource }],
      });
    } else if (headerMedia.type === "DOCUMENT") {
      components.push({
        type: "header",
        parameters: [
          {
            type: "document",
            document: {
              ...mediaSource,
              ...(headerMedia.filename ? { filename: headerMedia.filename } : {}),
            },
          },
        ],
      });
    }
  } else if (extraComponents?.headerTextParams && extraComponents.headerTextParams.length > 0) {
    components.push({
      type: "header",
      parameters: extraComponents.headerTextParams.map((p) => ({
        type: "text",
        text: sanitizeWhatsAppTemplateParam(p),
      })),
    });
  }

  if (parameters && parameters.length > 0) {
    components.push({
      type: "body",
      parameters: parameters.map((param) => ({
        type: "text",
        text: sanitizeWhatsAppTemplateParam(param),
      })),
    });
  }

  if (extraComponents?.buttonParams && extraComponents.buttonParams.length > 0) {
    for (const btn of extraComponents.buttonParams) {
      components.push({
        type: "button",
        sub_type: btn.subType,
        index: String(btn.index),
        parameters: [
          btn.subType === "copy_code"
            ? { type: "coupon_code", coupon_code: sanitizeWhatsAppTemplateParam(btn.text) }
            : { type: "text", text: sanitizeWhatsAppTemplateParam(btn.text) },
        ],
      });
    }
  }

  // Meta Cloud API's default 'hello_world' template is registered under 'en_US'
  const resolvedLang = languageCode || (templateName === "hello_world" ? "en_US" : "en");

  const payload: any = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient,
    type: "template",
    template: {
      name: templateName,
      language: {
        code: resolvedLang,
      },
      ...(components.length > 0 ? { components } : {}),
    },
  };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMessage =
        data?.error?.message ||
        data?.error?.error_user_msg ||
        `HTTP ${response.status} ${response.statusText}`;
      console.error(`[WhatsApp API Error] (${recipient}):`, errorMessage, data);
      return {
        success: false,
        error: errorMessage,
        errorCode: typeof data?.error?.code === "number" ? data.error.code : undefined,
        status: response.status,
      };
    }

    const messageId = data?.messages?.[0]?.id;

    // Automatically record outbound message in whatsappCommunications ledger
    if (messageId) {
      try {
        const orgId = organizationId || (await db.select({ id: organizations.id }).from(organizations).limit(1))[0]?.id;
        if (orgId) {
          const mediaTag = headerMedia ? ` (${headerMedia.type})` : "";
          await db
            .insert(whatsappCommunications)
            .values({
              organizationId: orgId,
              metaMessageId: messageId,
              direction: "OUTBOUND",
              status: "SENT",
              messageType: "template",
              content: `[Template: ${templateName}${mediaTag}] ${parameters.join(", ")}`.trim(),
              mediaUrl: headerMedia?.mediaId || headerMedia?.link || null,
              senderNumber: phoneNumberId,
              recipientNumber: recipient,
            })
            .onConflictDoNothing();
        }
      } catch (logErr) {
        console.error("[WhatsApp] Failed to record outbound template communication:", logErr);
      }
    }

    return {
      success: true,
      messageId,
      status: response.status,
    };
  } catch (err: any) {
    // Graceful error handling to ensure background runner and main thread never crash
    console.error(`[WhatsApp API Network/Execution Error] (${recipient}):`, err?.message || err);
    return {
      success: false,
      error: err?.message || "Unknown network error during WhatsApp dispatch",
    };
  }
}

/**
 * Sends a standard free-form WhatsApp text message (during open 24hr service window)
 */
export async function sendWhatsAppTextMessage(
  mobileNumber: string,
  messageText: string,
  organizationId?: string
): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(mobileNumber);
  if (!recipient || recipient.length < 10) {
    return { success: false, error: `Invalid phone number format: ${mobileNumber}` };
  }

  const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient,
    type: "text",
    text: { preview_url: false, body: messageText },
  };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.error?.message || `HTTP ${response.status} ${response.statusText}`;
      return { success: false, error: errMsg, status: response.status };
    }

    const messageId = data?.messages?.[0]?.id;
    if (messageId) {
      try {
        const orgId = organizationId || (await db.select({ id: organizations.id }).from(organizations).limit(1))[0]?.id;
        if (orgId) {
          await db
            .insert(whatsappCommunications)
            .values({
              organizationId: orgId,
              metaMessageId: messageId,
              direction: "OUTBOUND",
              status: "SENT",
              messageType: "text",
              content: messageText,
              senderNumber: phoneNumberId,
              recipientNumber: recipient,
            })
            .onConflictDoNothing();
        }
      } catch (logErr) {}
    }

    return { success: true, messageId, status: response.status };
  } catch (err: any) {
    return { success: false, error: err?.message || "Network error" };
  }
}

/**
 * Uploads a media buffer to Meta WhatsApp Cloud API and returns the media ID.
 */
async function uploadWhatsAppMedia(
  phoneNumberId: string,
  token: string,
  fileBuffer: Buffer,
  filename: string,
  mimeType: string
): Promise<{ success: true; mediaId: string } | { success: false; error: string; status?: number }> {
  const formData = new FormData();
  formData.append("messaging_product", "whatsapp");
  formData.append("type", mimeType);
  const blob = new Blob([new Uint8Array(fileBuffer)], { type: mimeType });
  formData.append("file", blob, filename);

  const mediaRes = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  const mediaData = await mediaRes.json().catch(() => ({}));
  if (!mediaRes.ok || !mediaData?.id) {
    const errMsg = mediaData?.error?.message || `Media upload failed (HTTP ${mediaRes.status})`;
    return { success: false, error: errMsg, status: mediaRes.status };
  }
  return { success: true, mediaId: mediaData.id };
}

/**
 * Uploads a media buffer (poster image, video, or PDF) once for an organization
 * and returns the reusable Meta Media ID (valid for 30 days across bulk template sends).
 */
export async function uploadWhatsAppMediaForOrg(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
  organizationId?: string
): Promise<{ success: true; mediaId: string } | { success: false; error: string; status?: number }> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  return uploadWhatsAppMedia(phoneNumberId, token, fileBuffer, filename, mimeType);
}

/**
 * Resolves the Meta App ID for Resumable Upload API (required to obtain template header_handle).
 * Checks org whatsappConfig.appId, env vars, and falls back to Graph API /app lookup.
 */
async function resolveMetaAppId(apiToken: string, organizationId?: string): Promise<string | null> {
  if (organizationId) {
    try {
      const orgs = await db
        .select({ whatsappConfig: organizations.whatsappConfig })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      const cfg: any = orgs[0]?.whatsappConfig;
      const configured = (cfg?.appId || cfg?.metaAppId || "").trim();
      if (configured) return configured;
    } catch {}
  }

  const envAppId = (process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || "").trim();
  if (envAppId) return envAppId;

  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/app?access_token=${encodeURIComponent(apiToken)}`
    );
    const data = await res.json();
    if (res.ok && data?.id) {
      return String(data.id);
    }
  } catch {}

  return null;
}

/**
 * Uploads a sample media file via Meta's Resumable Upload API and returns a `header_handle` (`h`)
 * suitable for `POST /{waba_id}/message_templates` (IMAGE, VIDEO, or DOCUMENT header examples).
 */
export async function uploadWhatsAppTemplateMediaHandleForOrg(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
  organizationId?: string
): Promise<{ success: true; headerHandle: string } | { success: false; error: string; status?: number }> {
  const { apiToken } = await getWhatsAppCredentials(organizationId);

  if (!apiToken) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
      status: 400,
    };
  }

  const appId = await resolveMetaAppId(apiToken, organizationId);
  if (!appId) {
    return {
      success: false,
      error:
        "Could not determine Meta App ID from your access token. Please set META_APP_ID or create the template in Meta Business Manager and click Sync from Meta.",
      status: 400,
    };
  }

  const startUrl =
    `https://graph.facebook.com/v19.0/${encodeURIComponent(appId)}/uploads` +
    `?file_name=${encodeURIComponent(filename)}` +
    `&file_length=${fileBuffer.length}` +
    `&file_type=${encodeURIComponent(mimeType)}`;

  const startRes = await fetch(startUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
  });
  const startData = await startRes.json();

  if (!startRes.ok || !startData?.id) {
    const errMsg =
      startData?.error?.message || `Failed to start Meta upload session (HTTP ${startRes.status})`;
    return { success: false, error: errMsg, status: startRes.status || 400 };
  }

  const uploadRes = await fetch(`https://graph.facebook.com/v19.0/${startData.id}`, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${apiToken}`,
      file_offset: "0",
      "Content-Type": "application/octet-stream",
    },
    body: new Uint8Array(fileBuffer),
  });
  const uploadData = await uploadRes.json();

  if (!uploadRes.ok || !uploadData?.h) {
    const errMsg =
      uploadData?.error?.message || `Failed to upload sample media bytes to Meta (HTTP ${uploadRes.status})`;
    return { success: false, error: errMsg, status: uploadRes.status || 400 };
  }

  return { success: true, headerHandle: String(uploadData.h) };
}

/**
 * Records an outbound WhatsApp message in whatsappCommunications.
 */
async function logOutboundWhatsAppMessage(params: {
  organizationId?: string;
  metaMessageId?: string;
  messageType: string;
  content: string;
  mediaUrl?: string | null;
  senderNumber: string;
  recipientNumber: string;
}): Promise<void> {
  if (!params.metaMessageId) return;
  try {
    const orgId =
      params.organizationId ||
      (await db.select({ id: organizations.id }).from(organizations).limit(1))[0]?.id;
    if (!orgId) return;
    await db
      .insert(whatsappCommunications)
      .values({
        organizationId: orgId,
        metaMessageId: params.metaMessageId,
        direction: "OUTBOUND",
        status: "SENT",
        messageType: params.messageType,
        content: params.content,
        ...(params.mediaUrl ? { mediaUrl: params.mediaUrl } : {}),
        senderNumber: params.senderNumber,
        recipientNumber: params.recipientNumber,
      })
      .onConflictDoNothing();
  } catch (logErr) {
    console.error("[WhatsApp] Error logging outbound message:", logErr);
  }
}

export type WhatsAppMediaType = "image" | "document" | "audio" | "video";

/**
 * Sends a WhatsApp Interactive Reply Buttons message (up to 3 buttons, max 20 chars each)
 * inside the 24-hour customer service window.
 */
export type WhatsAppInteractiveButtonInput = string | { id: string; title: string };

export async function sendWhatsAppInteractiveButtons(params: {
  mobileNumber: string;
  bodyText: string;
  buttons: WhatsAppInteractiveButtonInput[];
  footerText?: string;
  organizationId?: string;
}): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(params.organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(params.mobileNumber);
  if (!recipient || recipient.length < 10) {
    return { success: false, error: `Invalid phone number format: ${params.mobileNumber}` };
  }

  const cleanedButtons = params.buttons
    .map((b, idx) => {
      const rawTitle = typeof b === "string" ? b : b?.title;
      const title = String(rawTitle || "").trim().slice(0, 20);
      if (!title) return null;
      const customId = typeof b === "string" ? "" : String(b?.id || "").trim();
      const id =
        customId.slice(0, 256) ||
        `btn_${idx + 1}_${title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 25)}`;
      return { id, title };
    })
    .filter((b): b is { id: string; title: string } => Boolean(b))
    .slice(0, 3);

  if (cleanedButtons.length === 0) {
    return sendWhatsAppTextMessage(params.mobileNumber, params.bodyText, params.organizationId);
  }

  try {
    const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: params.bodyText },
        ...(params.footerText ? { footer: { text: params.footerText } } : {}),
        action: {
          buttons: cleanedButtons.map((btn) => ({
            type: "reply",
            reply: {
              id: btn.id,
              title: btn.title,
            },
          })),
        },
      },
    };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.error?.message || `HTTP ${response.status} ${response.statusText}`;
      return { success: false, error: errMsg, status: response.status };
    }

    const messageId = data?.messages?.[0]?.id;
    await logOutboundWhatsAppMessage({
      organizationId: params.organizationId,
      metaMessageId: messageId,
      messageType: "interactive",
      content: `${params.bodyText}\n[Buttons: ${cleanedButtons.map((b) => b.title).join(" | ")}]`,
      senderNumber: phoneNumberId,
      recipientNumber: recipient,
    });

    return { success: true, messageId, status: response.status };
  } catch (err: any) {
    return { success: false, error: err?.message || "Network error" };
  }
}

/**
 * Sends a WhatsApp media message (image, document, audio, or video) inside the 24h window
 * using an already-uploaded Meta mediaId or public HTTPS link.
 */
export async function sendWhatsAppMediaByReference(params: {
  mobileNumber: string;
  mediaType: WhatsAppMediaType;
  mediaId?: string;
  link?: string;
  caption?: string;
  filename?: string;
  organizationId?: string;
}): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(params.organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(params.mobileNumber);
  if (!recipient || recipient.length < 10) {
    return { success: false, error: `Invalid phone number format: ${params.mobileNumber}` };
  }

  if (!params.mediaId && !params.link) {
    return { success: false, error: "Either mediaId or link is required." };
  }

  try {
    const mediaPayload: Record<string, any> = params.mediaId
      ? { id: params.mediaId }
      : { link: params.link };

    if (params.mediaType === "document" && params.filename) {
      mediaPayload.filename = params.filename;
    }
    if (params.caption && params.mediaType !== "audio") {
      mediaPayload.caption = params.caption;
    }

    const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: params.mediaType,
      [params.mediaType]: mediaPayload,
    };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.error?.message || `HTTP ${response.status} ${response.statusText}`;
      return { success: false, error: errMsg, status: response.status };
    }

    const messageId = data?.messages?.[0]?.id;
    const defaultLabel =
      params.mediaType === "image"
        ? "[Image]"
        : params.mediaType === "audio"
        ? "[Audio]"
        : params.mediaType === "video"
        ? "[Video]"
        : `[Document: ${params.filename || "file"}]`;

    await logOutboundWhatsAppMessage({
      organizationId: params.organizationId,
      metaMessageId: messageId,
      messageType: params.mediaType,
      content: params.caption ? `${defaultLabel} ${params.caption}` : defaultLabel,
      mediaUrl: params.mediaId || params.link || null,
      senderNumber: phoneNumberId,
      recipientNumber: recipient,
    });

    return { success: true, messageId, status: response.status };
  } catch (err: any) {
    return { success: false, error: err?.message || "Network error" };
  }
}

/**
 * Uploads a media buffer (image, document, audio, or video) to Meta WhatsApp Cloud API and sends it.
 */
export async function sendWhatsAppMediaMessage(
  mobileNumber: string,
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
  mediaType: WhatsAppMediaType,
  caption?: string,
  organizationId?: string
): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(mobileNumber);
  if (!recipient || recipient.length < 10) {
    return { success: false, error: `Invalid phone number format: ${mobileNumber}` };
  }

  try {
    const upload = await uploadWhatsAppMedia(phoneNumberId, token, fileBuffer, filename, mimeType);
    if (!upload.success) {
      return { success: false, error: upload.error, status: upload.status };
    }

    const mediaPayload: Record<string, any> = { id: upload.mediaId };
    if (mediaType === "document") {
      mediaPayload.filename = filename;
    }
    if (caption && mediaType !== "audio") {
      mediaPayload.caption = caption;
    }

    const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: mediaType,
      [mediaType]: mediaPayload,
    };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.error?.message || `HTTP ${response.status} ${response.statusText}`;
      return { success: false, error: errMsg, status: response.status };
    }

    const messageId = data?.messages?.[0]?.id;
    const defaultLabel =
      mediaType === "image"
        ? "[Image]"
        : mediaType === "audio"
        ? "[Audio/Voice Note]"
        : mediaType === "video"
        ? "[Video]"
        : filename;
    const loggedContent =
      mediaType === "document" && caption
        ? `${filename}: ${caption}`
        : caption || defaultLabel;

    await logOutboundWhatsAppMessage({
      organizationId,
      metaMessageId: messageId,
      messageType: mediaType,
      content: loggedContent,
      mediaUrl: upload.mediaId,
      senderNumber: phoneNumberId,
      recipientNumber: recipient,
    });

    return { success: true, messageId, status: response.status };
  } catch (err: any) {
    return { success: false, error: err?.message || "Network error" };
  }
}

/**
 * Uploads a document buffer (PDF, Excel, etc.) to Meta WhatsApp Cloud API and sends it as a document message.
 */
export async function sendWhatsAppDocument(
  mobileNumber: string,
  fileBuffer: Buffer,
  filename: string,
  caption: string,
  organizationId?: string,
  mimeType: string = "application/pdf"
): Promise<SendWhatsAppTemplateResponse> {
  return sendWhatsAppMediaMessage(
    mobileNumber,
    fileBuffer,
    filename,
    mimeType,
    "document",
    caption,
    organizationId
  );
}

/**
 * Sends a pre-approved Meta WhatsApp template with a DOCUMENT header.
 * Unlike free-form document messages, template messages can be delivered outside the 24-hour customer service window.
 */
export async function sendWhatsAppTemplateDocument(
  mobileNumber: string,
  templateName: string,
  fileBuffer: Buffer,
  filename: string,
  bodyParameters: string[] = [],
  organizationId?: string,
  mimeType: string = "application/pdf",
  languageCode: string = "en"
): Promise<SendWhatsAppTemplateResponse> {
  const { phoneNumberId, apiToken: token } = await getWhatsAppCredentials(organizationId);

  if (!token || !phoneNumberId) {
    return {
      success: false,
      error: "WhatsApp API credentials are not configured in Settings > General Settings.",
    };
  }

  const recipient = formatWhatsAppMobile(mobileNumber);
  if (!recipient || recipient.length < 10) {
    return { success: false, error: `Invalid phone number format: ${mobileNumber}` };
  }

  try {
    const upload = await uploadWhatsAppMedia(phoneNumberId, token, fileBuffer, filename, mimeType);
    if (!upload.success) {
      return { success: false, error: upload.error, status: upload.status };
    }

    const components: any[] = [
      {
        type: "header",
        parameters: [
          {
            type: "document",
            document: {
              id: upload.mediaId,
              filename,
            },
          },
        ],
      },
    ];

    if (bodyParameters.length > 0) {
      components.push({
        type: "body",
        parameters: bodyParameters.map((param) => ({
          type: "text",
          text: String(param),
        })),
      });
    }

    const endpoint = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode },
        components,
      },
    };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMsg = data?.error?.message || `HTTP ${response.status} ${response.statusText}`;
      return { success: false, error: errMsg, status: response.status };
    }

    const messageId = data?.messages?.[0]?.id;
    await logOutboundWhatsAppMessage({
      organizationId,
      metaMessageId: messageId,
      messageType: "template",
      content: `[Template: ${templateName}] ${filename}: ${bodyParameters.join(" | ")}`,
      senderNumber: phoneNumberId,
      recipientNumber: recipient,
    });

    return { success: true, messageId, status: response.status };
  } catch (err: any) {
    return { success: false, error: err?.message || "Network error" };
  }
}

/* ==========================================================================
   WhatsApp Inbound Webhooks & Events
   ========================================================================== */

export interface WhatsAppWebhookStatus {
  id: string; // wamid message id
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string;
  recipient_id: string;
  conversation?: {
    id: string;
    expiration_timestamp?: string;
    origin?: { type: string };
  };
  pricing?: {
    billable: boolean;
    pricing_model: string;
    category: string;
  };
  errors?: Array<{
    code: number;
    title: string;
    message?: string;
    error_data?: { details: string };
  }>;
}

export interface WhatsAppWebhookMessage {
  from: string;
  id: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  interactive?: {
    type: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
  };
}

export interface WhatsAppWebhookContact {
  profile?: { name: string };
  wa_id: string;
}

export interface WhatsAppWebhookValue {
  messaging_product: "whatsapp";
  metadata: {
    display_phone_number: string;
    phone_number_id: string;
  };
  contacts?: WhatsAppWebhookContact[];
  messages?: WhatsAppWebhookMessage[];
  statuses?: WhatsAppWebhookStatus[];
}

export interface WhatsAppWebhookEntry {
  id: string;
  changes: Array<{
    value: WhatsAppWebhookValue;
    field: string;
  }>;
}

export interface WhatsAppWebhookPayload {
  object: string;
  entry?: WhatsAppWebhookEntry[];
}

/**
 * Validates Meta's Webhook Subscription challenge (GET handshake)
 */
export function verifyWhatsAppWebhook(
  mode: string | null,
  token: string | null,
  challenge: string | null
): { isValid: boolean; challenge?: string } {
  const configuredToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "kalki_wa_webhook_verify_token";

  if (mode === "subscribe" && token === configuredToken && challenge) {
    return { isValid: true, challenge };
  }

  return { isValid: false };
}

/**
 * Validates Meta X-Hub-Signature-256 header if WHATSAPP_APP_SECRET is configured
 */
export async function validateWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null
): Promise<boolean> {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!appSecret) {
    // If not configured, pass through (verification handshake token is primary)
    return true;
  }

  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  try {
    const crypto = await import("crypto");
    const signature = signatureHeader.substring(7);
    const expectedSignature = crypto
      .createHmac("sha256", appSecret)
      .update(rawBody, "utf8")
      .digest("hex");

    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature));
  } catch (err) {
    console.error("[WhatsApp Webhook] Signature validation error:", err);
    return false;
  }
}

/**
 * Standard parser for WhatsApp webhook incoming payloads
 */
export function parseWhatsAppWebhookEvents(payload: WhatsAppWebhookPayload) {
  const statuses: WhatsAppWebhookStatus[] = [];
  const messages: Array<{
    message: WhatsAppWebhookMessage;
    contactName?: string;
    phoneNumberId: string;
  }> = [];

  if (payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    return { statuses, messages };
  }

  for (const entry of payload.entry) {
    for (const change of entry.changes || []) {
      if (change.field === "messages" && change.value) {
        const val = change.value;
        const phoneNumberId = val.metadata?.phone_number_id || "";

        // Status updates (sent, delivered, read, failed)
        if (Array.isArray(val.statuses)) {
          statuses.push(...val.statuses);
        }

        // Incoming messages
        if (Array.isArray(val.messages)) {
          const contactMap = new Map<string, string>();
          for (const c of val.contacts || []) {
            if (c.profile?.name) {
              contactMap.set(c.wa_id, c.profile.name);
            }
          }

          for (const msg of val.messages) {
            messages.push({
              message: msg,
              contactName: contactMap.get(msg.from),
              phoneNumberId,
            });
          }
        }
      }
    }
  }

  return { statuses, messages };
}

