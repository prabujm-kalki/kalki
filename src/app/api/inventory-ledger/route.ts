import { NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { inventoryLedger, employees, people, vendorItems } from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { getInventoryDashboard, recordInventoryMovement, InventoryServiceError } from "@/domains/inventory/service";
import { isValidUuid, resolveSiblingVendorItemIds } from "@/domains/inventory/ledger-core";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const organizationId = searchParams.get("organizationId");
    const locationId = searchParams.get("locationId");
    const vendorItemId = searchParams.get("vendorItemId");

    if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
      return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
    }

    // Drill-down movement history for a single vendorItemId
    if (vendorItemId) {
      if (!isValidUuid(vendorItemId)) {
        return NextResponse.json({ error: "Invalid vendorItemId" }, { status: 400 });
      }
      const allowed = await authorizeInventoryOperation({
        userId: actor.id,
        organizationId,
        locationId,
        permission: inventoryPermissions.read,
      });
      if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

      const { vendorItemIds } = await resolveSiblingVendorItemIds(
        db,
        organizationId,
        locationId,
        vendorItemId,
      );

      const history = await db
        .select({
          id: inventoryLedger.id,
          eventType: inventoryLedger.eventType,
          quantityChange: inventoryLedger.quantityChange,
          balanceAfter: inventoryLedger.balanceAfter,
          businessDate: inventoryLedger.businessDate,
          unitCost: inventoryLedger.unitCost,
          sourceType: inventoryLedger.sourceType,
          reasonCode: inventoryLedger.reasonCode,
          referenceId: inventoryLedger.referenceId,
          notes: inventoryLedger.notes,
          recordedAt: inventoryLedger.recordedAt,
          recordedByName: people.displayName,
          unitOfMeasure: vendorItems.unitOfMeasure,
        })
        .from(inventoryLedger)
        .innerJoin(vendorItems, eq(inventoryLedger.vendorItemId, vendorItems.id))
        .leftJoin(employees, eq(inventoryLedger.recordedBy, employees.id))
        .leftJoin(people, eq(employees.personId, people.id))
        .where(
          and(
            eq(inventoryLedger.organizationId, organizationId),
            eq(inventoryLedger.locationId, locationId),
            inArray(inventoryLedger.vendorItemId, vendorItemIds),
          ),
        )
        .orderBy(desc(inventoryLedger.recordedAt), desc(inventoryLedger.id))
        .limit(100);

      return NextResponse.json({ history });
    }

    const items = await getInventoryDashboard(actor, { organizationId, locationId });
    return NextResponse.json({ items });
  } catch (error) {
    if (error instanceof InventoryServiceError) {
      const status = error.code === "ACCESS_DENIED" ? 403 : error.code === "AUTHENTICATION_REQUIRED" ? 401 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("GET /api/inventory-ledger error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

    const body = await request.json();
    const entry = await recordInventoryMovement(actor, body);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    if (error instanceof InventoryServiceError) {
      const status = error.code === "ACCESS_DENIED" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("POST /api/inventory-ledger error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
