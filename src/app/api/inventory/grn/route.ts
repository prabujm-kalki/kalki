import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  employees,
  inventoryLedger,
  people,
  purchaseOrders,
  vendorItems,
  vendors,
} from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import {
  appendLedgerEntry,
  computeBusinessDate,
  isValidUuid,
  resolveEmployeeIdForLocation,
} from "@/domains/inventory/ledger-core";
import { getEffectiveInventorySettings } from "@/domains/inventory/settings.service";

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

  const [receipts, pendingPos] = await Promise.all([
    db
      .select({
        id: inventoryLedger.id,
        eventType: inventoryLedger.eventType,
        sourceType: inventoryLedger.sourceType,
        quantityChange: inventoryLedger.quantityChange,
        balanceAfter: inventoryLedger.balanceAfter,
        unitCost: inventoryLedger.unitCost,
        businessDate: inventoryLedger.businessDate,
        notes: inventoryLedger.notes,
        recordedAt: inventoryLedger.recordedAt,
        vendorItemId: inventoryLedger.vendorItemId,
        itemName: vendorItems.itemName,
        unitOfMeasure: vendorItems.unitOfMeasure,
        vendorName: vendors.name,
        recordedByName: people.displayName,
      })
      .from(inventoryLedger)
      .innerJoin(vendorItems, eq(inventoryLedger.vendorItemId, vendorItems.id))
      .innerJoin(vendors, eq(vendorItems.vendorId, vendors.id))
      .leftJoin(employees, eq(inventoryLedger.recordedBy, employees.id))
      .leftJoin(people, eq(employees.personId, people.id))
      .where(
        and(
          eq(inventoryLedger.organizationId, organizationId),
          eq(inventoryLedger.locationId, locationId),
          inArray(inventoryLedger.eventType, ["RECEIPT", "OPENING", "OPENING_STOCK"]),
        ),
      )
      .orderBy(desc(inventoryLedger.recordedAt))
      .limit(200),
    db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        status: purchaseOrders.status,
        totalAmount: purchaseOrders.totalAmount,
        vendorName: vendors.name,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .innerJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .where(
        and(
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.locationId, locationId),
          inArray(purchaseOrders.status, ["approved", "sent_to_vendor", "pending_receipt"]),
        ),
      )
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(50),
  ]);

  return NextResponse.json({ receipts, pendingPos });
}

const openingStockSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  entries: z
    .array(
      z.object({
        vendorItemId: z.string().uuid(),
        quantity: z.number().min(0),
        unitCost: z.number().nonnegative().optional().nullable(),
        notes: z.string().optional(),
      }),
    )
    .min(1),
});

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = openingStockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid opening stock payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const p = parsed.data;
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: p.locationId,
    permission: inventoryPermissions.create,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const recordedByEmployeeId = await resolveEmployeeIdForLocation({
    organizationId: p.organizationId,
    locationId: p.locationId,
    userId: actor.id,
  });
  if (!recordedByEmployeeId) {
    return NextResponse.json({ error: "No employee found at this location" }, { status: 400 });
  }

  const settings = await getEffectiveInventorySettings(p.organizationId, p.locationId);
  const businessDate = p.businessDate || computeBusinessDate(new Date(), settings.businessDayStartTime);

  const posted = await db.transaction(async (tx) => {
    let count = 0;
    for (const entry of p.entries) {
      if (entry.unitCost !== undefined && entry.unitCost !== null && entry.unitCost > 0) {
        await tx
          .update(vendorItems)
          .set({ lastRate: entry.unitCost.toFixed(2), updatedAt: new Date() })
          .where(eq(vendorItems.id, entry.vendorItemId));
      }

      // Opening stock sets balance cleanly via delta from current balance
      const [latest] = await tx
        .select({ balanceAfter: inventoryLedger.balanceAfter })
        .from(inventoryLedger)
        .where(
          and(
            eq(inventoryLedger.organizationId, p.organizationId),
            eq(inventoryLedger.locationId, p.locationId),
            eq(inventoryLedger.vendorItemId, entry.vendorItemId),
          ),
        )
        .orderBy(desc(inventoryLedger.recordedAt), desc(inventoryLedger.id))
        .limit(1);

      const currentBal = latest ? Number(latest.balanceAfter) : 0;
      const delta = Number((entry.quantity - currentBal).toFixed(4));
      if (delta === 0 && currentBal > 0) continue;

      await appendLedgerEntry(tx, {
        organizationId: p.organizationId,
        locationId: p.locationId,
        vendorItemId: entry.vendorItemId,
        eventType: "OPENING_STOCK",
        quantityChange: delta,
        recordedByEmployeeId,
        businessDate,
        unitCost: entry.unitCost ?? null,
        sourceType: "OPENING",
        notes: entry.notes || `Opening Stock set to ${entry.quantity} (prev ${currentBal})`,
      });
      count++;
    }
    return count;
  });

  return NextResponse.json({ success: true, postedCount: posted, businessDate }, { status: 201 });
}
