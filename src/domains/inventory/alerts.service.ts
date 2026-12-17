import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { inventoryLedger, items, vendorItems, vendors } from "@/db/schema";

export type LowStockInput = {
  vendorItemId: string;
  itemName: string;
  vendorId: string;
  vendorName: string;
  unitOfMeasure: string;
  currentBalance: number;
  minimumStock: number;
  normalQuantity: number | null;
  lastRate: number | null;
};

export type LowStockAlert = LowStockInput & {
  deficit: number;
  suggestedOrderQty: number;
  estimatedCost: number | null;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
};

/**
 * Pure helper to compute low-stock alerts and suggested PO quantities.
 */
export function computeLowStockAlerts(items: LowStockInput[]): LowStockAlert[] {
  return items
    .filter((item) => item.minimumStock > 0 && item.currentBalance <= item.minimumStock)
    .map((item) => {
      const deficit = Math.max(0, item.minimumStock - item.currentBalance);
      const target = item.normalQuantity && item.normalQuantity > item.minimumStock
        ? item.normalQuantity
        : item.minimumStock * 2;
      const suggestedOrderQty = Math.max(deficit, target - item.currentBalance);
      const estimatedCost = item.lastRate !== null ? Number((suggestedOrderQty * item.lastRate).toFixed(2)) : null;

      return {
        ...item,
        deficit: Number(deficit.toFixed(4)),
        suggestedOrderQty: Number(suggestedOrderQty.toFixed(4)),
        estimatedCost,
        severity: item.currentBalance <= 0 ? "OUT_OF_STOCK" : "LOW_STOCK",
      };
    });
}

export async function getLowStockAlerts(organizationId: string, locationId: string): Promise<LowStockAlert[]> {
  const rows = await db
    .select({
      vendorItemId: vendorItems.id,
      itemName: vendorItems.itemName,
      vendorId: vendorItems.vendorId,
      vendorName: vendors.name,
      unitOfMeasure: vendorItems.unitOfMeasure,
      minimumStock: vendorItems.minimumStock,
      normalQuantity: vendorItems.normalQuantity,
      lastRate: vendorItems.lastRate,
    })
    .from(vendorItems)
    .innerJoin(vendors, eq(vendorItems.vendorId, vendors.id))
    .leftJoin(items, eq(vendorItems.itemId, items.id))
    .where(
      and(
        eq(vendorItems.organizationId, organizationId),
        eq(vendorItems.locationId, locationId),
        eq(vendorItems.isActive, true),
        sql`(${items.isActive} IS NULL OR ${items.isActive} = true)`,
        sql`(${items.isInventoryTracked} IS NULL OR ${items.isInventoryTracked} = true)`,
        sql`(${items.itemType} IS NULL OR ${items.itemType} != 'EXPENSE')`,
      ),
    );

  const enriched: LowStockInput[] = await Promise.all(
    rows.map(async (r) => {
      const [latest] = await db
        .select({ balanceAfter: inventoryLedger.balanceAfter })
        .from(inventoryLedger)
        .where(eq(inventoryLedger.vendorItemId, r.vendorItemId))
        .orderBy(desc(inventoryLedger.recordedAt))
        .limit(1);

      return {
        vendorItemId: r.vendorItemId,
        itemName: r.itemName,
        vendorId: r.vendorId,
        vendorName: r.vendorName,
        unitOfMeasure: r.unitOfMeasure,
        currentBalance: latest ? Number(latest.balanceAfter) : 0,
        minimumStock: Number(r.minimumStock ?? 0),
        normalQuantity: r.normalQuantity ? Number(r.normalQuantity) : null,
        lastRate: r.lastRate ? Number(r.lastRate) : null,
      };
    }),
  );

  return computeLowStockAlerts(enriched);
}
