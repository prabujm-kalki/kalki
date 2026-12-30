/**
 * Shared utility for building Purchase Order WhatsApp messages
 * honoring organization templates, vendor delivery preferences, and line items.
 */

export type VendorLanguage = "en" | "ta" | "hi";

export interface PoWhatsappLineItem {
  itemName?: string | null;
  nameEn?: string | null;
  nameTa?: string | null;
  nameHi?: string | null;
  orderedQuantity?: number | string | null;
  unitOfMeasure?: string | null;
}

export interface PoWhatsappParams {
  poNumber: string;
  vendorName?: string | null;
  vendorLanguage?: string | null; // "en" | "ta" | "hi"
  orgName?: string | null;
  totalAmount?: number | string | null;
  publicToken?: string | null;
  publicUrl?: string | null;
  locationName?: string | null;
  dateStr?: string | null;
  lines?: PoWhatsappLineItem[] | null;
  vendorPhone?: string | null;
  poWhatsappPreference?: string | null; // Vendor override: "TEXT_ONLY" | "PDF_LINK_ONLY" | "TEXT_AND_PDF_LINK"
  whatsappPoTemplate?: string | null;
  orgWhatsappDispatchMode?: string | null; // "NO_WHATSAPP" | "API_AUTOMATED" | "WEB_LINK_POPUP"
  orgWhatsappContentFormat?: string | null; // "TEXT_AND_PDF_LINK" | "TEXT_ONLY" | "PDF_LINK_ONLY"
}

export function getLocalizedItemName(
  item: Pick<PoWhatsappLineItem, "itemName" | "nameEn" | "nameTa" | "nameHi">,
  language?: string | null
): string {
  const lang = (language || "en").toLowerCase();
  if (lang === "ta" && item.nameTa && item.nameTa.trim()) {
    return item.nameTa.trim();
  }
  if (lang === "hi" && item.nameHi && item.nameHi.trim()) {
    return item.nameHi.trim();
  }
  return item.nameEn?.trim() || item.itemName?.trim() || "Item";
}

export function formatPoItemsSummary(
  lines: PoWhatsappLineItem[] | null | undefined,
  options?: {
    language?: string | null;
    multiline?: boolean;
    maxInlineItems?: number;
  }
): { text: string; count: number; isTruncated: boolean } {
  const maxInlineItems = options?.maxInlineItems ?? 10;
  const multiline = options?.multiline ?? true;
  const activeLines = (lines || []).filter((l) => Number(l.orderedQuantity || 0) > 0);
  if (activeLines.length === 0) {
    return { text: "", count: 0, isTruncated: false };
  }

  if (activeLines.length > maxInlineItems) {
    return {
      text: `Total Items: ${activeLines.length} (Please open the link below to view all items)`,
      count: activeLines.length,
      isTruncated: true,
    };
  }

  const formattedLines = activeLines.map((l, idx) => {
    const name = getLocalizedItemName(l, options?.language);
    const qty = l.orderedQuantity || 0;
    const unit = l.unitOfMeasure || "";
    return `${idx + 1}. ${name} - ${qty} ${unit}`.trim();
  });

  return {
    text: formattedLines.join(multiline ? "\n" : " | "),
    count: activeLines.length,
    isTruncated: false,
  };
}

export type EffectiveWhatsappDispatchMode = "NO_WHATSAPP" | "API_AUTOMATED" | "WEB_LINK_POPUP";
export type EffectiveWhatsappContentFormat = "TEXT_AND_PDF_LINK" | "TEXT_ONLY" | "PDF_LINK_ONLY";

/**
 * Resolves the effective dispatch mode and content format based on:
 * 1. Org Dispatch Mode: if NO_WHATSAPP, WhatsApp is completely disabled.
 * 2. Vendor Override: if vendor specifies a content preference, it takes precedence over org default format.
 */
export function resolveWhatsappPreferences(params: {
  orgDispatchMode?: string | null;
  orgContentFormat?: string | null;
  vendorPreference?: string | null;
  vendorDeliveryMethod?: string | null;
}): {
  dispatchMode: EffectiveWhatsappDispatchMode;
  contentFormat: EffectiveWhatsappContentFormat;
  isGloballyDisabled: boolean;
} {
  const orgMode = (params.orgDispatchMode || "WEB_LINK_POPUP") as EffectiveWhatsappDispatchMode;
  
  // If Organization set to NO_WHATSAPP, it acts as a global master mute
  if (orgMode === "NO_WHATSAPP") {
    return {
      dispatchMode: "NO_WHATSAPP",
      contentFormat: "TEXT_AND_PDF_LINK",
      isGloballyDisabled: true,
    };
  }

  // If vendor specifically chooses non-whatsapp delivery method (e.g. EMAIL, MANUAL)
  if (params.vendorDeliveryMethod && params.vendorDeliveryMethod !== "WHATSAPP") {
    return {
      dispatchMode: "NO_WHATSAPP",
      contentFormat: "TEXT_AND_PDF_LINK",
      isGloballyDisabled: true,
    };
  }

  // Vendor format override takes precedence over org format default
  const effectiveFormat = (
    params.vendorPreference ||
    params.orgContentFormat ||
    "TEXT_AND_PDF_LINK"
  ) as EffectiveWhatsappContentFormat;

  return {
    dispatchMode: orgMode,
    contentFormat: effectiveFormat,
    isGloballyDisabled: false,
  };
}

