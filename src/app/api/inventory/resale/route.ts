import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { inventoryLedger, items, posItemMappings, vendorItems, vendors } from "@/db/schema";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import {
  computeBusinessDate,
  getLatestBalancesMap,
  isValidUuid,
} from "@/domains/inventory/ledger-core";
import { ensureDirectResaleVendorItem } from "@/domains/inventory/mapping.service";
import { getEffectiveInventorySettings } from "@/domains/inventory/settings.service";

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
    permission: inventoryPermissions.read,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const settings = await getEffectiveInventorySettings(organizationId, locationId);
  const businessDate = computeBusinessDate(new Date(), settings.businessDayStartTime);

  const [directMappings, balancesMap, todayMovements, vendorList] = await Promise.all([
    db
      .select({
        mappingId: posItemMappings.id,
        externalTitle: posItemMappings.externalTitle,
        productGroupName: posItemMappings.productGroupName,
        internalItemId: posItemMappings.internalItemId,
        vendorItemId: posItemMappings.vendorItemId,
        lastPrice: posItemMappings.lastPrice,
        soldQty30d: posItemMappings.soldQty30d,
        itemName: items.nameEn,
        unit: items.unit,
        purchaseUnit: items.purchaseUnit,
        purchaseUnitConversion: items.purchaseUnitConversion,
        baseMinStock: items.baseMinStock,
        targetStock: items.targetStock,
        vendorId: vendorItems.vendorId,
        vendorName: vendors.name,
        lastRate: vendorItems.lastRate,
        minimumStock: vendorItems.minimumStock,
        normalQuantity: vendorItems.normalQuantity,
      })
      .from(posItemMappings)
      .leftJoin(items, eq(posItemMappings.internalItemId, items.id))
      .leftJoin(vendorItems, eq(posItemMappings.vendorItemId, vendorItems.id))
      .leftJoin(vendors, eq(vendorItems.vendorId, vendors.id))
      .where(
        and(
          eq(posItemMappings.organizationId, organizationId),
          eq(posItemMappings.stockMode, "DIRECT"),
          eq(posItemMappings.isActive, true),
          sql`(${posItemMappings.locationId} IS NULL OR ${posItemMappings.locationId} = ${locationId})`,
        ),
      ),
    getLatestBalancesMap(organizationId, locationId),
    db
      .select({
        vendorItemId: inventoryLedger.vendorItemId,
        receiptToday: sql<string>`COALESCE(SUM(CASE WHEN ${inventoryLedger.eventType} = 'RECEIPT' THEN ${inventoryLedger.quantityChange} ELSE 0 END), 0)`,
        soldToday: sql<string>`COALESCE(SUM(CASE WHEN ${inventoryLedger.eventType} = 'SALE_DEDUCTION' THEN ABS(${inventoryLedger.quantityChange}) WHEN ${inventoryLedger.eventType} = 'SALE_REVERSAL' THEN -ABS(${inventoryLedger.quantityChange}) ELSE 0 END), 0)`,
      })
      .from(inventoryLedger)
      .where(
        and(
          eq(inventoryLedger.organizationId, organizationId),
          eq(inventoryLedger.locationId, locationId),
          eq(inventoryLedger.businessDate, businessDate),
        ),
      )
      .groupBy(inventoryLedger.vendorItemId),
    db
      .select({ id: vendors.id, name: vendors.name })
      .from(vendors)
      .where(
        and(
          eq(vendors.organizationId, organizationId),
          eq(vendors.locationId, locationId),
          eq(vendors.isActive, true),
        ),
      ),
  ]);

  const movMap = new Map(todayMovements.map((m) => [m.vendorItemId, m]));

  const resaleItems = directMappings.map((d) => {
    const balance = d.vendorItemId ? (balancesMap.get(d.vendorItemId) ?? 0) : 0;
    const mov = d.vendorItemId ? movMap.get(d.vendorItemId) : undefined;
    const minStock = Number(d.minimumStock || d.baseMinStock || 0);
    return {
      ...d,
      sellingPrice: d.lastPrice !== null ? Number(d.lastPrice) : 0,
      soldQty30d: Number(d.soldQty30d || 0),
      purchaseCost: Number(d.lastRate || 0),
      currentBalance: Number(balance.toFixed(4)),
      receiptToday: Number(mov?.receiptToday || 0),
      soldToday: Number(mov?.soldToday || 0),
      minimumStock: minStock,
      normalQuantity: Number(d.normalQuantity || d.targetStock || 0),
      isLinkedToVendor: Boolean(d.vendorItemId),
      isLowStock: minStock > 0 && balance <= minStock,
    };
  });

  return NextResponse.json({
    businessDate,
    items: resaleItems,
    vendors: vendorList,
  });
}

const configureResaleSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
  mappingId: z.string().uuid(),
  vendorId: z.string().uuid(),
  unitOfMeasure: z.string().trim().min(1).default("Bottle"),
  purchaseUnit: z.string().trim().optional().nullable(),
  purchaseUnitConversion: z.number().positive().optional().nullable(),
  purchaseCost: z.number().nonnegative().optional().nullable(),
  minimumStock: z.number().nonnegative().optional().nullable(),
  normalQuantity: z.number().nonnegative().optional().nullable(),
});

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = configureResaleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid resale config", details: parsed.error.flatten() }, { status: 400 });
  }

  const p = parsed.data;
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: p.locationId,
    permission: inventoryPermissions.mappingWrite,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const [mapping] = await db
    .select()
    .from(posItemMappings)
    .where(and(eq(posItemMappings.id, p.mappingId), eq(posItemMappings.organizationId, p.organizationId)))
    .limit(1);

  if (!mapping) return NextResponse.json({ error: "Mapping not found" }, { status: 404 });

  let itemId = mapping.internalItemId;
  if (!itemId) {
    const [newItem] = await db
      .insert(items)
      .values({
        organizationId: p.organizationId,
        locationId: p.locationId,
        nameEn: mapping.externalTitle,
        nameTa: mapping.externalTitle,
        nameHi: mapping.externalTitle,
        currentPrice: mapping.lastPrice || String(p.purchaseCost ?? 0),
        maxPrice: mapping.lastPrice || String(p.purchaseCost ?? 0),
        unit: p.unitOfMeasure,
        purchaseUnit: p.purchaseUnit ?? null,
        purchaseUnitConversion: p.purchaseUnitConversion ? String(p.purchaseUnitConversion) : null,
        baseMinStock: String(p.minimumStock ?? 0),
        targetStock: p.normalQuantity !== undefined && p.normalQuantity !== null ? String(p.normalQuantity) : null,
        itemType: "PRODUCT",
        isTrackable: true,
        isInventoryTracked: true,
        isActive: true,
      })
      .returning({ id: items.id });
    itemId = newItem.id;
  }

  const vi = await ensureDirectResaleVendorItem({
    organizationId: p.organizationId,
    locationId: p.locationId,
    itemId,
    vendorId: p.vendorId,
    unitOfMeasure: p.unitOfMeasure,
    lastRate: p.purchaseCost ?? null,
    minimumStock: p.minimumStock ?? null,
    normalQuantity: p.normalQuantity ?? null,
    purchaseUnit: p.purchaseUnit ?? null,
    purchaseUnitConversion: p.purchaseUnitConversion ?? null,
  });

  await db
    .update(posItemMappings)
    .set({
      stockMode: "DIRECT",
      internalItemId: itemId,
      vendorItemId: vi.id,
      updatedAt: new Date(),
    })
    .where(eq(posItemMappings.id, mapping.id));

  return NextResponse.json({ success: true, vendorItem: vi });
}
