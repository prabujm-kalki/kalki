import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  itemRecipes,
  items,
  posItemMappings,
  vendorItems,
  vendors,
  type PosStockMode,
} from "@/db/schema";
import {
  computeTitleSimilarity,
  normalizeBaseDishTitle,
  normalizeDishTitle,
  stripPosAccompanimentModifiers,
} from "./ledger-core";

export type SyncedDishSummary = {
  discovered: number;
  inserted: number;
  updated: number;
  autoPromotedManual: number;
};

/**
 * Pure helper to classify obvious non-stock TM Bill charge lines during initial suggestions.
 */
export function suggestStockModeForDish(title: string, productGroup?: string | null): PosStockMode {
  const n = normalizeDishTitle(title);
  if (
    /\b(ac charges?|hall charges?|advance|auto rent|delivery charges?|packing charges?|service charges?|discount|round off|tips?|catering advance|deposit)\b/.test(
      n,
    )
  ) {
    return "NONE";
  }
  if (
    /\b(sodas?|water bottles?|bisleri|mineral water|ice creams?|pepsi|coke|coca cola|sprite|fanta|thums up|thumbs up|7up|maaza|slice|frooti|bovonto|red bull|monster|cool drinks?|soft drinks?|petbottle|pet bottle|tetra)\b/.test(
      n,
    )
  ) {
    return "DIRECT";
  }
  if (productGroup && /\b(charges|fees|advance)\b/i.test(productGroup)) {
    return "NONE";
  }
  return "UNMAPPED";
}

/**
 * Pulls distinct dishes from `tmbill_order_items` into `pos_item_mappings`.
 * - Safe & idempotent (never overwrites user-configured RECIPE / DIRECT / NONE modes!).
 * - Auto-promotes manually pre-created dishes when their normalized title matches a newly synced TM Bill dish.
 * - Aggregates 30-day sold quantity & latest price for prioritization.
 */