export function formatIndianCurrency(val: number | string | null | undefined): string {
  const num = Number(val || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(num);
}

export function buildPoWhatsappMessage(params: PoWhatsappParams): {
  text: string;
  whatsappUrl: string;
  phoneDigits: string;
} {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const publicUrl = params.publicUrl || (params.publicToken ? `${origin}/public/po/${params.publicToken}` : "");
  const poNum = params.poNumber;
  const amountFormatted = formatIndianCurrency(params.totalAmount);

  const itemsSummary = formatPoItemsSummary(params.lines, {
    language: params.vendorLanguage,
    multiline: true,
    maxInlineItems: 10,
  });
  const itemsList = itemsSummary.text;

  let text = "";

  const effectiveFormat = params.poWhatsappPreference || params.orgWhatsappContentFormat || "TEXT_AND_PDF_LINK";

  const now = new Date();
  const istDateDot = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
    .format(now)
    .replace(/\//g, ".");
  const dateFormatted = params.dateStr || istDateDot;
  const greeting = params.vendorName?.trim() ? `Hello ${params.vendorName.trim()},` : "Hello,";
  const raisedBy = params.locationName?.trim()
    ? (params.orgName?.trim() ? `${params.orgName.trim()} - ${params.locationName.trim()}` : params.locationName.trim())
    : (params.orgName?.trim() || "");

  if (params.whatsappPoTemplate) {
    const hasLinkPlaceholder = /{link}/i.test(params.whatsappPoTemplate);
    text = params.whatsappPoTemplate
      .replace(/{vendor}/g, params.vendorName?.trim() || "Vendor")
      .replace(/{poId}/g, poNum)
      .replace(/{amount}/g, amountFormatted)
      .replace(/{items?}/g, itemsList)
      .replace(/{itemCount}/g, String(itemsSummary.count))
      .replace(/{link}/g, publicUrl)
      .replace(/{date}/g, dateFormatted)
      .replace(/{location}|{branch}/g, params.locationName || "");
    if (!hasLinkPlaceholder && publicUrl) {
      text = itemsSummary.isTruncated
        ? `${text}\n\nView all items: ${publicUrl}`
        : `${text}\n\nView order details: ${publicUrl}`;
    }
  } else {
    const headerLines = [
      greeting,
      raisedBy ? `New Purchase Order for ${raisedBy}.` : `New Purchase Order (${poNum}).`,
      `Date:${dateFormatted}`,
    ];

    if (effectiveFormat === "PDF_LINK_ONLY") {
      if (publicUrl) {
        headerLines.push("", `Please confirm the order: ${publicUrl}`);
      } else {
        headerLines.push("", "Please confirm the order by simply sending ok.");
      }
      headerLines.push("", "Thank you.");
      text = headerLines.join("\n");
    } else if (effectiveFormat === "TEXT_ONLY") {
      if (itemsSummary.count > 0) {
        if (itemsSummary.isTruncated) {
          headerLines.push("", itemsList);
          if (publicUrl) {
            headerLines.push(`View all items: ${publicUrl}`);
          }
        } else {
          headerLines.push("", `Order Items (${itemsSummary.count}):`, itemsList);
        }
      }
      headerLines.push("", "Please confirm the order by simply sending ok.", "", "Thank you.");
      text = headerLines.join("\n");
    } else {
      // TEXT_AND_PDF_LINK (default)
      if (itemsSummary.count > 0) {
        if (itemsSummary.isTruncated) {
          headerLines.push("", itemsList);
        } else {
          headerLines.push("", `Order Items (${itemsSummary.count}):`, itemsList);
        }
      }
      headerLines.push("", "Please confirm the order by simply sending ok.");
      if (publicUrl) {
        headerLines.push(`View order details: ${publicUrl}`);
      }
      headerLines.push("", "Thank you.");
      text = headerLines.join("\n");
    }
  }

  const phoneDigits = normalizeWhatsAppPhone(params.vendorPhone || "");
  const whatsappUrl = buildWhatsAppWebUrl(phoneDigits, text);

  return { text, whatsappUrl, phoneDigits };
}

/**
 * Normalizes a phone number string to WhatsApp-compatible digits (defaulting 10-digit Indian numbers to 91).
 */
export function normalizeWhatsAppPhone(rawPhone: string): string {
  let phoneDigits = (rawPhone || "").replace(/\D/g, "");
  if (phoneDigits.length === 10 && /^[6-9]/.test(phoneDigits)) {
    phoneDigits = `91${phoneDigits}`;
  } else if (phoneDigits.length === 11 && phoneDigits.startsWith("0")) {
    phoneDigits = `91${phoneDigits.slice(1)}`;
  }
  return phoneDigits;
}

/**
 * Builds a wa.me deep link for a given phone number and message body.
 */
export function buildWhatsAppWebUrl(rawPhone: string, text: string): string {
  const phoneDigits = normalizeWhatsAppPhone(rawPhone);
  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Safely opens a WhatsApp URL across standard browsers, Capacitor Android WebView,
 * iOS/Android mobile browsers, and desktop systems.
 */
export function openWhatsAppUrl(url: string) {
  if (typeof window === "undefined") return;

  const isMobile = /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

  try {
    // On mobile devices, window.location.href or direct intent reliably triggers the WhatsApp app without getting blocked by popup blocker
    if (isMobile) {
      window.location.href = url;
      return;
    }

    // On desktop browsers, open in a new tab
    const win = window.open(url, "_blank");
    if (!win || win.closed || typeof win.closed === "undefined") {
      // Fallback if desktop popup blocker intercepted
      window.location.href = url;
    }
  } catch (e) {
    try {
      window.location.href = url;
    } catch (err) {
      console.error("Failed to open WhatsApp URL:", err);
    }
  }
}
