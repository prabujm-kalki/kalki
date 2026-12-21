import { and, desc, eq, or } from "drizzle-orm";
import { db } from "@/db";
import {
  locations,
  stockTransferLines,
  stockTransfers,
  vendorItems,
  vendors,
} from "@/db/schema";
import {
  appendLedgerEntry,
  computeBusinessDate,
  resolveEmployeeIdForLocation,
} from "./ledger-core";
import { getEffectiveInventorySettings } from "./settings.service";

export async function listStockTransfers(organizationId: string, locationId?: string | null) {
  const locList = await db
    .select({ id: locations.id, name: locations.name })
    .from(locations)
    .where(eq(locations.organizationId, organizationId));
  const locNameMap = new Map(locList.map((l) => [l.id, l.name]));

  const rows = await db
    .select()
    .from(stockTransfers)
    .where(
      locationId
        ? and(
            eq(stockTransfers.organizationId, organizationId),
            or(
              eq(stockTransfers.fromLocationId, locationId),
              eq(stockTransfers.toLocationId, locationId),
            ),
          )
        : eq(stockTransfers.organizationId, organizationId),
    )
    .orderBy(desc(stockTransfers.createdAt))
    .limit(100);

  const enriched = await Promise.all(
    rows.map(async (t) => {
      const lines = await db
        .select()
        .from(stockTransferLines)
        .where(eq(stockTransferLines.transferId, t.id));
      return {
        ...t,
        fromLocationName: locNameMap.get(t.fromLocationId) ?? "Unknown",
        toLocationName: locNameMap.get(t.toLocationId) ?? "Unknown",
        lines,
      };
    }),
  );

  return { transfers: enriched, locations: locList };
}

