import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  itemRecipeLines,
  itemRecipes,
  items,
  productionBatchLines,
  productionBatches,
  vendorItems,
  vendors,
} from "@/db/schema";
import {
  appendLedgerEntry,
  computeBusinessDate,
  resolveEmployeeIdForLocation,
} from "./ledger-core";
import { getEffectiveInventorySettings } from "./settings.service";
import { convertQuantity } from "./uom";

export async function listProductionData(organizationId: string, locationId: string) {
  const [subRecipes, batches] = await Promise.all([
    db
      .select({
        id: itemRecipes.id,
        name: itemRecipes.name,
        sellableItemId: itemRecipes.sellableItemId,
        outputItemName: items.nameEn,
        outputUnit: items.unit,
        yieldQuantity: itemRecipes.yieldQuantity,
        isSubRecipe: itemRecipes.isSubRecipe,
      })
      .from(itemRecipes)
      .innerJoin(items, eq(itemRecipes.sellableItemId, items.id))
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          eq(itemRecipes.isActive, true),
          sql`(${itemRecipes.locationId} IS NULL OR ${itemRecipes.locationId} = ${locationId})`,
        ),
      )
      .orderBy(desc(itemRecipes.isSubRecipe), items.nameEn),
    db
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.organizationId, organizationId),
          eq(productionBatches.locationId, locationId),
        ),
      )
      .orderBy(desc(productionBatches.businessDate), desc(productionBatches.createdAt))
      .limit(50),
  ]);

  const enrichedBatches = await Promise.all(
    batches.map(async (b) => {
      const lines = await db
        .select()
        .from(productionBatchLines)
        .where(eq(productionBatchLines.batchId, b.id));
      return { ...b, lines };
    }),
  );

  return { recipes: subRecipes, batches: enrichedBatches };
}

