import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  buildReportBuffer,
  runCustomReport,
  type ReportEntityType,
} from "@/domains/platform/reports.service";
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
      groupBy: body.groupBy,
      statusFilter: body.statusFilter,
      includeAllLocations: Boolean(body.includeAllLocations),
      limit: body.limit,
    });

    if (format === "xlsx") {
      const buf = buildReportBuffer(
        "xlsx",
        `Kalki BOS Report — ${body.entityType}`,
        result.columns,
        result.rows,
        result.summary.totals,
      );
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
      const buf = buildReportBuffer(
        "pdf",
        `Kalki BOS Report — ${body.entityType}`,
        result.columns,
        result.rows,
        result.summary.totals,
      );
      return new NextResponse(new Uint8Array(buf), {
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
