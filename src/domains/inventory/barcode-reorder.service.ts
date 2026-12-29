import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  inventoryLedger,
  itemBarcodes,
  itemReorderRules,
  items,
  purchaseOrderLines,
  purchaseOrders,
  vendorItems,
  vendors,
} from "@/db/schema";
import { authorizeInventoryOperation } from "@/lib/authorization";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export async function assignItemBarcode(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    itemId: string;
    barcode: string;
    label?: string;
  },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "inventory.items:write",
  });
  if (!allowed) throw new PlatformServiceError("Missing inventory.items:write permission", "FORBIDDEN");

  const code = input.barcode?.trim();
  if (!code || !input.itemId) {
    throw new PlatformServiceError("itemId and barcode are required", "VALIDATION_ERROR");
  }

  const [item] = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.id, input.itemId),
        eq(items.organizationId, input.organizationId),
        eq(items.locationId, input.locationId),
      ),
    );
  if (!item) throw new PlatformServiceError("Item not found in this location", "NOT_FOUND");

  const [created] = await db
    .insert(itemBarcodes)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      itemId: input.itemId,
      barcode: code,
      label: input.label?.trim() || null,
    })
    .onConflictDoUpdate({
      target: [itemBarcodes.organizationId, itemBarcodes.locationId, itemBarcodes.barcode],
      set: { itemId: input.itemId, label: input.label?.trim() || null },
    })
    .returning();

  return created;
}

export async function lookupItemByBarcode(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; barcode: string },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "inventory.items:read",
  });
  if (!allowed) throw new PlatformServiceError("Missing inventory.items:read permission", "FORBIDDEN");

  const code = input.barcode?.trim();
  if (!code) throw new PlatformServiceError("barcode is required", "VALIDATION_ERROR");

  const [found] = await db
    .select({
      barcodeId: itemBarcodes.id,
      barcode: itemBarcodes.barcode,
      label: itemBarcodes.label,
      itemId: items.id,
      nameEn: items.nameEn,
      unit: items.unit,
      currentPrice: items.currentPrice,
    })
    .from(itemBarcodes)
    .innerJoin(items, eq(itemBarcodes.itemId, items.id))
    .where(
      and(
        eq(itemBarcodes.organizationId, input.organizationId),
        eq(itemBarcodes.locationId, input.locationId),
        eq(itemBarcodes.barcode, code),
      ),
    )
    .limit(1);

  if (!found) throw new PlatformServiceError("Barcode not found", "NOT_FOUND");
  return found;
}

export async function listItemBarcodes(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "inventory.items:read",
  });
  if (!allowed) throw new PlatformServiceError("Missing inventory.items:read permission", "FORBIDDEN");

  return db
    .select({
      id: itemBarcodes.id,
      barcode: itemBarcodes.barcode,
      label: itemBarcodes.label,
      itemId: items.id,
      itemName: items.nameEn,
      unit: items.unit,
    })
    .from(itemBarcodes)
    .innerJoin(items, eq(itemBarcodes.itemId, items.id))
    .where(
      and(
        eq(itemBarcodes.organizationId, input.organizationId),
        eq(itemBarcodes.locationId, input.locationId),
      ),
    )
    .orderBy(desc(itemBarcodes.createdAt))
    .limit(200);
}

export async function upsertReorderRule(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    itemId: string;
    preferredVendorId?: string | null;
    minQty: number | string;
    reorderQty: number | string;
    maxQty?: number | string | null;
    autoCreateDraftPo?: boolean;
  },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "inventory.settings:update",
  });
  if (!allowed) throw new PlatformServiceError("Missing inventory.settings:update permission", "FORBIDDEN");

  const [rule] = await db
    .insert(itemReorderRules)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      itemId: input.itemId,
      preferredVendorId: input.preferredVendorId || null,
      minQty: String(input.minQty),
      reorderQty: String(input.reorderQty),
      maxQty: input.maxQty != null ? String(input.maxQty) : null,
      autoCreateDraftPo: input.autoCreateDraftPo ?? true,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: [
        itemReorderRules.organizationId,
        itemReorderRules.locationId,
        itemReorderRules.itemId,
      ],
      set: {
        preferredVendorId: input.preferredVendorId || null,
        minQty: String(input.minQty),
        reorderQty: String(input.reorderQty),
        maxQty: input.maxQty != null ? String(input.maxQty) : null,
        autoCreateDraftPo: input.autoCreateDraftPo ?? true,
        updatedAt: new Date(),
      },
    })
    .returning();

  return rule;
}

