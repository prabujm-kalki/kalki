import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import { getVarianceReport } from "@/domains/inventory/variance.service";
import { listEodSessions } from "@/domains/inventory/eod-reconciliation.service";
import {
  getEodDifferenceReport,
  getEodTrendReport,
  getMenuCostingReport,
  getStockMovementStatement,
} from "@/domains/inventory/reports.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");
  const type = searchParams.get("type") || "summary";
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.reportsRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const toDate = to ? new Date(`${to}T23:59:59+05:30`) : new Date();
  const fromDate = from
    ? new Date(`${from}T00:00:00+05:30`)
    : new Date(toDate.getTime() - 7 * 24 * 60 * 60 * 1000);
  const toBusinessDate = to || toDate.toISOString().slice(0, 10);
  const fromBusinessDate = from || fromDate.toISOString().slice(0, 10);

  if (type === "variance") {
    const report = await getVarianceReport({ organizationId, locationId, fromDate, toDate });
    return NextResponse.json({ report });
  }
  if (type === "menu_costing") {
    const rows = await getMenuCostingReport(organizationId, locationId);
    return NextResponse.json({ rows });
  }
  if (type === "statement") {
    const rows = await getStockMovementStatement({ organizationId, locationId, fromDate, toDate });
    return NextResponse.json({ rows });
  }
  if (type === "eod_history") {
    const sessions = await listEodSessions(organizationId, locationId, 60);
    return NextResponse.json({ sessions });
  }
  if (type === "eod_difference") {
    const rows = await getEodDifferenceReport({ organizationId, locationId, fromBusinessDate, toBusinessDate });
    return NextResponse.json({ rows });
  }

  const [trend, variance, menuCosting, statement, eodSessions, eodDifferences] = await Promise.all([
    getEodTrendReport(organizationId, locationId, 14),
    getVarianceReport({ organizationId, locationId, fromDate, toDate }),
    getMenuCostingReport(organizationId, locationId),
    getStockMovementStatement({ organizationId, locationId, fromDate, toDate }),
    listEodSessions(organizationId, locationId, 30),
    getEodDifferenceReport({ organizationId, locationId, fromBusinessDate, toBusinessDate }),
  ]);

  return NextResponse.json({ trend, variance, menuCosting, statement, eodSessions, eodDifferences });
}
