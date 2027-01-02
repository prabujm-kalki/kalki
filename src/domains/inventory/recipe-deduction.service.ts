import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  inventoryLedger,
  itemRecipeLines,
  itemRecipes,
  items,
  vendorItems,
} from "@/db/schema";
import { convertQuantity } from "./uom";
import {
  appendLedgerEntry,
  computeBusinessDate,
  resolveEmployeeIdForLocation,
} from "./ledger-core";
import { getEffectiveInventorySettings } from "./settings.service";
import { resolvePosMappingForSale } from "./mapping.service";

export type SaleLineForDeduction = {
  itemId?: string | null;
  externalItemId?: string | null;
  itemName?: string;
  quantity: number;
};

export type DeductionResult = {
  deductedCount: number;
  skippedDuplicate: boolean;
  skippedReason?: string;
  ignoredCount: number;
  unmappedItems: Array<{ itemId?: string | null; itemName?: string; reason: string }>;
};

const MAX_RECIPE_DEPTH = 5;

async function findActiveRecipe(
  tx: any,
  organizationId: string,
  locationId: string,
  sellableItemId: string,
) {
  const candidates = await tx
    .select()
    .from(itemRecipes)
    .where(
      and(
        eq(itemRecipes.organizationId, organizationId),
        eq(itemRecipes.sellableItemId, sellableItemId),
        eq(itemRecipes.isActive, true),
        sql`(${itemRecipes.locationId} IS NULL OR ${itemRecipes.locationId} = ${locationId})`,
      ),
    );
  if (candidates.length > 0) {
    // Prefer branch-specific override over org-wide template
    const branchOverride = candidates.find((r: any) => r.locationId === locationId);
    return branchOverride ?? candidates[0];
  }

  // Fallback: match by normalized dish name across duplicate per-location master items
  const [sellable] = await tx
    .select({ nameEn: items.nameEn })
    .from(items)
    .where(eq(items.id, sellableItemId))
    .limit(1);
  const normName = (sellable?.nameEn || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!normName) return null;

  const fallbackCandidates = await tx
    .select({ recipe: itemRecipes })
    .from(itemRecipes)
    .innerJoin(items, eq(itemRecipes.sellableItemId, items.id))
    .where(
      and(
        eq(itemRecipes.organizationId, organizationId),
        eq(itemRecipes.isActive, true),
        sql`(${itemRecipes.locationId} IS NULL OR ${itemRecipes.locationId} = ${locationId})`,
        sql`LOWER(REGEXP_REPLACE(TRIM(${items.nameEn}), '\\s+', ' ', 'g')) = ${normName}`,
      ),
    );
  if (fallbackCandidates.length === 0) return null;
  const branchOverride = fallbackCandidates.find((r: any) => r.recipe.locationId === locationId);
  return (branchOverride ?? fallbackCandidates[0]).recipe;
}

async function resolveVendorItemForIngredient(
  tx: any,
  organizationId: string,
  locationId: string,
  itemId: string,
  preferredVendorItemId?: string | null,
) {
  if (preferredVendorItemId) {
    const [vi] = await tx
      .select()
      .from(vendorItems)
      .where(
        and(
          eq(vendorItems.id, preferredVendorItemId),
          eq(vendorItems.locationId, locationId),
          eq(vendorItems.isActive, true),
        ),
      )
      .limit(1);
    if (vi) return vi;
  }

  const [vi] = await tx
    .select()
    .from(vendorItems)
    .where(
      and(
        eq(vendorItems.organizationId, organizationId),
        eq(vendorItems.locationId, locationId),
        eq(vendorItems.itemId, itemId),
        eq(vendorItems.isActive, true),
      ),
    )
    .limit(1);

  if (vi) return vi;

  // Fallback: match by normalized item name across duplicate per-location master items
  const [ing] = await tx
    .select({ nameEn: items.nameEn })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  const normName = (ing?.nameEn || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!normName) return null;

  const [byName] = await tx
    .select({ vi: vendorItems })
    .from(vendorItems)
    .leftJoin(items, eq(vendorItems.itemId, items.id))
    .where(
      and(
        eq(vendorItems.organizationId, organizationId),
        eq(vendorItems.locationId, locationId),
        eq(vendorItems.isActive, true),
        sql`(LOWER(REGEXP_REPLACE(TRIM(${items.nameEn}), '\\s+', ' ', 'g')) = ${normName} OR LOWER(REGEXP_REPLACE(TRIM(${vendorItems.itemName}), '\\s+', ' ', 'g')) = ${normName})`,
      ),
    )
    .limit(1);

  return byName?.vi ?? null;
}

