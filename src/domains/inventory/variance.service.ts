import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { inventoryLedger, items, vendorItems } from "@/db/schema";

export type LedgerMovementRow = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  eventType: string;
  quantityChange: number;
  unitCost?: number | null;
};

export type VarianceRow = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  theoreticalUsage: number; // From SALE_DEDUCTION - SALE_REVERSAL
  actualUsage: number; // From CONSUMPTION + WASTE/DAMAGE/EXPIRY/SHRINKAGE/STAFF_MEAL + negative ADJUSTMENT
  varianceQty: number; // actualUsage - theoreticalUsage (positive = shrinkage/over-use)
  unitCost?: number;
  theoreticalCost?: number;
  actualCost?: number;
  varianceCost?: number;
  receiptQty?: number;
  wasteQty?: number;
};

const ACTUAL_LOSS_EVENTS = new Set([
  "CONSUMPTION",
  "WASTE",
  "SHRINKAGE",
  "DAMAGE",
  "EXPIRY",
  "STAFF_MEAL",
]);

/**
 * Pure helper to compute theoretical vs actual usage variance (Qty + optional Rs value).
 */
export function computeVarianceReport(rows: LedgerMovementRow[]): VarianceRow[] {
  const map = new Map<
    string,
    VarianceRow & { _costSum: number; _costCount: number; _receipt: number; _waste: number }
  >();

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
        _costSum: 0,
        _costCount: 0,
        _receipt: 0,
        _waste: 0,
      };
      map.set(r.vendorItemId, entry);
    }

    if (typeof r.unitCost === "number" && r.unitCost > 0) {
      entry._costSum += r.unitCost;
      entry._costCount++;
    }

    if (r.eventType === "SALE_DEDUCTION") {
      entry.theoreticalUsage += Math.abs(r.quantityChange);
    } else if (r.eventType === "SALE_REVERSAL") {
      entry.theoreticalUsage -= Math.abs(r.quantityChange);
    } else if (r.eventType === "RECEIPT") {
      entry._receipt += Math.max(0, r.quantityChange);
    } else if (ACTUAL_LOSS_EVENTS.has(r.eventType)) {
      entry.actualUsage += Math.abs(r.quantityChange);
      if (r.eventType !== "CONSUMPTION") {
        entry._waste += Math.abs(r.quantityChange);
      }
    } else if (r.eventType === "ADJUSTMENT" && r.quantityChange < 0) {
      entry.actualUsage += Math.abs(r.quantityChange);
    }
  }

  return Array.from(map.values()).map(({ _costSum, _costCount, _receipt, _waste, ...e }) => {
    const theo = Number(e.theoreticalUsage.toFixed(4));
    const actual = Number(e.actualUsage.toFixed(4));
    const varQty = Number((actual - theo).toFixed(4));
    const hasCost = _costCount > 0;

    if (!hasCost) {
      return {
        ...e,
        theoreticalUsage: theo,
        actualUsage: actual,
        varianceQty: varQty,
      };
    }

    const avgCost = Number((_costSum / _costCount).toFixed(2));
    return {
      ...e,
      theoreticalUsage: theo,
      actualUsage: actual,
      varianceQty: varQty,
      unitCost: avgCost,
      theoreticalCost: Number((theo * avgCost).toFixed(2)),
      actualCost: Number((actual * avgCost).toFixed(2)),
      varianceCost: Number((varQty * avgCost).toFixed(2)),
      receiptQty: Number(_receipt.toFixed(4)),
      wasteQty: Number(_waste.toFixed(4)),
    };
  });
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
      ledgerUnitCost: inventoryLedger.unitCost,
      lastRate: vendorItems.lastRate,
      currentPrice: items.currentPrice,
    })
    .from(inventoryLedger)
    .innerJoin(vendorItems, eq(inventoryLedger.vendorItemId, vendorItems.id))
    .leftJoin(items, eq(vendorItems.itemId, items.id))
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
      vendorItemId: r.vendorItemId,
      itemName: r.itemName,
      unitOfMeasure: r.unitOfMeasure,
      eventType: r.eventType,
      quantityChange: Number(r.quantityChange),
      unitCost: Number(r.ledgerUnitCost || r.lastRate || r.currentPrice || 0) || null,
    })),
  );
}
