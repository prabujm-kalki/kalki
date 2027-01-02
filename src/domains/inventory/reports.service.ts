import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  inventoryLedger,
  itemRecipeLines,
  itemRecipes,
  items,
  posItemMappings,
  stockCountLines,
  stockCountSessions,
  vendorItems,
} from "@/db/schema";
import { convertQuantity } from "./uom";

export async function getMenuCostingReport(organizationId: string, locationId: string) {
  const [recipes, viRows, mapRows] = await Promise.all([
    db
      .select({
        id: itemRecipes.id,
        sellableItemId: itemRecipes.sellableItemId,
        sellableItemName: items.nameEn,
        sellingPrice: items.currentPrice,
        recipeName: itemRecipes.name,
        yieldQuantity: itemRecipes.yieldQuantity,
        locationId: itemRecipes.locationId,
      })
      .from(itemRecipes)
      .innerJoin(items, eq(itemRecipes.sellableItemId, items.id))
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          eq(itemRecipes.isActive, true),
          eq(itemRecipes.isSubRecipe, false),
          sql`(${itemRecipes.locationId} IS NULL OR ${itemRecipes.locationId} = ${locationId})`,
        ),
      ),
    db
      .select({
        itemId: vendorItems.itemId,
        lastRate: vendorItems.lastRate,
        locationId: vendorItems.locationId,
      })
      .from(vendorItems)
      .where(and(eq(vendorItems.organizationId, organizationId), eq(vendorItems.isActive, true))),
    db
      .select({
        internalItemId: posItemMappings.internalItemId,
        soldQty30d: posItemMappings.soldQty30d,
        lastPrice: posItemMappings.lastPrice,
      })
      .from(posItemMappings)
      .where(and(eq(posItemMappings.organizationId, organizationId), eq(posItemMappings.isActive, true))),
  ]);

  const rateMap = new Map<string, number>();
  for (const v of viRows) {
    if (!v.itemId) continue;
    const rate = Number(v.lastRate || 0);
    if (rate > 0 && (!rateMap.has(v.itemId) || v.locationId === locationId)) {
      rateMap.set(v.itemId, rate);
    }
  }

  const soldMap = new Map<string, { qty: number; price: number }>();
  for (const m of mapRows) {
    if (!m.internalItemId) continue;
    const prev = soldMap.get(m.internalItemId) ?? { qty: 0, price: 0 };
    soldMap.set(m.internalItemId, {
      qty: prev.qty + Number(m.soldQty30d || 0),
      price: Math.max(prev.price, Number(m.lastPrice || 0)),
    });
  }

  const rows = await Promise.all(
    recipes.map(async (r) => {
      const lines = await db
        .select({
          ingredientItemId: itemRecipeLines.ingredientItemId,
          quantity: itemRecipeLines.quantity,
          unit: itemRecipeLines.unit,
          wastagePercent: itemRecipeLines.wastagePercent,
          storingUnit: items.unit,
          currentPrice: items.currentPrice,
          prepUnit: items.prepUnit,
          prepUnitConversion: items.prepUnitConversion,
          purchaseUnit: items.purchaseUnit,
          purchaseUnitConversion: items.purchaseUnitConversion,
        })
        .from(itemRecipeLines)
        .innerJoin(items, eq(itemRecipeLines.ingredientItemId, items.id))
        .where(eq(itemRecipeLines.recipeId, r.id));

      const batchCost = lines.reduce((sum, l) => {
        const rate = rateMap.get(l.ingredientItemId) ?? Number(l.currentPrice || 0);
        const qtyInBase = convertQuantity(Number(l.quantity), l.unit, l.storingUnit, {
          baseUnit: l.storingUnit,
          prepUnit: l.prepUnit,
          prepUnitConversion: l.prepUnitConversion,
          purchaseUnit: l.purchaseUnit,
          purchaseUnitConversion: l.purchaseUnitConversion,
        });
        return sum + qtyInBase * (1 + Number(l.wastagePercent || 0) / 100) * rate;
      }, 0);

      const yieldQty = Math.max(Number(r.yieldQuantity || 1), 0.0001);
      const costPerPortion = Number((batchCost / yieldQty).toFixed(2));
      const salesInfo = soldMap.get(r.sellableItemId);
      const sellingPrice = Number(salesInfo?.price || r.sellingPrice || 0);
      const grossMargin = Number((sellingPrice - costPerPortion).toFixed(2));
      const foodCostPct = sellingPrice > 0 ? Number(((costPerPortion / sellingPrice) * 100).toFixed(1)) : 0;
      const soldQty30d = Number((salesInfo?.qty ?? 0).toFixed(1));
      const totalMargin30d = Number((grossMargin * soldQty30d).toFixed(2));

      return {
        recipeId: r.id,
        dishName: r.sellableItemName,
        recipeName: r.recipeName,
        scope: r.locationId ? "BRANCH" : "ORG_TEMPLATE",
        sellingPrice,
        costPerPortion,
        grossMargin,
        foodCostPct,
        soldQty30d,
        totalMargin30d,
        health: foodCostPct === 0 ? "NO_PRICE" : foodCostPct <= 30 ? "HEALTHY" : foodCostPct <= 40 ? "WATCH" : "HIGH",
      };
    }),
  );

  return rows.sort((a, b) => b.totalMargin30d - a.totalMargin30d);
}

