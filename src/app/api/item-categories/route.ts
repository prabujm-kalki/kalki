import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { itemCategories, itemSubcategories, items } from "@/db/schema";
import { requireAuthenticatedUser, loadAuthorizationGrants } from "@/lib/authorization";
import { eq, and, ilike } from "drizzle-orm";
import { headers } from "next/headers";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const orgId = searchParams.get('organizationId');
    const categoryType = searchParams.get('categoryType'); // 'PROCUREMENT' | 'MENU' | 'ALL'
    if (!orgId) return NextResponse.json({ error: "organizationId is required" }, { status: 400 });

    const conditions = [
      eq(itemCategories.organizationId, orgId),
      eq(itemCategories.isActive, true)
    ];

    if (categoryType && categoryType !== 'ALL') {
      conditions.push(eq(itemCategories.categoryType, categoryType));
    }

    const categories = await db
      .select()
      .from(itemCategories)
      .where(and(...conditions))
      .orderBy(itemCategories.name);

    return NextResponse.json(categories);
  } catch (error: any) {
    console.error("GET /api/item-categories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { name, code, organizationId, categoryType } = body;
    const trimmedName = typeof name === "string" ? name.trim() : "";
    const resolvedType = categoryType === "MENU" ? "MENU" : "PROCUREMENT";

    if (!trimmedName || !organizationId) {
      return NextResponse.json({ error: "Name and organizationId are required" }, { status: 400 });
    }

    const existing = await db
      .select({ id: itemCategories.id })
      .from(itemCategories)
      .where(
        and(
          eq(itemCategories.organizationId, organizationId),
          eq(itemCategories.isActive, true),
          ilike(itemCategories.name, trimmedName)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json({ error: `Category "${trimmedName}" already exists` }, { status: 409 });
    }

    const [newCategory] = await db
      .insert(itemCategories)
      .values({
        organizationId,
        name: trimmedName,
        code: code || null,
        categoryType: resolvedType,
      })
      .returning();

    return NextResponse.json(newCategory);
  } catch (error: any) {
    console.error("POST /api/item-categories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const orgId = searchParams.get("organizationId");

    if (!id || !orgId) {
      return NextResponse.json({ error: "id and organizationId are required" }, { status: 400 });
    }

    const subcats = await db
      .select({ id: itemSubcategories.id })
      .from(itemSubcategories)
      .where(and(eq(itemSubcategories.categoryId, id), eq(itemSubcategories.isActive, true)))
      .limit(1);

    if (subcats.length > 0) {
      return NextResponse.json(
        { error: "Cannot delete category: it has subcategories mapped to it." },
        { status: 409 }
      );
    }

    const mappedItems = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.categoryId, id))
      .limit(1);

    if (mappedItems.length > 0) {
      return NextResponse.json(
        { error: "Cannot delete category: it has items or transactions mapped to it." },
        { status: 409 }
      );
    }

    await db
      .delete(itemCategories)
      .where(and(eq(itemCategories.id, id), eq(itemCategories.organizationId, orgId)));

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/item-categories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
