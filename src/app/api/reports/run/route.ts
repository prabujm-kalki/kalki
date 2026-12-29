import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { requireAuthenticatedUser } from "@/lib/authorization";
import { runCustomReport, type ReportEntityType } from "@/domains/platform/reports.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json();
    const format = String(body.format || "json").toLowerCase();
    const result = await runCustomReport(actor, {
      organizationId: body.organizationId,
      locationId: body.locationId,
      entityType: body.entityType as ReportEntityType,
      columns: body.columns,
      dateFrom: body.dateFrom,
      dateTo: body.dateTo,
      limit: body.limit,
    });

    if (format === "xlsx") {
      const sheetRows = result.rows.map((r) => {
        const mapped: Record<string, unknown> = {};
        for (const col of result.columns) {
          mapped[col.label] = r[col.key] ?? "";
        }
        return mapped;
      });
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(sheetRows);
      XLSX.utils.book_append_sheet(wb, ws, "Report");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="kalki-report-${body.entityType}.xlsx"`,
        },
      });
    }

    if (format === "pdf") {
      const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(14);
      doc.text(`Kalki BOS Report — ${body.entityType}`, 14, 16);
      autoTable(doc, {
        startY: 22,
        head: [result.columns.map((c) => c.label)],
        body: result.rows.map((r) =>
          result.columns.map((c) => String(r[c.key] ?? "")),
        ),
      });
      const pdfBytes = doc.output("arraybuffer");
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="kalki-report-${body.entityType}.pdf"`,
        },
      });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status =
        error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("Custom report error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
