import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { itemRecipeLines, itemRecipes } from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import {
  mergeRecipeLines,
  scaleRecipeQuantity,
  type BulkRecipeLineInput,
} from "@/domains/inventory/recipe-bulk";
import {
  autoMapPosItemsForRecipe,
  hasCircularRecipeReference,
} from "@/domains/inventory/recipe-bulk-db";

const lineSchema = z.object({
  ingredientItemId: z.string().uuid(),
  vendorItemId: z.string().uuid().nullable().optional(),
  quantity: z.number().positive(),
  unit: z.string().trim().min(1),
  wastagePercent: z.number().min(0).max(100).default(0),
  notes: z.string().nullable().optional(),
});

const bulkRecipeSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid().nullable().optional(),
  applyOrgWide: z.boolean().optional().default(true),
  mode: z.enum(["APPEND", "REPLACE"]).default("APPEND"),
  recipeName: z.string().trim().min(1).max(200).default("Standard Recipe"),
  yieldQuantity: z.number().positive().default(1),
  isSubRecipe: z.boolean().optional().default(false),
  notes: z.string().max(1000).nullable().optional(),
  lines: z.array(lineSchema).min(1),
  targets: z
    .array(
      z.object({
        sellableItemId: z.string().uuid(),
        multiplier: z.number().positive().max(100).default(1),
        yieldQuantity: z.number().positive().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = bulkRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid bulk recipe payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const {
    organizationId,
    locationId,
    applyOrgWide,
    mode,
    recipeName,
    yieldQuantity,
    isSubRecipe,
    notes,
    lines,
    targets,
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

  const ingredientIds = lines.map((l) => l.ingredientItemId);
  for (const target of targets) {
    if (ingredientIds.includes(target.sellableItemId)) {
      return NextResponse.json(
        { error: "A dish cannot contain itself as an ingredient." },
        { status: 400 },
      );
    }
    const circular = await hasCircularRecipeReference(organizationId, target.sellableItemId, ingredientIds);
    if (circular) {
      return NextResponse.json(
        { error: "Circular recipe dependency detected for one of the selected dishes." },
        { status: 400 },
      );
    }
  }

  const summary = await db.transaction(async (tx) => {
    const scopeCondition = targetLocationId
      ? eq(itemRecipes.locationId, targetLocationId)
      : sql`${itemRecipes.locationId} IS NULL`;

    let createdCount = 0;
    let updatedCount = 0;
    let autoMappedCount = 0;

    for (const target of targets) {
      const existingActive = await tx
        .select({
          id: itemRecipes.id,
          version: itemRecipes.version,
          name: itemRecipes.name,
          yieldQuantity: itemRecipes.yieldQuantity,
          notes: itemRecipes.notes,
        })
        .from(itemRecipes)
        .where(
          and(
            eq(itemRecipes.organizationId, organizationId),
            scopeCondition,
            eq(itemRecipes.sellableItemId, target.sellableItemId),
            eq(itemRecipes.isActive, true),
          ),
        );

      let existingLines: BulkRecipeLineInput[] = [];
      if (mode === "APPEND" && existingActive.length > 0) {
        const prevLines = await tx
          .select({
            ingredientItemId: itemRecipeLines.ingredientItemId,
            vendorItemId: itemRecipeLines.vendorItemId,
            quantity: itemRecipeLines.quantity,
            unit: itemRecipeLines.unit,
            wastagePercent: itemRecipeLines.wastagePercent,
            notes: itemRecipeLines.notes,
          })
          .from(itemRecipeLines)
          .where(eq(itemRecipeLines.recipeId, existingActive[0].id));

        existingLines = prevLines.map((pl) => ({
          ingredientItemId: pl.ingredientItemId,
          vendorItemId: pl.vendorItemId,
          quantity: Number(pl.quantity) || 0,
          unit: pl.unit,
          wastagePercent: Number(pl.wastagePercent) || 0,
          notes: pl.notes,
        }));
      }

      const scaledIncoming: BulkRecipeLineInput[] = lines.map((l) => ({
        ingredientItemId: l.ingredientItemId,
        vendorItemId: l.vendorItemId ?? null,
        quantity: scaleRecipeQuantity(l.quantity, target.multiplier),
        unit: l.unit,
        wastagePercent: l.wastagePercent,
        notes: l.notes ?? null,
      }));

      const finalLines = mergeRecipeLines(existingLines, scaledIncoming, mode);
      const nextVersion = existingActive.reduce((max, r) => Math.max(max, r.version || 1), 0) + 1;

      if (existingActive.length > 0) {
        updatedCount += 1;
        await tx
          .update(itemRecipes)
          .set({ isActive: false, updatedAt: new Date() })
          .where(
            and(
              eq(itemRecipes.organizationId, organizationId),
              scopeCondition,
              eq(itemRecipes.sellableItemId, target.sellableItemId),
              eq(itemRecipes.isActive, true),
            ),
          );
      } else {
        createdCount += 1;
      }

      const effectiveName =
        mode === "APPEND" && existingActive[0]?.name ? existingActive[0].name : recipeName;
      const effectiveYield =
        target.yieldQuantity ??
        (mode === "APPEND" && existingActive[0]?.yieldQuantity
          ? Number(existingActive[0].yieldQuantity) || yieldQuantity
          : yieldQuantity);
      const effectiveNotes = notes ?? existingActive[0]?.notes ?? null;

      const [created] = await tx
        .insert(itemRecipes)
        .values({
          organizationId,
          locationId: targetLocationId,
          sellableItemId: target.sellableItemId,
          outputItemId: isSubRecipe ? target.sellableItemId : null,
          name: effectiveName,
          yieldQuantity: String(effectiveYield),
          isSubRecipe,
          version: nextVersion,
          notes: effectiveNotes,
          createdBy: actor.id,
          isActive: true,
        })
        .returning({ id: itemRecipes.id });

      await tx.insert(itemRecipeLines).values(
        finalLines.map((l) => ({
          recipeId: created.id,
          ingredientItemId: l.ingredientItemId,
          vendorItemId: l.vendorItemId ?? null,
          quantity: String(l.quantity),
          unit: l.unit,
          wastagePercent: String(l.wastagePercent),
          notes: l.notes ?? null,
        })),
      );

      if (!isSubRecipe) {
        autoMappedCount += await autoMapPosItemsForRecipe(
          tx,
          organizationId,
          target.sellableItemId,
          targetLocationId,
        );
      }
    }

    return {
      createdCount,
      updatedCount,
      totalProcessed: targets.length,
      autoMappedCount,
    };
  });

  return NextResponse.json(summary, { status: 201 });
}