export async function recordProductionBatch(params: {
  organizationId: string;
  locationId: string;
  recipeId: string;
  batchMultiplier: number;
  actualYield: number;
  notes?: string | null;
  userId: string;
  employeeId?: string | null;
}) {
  const settings = await getEffectiveInventorySettings(params.organizationId, params.locationId);
  const businessDate = computeBusinessDate(new Date(), settings.businessDayStartTime);
  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: params.userId,
    preferredEmployeeId: params.employeeId,
  });
  if (!employeeId) throw new Error("No employee profile found at this location");

  const now = new Date();
  const batchNumber = `PREP-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.floor(100 + Math.random() * 900)}`;

  return db.transaction(async (tx) => {
    const [recipe] = await tx
      .select()
      .from(itemRecipes)
      .where(and(eq(itemRecipes.id, params.recipeId), eq(itemRecipes.organizationId, params.organizationId)))
      .limit(1);
    if (!recipe) throw new Error("Recipe not found");

    const outputItemId = recipe.outputItemId || recipe.sellableItemId;
    const [outputItem] = await tx.select().from(items).where(eq(items.id, outputItemId)).limit(1);
    if (!outputItem) throw new Error("Output item not found");

    const recipeLines = await tx
      .select({
        id: itemRecipeLines.id,
        ingredientItemId: itemRecipeLines.ingredientItemId,
        vendorItemId: itemRecipeLines.vendorItemId,
        quantity: itemRecipeLines.quantity,
        unit: itemRecipeLines.unit,
        wastagePercent: itemRecipeLines.wastagePercent,
        ingName: items.nameEn,
        ingUnit: items.unit,
        currentPrice: items.currentPrice,
        prepUnit: items.prepUnit,
        prepUnitConversion: items.prepUnitConversion,
        purchaseUnit: items.purchaseUnit,
        purchaseUnitConversion: items.purchaseUnitConversion,
      })
      .from(itemRecipeLines)
      .innerJoin(items, eq(itemRecipeLines.ingredientItemId, items.id))
      .where(eq(itemRecipeLines.recipeId, recipe.id));

    const plannedYield = Number(recipe.yieldQuantity || 1) * params.batchMultiplier;

    const [batch] = await tx
      .insert(productionBatches)
      .values({
        organizationId: params.organizationId,
        locationId: params.locationId,
        batchNumber,
        businessDate,
        recipeId: recipe.id,
        outputItemId: outputItem.id,
        outputItemName: outputItem.nameEn,
        plannedYield: plannedYield.toFixed(4),
        actualYield: params.actualYield.toFixed(4),
        unitOfMeasure: outputItem.unit,
        recordedByEmployeeId: employeeId,
        recordedByUserId: params.userId,
        notes: params.notes ?? null,
      })
      .returning();

    let totalInputCost = 0;

    for (const rLine of recipeLines) {
      const mult = 1 + Number(rLine.wastagePercent || 0) / 100;
      const qtyRaw = Number(rLine.quantity) * params.batchMultiplier * mult;

      let vi: typeof vendorItems.$inferSelect | undefined;
      if (rLine.vendorItemId) {
        [vi] = await tx
          .select()
          .from(vendorItems)
          .where(and(eq(vendorItems.id, rLine.vendorItemId), eq(vendorItems.locationId, params.locationId)))
          .limit(1);
      }
      if (!vi) {
        [vi] = await tx
          .select()
          .from(vendorItems)
          .where(
            and(
              eq(vendorItems.organizationId, params.organizationId),
              eq(vendorItems.locationId, params.locationId),
              eq(vendorItems.itemId, rLine.ingredientItemId),
              eq(vendorItems.isActive, true),
            ),
          )
          .limit(1);
      }

      const targetUnit = vi?.unitOfMeasure ?? rLine.ingUnit;
      const qtyUsed = convertQuantity(qtyRaw, rLine.unit, targetUnit, {
        baseUnit: rLine.ingUnit,
        prepUnit: rLine.prepUnit,
        prepUnitConversion: rLine.prepUnitConversion,
        purchaseUnit: rLine.purchaseUnit,
        purchaseUnitConversion: rLine.purchaseUnitConversion,
      });
      const unitCost = Number(vi?.lastRate || rLine.currentPrice || 0);
      const lineCost = Number((qtyUsed * unitCost).toFixed(2));
      totalInputCost += lineCost;

      let ledgerEntryId: string | null = null;
      if (vi) {
        const entry = await appendLedgerEntry(tx, {
          organizationId: params.organizationId,
          locationId: params.locationId,
          vendorItemId: vi.id,
          eventType: "PRODUCTION_OUT",
          quantityChange: -qtyUsed,
          recordedByEmployeeId: employeeId,
          referenceId: batch.id,
          businessDate,
          unitCost: unitCost > 0 ? unitCost : null,
          sourceType: "PRODUCTION",
          notes: `Batch ${batchNumber} (${recipe.name})`,
          allowNegativeStock: settings.allowNegativeStock,
        });
        ledgerEntryId = entry.id;
      }

      await tx.insert(productionBatchLines).values({
        batchId: batch.id,
        ingredientItemId: rLine.ingredientItemId,
        vendorItemId: vi?.id ?? null,
        itemName: rLine.ingName,
        unitOfMeasure: targetUnit,
        quantityUsed: qtyUsed.toFixed(4),
        unitCost: unitCost.toFixed(2),
        totalCost: lineCost.toFixed(2),
        ledgerEntryId,
      });
    }

    const unitOutputCost =
      params.actualYield > 0 ? Number((totalInputCost / params.actualYield).toFixed(2)) : 0;

    // Resolve or create output vendorItem for semi-finished stock tracking
    let [outVi] = await tx
      .select()
      .from(vendorItems)
      .where(
        and(
          eq(vendorItems.organizationId, params.organizationId),
          eq(vendorItems.locationId, params.locationId),
          eq(vendorItems.itemId, outputItem.id),
          eq(vendorItems.isActive, true),
        ),
      )
      .limit(1);

    if (!outVi) {
      let [internalVendor] = await tx
        .select()
        .from(vendors)
        .where(
          and(
            eq(vendors.organizationId, params.organizationId),
            eq(vendors.locationId, params.locationId),
            eq(vendors.name, "In-House Kitchen Prep"),
          ),
        )
        .limit(1);
      if (!internalVendor) {
        [internalVendor] = await tx
          .insert(vendors)
          .values({
            organizationId: params.organizationId,
            locationId: params.locationId,
            name: "In-House Kitchen Prep",
            shortCode: "PREP",
            poDeliveryMethod: "MANUAL",
            isActive: true,
          })
          .returning();
      }
      [outVi] = await tx
        .insert(vendorItems)
        .values({
          organizationId: params.organizationId,
          locationId: params.locationId,
          vendorId: internalVendor.id,
          itemId: outputItem.id,
          itemName: outputItem.nameEn,
          unitOfMeasure: outputItem.unit,
          lastRate: unitOutputCost.toFixed(2),
          isActive: true,
        })
        .returning();
    } else if (unitOutputCost > 0) {
      await tx
        .update(vendorItems)
        .set({ lastRate: unitOutputCost.toFixed(2), updatedAt: new Date() })
        .where(eq(vendorItems.id, outVi.id));
    }

    const outEntry = await appendLedgerEntry(tx, {
      organizationId: params.organizationId,
      locationId: params.locationId,
      vendorItemId: outVi.id,
      eventType: "PRODUCTION_IN",
      quantityChange: params.actualYield,
      recordedByEmployeeId: employeeId,
      referenceId: batch.id,
      businessDate,
      unitCost: unitOutputCost > 0 ? unitOutputCost : null,
      sourceType: "PRODUCTION",
      notes: `Batch Output ${batchNumber} (${recipe.name})`,
    });

    const [updated] = await tx
      .update(productionBatches)
      .set({
        outputVendorItemId: outVi.id,
        totalInputCost: totalInputCost.toFixed(2),
        unitOutputCost: unitOutputCost.toFixed(2),
        outputLedgerEntryId: outEntry.id,
      })
      .where(eq(productionBatches.id, batch.id))
      .returning();

    return updated;
  });
}
