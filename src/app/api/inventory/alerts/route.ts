import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, authorizeEmployeeOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { getLowStockAlerts } from "@/domains/inventory/alerts.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!organizationId || !locationId) {
    return NextResponse.json({ error: "organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeEmployeeOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.view,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const alerts = await getLowStockAlerts(organizationId, locationId);
  return NextResponse.json({ alerts, count: alerts.length });
}
