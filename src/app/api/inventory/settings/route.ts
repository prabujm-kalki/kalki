import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { items } from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import {
  getEffectiveInventorySettings,
  upsertInventorySettings,
  upsertInventorySettingsSchema,
} from "@/domains/inventory/settings.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!isValidUuid(organizationId)) {
    return NextResponse.json({ error: "Valid organizationId is required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId: isValidUuid(locationId) ? locationId : null,
    allowOrgLevel: !isValidUuid(locationId),
    permission: inventoryPermissions.settingsRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const loc = isValidUuid(locationId) ? locationId : null;
  const [settings, hygieneRows, duplicateRows] = await Promise.all([
    getEffectiveInventorySettings(organizationId, loc),
    db
      .select({
        id: items.id,
        nameEn: items.nameEn,
        itemType: items.itemType,
        unit: items.unit,
        isTrackable: items.isTrackable,
        isInventoryTracked: items.isInventoryTracked,
        locationId: items.locationId,
      })
      .from(items)
      .where(
        and(
          eq(items.organizationId, organizationId),
          eq(items.isActive, true),
          loc ? eq(items.locationId, loc) : sql`true`,
        ),
      )
      .orderBy(items.nameEn),
    db.execute<{ normName: string; cnt: number; units: string }>(sql`
      SELECT
        LOWER(REGEXP_REPLACE(TRIM(name_en), '\\s+', ' ', 'g')) AS "normName",
        COUNT(*)::int AS cnt,
        STRING_AGG(DISTINCT unit, ', ') AS units
      FROM items
      WHERE organization_id = ${organizationId} AND is_active = true
      GROUP BY LOWER(REGEXP_REPLACE(TRIM(name_en), '\\s+', ' ', 'g'))
      HAVING COUNT(*) > 1
      ORDER BY cnt DESC
      LIMIT 30
    `),
  ]);

  const untrackedRawMaterials = hygieneRows.filter(
    (i) => i.itemType === "RAW_MATERIAL" && (!i.isTrackable || !i.isInventoryTracked),
  );
  const trackedExpenses = hygieneRows.filter(
    (i) => i.itemType === "EXPENSE" && (i.isTrackable || i.isInventoryTracked),
  );
  const duplicates = Array.isArray((duplicateRows as any).rows)
    ? (duplicateRows as any).rows
    : (duplicateRows as any);

  return NextResponse.json({
    settings,
    hygiene: {
      untrackedRawMaterialsCount: untrackedRawMaterials.length,
      trackedExpensesCount: trackedExpenses.length,
      duplicateNamesCount: (duplicates ?? []).length,
      untrackedRawMaterials: untrackedRawMaterials.slice(0, 100),
      trackedExpenses,
      duplicates: duplicates ?? [],
    },
  });
}

export async function PUT(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();

  // Support quick hygiene flag update without duplicating endpoints
  if (body?.action === "UPDATE_ITEM_TRACKING") {
    const schema = z.object({
      action: z.literal("UPDATE_ITEM_TRACKING"),
      organizationId: z.string().uuid(),
      locationId: z.string().uuid().optional().nullable(),
      itemIds: z.array(z.string().uuid()).min(1),
      isTrackable: z.boolean(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid hygiene payload" }, { status: 400 });
    }
    const allowed = await authorizeInventoryOperation({
      userId: actor.id,
      organizationId: parsed.data.organizationId,
      locationId: parsed.data.locationId ?? null,
      allowOrgLevel: !parsed.data.locationId,
      permission: inventoryPermissions.settingsUpdate,
    });
    if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

    for (const id of parsed.data.itemIds) {
      await db
        .update(items)
        .set({
          isTrackable: parsed.data.isTrackable,
          isInventoryTracked: parsed.data.isTrackable,
          updatedAt: new Date(),
        })
        .where(and(eq(items.id, id), eq(items.organizationId, parsed.data.organizationId)));
    }
    return NextResponse.json({ success: true, updatedCount: parsed.data.itemIds.length });
  }

  const parsed = upsertInventorySettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: parsed.data.organizationId,
    locationId: parsed.data.locationId ?? null,
    allowOrgLevel: !parsed.data.locationId,
    permission: inventoryPermissions.settingsUpdate,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const settings = await upsertInventorySettings(parsed.data);
  return NextResponse.json({ settings });
}
