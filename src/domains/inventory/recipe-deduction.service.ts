import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  employees,
  inventoryLedger,
  itemRecipeLines,
  itemRecipes,
  vendorItems,
} from "@/db/schema";
import { convertQuantity } from "./uom";

export type SaleLineForDeduction = {
  itemId?: string | null;
  itemName?: string;
  quantity: number;
};

export type DeductionResult = {
  deductedCount: number;
  skippedDuplicate: boolean;
  unmappedItems: Array<{ itemId?: string | null; itemName?: string; reason: string }>;
};

async function resolveSystemEmployeeId(
  organizationId: string,
  locationId: string,
  preferredEmployeeId?: string | null,
): Promise<string | null> {
  if (preferredEmployeeId) return preferredEmployeeId;
  const [emp] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.organizationId, organizationId), eq(employees.locationId, locationId)))
    .limit(1);
  return emp?.id ?? null;
}

async function getLatestBalance(vendorItemId: string): Promise<number> {
  const [latest] = await db
    .select({ balanceAfter: inventoryLedger.balanceAfter })
    .from(inventoryLedger)
    .where(eq(inventoryLedger.vendorItemId, vendorItemId))
    .orderBy(desc(inventoryLedger.recordedAt))
    .limit(1);
  return latest ? Number(latest.balanceAfter) : 0;
}

async function resolveVendorItemForIngredient(
  organizationId: string,
  locationId: string,
  itemId: string,
  preferredVendorItemId?: string | null,
) {
  if (preferredVendorItemId) {
    const [vi] = await db
      .select()
      .from(vendorItems)
      .where(and(eq(vendorItems.id, preferredVendorItemId), eq(vendorItems.isActive, true)))
      .limit(1);
    if (vi) return vi;
  }

  const [vi] = await db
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

  return vi ?? null;
}

/**
 * Automatically deducts (or reverses, when `isReversal` is true) inventory for sold items.
 * Supports both Recipe/BOM explosion (1:N) and Direct Item-to-Stock (1:1) deduction.
 * Idempotent per (referenceId, eventType).
 */
export async function deductInventoryForSaleLines(params: {
  organizationId: string;
  locationId: string;
  referenceId: string;
  recordedByEmployeeId?: string | null;
  isReversal?: boolean;
  autoDeductEnabled?: boolean;
  notesPrefix?: string;
  lines: SaleLineForDeduction[];
}): Promise<DeductionResult> {
  const {
    organizationId,
    locationId,
    referenceId,
    recordedByEmployeeId,
    isReversal = false,
    autoDeductEnabled = true,
    notesPrefix = "POS Sale",
    lines,
  } = params;

  if (!autoDeductEnabled) {
    return { deductedCount: 0, skippedDuplicate: false, unmappedItems: [] };
  }

  const eventType = isReversal ? "SALE_REVERSAL" : "SALE_DEDUCTION";

  // Idempotency check: skip if this sale referenceId was already processed for this eventType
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
    return { deductedCount: 0, skippedDuplicate: true, unmappedItems: [] };
  }

  const recordedBy = await resolveSystemEmployeeId(organizationId, locationId, recordedByEmployeeId);
  if (!recordedBy) {
    return {
      deductedCount: 0,
      skippedDuplicate: false,
      unmappedItems: lines.map((l) => ({
        itemId: l.itemId,
        itemName: l.itemName,
        reason: "No employee found at location to attribute ledger entry",
      })),
    };
  }

  const unmappedItems: DeductionResult["unmappedItems"] = [];
  let deductedCount = 0;

  for (const line of lines) {
    if (!line.itemId || line.quantity <= 0) {
      unmappedItems.push({
        itemId: line.itemId,
        itemName: line.itemName,
        reason: !line.itemId ? "Unmapped POS item (no itemId)" : "Non-positive quantity",
      });
      continue;
    }

    // 1. Check if an active Recipe/BOM exists for this sellable item
    const [recipe] = await db
      .select()
      .from(itemRecipes)
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          eq(itemRecipes.locationId, locationId),
          eq(itemRecipes.sellableItemId, line.itemId),
          eq(itemRecipes.isActive, true),
        ),
      )
      .limit(1);

    if (recipe) {
      const recipeLines = await db
        .select()
        .from(itemRecipeLines)
        .where(eq(itemRecipeLines.recipeId, recipe.id));

      const yieldQty = Math.max(Number(recipe.yieldQuantity) || 1, 0.0001);

      for (const rLine of recipeLines) {
        const vi = await resolveVendorItemForIngredient(
          organizationId,
          locationId,
          rLine.ingredientItemId,
          rLine.vendorItemId,
        );
        if (!vi) {
          unmappedItems.push({
            itemId: rLine.ingredientItemId,
            itemName: line.itemName,
            reason: `Recipe ingredient ${rLine.ingredientItemId} has no active vendorItem`,
          });
          continue;
        }

        const wastageMultiplier = 1 + (Number(rLine.wastagePercent) || 0) / 100;
        const rawQty = (Number(rLine.quantity) / yieldQty) * wastageMultiplier * line.quantity;
        const convertedQty = convertQuantity(rawQty, rLine.unit, vi.unitOfMeasure);
        const signedChange = isReversal ? convertedQty : -convertedQty;

        const currentBalance = await getLatestBalance(vi.id);
        const balanceAfter = currentBalance + signedChange;

        await db.insert(inventoryLedger).values({
          organizationId,
          locationId,
          vendorItemId: vi.id,
          eventType,
          quantityChange: signedChange.toFixed(4),
          balanceAfter: balanceAfter.toFixed(4),
          referenceId,
          notes: `${notesPrefix} (Recipe: ${recipe.name}) - ${line.itemName ?? line.itemId}`,
          recordedBy,
        });
        deductedCount++;
      }
      continue;
    }

    // 2. Fallback: Direct 1:1 Item-to-Stock deduction
    const directVi = await resolveVendorItemForIngredient(organizationId, locationId, line.itemId);
    if (!directVi) {
      unmappedItems.push({
        itemId: line.itemId,
        itemName: line.itemName,
        reason: "No recipe and no active vendorItem linked",
      });
      continue;
    }

    const signedChange = isReversal ? line.quantity : -line.quantity;
    const currentBalance = await getLatestBalance(directVi.id);
    const balanceAfter = currentBalance + signedChange;

    await db.insert(inventoryLedger).values({
      organizationId,
      locationId,
      vendorItemId: directVi.id,
      eventType,
      quantityChange: signedChange.toFixed(4),
      balanceAfter: balanceAfter.toFixed(4),
      referenceId,
      notes: `${notesPrefix} (Direct) - ${line.itemName ?? line.itemId}`,
      recordedBy,
    });
    deductedCount++;
  }

  return { deductedCount, skippedDuplicate: false, unmappedItems };
}
