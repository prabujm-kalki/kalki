import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { itemRecipeLines, itemRecipes, items, posItemMappings, vendorItems } from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid, normalizeDishTitle } from "@/domains/inventory/ledger-core";
import { convertQuantity } from "@/domains/inventory/uom";

const upsertRecipeSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid().nullable().optional(),
  applyOrgWide: z.boolean().optional().default(false),
  sellableItemId: z.string().uuid(),
  name: z.string().trim().min(1).max(200).default("Standard Recipe"),
  yieldQuantity: z.number().positive().default(1),
  isSubRecipe: z.boolean().optional().default(false),
  notes: z.string().max(1000).nullable().optional(),
  lines: z
    .array(
      z.object({
        ingredientItemId: z.string().uuid(),
        vendorItemId: z.string().uuid().nullable().optional(),
        quantity: z.number().positive(),
        unit: z.string().trim().min(1),
        wastagePercent: z.number().min(0).max(100).default(0),
        notes: z.string().optional(),
      }),
    )
    .min(1),
});

async function hasCircularReference(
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

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.recipesRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    const [recipes, allVi] = await Promise.all([
      db
        .select({
          id: itemRecipes.id,
          organizationId: itemRecipes.organizationId,
          locationId: itemRecipes.locationId,
          sellableItemId: itemRecipes.sellableItemId,
          sellableItemName: items.nameEn,
          sellingPrice: items.currentPrice,
          name: itemRecipes.name,
          yieldQuantity: itemRecipes.yieldQuantity,
          isSubRecipe: itemRecipes.isSubRecipe,
          version: itemRecipes.version,
          notes: itemRecipes.notes,
          isActive: itemRecipes.isActive,
          updatedAt: itemRecipes.updatedAt,
        })
        .from(itemRecipes)
        .innerJoin(items, eq(itemRecipes.sellableItemId, items.id))
        .where(
          and(
            eq(itemRecipes.organizationId, organizationId),
            eq(itemRecipes.isActive, true),
            sql`(${itemRecipes.locationId} IS NULL OR ${itemRecipes.locationId} = ${locationId})`,
          ),
        ),
      db
        .select({
          id: vendorItems.id,
          itemId: vendorItems.itemId,
          locationId: vendorItems.locationId,
          lastRate: vendorItems.lastRate,
          unitOfMeasure: vendorItems.unitOfMeasure,
        })
        .from(vendorItems)
        .where(and(eq(vendorItems.organizationId, organizationId), eq(vendorItems.isActive, true))),
    ]);

    const viRateMap = new Map<string, { id: string; lastRate: number; unit: string }>();
    for (const v of allVi) {
      if (!v.itemId) continue;
      const rate = Number(v.lastRate || 0);
      const prev = viRateMap.get(v.itemId);
      if (!prev || v.locationId === locationId || (rate > 0 && prev.lastRate <= 0)) {
        viRateMap.set(v.itemId, { id: v.id, lastRate: rate, unit: v.unitOfMeasure });
      }
    }

    const result = await Promise.all(
      recipes.map(async (r) => {
        const lines = await db
          .select({
            id: itemRecipeLines.id,
            ingredientItemId: itemRecipeLines.ingredientItemId,
            ingredientName: items.nameEn,
            storingUnit: items.unit,
            currentPrice: items.currentPrice,
            prepUnit: items.prepUnit,
            prepUnitConversion: items.prepUnitConversion,
            purchaseUnit: items.purchaseUnit,
            purchaseUnitConversion: items.purchaseUnitConversion,
            isTrackable: items.isTrackable,
            isInventoryTracked: items.isInventoryTracked,
            vendorItemId: itemRecipeLines.vendorItemId,
            quantity: itemRecipeLines.quantity,
            unit: itemRecipeLines.unit,
            wastagePercent: itemRecipeLines.wastagePercent,
            notes: itemRecipeLines.notes,
          })
          .from(itemRecipeLines)
          .innerJoin(items, eq(itemRecipeLines.ingredientItemId, items.id))
          .where(eq(itemRecipeLines.recipeId, r.id));

        const enrichedLines = lines.map((l) => {
          const vi = viRateMap.get(l.ingredientItemId);
          const unitCost = vi && vi.lastRate > 0 ? vi.lastRate : Number(l.currentPrice || 0);
          const qtyInStoring = convertQuantity(Number(l.quantity), l.unit, l.storingUnit, {
            baseUnit: l.storingUnit,
            prepUnit: l.prepUnit,
            prepUnitConversion: l.prepUnitConversion,
            purchaseUnit: l.purchaseUnit,
            purchaseUnitConversion: l.purchaseUnitConversion,
          });
          const wastageMult = 1 + (Number(l.wastagePercent) || 0) / 100;
          const lineCost = Number((qtyInStoring * wastageMult * unitCost).toFixed(2));
          return {
            ...l,
            unitCost,
            lineCost,
            hasVendorLink: Boolean(vi),
          };
        });

        const totalBatchCost = enrichedLines.reduce((sum, l) => sum + l.lineCost, 0);
        const yieldQty = Math.max(Number(r.yieldQuantity) || 1, 0.0001);
        const costPerPortion = Number((totalBatchCost / yieldQty).toFixed(2));
        const sellPrice = Number(r.sellingPrice || 0);
        const foodCostPct = sellPrice > 0 ? Number(((costPerPortion / sellPrice) * 100).toFixed(1)) : 0;

        return {
          ...r,
          scope: r.locationId ? "BRANCH" : "ORG_TEMPLATE",
          sellingPrice: sellPrice,
          totalBatchCost: Number(totalBatchCost.toFixed(2)),
          costPerPortion,
          foodCostPct,
          lines: enrichedLines,
        };
      }),
    );

    return NextResponse.json({ recipes: result });
  } catch (err) {
    console.error("GET /api/inventory/recipes error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load recipes" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = upsertRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recipe payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const {
    organizationId,
    locationId,
    applyOrgWide,
    sellableItemId,
    name,
    yieldQuantity,
    isSubRecipe,
    notes,
    lines,
  } = parsed.data;

  const targetLocationId = applyOrgWide ? null : (locationId ?? null);
  const authLoc = locationId ?? undefined;

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId: authLoc,
    allowOrgLevel: applyOrgWide,
    permission: inventoryPermissions.recipesCreate,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  // Prevent circular sub-recipe dependencies
  const circular = await hasCircularReference(
    organizationId,
    sellableItemId,
    lines.map((l) => l.ingredientItemId),
  );
  if (circular) {
    return NextResponse.json(
      { error: "Circular recipe dependency detected (a dish cannot contain itself directly or indirectly)." },
      { status: 400 },
    );
  }

  const recipe = await db.transaction(async (tx) => {
    const scopeCondition = targetLocationId
      ? eq(itemRecipes.locationId, targetLocationId)
      : sql`${itemRecipes.locationId} IS NULL`;

    const existingActive = await tx
      .select({ id: itemRecipes.id, version: itemRecipes.version })
      .from(itemRecipes)
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          scopeCondition,
          eq(itemRecipes.sellableItemId, sellableItemId),
          eq(itemRecipes.isActive, true),
        ),
      );

    const nextVersion = existingActive.reduce((max, r) => Math.max(max, r.version || 1), 0) + 1;

    if (existingActive.length > 0) {
      await tx
        .update(itemRecipes)
        .set({ isActive: false, updatedAt: new Date() })
        .where(
          and(
            eq(itemRecipes.organizationId, organizationId),
            scopeCondition,
            eq(itemRecipes.sellableItemId, sellableItemId),
            eq(itemRecipes.isActive, true),
          ),
        );
    }

    const [created] = await tx
      .insert(itemRecipes)
      .values({
        organizationId,
        locationId: targetLocationId,
        sellableItemId,
        outputItemId: isSubRecipe ? sellableItemId : null,
        name,
        yieldQuantity: String(yieldQuantity),
        isSubRecipe,
        version: nextVersion,
        notes: notes ?? null,
        createdBy: actor.id,
        isActive: true,
      })
      .returning();

    await tx.insert(itemRecipeLines).values(
      lines.map((l) => ({
        recipeId: created.id,
        ingredientItemId: l.ingredientItemId,
        vendorItemId: l.vendorItemId ?? null,
        quantity: String(l.quantity),
        unit: l.unit,
        wastagePercent: String(l.wastagePercent),
        notes: l.notes ?? null,
      })),
    );

    let autoMappedCount = 0;
    if (!isSubRecipe) {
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

      autoMappedCount = updatedMappings.length;
    }

    return { created, autoMappedCount };
  });

  return NextResponse.json({ recipe: recipe.created, autoMappedCount: recipe.autoMappedCount }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!isValidUuid(id) || !isValidUuid(organizationId)) {
    return NextResponse.json({ error: "Valid id and organizationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId: isValidUuid(locationId) ? locationId : null,
    allowOrgLevel: !isValidUuid(locationId),
    permission: inventoryPermissions.recipesDelete,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  await db
    .update(itemRecipes)
    .set({ isActive: false, updatedAt: new Date() })
    .where(and(eq(itemRecipes.id, id), eq(itemRecipes.organizationId, organizationId)));

  return NextResponse.json({ success: true });
}
