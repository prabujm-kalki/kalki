import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  purchaseOrders,
  purchaseOrderLines,
  items,
  vendors,
  organizations,
  locations,
  whatsappTemplates,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import {
  isWhatsApp24hWindowOpen,
  sendWhatsAppInteractiveButtons,
  sendWhatsAppTemplate,
  sendWhatsAppTextMessage,
} from "@/lib/whatsapp";
import {
  buildPoWhatsappMessage,
  formatPoItemsSummary,
  getLocalizedItemName,
  resolveWhatsappPreferences,
} from "@/lib/whatsapp-po";

async function resolvePoMetaTemplate(
  organizationId: string,
  whatsappConfig: Record<string, any> | null | undefined
): Promise<{ name: string; language: string; variableCount: number; bodyText?: string } | null> {
  const configuredName = typeof whatsappConfig?.poTemplateName === "string"
    ? whatsappConfig.poTemplateName.trim()
    : "";

  if (configuredName) {
    const [configuredRow] = await db
      .select({
        name: whatsappTemplates.name,
        language: whatsappTemplates.language,
        variableCount: whatsappTemplates.variableCount,
        bodyText: whatsappTemplates.bodyText,
      })
      .from(whatsappTemplates)
      .where(
        and(
          eq(whatsappTemplates.organizationId, organizationId),
          eq(whatsappTemplates.name, configuredName),
          eq(whatsappTemplates.status, "APPROVED")
        )
      )
      .limit(1);

    if (configuredRow) {
      return {
        name: configuredRow.name,
        language: configuredRow.language || whatsappConfig?.poTemplateLanguage || "en",
        variableCount: configuredRow.variableCount ?? 5,
        bodyText: configuredRow.bodyText,
      };
    }
    return {
      name: configuredName,
      language:
        (typeof whatsappConfig?.poTemplateLanguage === "string" &&
          whatsappConfig.poTemplateLanguage.trim()) ||
        "en",
      variableCount: 5,
    };
  }

  const candidates = await db
    .select({
      name: whatsappTemplates.name,
      language: whatsappTemplates.language,
      variableCount: whatsappTemplates.variableCount,
      category: whatsappTemplates.category,
      bodyText: whatsappTemplates.bodyText,
    })
    .from(whatsappTemplates)
    .where(
      and(
        eq(whatsappTemplates.organizationId, organizationId),
        eq(whatsappTemplates.status, "APPROVED"),
        or(
          eq(whatsappTemplates.name, "kalki_po_notification_v2"),
          eq(whatsappTemplates.name, "kalki_purchase_order_details"),
          and(
            eq(whatsappTemplates.category, "UTILITY"),
            ilike(whatsappTemplates.name, "%purchase_order%")
          )
        )
      )
    )
    .orderBy(desc(whatsappTemplates.variableCount), desc(whatsappTemplates.createdAt))
    .limit(5);

  const preferred =
    candidates.find((c) => c.name === "kalki_po_notification_v2") ||
    candidates.find((c) => c.name === "kalki_purchase_order_details") ||
    candidates[0];

  if (!preferred) return null;

  return {
    name: preferred.name,
    language: preferred.language || "en",
    variableCount: preferred.variableCount ?? 0,
    bodyText: preferred.bodyText,
  };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    let body: { customMessage?: string; customPhone?: string; isDefaultMessage?: boolean } = {};
    try {
      body = await req.json();
    } catch {
      // Optional JSON body; ignore if empty
    }

    const [po] = await db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        totalAmount: purchaseOrders.totalAmount,
        status: purchaseOrders.status,
        publicToken: purchaseOrders.publicToken,
        organizationId: purchaseOrders.organizationId,
        locationId: purchaseOrders.locationId,
        vendorId: purchaseOrders.vendorId,
      })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, id));

    if (!po) {
      return NextResponse.json({ error: "Purchase Order not found" }, { status: 404 });
    }

    const [vendor] = await db
      .select({
        name: vendors.name,
        contactDetails: vendors.contactDetails,
        poDeliveryMethod: vendors.poDeliveryMethod,
        poWhatsappPreference: vendors.poWhatsappPreference,
        preferredLanguage: vendors.preferredLanguage,
      })
      .from(vendors)
      .where(eq(vendors.id, po.vendorId));

    const [org] = await db
      .select({
        name: organizations.name,
        whatsappPoTemplate: organizations.whatsappPoTemplate,
        whatsappDispatchMode: organizations.whatsappDispatchMode,
        whatsappContentFormat: organizations.whatsappContentFormat,
        whatsappConfig: organizations.whatsappConfig,
      })
      .from(organizations)
      .where(eq(organizations.id, po.organizationId));

    const [location] = po.locationId
      ? await db
          .select({ name: locations.name })
          .from(locations)
          .where(eq(locations.id, po.locationId))
          .limit(1)
      : [];

    const resolved = resolveWhatsappPreferences({
      orgDispatchMode: org?.whatsappDispatchMode,
      orgContentFormat: org?.whatsappContentFormat,
      vendorPreference: vendor?.poWhatsappPreference,
      vendorDeliveryMethod: vendor?.poDeliveryMethod,
    });

    if (resolved.isGloballyDisabled || resolved.dispatchMode === "NO_WHATSAPP") {
      return NextResponse.json({
        skipped: true,
        reason: "WhatsApp dispatch is suppressed by organization or vendor configuration.",
      });
    }

    const vendorPhoneRaw =
      (vendor?.contactDetails as any)?.phone ||
      (vendor?.contactDetails as any)?.whatsapp ||
      (vendor?.contactDetails as any)?.mobile ||
      "";
    const customPhoneDigits = (body.customPhone || "").replace(/\D/g, "");
    const phoneDigits = customPhoneDigits || vendorPhoneRaw.replace(/\D/g, "");

    if (!phoneDigits) {
      return NextResponse.json({
        skipped: true,
        reason: "Vendor phone number is missing.",
      });
    }

    const poNumber = po.poNumber || `PO-${po.id.slice(0, 8).toUpperCase()}`;

    const vendorLanguage = vendor?.preferredLanguage || "en";

    const rawLines = await db
      .select({
        nameEn: items.nameEn,
        nameTa: items.nameTa,
        nameHi: items.nameHi,
        orderedQuantity: purchaseOrderLines.orderedQuantity,
        purchaseUnit: items.purchaseUnit,
        unit: items.unit,
      })
      .from(purchaseOrderLines)
      .leftJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .where(eq(purchaseOrderLines.poId, po.id));

    const lines = rawLines.map((l) => ({
      itemName: getLocalizedItemName(l, vendorLanguage),
      nameEn: l.nameEn,
      nameTa: l.nameTa,
      nameHi: l.nameHi,
      orderedQuantity: l.orderedQuantity,
      unitOfMeasure: l.purchaseUnit || l.unit || "",
    }));

    const forwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const forwardedProto =
      req.headers.get("x-forwarded-proto") ||
      req.nextUrl.protocol.replace(":", "") ||
      "https";
    const requestOrigin = forwardedHost ? `${forwardedProto}://${forwardedHost}` : req.nextUrl.origin;
    const appOrigin = (
      process.env.APP_URL ||
      process.env.BETTER_AUTH_URL ||
      requestOrigin ||
      ""
    ).replace(/\/$/, "");
    const publicUrl = po.publicToken && appOrigin ? `${appOrigin}/public/po/${po.publicToken}` : undefined;

    const { text: defaultText } = buildPoWhatsappMessage({
      poNumber,
      vendorName: vendor?.name || null,
      vendorLanguage,
      orgName: org?.name || null,
      totalAmount: po.totalAmount,
      publicToken: po.publicToken,
      publicUrl,
      locationName: location?.name || null,
      lines,
      vendorPhone: phoneDigits,
      poWhatsappPreference: vendor?.poWhatsappPreference,
      orgWhatsappContentFormat: org?.whatsappContentFormat,
      whatsappPoTemplate: org?.whatsappPoTemplate,
    });

    const finalText =
      typeof body.customMessage === "string" && body.customMessage.trim().length > 0
        ? body.customMessage.trim()
        : defaultText;

    const [is24hWindowOpen, poTemplate] = await Promise.all([
      isWhatsApp24hWindowOpen(po.organizationId, phoneDigits),
      resolvePoMetaTemplate(po.organizationId, org?.whatsappConfig as Record<string, any> | null),
    ]);

    let sendRes: { success: boolean; messageId?: string; error?: string };
    let dispatchedMode: "interactive" | "template" | "text" = "text";

    // When the 24h customer service window is open, send interactive confirmation buttons
    // so the vendor can confirm or flag changes in one tap directly on WhatsApp.
    if (is24hWindowOpen) {
      const ackButtons = [
        { id: `po_confirm:${po.id}`, title: "Confirm Order" },
        { id: `po_issue:${po.id}`, title: "Need Changes" },
      ];

      if (finalText.length <= 1024) {
        sendRes = await sendWhatsAppInteractiveButtons({
          mobileNumber: phoneDigits,
          bodyText: finalText,
          buttons: ackButtons,
          footerText: "Tap Confirm Order to acknowledge",
          organizationId: po.organizationId,
        });
        dispatchedMode = "interactive";
      } else {
        sendRes = await sendWhatsAppTextMessage(phoneDigits, finalText, po.organizationId);
        dispatchedMode = "text";
        if (sendRes.success) {
          const confirmPromptRes = await sendWhatsAppInteractiveButtons({
            mobileNumber: phoneDigits,
            bodyText: `Please acknowledge Purchase Order #${poNumber}:`,
            buttons: ackButtons,
            organizationId: po.organizationId,
          });
          if (confirmPromptRes.success && confirmPromptRes.messageId) {
            sendRes = confirmPromptRes;
            dispatchedMode = "interactive";
          }
        }
      }
    } else if (poTemplate) {
      const itemsSummaryResult = formatPoItemsSummary(lines, {
        language: vendorLanguage,
        multiline: false,
        maxInlineItems: 10,
      });
      const itemsSummary = itemsSummaryResult.text || "See PO details";

      const raisedByLabel = location?.name
        ? `${org?.name || "Store"} - ${location.name}`
        : org?.name || "Kalki";

      const istDateSlash = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date());
      const istDateDot = istDateSlash.replace(/\//g, ".");

      const isOrderDetails3Var =
        poTemplate.variableCount === 3 &&
        (!poTemplate.bodyText || /order\s+details/i.test(poTemplate.bodyText)) &&
        !(/purchase\s+order/i.test(poTemplate.bodyText || ""));

      const isPoNotificationV2 = poTemplate.name === "kalki_po_notification_v2" || poTemplate.variableCount === 6;

      const orderDetails3VarBody = publicUrl
        ? `${itemsSummary} | ${itemsSummaryResult.isTruncated ? "View all items" : "View order details"}: ${publicUrl}`
        : itemsSummary;

      const allTemplateParams = isOrderDetails3Var
        ? [raisedByLabel, istDateDot, orderDetails3VarBody]
        : isPoNotificationV2
          ? [
              vendor?.name || "Vendor",
              poNumber,
              istDateSlash,
              raisedByLabel,
              publicUrl || appOrigin || "our portal",
              itemsSummary,
            ]
          : [
              vendor?.name || "Vendor",
              poNumber,
              raisedByLabel,
              itemsSummary,
              publicUrl || appOrigin || "our portal",
            ];

      const templateParams =
        poTemplate.variableCount > 0
          ? allTemplateParams.slice(0, poTemplate.variableCount)
          : [];

      sendRes = await sendWhatsAppTemplate(
        phoneDigits,
        poTemplate.name,
        templateParams,
        po.organizationId,
        poTemplate.language
      );
      dispatchedMode = "template";
    } else {
      return NextResponse.json(
        {
          success: false,
          error:
            "24-hour WhatsApp service window is closed for this vendor and no approved Meta PO template was found in Marketing > Template Studio.",
        },
        { status: 400 }
      );
    }

    if (sendRes.success) {
      const now = new Date();
      await db
        .update(purchaseOrders)
        .set({
          status: "pending_receipt",
          whatsappMessageId: sendRes.messageId || null,
          whatsappDeliveryStatus: "SENT",
          whatsappSentAt: now,
          whatsappReadAt: null,
          vendorAckStatus: "PENDING",
          vendorAckAt: null,
          vendorAckNote: null,
          vendorAckSource: null,
          updatedAt: now,
        })
        .where(eq(purchaseOrders.id, id));

      try {
        revalidatePath("/");
      } catch {
        // Ignore revalidation errors
      }

      return NextResponse.json({
        success: true,
        messageId: sendRes.messageId,
        dispatchedMode,
        templateName: dispatchedMode === "template" ? poTemplate?.name : undefined,
        message: `PO #${poNumber} dispatched automatically to ${vendor?.name || "vendor"} via WhatsApp API${
          dispatchedMode === "template" && poTemplate ? ` (Template: ${poTemplate.name})` : ""
        }.`,
      });
    } else {
      return NextResponse.json(
        {
          success: false,
          error: sendRes.error || "Failed to deliver WhatsApp message via API.",
        },
        { status: 400 }
      );
    }
  } catch (error: any) {
    console.error("Error in WhatsApp API PO dispatch:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}