/**
 * Recursively explodes a recipe (including nested sub-recipes up to depth 5 with cycle protection)
 * into leaf raw-material deductions.
 */
async function explodeRecipeToLedger(
  tx: any,
  params: {
    organizationId: string;
    locationId: string;
    recipe: any;
    soldQuantity: number;
    referenceId: string;
    eventType: "SALE_DEDUCTION" | "SALE_REVERSAL";
    isReversal: boolean;
    recordedBy: string;
    businessDate: string;
    sourceType: string;
    notesPrefix: string;
    dishLabel: string;
    allowNegativeStock: boolean;
    depth: number;
    visitedItemIds: Set<string>;
    unmappedItems: DeductionResult["unmappedItems"];
  },
): Promise<number> {
  if (params.depth > MAX_RECIPE_DEPTH) {
    params.unmappedItems.push({
      itemId: params.recipe.sellableItemId,
      itemName: params.dishLabel,
      reason: "Recipe nesting exceeded max depth (possible circular sub-recipe)",
    });
    return 0;
  }

  const recipeLines = await tx
    .select()
    .from(itemRecipeLines)
    .where(eq(itemRecipeLines.recipeId, params.recipe.id));

  const yieldQty = Math.max(Number(params.recipe.yieldQuantity) || 1, 0.0001);
  let count = 0;

  for (const rLine of recipeLines) {
    const wastageMultiplier = 1 + (Number(rLine.wastagePercent) || 0) / 100;
    const requiredQty =
      (Number(rLine.quantity) / yieldQty) * wastageMultiplier * params.soldQuantity;

    if (requiredQty <= 0) continue;

    // Check if this ingredient is itself a sub-recipe (only if not already a stock-tracked batch product)
    if (!params.visitedItemIds.has(rLine.ingredientItemId)) {
      const subRecipe = await findActiveRecipe(
        tx,
        params.organizationId,
        params.locationId,
        rLine.ingredientItemId,
      );
      if (subRecipe && subRecipe.isSubRecipe) {
        // Check if pre-made batch stock exists with direct vendorItem link first; if not, explode raw ingredients
        const directSubVi = await resolveVendorItemForIngredient(
          tx,
          params.organizationId,
          params.locationId,
          rLine.ingredientItemId,
          rLine.vendorItemId,
        );
        if (!directSubVi) {
          const nextVisited = new Set(params.visitedItemIds);
          nextVisited.add(rLine.ingredientItemId);
          count += await explodeRecipeToLedger(tx, {
            ...params,
            recipe: subRecipe,
            soldQuantity: requiredQty,
            depth: params.depth + 1,
            visitedItemIds: nextVisited,
          });
          continue;
        }
      }
    }

    const vi = await resolveVendorItemForIngredient(
      tx,
      params.organizationId,
      params.locationId,
      rLine.ingredientItemId,
      rLine.vendorItemId,
    );
    if (!vi) {
      params.unmappedItems.push({
        itemId: rLine.ingredientItemId,
        itemName: params.dishLabel,
        reason: `Recipe ingredient has no active vendorItem at this branch`,
      });
      continue;
    }

    const [ingItem] = await tx
      .select({
        unit: items.unit,
        currentPrice: items.currentPrice,
        purchaseUnit: items.purchaseUnit,
        purchaseUnitConversion: items.purchaseUnitConversion,
        prepUnit: items.prepUnit,
        prepUnitConversion: items.prepUnitConversion,
        isTrackable: items.isTrackable,
        isInventoryTracked: items.isInventoryTracked,
      })
      .from(items)
      .where(eq(items.id, vi.itemId ?? rLine.ingredientItemId))
      .limit(1);

    if (ingItem && (ingItem.isTrackable === false || ingItem.isInventoryTracked === false)) {
      continue;
    }

    const convertedQty = convertQuantity(requiredQty, rLine.unit, vi.unitOfMeasure, {
      baseUnit: ingItem?.unit ?? vi.unitOfMeasure,
      purchaseUnit: ingItem?.purchaseUnit,
      purchaseUnitConversion: ingItem?.purchaseUnitConversion,
      prepUnit: ingItem?.prepUnit,
      prepUnitConversion: ingItem?.prepUnitConversion,
    });
    const signedChange = params.isReversal ? convertedQty : -convertedQty;
    const unitCost = Number(vi.lastRate || ingItem?.currentPrice || 0);

    await appendLedgerEntry(tx, {
      organizationId: params.organizationId,
      locationId: params.locationId,
      vendorItemId: vi.id,
      eventType: params.eventType,
      quantityChange: signedChange,
      recordedByEmployeeId: params.recordedBy,
      referenceId: params.referenceId,
      businessDate: params.businessDate,
      unitCost: unitCost > 0 ? unitCost : null,
      sourceType: params.sourceType,
      notes: `${params.notesPrefix} (Recipe: ${params.recipe.name}) - ${params.dishLabel}`,
      allowNegativeStock: params.allowNegativeStock,
    });
    count++;
  }

  return count;
}

