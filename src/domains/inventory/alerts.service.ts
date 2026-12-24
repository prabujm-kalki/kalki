import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  inventoryLedger,
  items,
  purchaseOrderLines,
  purchaseOrders,
  vendorItems,
  vendors,
} from "@/db/schema";
import { getLatestBalancesMap } from "./ledger-core";

export type LowStockInput = {
  vendorItemId: string;
  itemId?: string | null;
  itemName: string;
  vendorId: string;
  vendorName: string;
  unitOfMeasure: string;
  currentBalance: number;
  minimumStock: number;
  normalQuantity: number | null;
  lastRate: number | null;
  openPoQty?: number;
  avgDailyUsage?: number;
  roundToWhole?: boolean;
};

export type LowStockAlert = LowStockInput & {
  deficit: number;
  suggestedOrderQty: number;
  estimatedCost: number | null;
  daysOfStockLeft: number | null;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
};

/**
 * Pure helper to compute low-stock alerts and suggested PO quantities.
 * Accounts for open PO quantities, days of stock left, and whole-unit rounding.
 */
export function computeLowStockAlerts(inputItems: LowStockInput[]): LowStockAlert[] {
  return inputItems
    .filter((item) => item.minimumStock > 0 && item.currentBalance <= item.minimumStock)
    .map((item) => {
      const deficit = Math.max(0, item.minimumStock - item.currentBalance);
      const target =
        item.normalQuantity && item.normalQuantity > item.minimumStock
          ? item.normalQuantity
          : item.minimumStock * 2;
      const openPo = Math.max(0, item.openPoQty ?? 0);
      let suggestedOrderQty = Math.max(0, target - item.currentBalance - openPo);
      if (item.roundToWhole && suggestedOrderQty > 0) {
        suggestedOrderQty = Math.ceil(suggestedOrderQty);
      }
      const estimatedCost =
        item.lastRate !== null ? Number((suggestedOrderQty * item.lastRate).toFixed(2)) : null;
      const avgDaily = item.avgDailyUsage ?? 0;
      const daysOfStockLeft =
        avgDaily > 0 ? Number((Math.max(0, item.currentBalance) / avgDaily).toFixed(1)) : null;

      return {
        ...item,
        deficit: Number(deficit.toFixed(4)),
        suggestedOrderQty: Number(suggestedOrderQty.toFixed(4)),
        estimatedCost,
        daysOfStockLeft,
        severity: item.currentBalance <= 0 ? "OUT_OF_STOCK" : "LOW_STOCK",
      };
    });
}

export async function getLowStockAlerts(
  organizationId: string,
  locationId: string,
): Promise<LowStockAlert[]> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [rows, balancesMap, usageRows, openPoRows] = await Promise.all([
    db
      .select({
        vendorItemId: vendorItems.id,
        itemId: vendorItems.itemId,
        itemName: vendorItems.itemName,
        vendorId: vendorItems.vendorId,
        vendorName: vendors.name,
        unitOfMeasure: vendorItems.unitOfMeasure,
        minimumStock: vendorItems.minimumStock,
        normalQuantity: vendorItems.normalQuantity,
        lastRate: vendorItems.lastRate,
        baseMinStock: items.baseMinStock,
        targetStock: items.targetStock,
        currentPrice: items.currentPrice,
        roundToWhole: items.roundToWhole,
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
          sql`(${items.isTrackable} IS NULL OR ${items.isTrackable} = true)`,
          sql`(${items.isInventoryTracked} IS NULL OR ${items.isInventoryTracked} = true)`,
          sql`(${items.itemType} IS NULL OR ${items.itemType} != 'EXPENSE')`,
        ),
      ),
    getLatestBalancesMap(organizationId, locationId),
    db
      .select({
        vendorItemId: inventoryLedger.vendorItemId,
        totalOut: sql<string>`COALESCE(SUM(CASE WHEN ${inventoryLedger.quantityChange} < 0 THEN ABS(${inventoryLedger.quantityChange}) ELSE 0 END), 0)`,
      })
      .from(inventoryLedger)
      .where(
        and(
          eq(inventoryLedger.organizationId, organizationId),
          eq(inventoryLedger.locationId, locationId),
          inArray(inventoryLedger.eventType, [
            "SALE_DEDUCTION",
            "CONSUMPTION",
            "WASTE",
            "DAMAGE",
            "EXPIRY",
            "STAFF_MEAL",
            "PRODUCTION_OUT",
          ]),
          gte(inventoryLedger.recordedAt, sevenDaysAgo),
        ),
      )
      .groupBy(inventoryLedger.vendorItemId),
    db
      .select({
        itemId: purchaseOrderLines.itemId,
        openQty: sql<string>`COALESCE(SUM(${purchaseOrderLines.orderedQuantity}), 0)`,
      })
      .from(purchaseOrderLines)
      .innerJoin(purchaseOrders, eq(purchaseOrderLines.poId, purchaseOrders.id))
      .where(
        and(
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.locationId, locationId),
          inArray(purchaseOrders.status, ["draft", "pending_approval", "approved", "sent_to_vendor"]),
        ),
      )
      .groupBy(purchaseOrderLines.itemId),
  ]);

  const viToKey = new Map<string, string>();
  for (const r of rows) {
    viToKey.set(r.vendorItemId, r.itemId ?? r.vendorItemId);
  }

  const usageMap = new Map<string, number>();
  for (const u of usageRows) {
    const key = viToKey.get(u.vendorItemId) ?? u.vendorItemId;
    usageMap.set(key, (usageMap.get(key) ?? 0) + Number(u.totalOut) / 7);
  }
  const openPoMap = new Map(openPoRows.map((p) => [p.itemId, Number(p.openQty)]));

  const grouped = new Map<string, LowStockInput & { vendorNames: string[] }>();
  for (const r of rows) {
    const key = r.itemId ?? r.vendorItemId;
    const minStock = Number(r.minimumStock || r.baseMinStock || 0);
    const normalQty = Number(r.normalQuantity || r.targetStock || 0);
    const rate = Number(r.lastRate || r.currentPrice || 0);

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        vendorItemId: r.vendorItemId,
        itemId: r.itemId,
        itemName: r.itemName,
        vendorId: r.vendorId,
        vendorName: r.vendorName,
        vendorNames: r.vendorName ? [r.vendorName] : [],
        unitOfMeasure: r.unitOfMeasure,
        currentBalance: balancesMap.get(r.vendorItemId) ?? 0,
        minimumStock: minStock,
        normalQuantity: normalQty > 0 ? normalQty : null,
        lastRate: rate > 0 ? rate : null,
        openPoQty: r.itemId ? (openPoMap.get(r.itemId) ?? 0) : 0,
        avgDailyUsage: usageMap.get(key) ?? 0,
        roundToWhole: Boolean(r.roundToWhole),
      });
    } else {
      if (r.vendorName && !existing.vendorNames.includes(r.vendorName)) {
        existing.vendorNames.push(r.vendorName);
      }
      if (minStock > existing.minimumStock) existing.minimumStock = minStock;
      if (normalQty > (existing.normalQuantity ?? 0)) existing.normalQuantity = normalQty;
      if ((!existing.lastRate || existing.lastRate <= 0) && rate > 0) existing.lastRate = rate;
    }
  }

  const enriched: LowStockInput[] = Array.from(grouped.values()).map(({ vendorNames, ...entry }) => ({
    ...entry,
    vendorName: vendorNames.join(", "),
  }));

  return computeLowStockAlerts(enriched).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "OUT_OF_STOCK" ? -1 : 1;
    return (b.estimatedCost ?? 0) - (a.estimatedCost ?? 0);
  });
}
