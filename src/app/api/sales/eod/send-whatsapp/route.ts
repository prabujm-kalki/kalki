import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { generateEodPdfBuffer } from "@/lib/eod-pdf";
import { sendWhatsAppDocument } from "@/lib/whatsapp";

export async function GET(req: NextRequest) {
  try {
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    const [org] = await db
      .select({ whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const cfg: any = org?.whatsappConfig || {};
    return NextResponse.json({ ownerPhone: cfg.ownerPhone || "" });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to fetch owner phone" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      organizationId,
      organizationName,
      locationName,
      date,
      ownerPhone,
      summary,
      denominations,
    } = body;

    if (!organizationId || !ownerPhone || !date || !summary) {
      return NextResponse.json(
        { error: "organizationId, ownerPhone, date, and summary are required." },
        { status: 400 }
      );
    }

    // Persist ownerPhone in organizations.whatsappConfig so the user doesn't have to re-enter it
    const [org] = await db
      .select({ name: organizations.name, whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const existingCfg: any = org?.whatsappConfig || {};
    if (existingCfg.ownerPhone !== ownerPhone) {
      await db
        .update(organizations)
        .set({
          whatsappConfig: { ...existingCfg, ownerPhone },
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, organizationId));
    }

    const orgDisplayName = organizationName || org?.name || "Kalki BOS";
    const locDisplayName = locationName || "Main Location";

    const pdfBuffer = generateEodPdfBuffer({
      organizationName: orgDisplayName,
      locationName: locDisplayName,
      date,
      openingCash: Number(summary.openingCash || 0),
      actualDeclaredCash: Number(summary.actualDeclaredCash || 0),
      declaredUpi: Number(summary.declaredUpi || 0),
      cashExpenses: Number(summary.cashExpenses || 0),
      upiExpenses: Number(summary.upiExpenses || 0),
      netCalculatedSales: Number(summary.netCalculatedSales || 0),
      totalSystemSales: Number(summary.totalSystemSales || 0),
      cashVariance: Number(summary.cashVariance || 0),
      upiVariance: Number(summary.upiVariance || 0),
      overallVariance: Number(summary.overallVariance || 0),
      denominations: Array.isArray(denominations) ? denominations : [],
    });

    const filename = `EOD-Report-${locDisplayName.replace(/[^a-zA-Z0-9_-]/g, "_")}-${date}.pdf`;
    const caption = `EOD Report for ${locDisplayName} (${date}) — Net Sales: Rs. ${Number(
      summary.netCalculatedSales || 0
    ).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

    const waResult = await sendWhatsAppDocument(
      ownerPhone,
      pdfBuffer,
      filename,
      caption,
      organizationId
    );

    if (waResult.success) {
      return NextResponse.json({
        success: true,
        mode: "API_AUTOMATED",
        messageId: waResult.messageId,
      });
    }

    // Fallback: return PDF base64 so client can download & open wa.me link
    return NextResponse.json({
      success: false,
      mode: "FALLBACK_DOWNLOAD",
      error: waResult.error || "WhatsApp Cloud API not configured",
      pdfBase64: pdfBuffer.toString("base64"),
      filename,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to send EOD report" },
      { status: 500 }
    );
  }
}