/**
 * Automatically deducts (or reverses, when `isReversal` is true) inventory for sold items.
 * Supports:
 * - Track A (`RECIPE`): BOM explosion with sub-recipe support & UoM conversion
 * - Track B (`DIRECT`): 1:1 deduction (e.g., Goli Soda, Water Bottle, Ice Cream)
 * - Track C (`NONE`): Cleanly ignored (e.g., AC Charge, Advance)
 * Atomic inside a DB transaction with row locks and idempotent per (referenceId, eventType).
 */
export async function deductInventoryForSaleLines(params: {
  organizationId: string;
  locationId: string;
  referenceId: string;
  recordedByEmployeeId?: string | null;
  recordedByUserId?: string | null;
  saleTimestamp?: Date | null;
  isReversal?: boolean;
  autoDeductEnabled?: boolean;
  sourceType?: string;
  providerName?: string;
  notesPrefix?: string;
  bypassCutoffCheck?: boolean;
  lines: SaleLineForDeduction[];
}): Promise<DeductionResult> {
  const {
    organizationId,
    locationId,
    referenceId,
    recordedByEmployeeId,
    recordedByUserId,
    saleTimestamp,
    isReversal = false,
    autoDeductEnabled,
    sourceType = "POS_SALE",
    providerName = "TMBILL",
    notesPrefix = "POS Sale",
    bypassCutoffCheck = false,
    lines,
  } = params;

  const settings = await getEffectiveInventorySettings(organizationId, locationId);
  const enabled = autoDeductEnabled !== undefined ? autoDeductEnabled : settings.autoDeductOnSale;
  if (!enabled) {
    return {
      deductedCount: 0,
      skippedDuplicate: false,
      skippedReason: "Auto-deduct disabled in inventory settings",
      ignoredCount: 0,
      unmappedItems: [],
    };
  }

  const businessDate = computeBusinessDate(
    saleTimestamp ?? new Date(),
    settings.businessDayStartTime,
  );

  // Critical cut-off guard: never retroactively deduct historical orders before inventoryStartDate
  if (!bypassCutoffCheck && settings.inventoryStartDate && businessDate < settings.inventoryStartDate) {
    return {
      deductedCount: 0,
      skippedDuplicate: false,
      skippedReason: `Sale date ${businessDate} precedes inventory start date ${settings.inventoryStartDate}`,
      ignoredCount: 0,
      unmappedItems: [],
    };
  }

  const eventType = isReversal ? "SALE_REVERSAL" : "SALE_DEDUCTION";

  // Idempotency check
  const [existing] = await db
    .select({ id: inventoryLedger.id })
    .from(inventoryLedger)
    .where(
      and(
        eq(inventoryLedger.organizationId, organizationId),
        eq(inventoryLedger.locationId, locationId),
        eq(inventoryLedger.referenceId, referenceId),
        eq(inventoryLedger.eventType, eventType),
      ),
    )
    .limit(1);

  if (existing) {
    return { deductedCount: 0, skippedDuplicate: true, ignoredCount: 0, unmappedItems: [] };
  }

  const recordedBy = await resolveEmployeeIdForLocation({
    organizationId,
    locationId,
    userId: recordedByUserId,
    preferredEmployeeId: recordedByEmployeeId,
  });

  if (!recordedBy) {
    return {
      deductedCount: 0,
      skippedDuplicate: false,
      ignoredCount: 0,
      unmappedItems: lines.map((l) => ({
        itemId: l.itemId,
        itemName: l.itemName,
        reason: "No employee found at location to attribute ledger entry",
      })),
    };
  }

  return db.transaction(async (tx) => {
    const unmappedItems: DeductionResult["unmappedItems"] = [];
    let deductedCount = 0;
    let ignoredCount = 0;

    for (const line of lines) {
      if (line.quantity <= 0) continue;

      const mapping = await resolvePosMappingForSale({
        organizationId,
        locationId,
        providerName,
        externalItemId: line.externalItemId,
        itemName: line.itemName,
      });

      // Track C: Explicitly ignored non-stock/charge item
      if (mapping?.stockMode === "NONE") {
        ignoredCount++;
        continue;
      }

      const resolvedItemId = mapping?.internalItemId ?? line.itemId ?? null;
      const dishLabel = line.itemName ?? mapping?.externalTitle ?? resolvedItemId ?? "Unknown";

      // Track B: Explicit DIRECT 1:1 deduction
      if (mapping?.stockMode === "DIRECT") {
        const directVi = mapping.vendorItemId
          ? (
              await tx
                .select()
                .from(vendorItems)
                .where(and(eq(vendorItems.id, mapping.vendorItemId), eq(vendorItems.locationId, locationId)))
                .limit(1)
            )[0] ??
            (resolvedItemId
              ? await resolveVendorItemForIngredient(tx, organizationId, locationId, resolvedItemId)
              : null)
          : resolvedItemId
          ? await resolveVendorItemForIngredient(tx, organizationId, locationId, resolvedItemId)
          : null;

        if (!directVi) {
          unmappedItems.push({
            itemId: resolvedItemId,
            itemName: dishLabel,
            reason: "Marked DIRECT resale, but no active vendorItem linked at this branch",
          });
          continue;
        }

        const unitCost = Number(directVi.lastRate || 0);
        await appendLedgerEntry(tx, {
          organizationId,
          locationId,
          vendorItemId: directVi.id,
          eventType,
          quantityChange: isReversal ? line.quantity : -line.quantity,
          recordedByEmployeeId: recordedBy,
          referenceId,
          businessDate,
          unitCost: unitCost > 0 ? unitCost : null,
          sourceType,
          notes: `${notesPrefix} (Direct 1:1) - ${dishLabel}`,
          allowNegativeStock: settings.allowNegativeStock,
        });
        deductedCount++;
        continue;
      }

      if (!resolvedItemId) {
        unmappedItems.push({
          itemId: null,
          itemName: dishLabel,
          reason: "Unmapped POS dish (configure in Inventory → TM Bill Mapping)",
        });
        continue;
      }

      // Track A: Recipe / BOM explosion (explicit RECIPE mode or active recipe exists)
      const recipe = await findActiveRecipe(tx, organizationId, locationId, resolvedItemId);
      if (recipe) {
        const visited = new Set<string>([resolvedItemId]);
        const added = await explodeRecipeToLedger(tx, {
          organizationId,
          locationId,
          recipe,
          soldQuantity: line.quantity,
          referenceId,
          eventType,
          isReversal,
          recordedBy,
          businessDate,
          sourceType,
          notesPrefix,
          dishLabel,
          allowNegativeStock: settings.allowNegativeStock,
          depth: 0,
          visitedItemIds: visited,
          unmappedItems,
        });
        deductedCount += added;
        continue;
      }

      if (mapping?.stockMode === "RECIPE") {
        unmappedItems.push({
          itemId: resolvedItemId,
          itemName: dishLabel,
          reason: "Marked RECIPE mode, but no active recipe configured yet",
        });
        continue;
      }

      // Fallback: Direct 1:1 if an active vendorItem exists for this sellable item
      const fallbackVi = await resolveVendorItemForIngredient(
        tx,
        organizationId,
        locationId,
        resolvedItemId,
      );
      if (!fallbackVi) {
        unmappedItems.push({
          itemId: resolvedItemId,
          itemName: dishLabel,
          reason: "No recipe and no active vendorItem linked",
        });
        continue;
      }

      const unitCost = Number(fallbackVi.lastRate || 0);
      await appendLedgerEntry(tx, {
        organizationId,
        locationId,
        vendorItemId: fallbackVi.id,
        eventType,
        quantityChange: isReversal ? line.quantity : -line.quantity,
        recordedByEmployeeId: recordedBy,
        referenceId,
        businessDate,
        unitCost: unitCost > 0 ? unitCost : null,
        sourceType,
        notes: `${notesPrefix} (Direct) - ${dishLabel}`,
        allowNegativeStock: settings.allowNegativeStock,
      });
      deductedCount++;
    }

    return { deductedCount, skippedDuplicate: false, ignoredCount, unmappedItems };
  });
}
