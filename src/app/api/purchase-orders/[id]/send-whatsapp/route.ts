import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { purchaseOrders, purchaseOrderLines, items, vendors, organizations } from "@/db/schema";
import { auth } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { sendWhatsAppTextMessage } from "@/lib/whatsapp";
import { buildPoWhatsappMessage, resolveWhatsappPreferences } from "@/lib/whatsapp-po";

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

    let body: { customMessage?: string; customPhone?: string } = {};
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
      })
      .from(vendors)
      .where(eq(vendors.id, po.vendorId));

    const [org] = await db
      .select({
        whatsappPoTemplate: organizations.whatsappPoTemplate,
        whatsappDispatchMode: organizations.whatsappDispatchMode,
        whatsappContentFormat: organizations.whatsappContentFormat,
      })
      .from(organizations)
      .where(eq(organizations.id, po.organizationId));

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

    const rawLines = await db
      .select({
        itemName: items.nameEn,
        orderedQuantity: purchaseOrderLines.orderedQuantity,
        purchaseUnit: items.purchaseUnit,
        unit: items.unit,
      })
      .from(purchaseOrderLines)
      .leftJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .where(eq(purchaseOrderLines.poId, po.id));

    const lines = rawLines.map((l) => ({
      itemName: l.itemName || "Item",
      orderedQuantity: l.orderedQuantity,
      unitOfMeasure: l.purchaseUnit || l.unit || "",
    }));

    const appOrigin = (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.BETTER_AUTH_URL ||
      req.nextUrl.origin ||
      ""
    ).replace(/\/$/, "");
    const publicUrl = po.publicToken && appOrigin ? `${appOrigin}/public/po/${po.publicToken}` : undefined;

    const { text: defaultText } = buildPoWhatsappMessage({
      poNumber,
      totalAmount: po.totalAmount,
      publicToken: po.publicToken,
      publicUrl,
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

    const sendRes = await sendWhatsAppTextMessage(phoneDigits, finalText, po.organizationId);

    if (sendRes.success) {
      await db
        .update(purchaseOrders)
        .set({ status: "pending_receipt", updatedAt: new Date() })
        .where(eq(purchaseOrders.id, id));

      try {
        revalidatePath("/");
      } catch {
        // Ignore revalidation errors
      }

      return NextResponse.json({
        success: true,
        messageId: sendRes.messageId,
        message: `PO #${poNumber} dispatched automatically to ${vendor?.name || "vendor"} via WhatsApp API.`,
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

