import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemRecipeLines, itemRecipes, items, posItemMappings } from "@/db/schema";
import { normalizeDishTitle } from "@/domains/inventory/ledger-core";

/**
 * Checks whether adding `ingredientIds` to `sellableItemId` creates a circular sub-recipe dependency.
 */
export async function hasCircularRecipeReference(
  organizationId: string,
  sellableItemId: string,
  ingredientIds: string[],
): Promise<boolean> {
  const visited = new Set<string>([sellableItemId]);
  const queue = [...ingredientIds];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) return true;
    visited.add(current);
    const childRecipes = await db
      .select({ id: itemRecipes.id })
      .from(itemRecipes)
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          eq(itemRecipes.sellableItemId, current),
          eq(itemRecipes.isActive, true),
        ),
      );
    for (const cr of childRecipes) {
      const lines = await db
        .select({ ingredientItemId: itemRecipeLines.ingredientItemId })
        .from(itemRecipeLines)
        .where(eq(itemRecipeLines.recipeId, cr.id));
      for (const l of lines) queue.push(l.ingredientItemId);
    }
  }
  return false;
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Auto-links unmapped or unlinked POS bill items matching the sellable dish to RECIPE mode.
 */
export async function autoMapPosItemsForRecipe(
  tx: DbTransaction,
  organizationId: string,
  sellableItemId: string,
  targetLocationId: string | null,
): Promise<number> {
  const [sellable] = await tx
    .select({ nameEn: items.nameEn })
    .from(items)
    .where(eq(items.id, sellableItemId))
    .limit(1);

  const normTitle = sellable?.nameEn ? normalizeDishTitle(sellable.nameEn) : "";
  const matchTarget = normTitle
    ? sql`(${posItemMappings.internalItemId} = ${sellableItemId} OR ${posItemMappings.normalizedTitle} = ${normTitle})`
    : eq(posItemMappings.internalItemId, sellableItemId);

  const locScope = targetLocationId
    ? sql`(${posItemMappings.locationId} IS NULL OR ${posItemMappings.locationId} = ${targetLocationId})`
    : sql`TRUE`;

  const updatedMappings = await tx
    .update(posItemMappings)
    .set({
      stockMode: "RECIPE",
      internalItemId: sellableItemId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(posItemMappings.organizationId, organizationId),
        eq(posItemMappings.isActive, true),
        locScope,
        matchTarget,
        sql`(${posItemMappings.stockMode} = 'UNMAPPED' OR (${posItemMappings.stockMode} = 'RECIPE' AND ${posItemMappings.internalItemId} IS NULL))`,
      ),
    )
    .returning({ id: posItemMappings.id });

  return updatedMappings.length;
}