export async function getStockMovementStatement(params: {
  organizationId: string;
  locationId: string;
  fromDate: Date;
  toDate: Date;
}) {
  const { organizationId, locationId, fromDate, toDate } = params;

  const [openingRes, periodRows] = await Promise.all([
    db.execute<{ vendorItemId: string; balanceAfter: string }>(sql`
      SELECT DISTINCT ON (vendor_item_id)
        vendor_item_id AS "vendorItemId",
        balance_after AS "balanceAfter"
      FROM inventory_ledger
      WHERE organization_id = ${organizationId}
        AND location_id = ${locationId}
        AND recorded_at < ${fromDate}
      ORDER BY vendor_item_id, recorded_at DESC, id DESC
    `),
    db
      .select({
        vendorItemId: inventoryLedger.vendorItemId,
        itemName: vendorItems.itemName,
        unitOfMeasure: vendorItems.unitOfMeasure,
        eventType: inventoryLedger.eventType,
        quantityChange: inventoryLedger.quantityChange,
        balanceAfter: inventoryLedger.balanceAfter,
        unitCost: inventoryLedger.unitCost,
        lastRate: vendorItems.lastRate,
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
      )
      .orderBy(inventoryLedger.recordedAt),
  ]);

  const openingRows = Array.isArray((openingRes as any).rows) ? (openingRes as any).rows : (openingRes as any);
  const openingMap = new Map<string, number>();
  for (const r of openingRows ?? []) openingMap.set(r.vendorItemId, Number(r.balanceAfter || 0));

  const map = new Map<
    string,
    {
      vendorItemId: string;
      itemName: string;
      unitOfMeasure: string;
      opening: number;
      receipts: number;
      transfersIn: number;
      transfersOut: number;
      salesDeduction: number;
      wastage: number;
      adjustments: number;
      closing: number;
      unitCost: number;
      closingValue: number;
    }
  >();

  for (const r of periodRows) {
    let row = map.get(r.vendorItemId);
    if (!row) {
      const opening = openingMap.get(r.vendorItemId) ?? 0;
      row = {
        vendorItemId: r.vendorItemId,
        itemName: r.itemName,
        unitOfMeasure: r.unitOfMeasure,
        opening,
        receipts: 0,
        transfersIn: 0,
        transfersOut: 0,
        salesDeduction: 0,
        wastage: 0,
        adjustments: 0,
        closing: opening,
        unitCost: Number(r.unitCost || r.lastRate || 0),
        closingValue: 0,
      };
      map.set(r.vendorItemId, row);
    }

    const q = Number(r.quantityChange || 0);
    if (r.eventType === "RECEIPT" || r.eventType === "OPENING" || r.eventType === "OPENING_STOCK" || r.eventType === "PRODUCTION_IN") {
      row.receipts += q;
    } else if (r.eventType === "TRANSFER_IN") {
      row.transfersIn += q;
    } else if (r.eventType === "TRANSFER_OUT") {
      row.transfersOut += Math.abs(q);
    } else if (r.eventType === "SALE_DEDUCTION") {
      row.salesDeduction += Math.abs(q);
    } else if (r.eventType === "SALE_REVERSAL") {
      row.salesDeduction -= Math.abs(q);
    } else if (["WASTE", "DAMAGE", "EXPIRY", "SHRINKAGE", "STAFF_MEAL", "PRODUCTION_OUT"].includes(r.eventType)) {
      row.wastage += Math.abs(q);
    } else {
      row.adjustments += q;
    }
    row.closing = Number(r.balanceAfter || row.closing);
    if (Number(r.unitCost || 0) > 0) row.unitCost = Number(r.unitCost);
    row.closingValue = Number((Math.max(0, row.closing) * row.unitCost).toFixed(2));
  }

  return Array.from(map.values()).map((r) => ({
    ...r,
    opening: Number(r.opening.toFixed(4)),
    receipts: Number(r.receipts.toFixed(4)),
    transfersIn: Number(r.transfersIn.toFixed(4)),
    transfersOut: Number(r.transfersOut.toFixed(4)),
    salesDeduction: Number(r.salesDeduction.toFixed(4)),
    wastage: Number(r.wastage.toFixed(4)),
    adjustments: Number(r.adjustments.toFixed(4)),
    closing: Number(r.closing.toFixed(4)),
  }));
}

export async function getEodTrendReport(organizationId: string, locationId: string, limit = 14) {
  const rows = await db
    .select({
      businessDate: stockCountSessions.businessDate,
      status: stockCountSessions.status,
      totalItems: stockCountSessions.totalItems,
      matchedItems: stockCountSessions.matchedItems,
      shortageCount: stockCountSessions.shortageCount,
      surplusCount: stockCountSessions.surplusCount,
      totalShortageValue: stockCountSessions.totalShortageValue,
      totalSurplusValue: stockCountSessions.totalSurplusValue,
    })
    .from(stockCountSessions)
    .where(
      and(
        eq(stockCountSessions.organizationId, organizationId),
        eq(stockCountSessions.locationId, locationId),
        eq(stockCountSessions.sessionType, "EOD"),
      ),
    )
    .orderBy(desc(stockCountSessions.businessDate))
    .limit(limit);

  return rows
    .reverse()
    .map((r) => ({
      date: r.businessDate,
      status: r.status,
      totalItems: r.totalItems,
      matchedItems: r.matchedItems,
      shortageValue: Number(r.totalShortageValue || 0),
      surplusValue: Number(r.totalSurplusValue || 0),
      accuracyPct: r.totalItems > 0 ? Math.round((r.matchedItems / r.totalItems) * 100) : 100,
    }));
}

export async function getEodDifferenceReport(params: {
  organizationId: string;
  locationId: string;
  fromBusinessDate: string;
  toBusinessDate: string;
}) {
  const { organizationId, locationId, fromBusinessDate, toBusinessDate } = params;
  const rows = await db
    .select({
      id: stockCountLines.id,
      sessionId: stockCountSessions.id,
      businessDate: stockCountSessions.businessDate,
      sessionStatus: stockCountSessions.status,
      itemName: stockCountLines.itemName,
      unitOfMeasure: stockCountLines.unitOfMeasure,
      openingQty: stockCountLines.openingQty,
      receiptQty: stockCountLines.receiptQty,
      saleDeductionQty: stockCountLines.saleDeductionQty,
      wasteQty: stockCountLines.wasteQty,
      expectedQty: stockCountLines.expectedQty,
      physicalQty: stockCountLines.physicalQty,
      varianceQty: stockCountLines.varianceQty,
      variancePct: stockCountLines.variancePct,
      varianceValue: stockCountLines.varianceValue,
      status: stockCountLines.status,
      reasonCode: stockCountLines.reasonCode,
    })
    .from(stockCountLines)
    .innerJoin(stockCountSessions, eq(stockCountLines.sessionId, stockCountSessions.id))
    .where(
      and(
        eq(stockCountSessions.organizationId, organizationId),
        eq(stockCountSessions.locationId, locationId),
        eq(stockCountSessions.sessionType, "EOD"),
        gte(stockCountSessions.businessDate, fromBusinessDate),
        lte(stockCountSessions.businessDate, toBusinessDate),
      ),
    )
    .orderBy(desc(stockCountSessions.businessDate), desc(stockCountSessions.createdAt), stockCountLines.itemName);

  return rows.map((r) => ({
    ...r,
    openingQty: Number(r.openingQty || 0),
    receiptQty: Number(r.receiptQty || 0),
    saleDeductionQty: Number(r.saleDeductionQty || 0),
    wasteQty: Number(r.wasteQty || 0),
    expectedQty: Number(r.expectedQty || 0),
    physicalQty: Number(r.physicalQty || 0),
    varianceQty: Number(r.varianceQty || 0),
    variancePct: Number(r.variancePct || 0),
    varianceValue: Number(r.varianceValue || 0),
  }));
}
