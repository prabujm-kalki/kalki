import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { generateEodPdfBuffer } from "@/lib/eod-pdf";
import { generateEodExcelBuffer } from "@/lib/eod-excel";
import { sendWhatsAppDocument } from "@/lib/whatsapp";
import { getEodDispatchStatus, recordEodReportDispatch } from "@/lib/eod-dispatch";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(req: NextRequest) {
  try {
    const organizationId = req.nextUrl.searchParams.get("organizationId");
    const locationId = req.nextUrl.searchParams.get("locationId");
    const date = req.nextUrl.searchParams.get("date");

    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    const [org] = await db
      .select({ whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const cfg: any = org?.whatsappConfig || {};
    const dispatchStatus =
      locationId && date
        ? await getEodDispatchStatus({ organizationId, locationId, date })
        : null;

    return NextResponse.json({
      ownerPhone: cfg.ownerPhone || "",
      dispatchStatus,
    });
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
      locationId,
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

    const reportInput = {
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
    };

    const pdfBuffer = generateEodPdfBuffer(reportInput);
    const excelBuffer = generateEodExcelBuffer(reportInput);

    const safeLoc = locDisplayName.replace(/[^a-zA-Z0-9_-]/g, "_");
    const pdfFilename = `EOD-Report-${safeLoc}-${date}.pdf`;
    const excelFilename = `EOD-Report-${safeLoc}-${date}.xlsx`;
    const netSalesFormatted = Number(summary.netCalculatedSales || 0).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
    });
    const pdfCaption = `EOD PDF Report for ${locDisplayName} (${date}) — Net Sales: Rs. ${netSalesFormatted}`;
    const excelCaption = `EOD Excel Report for ${locDisplayName} (${date}) — Net Sales: Rs. ${netSalesFormatted}`;

    const pdfWaResult = await sendWhatsAppDocument(
      ownerPhone,
      pdfBuffer,
      pdfFilename,
      pdfCaption,
      organizationId,
      "application/pdf"
    );

    let excelWaResult: { success: boolean; messageId?: string; error?: string } = {
      success: false,
      error: pdfWaResult.error,
    };
    if (pdfWaResult.success) {
      excelWaResult = await sendWhatsAppDocument(
        ownerPhone,
        excelBuffer,
        excelFilename,
        excelCaption,
        organizationId,
        XLSX_MIME
      );
    }

    const isAutomatedSuccess = pdfWaResult.success && excelWaResult.success;
    const deliveryMode = isAutomatedSuccess ? "API_AUTOMATED" : "FALLBACK_DOWNLOAD";

    if (locationId) {
      await recordEodReportDispatch({
        organizationId,
        locationId,
        date,
        pdfSent: true,
        excelSent: true,
        ownerPhone,
        deliveryMode,
      });
    }

    if (isAutomatedSuccess) {
      return NextResponse.json({
        success: true,
        mode: "API_AUTOMATED",
        messageId: pdfWaResult.messageId,
        excelMessageId: excelWaResult.messageId,
        dispatchStatus: {
          pdfSent: true,
          excelSent: true,
          ownerPhone,
          deliveryMode,
        },
      });
    }

    // Fallback: return PDF & Excel base64 so client can download both & open wa.me link
    return NextResponse.json({
      success: false,
      mode: "FALLBACK_DOWNLOAD",
      error: pdfWaResult.error || excelWaResult.error || "WhatsApp Cloud API not configured",
      pdfBase64: pdfBuffer.toString("base64"),
      filename: pdfFilename,
      excelBase64: excelBuffer.toString("base64"),
      excelFilename,
      dispatchStatus: {
        pdfSent: true,
        excelSent: true,
        ownerPhone,
        deliveryMode,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to send EOD report" },
      { status: 500 }
    );
  }
}
