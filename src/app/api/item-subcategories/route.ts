import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { itemSubcategories, itemCategories, items } from "@/db/schema";
import { requireAuthenticatedUser, loadAuthorizationGrants } from "@/lib/authorization";
import { eq, and, ilike } from "drizzle-orm";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const categoryId = searchParams.get('categoryId');

    if (!categoryId) {
      return NextResponse.json({ error: "categoryId is required" }, { status: 400 });
    }

    const subcategories = await db
      .select()
      .from(itemSubcategories)
      .where(
        and(
          eq(itemSubcategories.categoryId, categoryId),
          eq(itemSubcategories.isActive, true)
        )
      )
      .orderBy(itemSubcategories.name);

    return NextResponse.json(subcategories);
  } catch (error: any) {
    console.error("GET /api/item-subcategories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { name, categoryId } = body;
    const trimmedName = typeof name === "string" ? name.trim() : "";

    if (!trimmedName || !categoryId) {
      return NextResponse.json({ error: "Name and categoryId are required" }, { status: 400 });
    }

    const parentCats = await db
      .select({ organizationId: itemCategories.organizationId })
      .from(itemCategories)
      .where(eq(itemCategories.id, categoryId))
      .limit(1);

    if (parentCats.length === 0) {
      return NextResponse.json({ error: "Parent category not found" }, { status: 404 });
    }

    const orgId = parentCats[0].organizationId;
    const existing = await db
      .select({ id: itemSubcategories.id, categoryName: itemCategories.name })
      .from(itemSubcategories)
      .innerJoin(itemCategories, eq(itemSubcategories.categoryId, itemCategories.id))
      .where(
        and(
          eq(itemCategories.organizationId, orgId),
          eq(itemSubcategories.isActive, true),
          ilike(itemSubcategories.name, trimmedName)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `Subcategory "${trimmedName}" already exists under "${existing[0].categoryName}"` },
        { status: 409 }
      );
    }

    const [newSubcategory] = await db
      .insert(itemSubcategories)
      .values({
        categoryId,
        name: trimmedName,
      })
      .returning();

    return NextResponse.json(newSubcategory);
  } catch (error: any) {
    console.error("POST /api/item-subcategories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }

    const mappedItems = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.subcategoryId, id))
      .limit(1);

    if (mappedItems.length > 0) {
      return NextResponse.json(
        { error: "Cannot delete subcategory: it has items mapped to it." },
        { status: 409 }
      );
    }

    await db.delete(itemSubcategories).where(eq(itemSubcategories.id, id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/item-subcategories error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
