import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { getVarianceReport } from "@/domains/inventory/variance.service";
import { isValidUuid } from "@/domains/inventory/ledger-core";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");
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

  const toDate = to ? new Date(to) : new Date();
  const fromDate = from ? new Date(from) : new Date(toDate.getTime() - 7 * 24 * 60 * 60 * 1000);

  const report = await getVarianceReport({ organizationId, locationId, fromDate, toDate });
  return NextResponse.json({ report });
}