export async function syncPosDishesFromTMBill(params: {
  organizationId: string;
  locationId?: string | null;
  providerName?: string;
}): Promise<SyncedDishSummary> {
  const { organizationId, locationId = null, providerName = "TMBILL" } = params;

  const locFilter = locationId ? sql`AND o.location_id = ${locationId}` : sql``;
  const rowsRes = await db.execute<{
    externalItemId: string;
    externalTitle: string;
    productGroupName: string | null;
    lastPrice: string | null;
    lastSeenAt: string | null;
    soldQty30d: string;
  }>(sql`
    SELECT
      oi.tmbill_item_id AS "externalItemId",
      MAX(oi.title) AS "externalTitle",
      COALESCE(
        MODE() WITHIN GROUP (ORDER BY NULLIF(TRIM(oi.product_group_name), ''))
          FILTER (
            WHERE LOWER(TRIM(COALESCE(oi.product_group_name, ''))) NOT IN (
              '', 'recommended', 'favourite', 'favorite', 'null', 'undefined'
            )
          ),
        MODE() WITHIN GROUP (ORDER BY NULLIF(TRIM(oi.product_group_name), ''))
      ) AS "productGroupName",
      MAX(oi.price)::text AS "lastPrice",
      MAX(o.order_date_time)::text AS "lastSeenAt",
      COALESCE(
        SUM(
          CASE
            WHEN o.order_date_time >= (NOW() - INTERVAL '30 days')
            THEN oi.quantity
            ELSE 0
          END
        ),
        0
      )::text AS "soldQty30d"
    FROM tmbill_order_items oi
    INNER JOIN tmbill_orders o ON o.id = oi.order_id
    WHERE o.organization_id = ${organizationId}
      ${locFilter}
    GROUP BY oi.tmbill_item_id, LOWER(REGEXP_REPLACE(TRIM(oi.title), '\\s+', ' ', 'g'))
  `);

  const discoveredRows = Array.isArray((rowsRes as any).rows)
    ? (rowsRes as any).rows
    : (rowsRes as any);

  const [existingMappings, orgItems] = await Promise.all([
    db
      .select()
      .from(posItemMappings)
      .where(
        and(
          eq(posItemMappings.organizationId, organizationId),
          eq(posItemMappings.providerName, providerName),
          locationId
            ? eq(posItemMappings.locationId, locationId)
            : isNull(posItemMappings.locationId),
        ),
      ),
    db
      .select({
        id: items.id,
        nameEn: items.nameEn,
        itemType: items.itemType,
        locationId: items.locationId,
      })
      .from(items)
      .where(and(eq(items.organizationId, organizationId), eq(items.isActive, true))),
  ]);

  const byExtIdAndNorm = new Map<string, typeof existingMappings[number]>();
  const manualByNorm = new Map<string, typeof existingMappings[number]>();
  for (const m of existingMappings) {
    if (m.externalItemId) {
      byExtIdAndNorm.set(`${m.externalItemId}::${m.normalizedTitle}`, m);
    } else if (m.isManual) {
      manualByNorm.set(m.normalizedTitle, m);
    }
  }

  const itemByNorm = new Map<string, typeof orgItems[number]>();
  for (const it of orgItems) {
    const norm = normalizeBaseDishTitle(it.nameEn);
    // Prefer matching locationId or MENU_ITEM
    const prev = itemByNorm.get(norm);
    if (
      !prev ||
      (locationId && it.locationId === locationId && prev.locationId !== locationId) ||
      (it.itemType === "MENU_ITEM" && prev.itemType !== "MENU_ITEM")
    ) {
      itemByNorm.set(norm, it);
    }
  }

  // Collapse accompaniment-only modifier variants (e.g. Veg Gravy / Non Veg Gravy / Sambar)
  // under the same base dish title so they don't create duplicate mappings.
  const aggregatedRows = new Map<
    string,
    {
      externalItemId: string;
      externalTitle: string;
      normalizedTitle: string;
      productGroupName: string | null;
      lastPrice: number | null;
      lastSeenAt: Date | null;
      soldQty30d: number;
    }
  >();

  for (const row of discoveredRows ?? []) {
    const strippedTitle = stripPosAccompanimentModifiers(row.externalTitle);
    const norm = normalizeDishTitle(strippedTitle);
    if (!strippedTitle || !norm) continue;
    const extId = row.externalItemId ? String(row.externalItemId) : "";
    const key = `${extId}::${norm}`;
    const lastPrice = row.lastPrice !== null ? Number(row.lastPrice) : null;
    const soldQty30d = Number(row.soldQty30d || 0);
    const lastSeenAt = row.lastSeenAt ? new Date(row.lastSeenAt) : null;

    const existingAgg = aggregatedRows.get(key);
    if (!existingAgg) {
      aggregatedRows.set(key, {
        externalItemId: extId,
        externalTitle: strippedTitle,
        normalizedTitle: norm,
        productGroupName: row.productGroupName ?? null,
        lastPrice,
        lastSeenAt,
        soldQty30d,
      });
    } else {
      existingAgg.soldQty30d += soldQty30d;
      if (lastSeenAt && (!existingAgg.lastSeenAt || lastSeenAt > existingAgg.lastSeenAt)) {
        existingAgg.lastSeenAt = lastSeenAt;
        if (lastPrice !== null) existingAgg.lastPrice = lastPrice;
      } else if (existingAgg.lastPrice === null && lastPrice !== null) {
        existingAgg.lastPrice = lastPrice;
      }
      if (!existingAgg.productGroupName && row.productGroupName) {
        existingAgg.productGroupName = row.productGroupName;
      }
    }
  }

  let inserted = 0;
  let updated = 0;
  let autoPromotedManual = 0;

  for (const row of aggregatedRows.values()) {
    const title = row.externalTitle;
    const norm = row.normalizedTitle;
    const extId = row.externalItemId;
    const key = `${extId}::${norm}`;
    const lastPrice = row.lastPrice;
    const soldQty30d = row.soldQty30d;
    const lastSeenAt = row.lastSeenAt;
    const matchedItem = itemByNorm.get(norm);

    const exactExisting = byExtIdAndNorm.get(key);
    if (exactExisting) {
      await db
        .update(posItemMappings)
        .set({
          externalTitle: title,
          productGroupName: row.productGroupName ?? exactExisting.productGroupName,
          lastPrice: lastPrice !== null ? lastPrice.toFixed(2) : exactExisting.lastPrice,
          soldQty30d: soldQty30d.toFixed(3),
          lastSeenAt: lastSeenAt ?? exactExisting.lastSeenAt,
          internalItemId: exactExisting.internalItemId ?? matchedItem?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(posItemMappings.id, exactExisting.id));
      updated++;
      continue;
    }

    const manualMatch = manualByNorm.get(norm);
    if (manualMatch) {
      await db
        .update(posItemMappings)
        .set({
          externalItemId: extId || null,
          externalTitle: title,
          productGroupName: row.productGroupName ?? manualMatch.productGroupName,
          lastPrice: lastPrice !== null ? lastPrice.toFixed(2) : manualMatch.lastPrice,
          soldQty30d: soldQty30d.toFixed(3),
          lastSeenAt: lastSeenAt ?? manualMatch.lastSeenAt,
          internalItemId: manualMatch.internalItemId ?? matchedItem?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(posItemMappings.id, manualMatch.id));
      manualByNorm.delete(norm);
      autoPromotedManual++;
      continue;
    }

    await db
      .insert(posItemMappings)
      .values({
        organizationId,
        locationId,
        providerName,
        externalItemId: extId || null,
        externalTitle: title,
        normalizedTitle: norm,
        productGroupName: row.productGroupName ?? null,
        internalItemId: matchedItem?.id ?? null,
        stockMode: "UNMAPPED",
        isManual: false,
        isActive: true,
        lastPrice: lastPrice !== null ? lastPrice.toFixed(2) : null,
        soldQty30d: soldQty30d.toFixed(3),
        lastSeenAt,
      })
      .onConflictDoNothing();
    inserted++;
  }

  return {
    discovered: (discoveredRows ?? []).length,
    inserted,
    updated,
    autoPromotedManual,
  };
}

/**
 * Lists TM Bill / POS mappings along with linked recipe status, vendorItem details, and smart mode suggestions.
 */
export async function listPosMappings(params: {
  organizationId: string;
  locationId?: string | null;
  stockMode?: string | null;
  search?: string | null;
  group?: string | null;
}) {
  const { organizationId, locationId, stockMode, search, group } = params;

  const [mappings, recipes, vItems] = await Promise.all([
    db
      .select({
        id: posItemMappings.id,
        organizationId: posItemMappings.organizationId,
        locationId: posItemMappings.locationId,
        providerName: posItemMappings.providerName,
        externalItemId: posItemMappings.externalItemId,
        externalTitle: posItemMappings.externalTitle,
        normalizedTitle: posItemMappings.normalizedTitle,
        productGroupName: posItemMappings.productGroupName,
        internalItemId: posItemMappings.internalItemId,
        internalItemName: items.nameEn,
        internalItemUnit: items.unit,
        internalItemType: items.itemType,
        vendorItemId: posItemMappings.vendorItemId,
        stockMode: posItemMappings.stockMode,
        isManual: posItemMappings.isManual,
        isActive: posItemMappings.isActive,
        lastPrice: posItemMappings.lastPrice,
        soldQty30d: posItemMappings.soldQty30d,
        lastSeenAt: posItemMappings.lastSeenAt,
        notes: posItemMappings.notes,
      })
      .from(posItemMappings)
      .leftJoin(items, eq(posItemMappings.internalItemId, items.id))
      .where(
        and(
          eq(posItemMappings.organizationId, organizationId),
          eq(posItemMappings.isActive, true),
          locationId
            ? sql`(${posItemMappings.locationId} IS NULL OR ${posItemMappings.locationId} = ${locationId})`
            : isNull(posItemMappings.locationId),
        ),
      )
      .orderBy(desc(posItemMappings.soldQty30d), posItemMappings.externalTitle),
    db
      .select({
        id: itemRecipes.id,
        sellableItemId: itemRecipes.sellableItemId,
        name: itemRecipes.name,
        locationId: itemRecipes.locationId,
      })
      .from(itemRecipes)
      .where(and(eq(itemRecipes.organizationId, organizationId), eq(itemRecipes.isActive, true))),
    db
      .select({
        id: vendorItems.id,
        itemId: vendorItems.itemId,
        vendorId: vendorItems.vendorId,
        vendorName: vendors.name,
        unitOfMeasure: vendorItems.unitOfMeasure,
        lastRate: vendorItems.lastRate,
        locationId: vendorItems.locationId,
        minimumStock: vendorItems.minimumStock,
        normalQuantity: vendorItems.normalQuantity,
      })
      .from(vendorItems)
      .innerJoin(vendors, eq(vendorItems.vendorId, vendors.id))
      .where(and(eq(vendorItems.organizationId, organizationId), eq(vendorItems.isActive, true))),
  ]);

  const recipeBySellable = new Map<string, typeof recipes[number]>();
  for (const r of recipes) {
    const prev = recipeBySellable.get(r.sellableItemId);
    if (!prev || (locationId && r.locationId === locationId)) {
      recipeBySellable.set(r.sellableItemId, r);
    }
  }

  const viById = new Map(vItems.map((v) => [v.id, v]));
  const viByItemId = new Map<string, typeof vItems[number]>();
  for (const v of vItems) {
    if (!v.itemId) continue;
    const prev = viByItemId.get(v.itemId);
    if (!prev || (locationId && v.locationId === locationId)) {
      viByItemId.set(v.itemId, v);
    }
  }

  const q = (search || "").trim().toLowerCase();
  const enriched = mappings.map((m) => {
    const recipe = m.internalItemId ? recipeBySellable.get(m.internalItemId) : undefined;
    const linkedVi =
      (m.vendorItemId ? viById.get(m.vendorItemId) : undefined) ??
      (m.internalItemId ? viByItemId.get(m.internalItemId) : undefined);

    return {
      ...m,
      lastPrice: m.lastPrice !== null ? Number(m.lastPrice) : null,
      soldQty30d: Number(m.soldQty30d || 0),
      suggestedMode:
        m.stockMode === "UNMAPPED"
          ? suggestStockModeForDish(m.externalTitle, m.productGroupName)
          : m.stockMode,
      hasRecipe: Boolean(recipe),
      recipeId: recipe?.id ?? null,
      recipeName: recipe?.name ?? null,
      linkedVendorItem: linkedVi
        ? {
            id: linkedVi.id,
            vendorId: linkedVi.vendorId,
            vendorName: linkedVi.vendorName,
            unitOfMeasure: linkedVi.unitOfMeasure,
            lastRate: linkedVi.lastRate !== null ? Number(linkedVi.lastRate) : null,
            minimumStock: linkedVi.minimumStock !== null ? Number(linkedVi.minimumStock) : null,
            normalQuantity: linkedVi.normalQuantity !== null ? Number(linkedVi.normalQuantity) : null,
          }
        : null,
    };
  });

  const filtered = enriched.filter((m) => {
    if (stockMode && stockMode !== "ALL" && m.stockMode !== stockMode) return false;
    if (group && group !== "ALL" && (m.productGroupName || "") !== group) return false;
    if (q) {
      const hay = `${m.externalTitle} ${m.productGroupName || ""} ${m.internalItemName || ""} ${m.externalItemId || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const counts = {
    total: enriched.length,
    unmapped: enriched.filter((m) => m.stockMode === "UNMAPPED").length,
    recipe: enriched.filter((m) => m.stockMode === "RECIPE").length,
    direct: enriched.filter((m) => m.stockMode === "DIRECT").length,
    none: enriched.filter((m) => m.stockMode === "NONE").length,
  };

  const groups = Array.from(
    new Set(enriched.map((m) => m.productGroupName).filter(Boolean) as string[]),
  ).sort();

  return { mappings: filtered, counts, groups };
}

/**
 * Checks fuzzy similarity against existing mappings so users don't accidentally duplicate TM Bill dishes.
 */
export async function findSimilarPosMappings(organizationId: string, title: string) {
  const rows = await db
    .select({
      id: posItemMappings.id,
      externalTitle: posItemMappings.externalTitle,
      externalItemId: posItemMappings.externalItemId,
      stockMode: posItemMappings.stockMode,
    })
    .from(posItemMappings)
    .where(and(eq(posItemMappings.organizationId, organizationId), eq(posItemMappings.isActive, true)));

  return rows
    .map((r) => ({ ...r, score: Number(computeTitleSimilarity(title, r.externalTitle).toFixed(2)) }))
    .filter((r) => r.score >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

/**
 * Ensures a master `items` record exists for a dish (creating it at the requested location
 * with itemType='MENU_ITEM' or 'PRODUCT' if needed), and optionally links a vendorItem for Track B direct resale.
 */
export async function ensureDirectResaleVendorItem(params: {
  organizationId: string;
  locationId: string;
  itemId: string;
  vendorId: string;
  unitOfMeasure?: string;
  lastRate?: number | null;
  minimumStock?: number | null;
  normalQuantity?: number | null;
  purchaseUnit?: string | null;
  purchaseUnitConversion?: number | null;
}) {
  const [itemRec] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, params.itemId), eq(items.organizationId, params.organizationId)))
    .limit(1);

  if (!itemRec) throw new Error("Master item not found");

  // Ensure item is marked trackable & update pack conversion if supplied
  await db
    .update(items)
    .set({
      isTrackable: true,
      isInventoryTracked: true,
      ...(params.unitOfMeasure ? { unit: params.unitOfMeasure } : {}),
      ...(params.purchaseUnit !== undefined ? { purchaseUnit: params.purchaseUnit } : {}),
      ...(params.purchaseUnitConversion !== undefined && params.purchaseUnitConversion !== null
        ? { purchaseUnitConversion: String(params.purchaseUnitConversion) }
        : {}),
      ...(params.minimumStock !== undefined && params.minimumStock !== null
        ? { baseMinStock: String(params.minimumStock) }
        : {}),
      ...(params.normalQuantity !== undefined && params.normalQuantity !== null
        ? { targetStock: String(params.normalQuantity) }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(items.id, itemRec.id));

  const [existingVi] = await db
    .select()
    .from(vendorItems)
    .where(
      and(
        eq(vendorItems.organizationId, params.organizationId),
        eq(vendorItems.locationId, params.locationId),
        eq(vendorItems.vendorId, params.vendorId),
        eq(vendorItems.itemId, itemRec.id),
      ),
    )
    .limit(1);

  if (existingVi) {
    const [updated] = await db
      .update(vendorItems)
      .set({
        isActive: true,
        itemName: itemRec.nameEn,
        unitOfMeasure: params.unitOfMeasure || itemRec.unit,
        ...(params.lastRate !== undefined && params.lastRate !== null
          ? { lastRate: params.lastRate.toFixed(2) }
          : {}),
        ...(params.minimumStock !== undefined && params.minimumStock !== null
          ? { minimumStock: String(params.minimumStock) }
          : {}),
        ...(params.normalQuantity !== undefined && params.normalQuantity !== null
          ? { normalQuantity: String(params.normalQuantity) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(vendorItems.id, existingVi.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(vendorItems)
    .values({
      organizationId: params.organizationId,
      locationId: params.locationId,
      vendorId: params.vendorId,
      itemId: itemRec.id,
      itemName: itemRec.nameEn,
      unitOfMeasure: params.unitOfMeasure || itemRec.unit,
      lastRate:
        params.lastRate !== undefined && params.lastRate !== null
          ? params.lastRate.toFixed(2)
          : itemRec.currentPrice,
      minimumStock:
        params.minimumStock !== undefined && params.minimumStock !== null
          ? String(params.minimumStock)
          : itemRec.baseMinStock,
      normalQuantity:
        params.normalQuantity !== undefined && params.normalQuantity !== null
          ? String(params.normalQuantity)
          : itemRec.targetStock,
      isActive: true,
    })
    .returning();
  return created;
}

/**
 * Pure priority scorer for matching a sold POS line against candidate mappings.
 * Exact normalizedTitle (+20) strictly outranks externalItemId-only (+4) because
 * TM Bill reuses item IDs across different dishes (e.g. Roti vs Tandoori 1/2,
 * Parotta Veg Gravy vs Parotta Non Veg Gravy).
 */
export function scorePosMappingCandidate(
  candidate: {
    locationId: string | null;
    externalItemId: string | null;
    normalizedTitle: string;
    stockMode: string;
  },
  query: {
    locationId: string;
    externalItemId?: string | null;
    normalizedTitle: string;
    baseNormalizedTitle?: string;
  },
): number {
  const titleScore =
    query.normalizedTitle && candidate.normalizedTitle === query.normalizedTitle
      ? 20
      : query.baseNormalizedTitle && candidate.normalizedTitle === query.baseNormalizedTitle
      ? 18
      : 0;
  return (
    titleScore +
    (candidate.locationId === query.locationId ? 10 : 0) +
    (query.externalItemId && candidate.externalItemId === query.externalItemId ? 4 : 0) +
    (candidate.stockMode !== "UNMAPPED" ? 1 : 0)
  );
}

/**
 * Resolves a sold POS line to the best matching mapping (exact normalizedTitle ->
 * base title with accompaniment modifiers stripped -> location override -> externalItemId fallback).
 */
export async function resolvePosMappingForSale(params: {
  organizationId: string;
  locationId: string;
  providerName?: string;
  externalItemId?: string | null;
  itemName?: string | null;
}) {
  const { organizationId, locationId, providerName = "TMBILL", externalItemId, itemName } = params;
  const norm = normalizeDishTitle(itemName);
  const baseNorm = normalizeBaseDishTitle(itemName);
  if (!externalItemId && !norm) return null;

  const titleCondition =
    baseNorm && baseNorm !== norm
      ? sql`(${posItemMappings.normalizedTitle} = ${norm} OR ${posItemMappings.normalizedTitle} = ${baseNorm})`
      : eq(posItemMappings.normalizedTitle, norm);

  const candidates = await db
    .select()
    .from(posItemMappings)
    .where(
      and(
        eq(posItemMappings.organizationId, organizationId),
        eq(posItemMappings.providerName, providerName),
        eq(posItemMappings.isActive, true),
        sql`(${posItemMappings.locationId} IS NULL OR ${posItemMappings.locationId} = ${locationId})`,
        externalItemId && norm
          ? sql`(${posItemMappings.externalItemId} = ${externalItemId} OR ${titleCondition})`
          : externalItemId
          ? eq(posItemMappings.externalItemId, externalItemId)
          : titleCondition,
      ),
    );

  if (candidates.length === 0) return null;

  const query = { locationId, externalItemId, normalizedTitle: norm, baseNormalizedTitle: baseNorm };
  candidates.sort(
    (a, b) => scorePosMappingCandidate(b, query) - scorePosMappingCandidate(a, query),
  );

  return candidates[0];
}
