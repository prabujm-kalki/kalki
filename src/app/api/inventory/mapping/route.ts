import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { items, posItemMappings } from "@/db/schema";
import { posStockModes } from "@/db/schema/inventory";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid, normalizeDishTitle } from "@/domains/inventory/ledger-core";
import {
  ensureDirectResaleVendorItem,
  findSimilarPosMappings,
  listPosMappings,
  syncPosDishesFromTMBill,
} from "@/domains/inventory/mapping.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");
  const checkSimilar = searchParams.get("checkSimilar");

  if (!isValidUuid(organizationId)) {
    return NextResponse.json({ error: "Valid organizationId is required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId: isValidUuid(locationId) ? locationId : null,
    allowOrgLevel: !isValidUuid(locationId),
    permission: inventoryPermissions.mappingRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  if (checkSimilar) {
    const similar = await findSimilarPosMappings(organizationId, checkSimilar);
    return NextResponse.json({ similar });
  }

  const data = await listPosMappings({
    organizationId,
    locationId: isValidUuid(locationId) ? locationId : null,
    stockMode: searchParams.get("stockMode"),
    search: searchParams.get("search"),
    group: searchParams.get("group"),
  });

  return NextResponse.json(data);
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SYNC_TMBILL"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid().nullable().optional(),
    applyOrgWide: z.boolean().optional().default(true),
  }),
  z.object({
    action: z.literal("CREATE_MANUAL"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    applyOrgWide: z.boolean().optional().default(true),
    externalTitle: z.string().trim().min(1).max(200),
    productGroupName: z.string().trim().max(120).optional().nullable(),
    stockMode: z.enum(posStockModes).default("RECIPE"),
    price: z.number().nonnegative().optional().default(0),
    unit: z.string().trim().min(1).optional().default("NOS"),
    internalItemId: z.string().uuid().optional().nullable(),
    vendorId: z.string().uuid().optional().nullable(),
    purchaseUnit: z.string().trim().optional().nullable(),
    purchaseUnitConversion: z.number().positive().optional().nullable(),
    minimumStock: z.number().nonnegative().optional().nullable(),
    normalQuantity: z.number().nonnegative().optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
  }),
  z.object({
    action: z.literal("UPDATE_MAPPING"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    mappingId: z.string().uuid(),
    stockMode: z.enum(posStockModes),
    internalItemId: z.string().uuid().optional().nullable(),
    createMasterItemIfMissing: z.boolean().optional().default(true),
    vendorId: z.string().uuid().optional().nullable(),
    unitOfMeasure: z.string().trim().min(1).optional(),
    purchaseUnit: z.string().trim().optional().nullable(),
    purchaseUnitConversion: z.number().positive().optional().nullable(),
    lastRate: z.number().nonnegative().optional().nullable(),
    minimumStock: z.number().nonnegative().optional().nullable(),
    normalQuantity: z.number().nonnegative().optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
  }),
  z.object({
    action: z.literal("BULK_SET_MODE"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid().optional(),
    mappingIds: z.array(z.string().uuid()).min(1),
    stockMode: z.enum(posStockModes),
  }),
  z.object({
    action: z.literal("AUTO_APPLY_SUGGESTIONS"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid().optional(),
    onlyNoneCharges: z.boolean().optional().default(true),
  }),
]);

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid mapping payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const authLoc = "locationId" in payload && payload.locationId ? payload.locationId : null;
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: payload.organizationId,
    locationId: authLoc,
    allowOrgLevel: !authLoc,
    permission: inventoryPermissions.mappingWrite,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    if (payload.action === "SYNC_TMBILL") {
      const summary = await syncPosDishesFromTMBill({
        organizationId: payload.organizationId,
        locationId: payload.applyOrgWide ? null : (payload.locationId ?? null),
      });
      return NextResponse.json({ success: true, summary });
    }

    if (payload.action === "CREATE_MANUAL") {
      const norm = normalizeDishTitle(payload.externalTitle);
      let internalItemId = payload.internalItemId ?? null;

      if (!internalItemId && payload.stockMode !== "NONE") {
        const [existingItem] = await db
          .select({ id: items.id })
          .from(items)
          .where(and(eq(items.organizationId, payload.organizationId), eq(items.nameEn, payload.externalTitle)))
          .limit(1);

        if (existingItem) {
          internalItemId = existingItem.id;
        } else {
          const [createdItem] = await db
            .insert(items)
            .values({
              organizationId: payload.organizationId,
              locationId: payload.locationId,
              nameEn: payload.externalTitle,
              nameTa: payload.externalTitle,
              nameHi: payload.externalTitle,
              currentPrice: String(payload.price || 0),
              maxPrice: String(payload.price || 0),
              unit: payload.unit,
              purchaseUnit: payload.purchaseUnit ?? null,
              purchaseUnitConversion: payload.purchaseUnitConversion ? String(payload.purchaseUnitConversion) : null,
              baseMinStock: String(payload.minimumStock ?? 0),
              targetStock: payload.normalQuantity !== undefined && payload.normalQuantity !== null ? String(payload.normalQuantity) : null,
              itemType: payload.stockMode === "DIRECT" ? "PRODUCT" : "MENU_ITEM",
              isTrackable: true,
              isInventoryTracked: true,
              isActive: true,
            })
            .returning({ id: items.id });
          internalItemId = createdItem.id;
        }
      }

      let vendorItemId: string | null = null;
      if (payload.stockMode === "DIRECT" && internalItemId && payload.vendorId) {
        const vi = await ensureDirectResaleVendorItem({
          organizationId: payload.organizationId,
          locationId: payload.locationId,
          itemId: internalItemId,
          vendorId: payload.vendorId,
          unitOfMeasure: payload.unit,
          minimumStock: payload.minimumStock ?? null,
          normalQuantity: payload.normalQuantity ?? null,
          purchaseUnit: payload.purchaseUnit ?? null,
          purchaseUnitConversion: payload.purchaseUnitConversion ?? null,
        });
        vendorItemId = vi.id;
      }

      const [mapping] = await db
        .insert(posItemMappings)
        .values({
          organizationId: payload.organizationId,
          locationId: payload.applyOrgWide ? null : payload.locationId,
          providerName: "TMBILL",
          externalItemId: null,
          externalTitle: payload.externalTitle,
          normalizedTitle: norm,
          productGroupName: payload.productGroupName ?? "Manual",
          internalItemId,
          vendorItemId,
          stockMode: payload.stockMode,
          isManual: true,
          isActive: true,
          lastPrice: payload.price ? String(payload.price) : null,
          notes: payload.notes ?? null,
        })
        .returning();

      return NextResponse.json({ success: true, mapping }, { status: 201 });
    }

    if (payload.action === "UPDATE_MAPPING") {
      const [existing] = await db
        .select()
        .from(posItemMappings)
        .where(
          and(
            eq(posItemMappings.id, payload.mappingId),
            eq(posItemMappings.organizationId, payload.organizationId),
          ),
        )
        .limit(1);

      if (!existing) {
        return NextResponse.json({ error: "Mapping not found" }, { status: 404 });
      }

      let internalItemId = payload.internalItemId ?? existing.internalItemId;
      if (!internalItemId && payload.createMasterItemIfMissing && payload.stockMode !== "NONE") {
        const [newItem] = await db
          .insert(items)
          .values({
            organizationId: payload.organizationId,
            locationId: payload.locationId,
            nameEn: existing.externalTitle,
            nameTa: existing.externalTitle,
            nameHi: existing.externalTitle,
            currentPrice: existing.lastPrice || "0",
            maxPrice: existing.lastPrice || "0",
            unit: payload.unitOfMeasure || "NOS",
            itemType: payload.stockMode === "DIRECT" ? "PRODUCT" : "MENU_ITEM",
            isTrackable: true,
            isInventoryTracked: true,
            baseMinStock: String(payload.minimumStock ?? 0),
            targetStock:
              payload.normalQuantity !== undefined && payload.normalQuantity !== null
                ? String(payload.normalQuantity)
                : null,
            isActive: true,
          })
          .returning({ id: items.id });
        internalItemId = newItem.id;
      }

      let vendorItemId = existing.vendorItemId;
      if (payload.stockMode === "DIRECT" && internalItemId && payload.vendorId) {
        const vi = await ensureDirectResaleVendorItem({
          organizationId: payload.organizationId,
          locationId: payload.locationId,
          itemId: internalItemId,
          vendorId: payload.vendorId,
          unitOfMeasure: payload.unitOfMeasure,
          lastRate: payload.lastRate ?? null,
          minimumStock: payload.minimumStock ?? null,
          normalQuantity: payload.normalQuantity ?? null,
          purchaseUnit: payload.purchaseUnit ?? null,
          purchaseUnitConversion: payload.purchaseUnitConversion ?? null,
        });
        vendorItemId = vi.id;
      }

      const [updated] = await db
        .update(posItemMappings)
        .set({
          stockMode: payload.stockMode,
          internalItemId,
          vendorItemId: payload.stockMode === "DIRECT" ? vendorItemId : null,
          notes: payload.notes !== undefined ? payload.notes : existing.notes,
          updatedAt: new Date(),
        })
        .where(eq(posItemMappings.id, existing.id))
        .returning();

      return NextResponse.json({ success: true, mapping: updated });
    }

    if (payload.action === "BULK_SET_MODE") {
      await db
        .update(posItemMappings)
        .set({ stockMode: payload.stockMode, updatedAt: new Date() })
        .where(
          and(
            eq(posItemMappings.organizationId, payload.organizationId),
            inArray(posItemMappings.id, payload.mappingIds),
          ),
        );
      return NextResponse.json({ success: true, updatedCount: payload.mappingIds.length });
    }

    if (payload.action === "AUTO_APPLY_SUGGESTIONS") {
      const data = await listPosMappings({
        organizationId: payload.organizationId,
        locationId: payload.locationId ?? null,
        stockMode: "UNMAPPED",
      });
      let appliedCount = 0;
      for (const m of data.mappings) {
        if (m.suggestedMode === "NONE" || (!payload.onlyNoneCharges && m.suggestedMode === "DIRECT")) {
          await db
            .update(posItemMappings)
            .set({ stockMode: m.suggestedMode, updatedAt: new Date() })
            .where(eq(posItemMappings.id, m.id));
          appliedCount++;
        }
      }
      return NextResponse.json({ success: true, appliedCount });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    console.error("POST /api/inventory/mapping error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update mapping" },
      { status: 500 },
    );
  }
}
