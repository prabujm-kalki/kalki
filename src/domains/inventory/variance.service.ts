import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { inventoryLedger, vendorItems } from "@/db/schema";

export type LedgerMovementRow = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  eventType: string;
  quantityChange: number;
};

export type VarianceRow = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  theoreticalUsage: number; // From SALE_DEDUCTION - SALE_REVERSAL
  actualUsage: number; // From CONSUMPTION + WASTE + negative ADJUSTMENT
  varianceQty: number; // actualUsage - theoreticalUsage (positive = shrinkage/over-use)
};

/**
 * Pure helper to compute theoretical vs actual usage variance from ledger movements.
 */
export function computeVarianceReport(rows: LedgerMovementRow[]): VarianceRow[] {
  const map = new Map<string, VarianceRow>();

  for (const r of rows) {
    let entry = map.get(r.vendorItemId);
    if (!entry) {
      entry = {
        vendorItemId: r.vendorItemId,
        itemName: r.itemName,
        unitOfMeasure: r.unitOfMeasure,
        theoreticalUsage: 0,
        actualUsage: 0,
        varianceQty: 0,
      };
      map.set(r.vendorItemId, entry);
    }

    if (r.eventType === "SALE_DEDUCTION") {
      entry.theoreticalUsage += Math.abs(r.quantityChange);
    } else if (r.eventType === "SALE_REVERSAL") {
      entry.theoreticalUsage -= Math.abs(r.quantityChange);
    } else if (r.eventType === "CONSUMPTION" || r.eventType === "WASTE") {
      entry.actualUsage += Math.abs(r.quantityChange);
    } else if (r.eventType === "ADJUSTMENT" && r.quantityChange < 0) {
      entry.actualUsage += Math.abs(r.quantityChange);
    }
  }

  return Array.from(map.values()).map((e) => ({
    ...e,
    theoreticalUsage: Number(e.theoreticalUsage.toFixed(4)),
    actualUsage: Number(e.actualUsage.toFixed(4)),
    varianceQty: Number((e.actualUsage - e.theoreticalUsage).toFixed(4)),
  }));
}

export async function getVarianceReport(params: {
  organizationId: string;
  locationId: string;
  fromDate: Date;
  toDate: Date;
}): Promise<VarianceRow[]> {
  const { organizationId, locationId, fromDate, toDate } = params;

  const rows = await db
    .select({
      vendorItemId: inventoryLedger.vendorItemId,
      itemName: vendorItems.itemName,
      unitOfMeasure: vendorItems.unitOfMeasure,
      eventType: inventoryLedger.eventType,
      quantityChange: inventoryLedger.quantityChange,
    })
    .from(inventoryLedger)
    .innerJoin(vendorItems, eq(inventoryLedger.vendorItemId, vendorItems.id))
    .where(
      and(
        eq(inventoryLedger.organizationId, organizationId),
        eq(inventoryLedger.locationId, locationId),
        gte(inventoryLedger.recordedAt, fromDate),
        lte(inventoryLedger.recordedAt, toDate),
      ),
    );

  return computeVarianceReport(
    rows.map((r) => ({
      ...r,
      quantityChange: Number(r.quantityChange),
    })),
  );
}