export async function createStockTransfer(params: {
  organizationId: string;
  fromLocationId: string;
  toLocationId: string;
  userId: string;
  notes?: string | null;
  lines: Array<{
    fromVendorItemId: string;
    requestedQty: number;
    notes?: string | null;
  }>;
}) {
  if (params.fromLocationId === params.toLocationId) {
    throw new Error("Source and destination locations must be different.");
  }

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const transferNumber = `TRF-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(stockTransfers)
      .values({
        organizationId: params.organizationId,
        transferNumber,
        fromLocationId: params.fromLocationId,
        toLocationId: params.toLocationId,
        status: "REQUESTED",
        requestedByUserId: params.userId,
        notes: params.notes ?? null,
      })
      .returning();

    for (const reqLine of params.lines) {
      const [vi] = await tx
        .select()
        .from(vendorItems)
        .where(
          and(
            eq(vendorItems.id, reqLine.fromVendorItemId),
            eq(vendorItems.organizationId, params.organizationId),
            eq(vendorItems.locationId, params.fromLocationId),
          ),
        )
        .limit(1);

      if (!vi) throw new Error(`Source item ${reqLine.fromVendorItemId} not found`);

      await tx.insert(stockTransferLines).values({
        transferId: created.id,
        itemId: vi.itemId,
        fromVendorItemId: vi.id,
        itemName: vi.itemName,
        unitOfMeasure: vi.unitOfMeasure,
        requestedQty: reqLine.requestedQty.toFixed(4),
        unitCost: Number(vi.lastRate || 0).toFixed(2),
        notes: reqLine.notes ?? null,
      });
    }

    return created;
  });
}

export async function dispatchStockTransfer(params: {
  organizationId: string;
  transferId: string;
  userId: string;
  dispatchedQtys?: Record<string, number>;
}) {
  const [transfer] = await db
    .select()
    .from(stockTransfers)
    .where(and(eq(stockTransfers.id, params.transferId), eq(stockTransfers.organizationId, params.organizationId)))
    .limit(1);

  if (!transfer) throw new Error("Transfer not found");
  if (transfer.status !== "REQUESTED") throw new Error("Transfer is not in REQUESTED status");

  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: transfer.organizationId,
    locationId: transfer.fromLocationId,
    userId: params.userId,
  });
  if (!employeeId) throw new Error("No employee profile found at source branch");

  const settings = await getEffectiveInventorySettings(transfer.organizationId, transfer.fromLocationId);
  const businessDate = computeBusinessDate(new Date(), settings.businessDayStartTime);

  return db.transaction(async (tx) => {
    const lines = await tx
      .select()
      .from(stockTransferLines)
      .where(eq(stockTransferLines.transferId, transfer.id));

    for (const line of lines) {
      const qty =
        params.dispatchedQtys?.[line.id] !== undefined
          ? Number(params.dispatchedQtys[line.id])
          : Number(line.requestedQty);
      if (qty <= 0) continue;

      await appendLedgerEntry(tx, {
        organizationId: transfer.organizationId,
        locationId: transfer.fromLocationId,
        vendorItemId: line.fromVendorItemId,
        eventType: "TRANSFER_OUT",
        quantityChange: -qty,
        recordedByEmployeeId: employeeId,
        referenceId: transfer.id,
        businessDate,
        unitCost: Number(line.unitCost || 0) || null,
        sourceType: "TRANSFER",
        notes: `Transfer Out ${transfer.transferNumber}`,
        allowNegativeStock: settings.allowNegativeStock,
      });

      await tx
        .update(stockTransferLines)
        .set({ dispatchedQty: qty.toFixed(4) })
        .where(eq(stockTransferLines.id, line.id));
    }

    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: "DISPATCHED",
        dispatchedByUserId: params.userId,
        dispatchedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(stockTransfers.id, transfer.id))
      .returning();

    return updated;
  });
}

export async function receiveStockTransfer(params: {
  organizationId: string;
  transferId: string;
  userId: string;
  receivedQtys?: Record<string, number>;
}) {
  const [transfer] = await db
    .select()
    .from(stockTransfers)
    .where(and(eq(stockTransfers.id, params.transferId), eq(stockTransfers.organizationId, params.organizationId)))
    .limit(1);

  if (!transfer) throw new Error("Transfer not found");
  if (transfer.status !== "DISPATCHED") throw new Error("Transfer must be DISPATCHED before receiving");

  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: transfer.organizationId,
    locationId: transfer.toLocationId,
    userId: params.userId,
  });
  if (!employeeId) throw new Error("No employee profile found at destination branch");

  const settings = await getEffectiveInventorySettings(transfer.organizationId, transfer.toLocationId);
  const businessDate = computeBusinessDate(new Date(), settings.businessDayStartTime);

  return db.transaction(async (tx) => {
    const lines = await tx
      .select()
      .from(stockTransferLines)
      .where(eq(stockTransferLines.transferId, transfer.id));

    for (const line of lines) {
      const qty =
        params.receivedQtys?.[line.id] !== undefined
          ? Number(params.receivedQtys[line.id])
          : Number(line.dispatchedQty ?? line.requestedQty);
      if (qty <= 0) continue;

      // Resolve or create destination vendorItem (prefer matching itemId at destination branch)
      let destVi: typeof vendorItems.$inferSelect | undefined;
      if (line.itemId) {
        [destVi] = await tx
          .select()
          .from(vendorItems)
          .where(
            and(
              eq(vendorItems.organizationId, transfer.organizationId),
              eq(vendorItems.locationId, transfer.toLocationId),
              eq(vendorItems.itemId, line.itemId),
              eq(vendorItems.isActive, true),
            ),
          )
          .limit(1);
      }

      if (!destVi) {
        let [destVendor] = await tx
          .select()
          .from(vendors)
          .where(
            and(
              eq(vendors.organizationId, transfer.organizationId),
              eq(vendors.locationId, transfer.toLocationId),
              eq(vendors.isActive, true),
            ),
          )
          .limit(1);

        if (!destVendor) {
          [destVendor] = await tx
            .insert(vendors)
            .values({
              organizationId: transfer.organizationId,
              locationId: transfer.toLocationId,
              name: "Internal Branch Transfer",
              shortCode: "INT",
              poDeliveryMethod: "MANUAL",
              isActive: true,
            })
            .returning();
        }

        const [createdVi] = await tx
          .insert(vendorItems)
          .values({
            organizationId: transfer.organizationId,
            locationId: transfer.toLocationId,
            vendorId: destVendor.id,
            itemId: line.itemId,
            itemName: line.itemName,
            unitOfMeasure: line.unitOfMeasure,
            lastRate: line.unitCost,
            isActive: true,
          })
          .returning();
        destVi = createdVi;
      }

      await appendLedgerEntry(tx, {
        organizationId: transfer.organizationId,
        locationId: transfer.toLocationId,
        vendorItemId: destVi.id,
        eventType: "TRANSFER_IN",
        quantityChange: qty,
        recordedByEmployeeId: employeeId,
        referenceId: transfer.id,
        businessDate,
        unitCost: Number(line.unitCost || 0) || null,
        sourceType: "TRANSFER",
        notes: `Transfer In ${transfer.transferNumber}`,
      });

      await tx
        .update(stockTransferLines)
        .set({ toVendorItemId: destVi.id, receivedQty: qty.toFixed(4) })
        .where(eq(stockTransferLines.id, line.id));
    }

    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: "RECEIVED",
        receivedByUserId: params.userId,
        receivedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(stockTransfers.id, transfer.id))
      .returning();

    return updated;
  });
}

export async function cancelStockTransfer(organizationId: string, transferId: string) {
  const [updated] = await db
    .update(stockTransfers)
    .set({ status: "CANCELLED", updatedAt: new Date() })
    .where(
      and(
        eq(stockTransfers.id, transferId),
        eq(stockTransfers.organizationId, organizationId),
        eq(stockTransfers.status, "REQUESTED"),
      ),
    )
    .returning();
  if (!updated) throw new Error("Only REQUESTED transfers can be cancelled");
  return updated;
}