export async function listReorderRules(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "inventory.items:read",
  });
  if (!allowed) throw new PlatformServiceError("Missing inventory.items:read permission", "FORBIDDEN");

  return db
    .select({
      id: itemReorderRules.id,
      itemId: itemReorderRules.itemId,
      itemName: items.nameEn,
      unit: items.unit,
      preferredVendorId: itemReorderRules.preferredVendorId,
      vendorName: vendors.name,
      minQty: itemReorderRules.minQty,
      reorderQty: itemReorderRules.reorderQty,
      maxQty: itemReorderRules.maxQty,
      autoCreateDraftPo: itemReorderRules.autoCreateDraftPo,
      lastTriggeredAt: itemReorderRules.lastTriggeredAt,
    })
    .from(itemReorderRules)
    .innerJoin(items, eq(itemReorderRules.itemId, items.id))
    .leftJoin(vendors, eq(itemReorderRules.preferredVendorId, vendors.id))
    .where(
      and(
        eq(itemReorderRules.organizationId, input.organizationId),
        eq(itemReorderRules.locationId, input.locationId),
        eq(itemReorderRules.isActive, true),
      ),
    );
}

export async function evaluateAndGenerateAutoPOs(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  if (!actor?.id) throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: input.organizationId,
    locationId: input.locationId,
    permission: "purchasing.orders:write",
  });
  if (!allowed) throw new PlatformServiceError("Missing purchasing.orders:write permission", "FORBIDDEN");

  const rules = await db
    .select({
      ruleId: itemReorderRules.id,
      itemId: itemReorderRules.itemId,
      preferredVendorId: itemReorderRules.preferredVendorId,
      minQty: itemReorderRules.minQty,
      reorderQty: itemReorderRules.reorderQty,
      currentPrice: items.currentPrice,
    })
    .from(itemReorderRules)
    .innerJoin(items, eq(itemReorderRules.itemId, items.id))
    .where(
      and(
        eq(itemReorderRules.organizationId, input.organizationId),
        eq(itemReorderRules.locationId, input.locationId),
        eq(itemReorderRules.isActive, true),
        eq(itemReorderRules.autoCreateDraftPo, true),
      ),
    );

  const stockRows = await db
    .select({
      itemId: vendorItems.itemId,
      qty: sql<string>`coalesce(sum(${inventoryLedger.quantityChange}), 0)`,
    })
    .from(inventoryLedger)
    .innerJoin(vendorItems, eq(inventoryLedger.vendorItemId, vendorItems.id))
    .where(
      and(
        eq(inventoryLedger.organizationId, input.organizationId),
        eq(inventoryLedger.locationId, input.locationId),
      ),
    )
    .groupBy(vendorItems.itemId);

  const stockMap = new Map(stockRows.map((r) => [r.itemId, Number(r.qty || 0)]));

  const byVendor = new Map<
    string,
    Array<{ ruleId: string; itemId: string; qty: number; unitPrice: number }>
  >();

  for (const rule of rules) {
    if (!rule.preferredVendorId) continue;
    const currentStock = stockMap.get(rule.itemId) ?? 0;
    if (currentStock <= Number(rule.minQty)) {
      const list = byVendor.get(rule.preferredVendorId) ?? [];
      list.push({
        ruleId: rule.ruleId,
        itemId: rule.itemId,
        qty: Number(rule.reorderQty),
        unitPrice: Number(rule.currentPrice || 0),
      });
      byVendor.set(rule.preferredVendorId, list);
    }
  }

  const createdPoIds: string[] = [];
  for (const [vendorId, lines] of byVendor.entries()) {
    const totalAmount = lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
    const poNumber = `AUTO-PO-${Date.now().toString().slice(-6)}`;
    const [po] = await db
      .insert(purchaseOrders)
      .values({
        organizationId: input.organizationId,
        locationId: input.locationId,
        vendorId,
        poNumber,
        status: "draft",
        totalAmount: totalAmount.toFixed(2),
        createdByUserId: actor.id,
      })
      .returning({ id: purchaseOrders.id });

    for (const l of lines) {
      await db.insert(purchaseOrderLines).values({
        poId: po.id,
        itemId: l.itemId,
        orderedQuantity: String(l.qty),
        unitRate: l.unitPrice.toFixed(2),
      });
      await db
        .update(itemReorderRules)
        .set({ lastTriggeredAt: new Date() })
        .where(eq(itemReorderRules.id, l.ruleId));
    }

    createdPoIds.push(po.id);
  }

  return { createdPoIds, count: createdPoIds.length };
}
