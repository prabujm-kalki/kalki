import { NextResponse } from "next/server";
import { db } from "@/db";
import { itemTypes, items } from "@/db/schema";
import { eq, and, ilike, desc, asc, sql } from "drizzle-orm";

const SYSTEM_ITEM_TYPES = [
  { code: "PRODUCT", name: "Product / Finished Good (Sales & Billing)", categoryType: "MENU" },
  { code: "MENU_ITEM", name: "Menu Item (POS / Kitchen)", categoryType: "MENU" },
  { code: "RAW_MATERIAL", name: "Raw Material / Ingredient", categoryType: "PROCUREMENT" },
  { code: "CONSUMABLE", name: "Consumable (Non-Recipe Physical Goods)", categoryType: "PROCUREMENT" },
  { code: "EXPENSE", name: "Operating Expense / Service (Non-Stock)", categoryType: "PROCUREMENT" },
] as const;

async function ensureSystemItemTypes(organizationId: string) {
  const existing = await db
    .select({ id: itemTypes.id })
    .from(itemTypes)
    .where(eq(itemTypes.organizationId, organizationId))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(itemTypes).values(
      SYSTEM_ITEM_TYPES.map((t) => ({
        organizationId,
        code: t.code,
        name: t.name,
        categoryType: t.categoryType,
        isSystem: true,
        isActive: true,
      }))
    );
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId");
    const activeOnly = searchParams.get("activeOnly") === "true";

    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    await ensureSystemItemTypes(organizationId);

    const conditions = [eq(itemTypes.organizationId, organizationId)];
    if (activeOnly) {
      conditions.push(eq(itemTypes.isActive, true));
    }

    const rows = await db
      .select()
      .from(itemTypes)
      .where(and(...conditions))
      .orderBy(desc(itemTypes.isSystem), asc(itemTypes.name));

    return NextResponse.json(rows);
  } catch (error) {
    console.error("GET /api/item-types error:", error);
    return NextResponse.json({ error: "Failed to fetch item types" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { organizationId, name, code, categoryType } = body;
    const trimmedName = typeof name === "string" ? name.trim() : "";

    if (!organizationId || !trimmedName) {
      return NextResponse.json({ error: "organizationId and name are required" }, { status: 400 });
    }

    await ensureSystemItemTypes(organizationId);

    const normalizedCode = (
      typeof code === "string" && code.trim()
        ? code.trim()
        : trimmedName
    )
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");

    if (!normalizedCode) {
      return NextResponse.json({ error: "Invalid item type code" }, { status: 400 });
    }

    const duplicate = await db
      .select({ id: itemTypes.id })
      .from(itemTypes)
      .where(
        and(
          eq(itemTypes.organizationId, organizationId),
          eq(itemTypes.code, normalizedCode)
        )
      )
      .limit(1);

    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Item type with code "${normalizedCode}" already exists` },
        { status: 409 }
      );
    }

    const duplicateName = await db
      .select({ id: itemTypes.id })
      .from(itemTypes)
      .where(
        and(
          eq(itemTypes.organizationId, organizationId),
          ilike(itemTypes.name, trimmedName)
        )
      )
      .limit(1);

    if (duplicateName.length > 0) {
      return NextResponse.json(
        { error: `Item type "${trimmedName}" already exists` },
        { status: 409 }
      );
    }

    const resolvedCategoryType = categoryType === "MENU" ? "MENU" : "PROCUREMENT";

    const [created] = await db
      .insert(itemTypes)
      .values({
        organizationId,
        code: normalizedCode,
        name: trimmedName,
        categoryType: resolvedCategoryType,
        isSystem: false,
        isActive: true,
      })
      .returning();

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("POST /api/item-types error:", error);
    return NextResponse.json({ error: "Failed to create item type" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { id, organizationId, name, categoryType, isActive } = body;

    if (!id || !organizationId) {
      return NextResponse.json({ error: "id and organizationId are required" }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(itemTypes)
      .where(and(eq(itemTypes.id, id), eq(itemTypes.organizationId, organizationId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Item type not found" }, { status: 404 });
    }

    const updates: Partial<typeof itemTypes.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof name === "string" && name.trim()) {
      updates.name = name.trim();
    }
    if (categoryType === "MENU" || categoryType === "PROCUREMENT") {
      updates.categoryType = categoryType;
    }
    if (typeof isActive === "boolean") {
      if (existing.isSystem && !isActive) {
        return NextResponse.json(
          { error: "System item types cannot be deactivated" },
          { status: 400 }
        );
      }
      updates.isActive = isActive;
    }

    const [updated] = await db
      .update(itemTypes)
      .set(updates)
      .where(and(eq(itemTypes.id, id), eq(itemTypes.organizationId, organizationId)))
      .returning();

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PUT /api/item-types error:", error);
    return NextResponse.json({ error: "Failed to update item type" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const organizationId = searchParams.get("organizationId");

    if (!id || !organizationId) {
      return NextResponse.json({ error: "id and organizationId are required" }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(itemTypes)
      .where(and(eq(itemTypes.id, id), eq(itemTypes.organizationId, organizationId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Item type not found" }, { status: 404 });
    }

    if (existing.isSystem) {
      return NextResponse.json(
        { error: "Built-in system item types cannot be deleted" },
        { status: 400 }
      );
    }

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(items)
      .where(
        and(
          eq(items.organizationId, organizationId),
          eq(items.itemType, existing.code)
        )
      );

    if (count > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete: ${count} item(s) are currently mapped to "${existing.name}". Reassign those items or deactivate this type instead.`,
        },
        { status: 409 }
      );
    }

    await db
      .delete(itemTypes)
      .where(and(eq(itemTypes.id, id), eq(itemTypes.organizationId, organizationId)));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/item-types error:", error);
    return NextResponse.json({ error: "Failed to delete item type" }, { status: 500 });
  }
}
