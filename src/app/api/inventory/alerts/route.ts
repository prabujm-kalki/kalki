import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { getLowStockAlerts } from "@/domains/inventory/alerts.service";
import { isValidUuid } from "@/domains/inventory/ledger-core";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.read,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const alerts = await getLowStockAlerts(organizationId, locationId);
  return NextResponse.json({ alerts, count: alerts.length });
}

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const { organizationId, locationId, vendorId } = body || {};
  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.create,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const alerts = await getLowStockAlerts(organizationId, locationId);
  const targets = alerts.filter(
    (a) => a.suggestedOrderQty > 0 && a.itemId && (!vendorId || a.vendorId === vendorId),
  );
  if (targets.length === 0) {
    return NextResponse.json({ error: "No actionable low-stock items to generate PO for." }, { status: 400 });
  }

  const { createPurchaseOrder } = await import("@/domains/inventory/service");
  const grouped = new Map<string, typeof targets>();
  for (const t of targets) {
    const list = grouped.get(t.vendorId) ?? [];
    list.push(t);
    grouped.set(t.vendorId, list);
  }

  const createdPos = [];
  for (const [vId, itemsForVendor] of grouped.entries()) {
    const po = await createPurchaseOrder(actor, {
      organizationId,
      locationId,
      vendorId: vId,
      paymentMethod: "credit",
      lines: itemsForVendor.map((it) => ({
        itemId: it.itemId!,
        orderedQuantity: Math.max(0.01, it.suggestedOrderQty),
        unitRate: it.lastRate ?? 0,
      })),
    });
    createdPos.push(po);
  }

  return NextResponse.json({ success: true, createdCount: createdPos.length, purchaseOrders: createdPos }, { status: 201 });
}
