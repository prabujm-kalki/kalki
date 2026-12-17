import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { itemRecipeLines, itemRecipes, items } from "@/db/schema";
import { requireAuthenticatedUser, authorizeEmployeeOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";

const upsertRecipeSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
  sellableItemId: z.string().uuid(),
  name: z.string().trim().min(1).max(200).default("Standard Recipe"),
  yieldQuantity: z.number().positive().default(1),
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

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!organizationId || !locationId) {
    return NextResponse.json({ error: "organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeEmployeeOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.view,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    const recipes = await db
      .select({
        id: itemRecipes.id,
        sellableItemId: itemRecipes.sellableItemId,
        sellableItemName: items.nameEn,
        name: itemRecipes.name,
        yieldQuantity: itemRecipes.yieldQuantity,
        isActive: itemRecipes.isActive,
      })
      .from(itemRecipes)
      .innerJoin(items, eq(itemRecipes.sellableItemId, items.id))
      .where(
        and(
          eq(itemRecipes.organizationId, organizationId),
          eq(itemRecipes.locationId, locationId),
          eq(itemRecipes.isActive, true),
        ),
      );

    const result = await Promise.all(
      recipes.map(async (r) => {
        const lines = await db
          .select({
            id: itemRecipeLines.id,
            ingredientItemId: itemRecipeLines.ingredientItemId,
            ingredientName: items.nameEn,
            vendorItemId: itemRecipeLines.vendorItemId,
            quantity: itemRecipeLines.quantity,
            unit: itemRecipeLines.unit,
            wastagePercent: itemRecipeLines.wastagePercent,
            notes: itemRecipeLines.notes,
          })
          .from(itemRecipeLines)
          .innerJoin(items, eq(itemRecipeLines.ingredientItemId, items.id))
          .where(eq(itemRecipeLines.recipeId, r.id));

        return { ...r, lines };
      }),
    );

    return NextResponse.json({ recipes: result });
  } catch (err) {
    console.error("GET /api/inventory/recipes error:", err);
    return NextResponse.json({ recipes: [], warning: "Recipes table not initialized yet" });
  }
}

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = upsertRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid recipe payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const { organizationId, locationId, sellableItemId, name, yieldQuantity, lines } = parsed.data;

  const allowed = await authorizeEmployeeOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.create,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  // Deactivate any existing active recipe for this sellable item at this location
  await db
    .update(itemRecipes)
    .set({ isActive: false, updatedAt: new Date() })
    .where(
      and(
        eq(itemRecipes.organizationId, organizationId),
        eq(itemRecipes.locationId, locationId),
        eq(itemRecipes.sellableItemId, sellableItemId),
        eq(itemRecipes.isActive, true),
      ),
    );

  const [recipe] = await db
    .insert(itemRecipes)
    .values({
      organizationId,
      locationId,
      sellableItemId,
      name,
      yieldQuantity: String(yieldQuantity),
      isActive: true,
    })
    .returning();

  await db.insert(itemRecipeLines).values(
    lines.map((l) => ({
      recipeId: recipe.id,
      ingredientItemId: l.ingredientItemId,
      vendorItemId: l.vendorItemId ?? null,
      quantity: String(l.quantity),
      unit: l.unit,
      wastagePercent: String(l.wastagePercent),
      notes: l.notes ?? null,
    })),
  );

  return NextResponse.json({ recipe }, { status: 201 });
}
