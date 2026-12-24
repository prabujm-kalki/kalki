"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import {
  itemCategories,
  items,
  purchaseOrders,
  purchaseOrderLines,
  spotPurchases,
  salesTransactions,
  salesInvoices,
  purchaseCategoryBenchmarks,
  PurchaseBenchmarkBasis,
} from "@/db/schema";
import { and, eq, gte, lte, ne, or, isNull, sql } from "drizzle-orm";

async function ensureBenchmarkTableExists() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS purchase_category_benchmarks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      location_id uuid REFERENCES locations(id) ON DELETE CASCADE,
      category_id uuid REFERENCES item_categories(id) ON DELETE SET NULL,
      category_name text NOT NULL,
      basis varchar(30) NOT NULL DEFAULT 'PCT_OF_SALES',
      min_pct numeric(6,2) NOT NULL DEFAULT 0.00,
      max_pct numeric(6,2) NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
}

export interface CategoryBenchmarkConfigRow {
  categoryId: string | null;
  categoryName: string;
  basis: PurchaseBenchmarkBasis;
  minPct: number;
  maxPct: number | null;
  isActive: boolean;
  isBranchOverride: boolean;
}

export interface BenchmarkDriverItem {
  itemName: string;
  spend: number;
  qty: number;
  uom: string;
  avgRate: number;
}

export type BenchmarkStatus = "ABOVE_RANGE" | "BELOW_RANGE" | "WITHIN_RANGE" | "NO_BENCHMARK";

export interface CategoryBenchmarkReportRow {
  categoryName: string;
  categoryId: string | null;
  actualSpend: number;
  actualPct: number;
  pctOfPurchase: number;
  pctOfSales: number;
  minPct: number | null;
  maxPct: number | null;
  variancePct: number | null;
  status: BenchmarkStatus;
  topItems: BenchmarkDriverItem[];
}

export interface CategoryBenchmarkReportResult {
  success: boolean;
  error?: string;
  basis: PurchaseBenchmarkBasis;
  totalPurchase: number;
  totalSales: number;
  withinCount: number;
  aboveCount: number;
  belowCount: number;
  unconfiguredCount: number;
  rows: CategoryBenchmarkReportRow[];
}

export async function fetchCategoryBenchmarks(params: {
  organizationId: string;
  locationId?: string;
  basis: PurchaseBenchmarkBasis;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { success: false, error: "Unauthorized", rows: [] as CategoryBenchmarkConfigRow[] };

  try {
    await ensureBenchmarkTableExists();
    const { organizationId, locationId, basis } = params;
    const scopedLocId = locationId && locationId !== "ALL" ? locationId : null;

    const [categories, savedRows] = await Promise.all([
      db
        .select({
          id: itemCategories.id,
          name: itemCategories.name,
          categoryType: itemCategories.categoryType,
        })
        .from(itemCategories)
        .where(
          and(
            eq(itemCategories.organizationId, organizationId),
            eq(itemCategories.isActive, true)
          )
        ),
      db
        .select()
        .from(purchaseCategoryBenchmarks)
        .where(
          and(
            eq(purchaseCategoryBenchmarks.organizationId, organizationId),
            eq(purchaseCategoryBenchmarks.basis, basis),
            scopedLocId
              ? or(eq(purchaseCategoryBenchmarks.locationId, scopedLocId), isNull(purchaseCategoryBenchmarks.locationId))
              : isNull(purchaseCategoryBenchmarks.locationId)
          )
        ),
    ]);

    const procurementCategories = categories
      .filter((c) => (c.categoryType || "PROCUREMENT") === "PROCUREMENT")
      .map((c) => ({ id: c.id as string | null, name: c.name }));

    if (!procurementCategories.some((c) => c.name.toLowerCase() === "general")) {
      procurementCategories.push({ id: null, name: "General" });
    }

    for (const saved of savedRows) {
      if (!procurementCategories.some((c) => c.name.toLowerCase() === saved.categoryName.toLowerCase())) {
        procurementCategories.push({ id: saved.categoryId, name: saved.categoryName });
      }
    }

    procurementCategories.sort((a, b) => a.name.localeCompare(b.name));

    const rows: CategoryBenchmarkConfigRow[] = procurementCategories.map((cat) => {
      const branchMatch = scopedLocId
        ? savedRows.find(
            (r) =>
              r.locationId === scopedLocId &&
              r.categoryName.toLowerCase() === cat.name.toLowerCase()
          )
        : undefined;
      const orgMatch = savedRows.find(
        (r) =>
          r.locationId === null &&
          r.categoryName.toLowerCase() === cat.name.toLowerCase()
      );
      const match = branchMatch || orgMatch;

      return {
        categoryId: cat.id,
        categoryName: cat.name,
        basis,
        minPct: match ? Number(match.minPct) : 0,
        maxPct: match ? Number(match.maxPct) : null,
        isActive: match ? match.isActive : true,
        isBranchOverride: Boolean(branchMatch),
      };
    });

    return { success: true, rows };
  } catch (error: any) {
    console.error("fetchCategoryBenchmarks error:", error);
    return { success: false, error: error.message || "Failed to load benchmarks", rows: [] as CategoryBenchmarkConfigRow[] };
  }
}

export async function saveCategoryBenchmarks(params: {
  organizationId: string;
  locationId?: string;
  basis: PurchaseBenchmarkBasis;
  applyToBranchOnly?: boolean;
  rows: {
    categoryId: string | null;
    categoryName: string;
    minPct: number;
    maxPct: number | null;
    isActive: boolean;
  }[];
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { success: false, error: "Unauthorized" };

  try {
    await ensureBenchmarkTableExists();
    const { organizationId, locationId, basis, applyToBranchOnly, rows } = params;
    const targetLocId =
      applyToBranchOnly && locationId && locationId !== "ALL" ? locationId : null;

    await db.transaction(async (tx) => {
      for (const row of rows) {
        const existingConditions = [
          eq(purchaseCategoryBenchmarks.organizationId, organizationId),
          eq(purchaseCategoryBenchmarks.basis, basis),
          eq(purchaseCategoryBenchmarks.categoryName, row.categoryName),
          targetLocId
            ? eq(purchaseCategoryBenchmarks.locationId, targetLocId)
            : isNull(purchaseCategoryBenchmarks.locationId),
        ];

        if (row.maxPct === null || isNaN(row.maxPct) || row.maxPct <= 0) {
          await tx.delete(purchaseCategoryBenchmarks).where(and(...existingConditions));
          continue;
        }

        const safeMin = Math.max(0, Number(row.minPct || 0));
        const safeMax = Math.max(safeMin, Number(row.maxPct));

        const existing = await tx
          .select({ id: purchaseCategoryBenchmarks.id })
          .from(purchaseCategoryBenchmarks)
          .where(and(...existingConditions))
          .limit(1);

        if (existing.length > 0) {
          await tx
            .update(purchaseCategoryBenchmarks)
            .set({
              categoryId: row.categoryId,
              minPct: safeMin.toFixed(2),
              maxPct: safeMax.toFixed(2),
              isActive: row.isActive,
              updatedAt: new Date(),
            })
            .where(eq(purchaseCategoryBenchmarks.id, existing[0].id));
        } else {
          await tx.insert(purchaseCategoryBenchmarks).values({
            organizationId,
            locationId: targetLocId,
            categoryId: row.categoryId,
            categoryName: row.categoryName,
            basis,
            minPct: safeMin.toFixed(2),
            maxPct: safeMax.toFixed(2),
            isActive: row.isActive,
          });
        }
      }
    });

    return { success: true };
  } catch (error: any) {
    console.error("saveCategoryBenchmarks error:", error);
    return { success: false, error: error.message || "Failed to save benchmarks" };
  }
}

export async function fetchCategoryBenchmarkReport(params: {
  organizationId: string;
  locationId?: string;
  startDate: string;
  endDate: string;
  basis: PurchaseBenchmarkBasis;
}): Promise<CategoryBenchmarkReportResult> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return {
      success: false,
      error: "Unauthorized",
      basis: params.basis,
      totalPurchase: 0,
      totalSales: 0,
      withinCount: 0,
      aboveCount: 0,
      belowCount: 0,
      unconfiguredCount: 0,
      rows: [],
    };
  }

  try {
    await ensureBenchmarkTableExists();
    const { organizationId, locationId, startDate, endDate, basis } = params;
    const scopedLocId = locationId && locationId !== "ALL" ? locationId : null;

    const startObj = new Date(`${startDate}T00:00:00.000+05:30`);
    const endObj = new Date(`${endDate}T23:59:59.999+05:30`);

    const poFilters = [
      eq(purchaseOrders.organizationId, organizationId),
      sql`${purchaseOrders.status} NOT IN ('cancelled', 'rejected')`,
      gte(purchaseOrders.createdAt, startObj),
      lte(purchaseOrders.createdAt, endObj),
    ];
    if (scopedLocId) poFilters.push(eq(purchaseOrders.locationId, scopedLocId));

    const spotFilters = [
      eq(spotPurchases.organizationId, organizationId),
      ne(spotPurchases.auditStatus, "VOIDED"),
      gte(spotPurchases.createdAt, startObj),
      lte(spotPurchases.createdAt, endObj),
    ];
    if (scopedLocId) spotFilters.push(eq(spotPurchases.locationId, scopedLocId));

    const posSalesFilters = [
      eq(salesTransactions.organizationId, organizationId),
      gte(salesTransactions.billTimestamp, startObj),
      lte(salesTransactions.billTimestamp, endObj),
    ];
    if (scopedLocId) posSalesFilters.push(eq(salesTransactions.locationId, scopedLocId));

    const b2bSalesFilters = [
      eq(salesInvoices.organizationId, organizationId),
      sql`${salesInvoices.status} != 'CANCELLED'`,
      gte(salesInvoices.invoiceDate, startObj),
      lte(salesInvoices.invoiceDate, endObj),
    ];
    if (scopedLocId) b2bSalesFilters.push(eq(salesInvoices.locationId, scopedLocId));

    const procurementItemFilter = sql`COALESCE(${itemCategories.categoryType}, 'PROCUREMENT') = 'PROCUREMENT'`;

    const [
      posRaw,
      poLinesRaw,
      spotLinesRaw,
      posSalesAgg,
      b2bSalesAgg,
      benchmarkConfigRes,
    ] = await Promise.all([
      db
        .select({
          id: purchaseOrders.id,
          effectiveSpend: sql<number>`COALESCE(${purchaseOrders.cashierBillAmount}::numeric, ${purchaseOrders.totalAmount}::numeric, 0)`,
        })
        .from(purchaseOrders)
        .where(and(...poFilters)),
      db
        .select({
          poId: purchaseOrderLines.poId,
          itemName: items.nameEn,
          uom: items.unit,
          qty: sql<number>`COALESCE(${purchaseOrderLines.receivedQuantity}, ${purchaseOrderLines.orderedQuantity}, 0)::numeric`,
          categoryName: sql<string>`COALESCE(${itemCategories.name}, 'General')`,
          lineWeight: sql<number>`COALESCE((COALESCE(${purchaseOrderLines.receivedQuantity}, ${purchaseOrderLines.orderedQuantity})::numeric) * (${purchaseOrderLines.unitRate}::numeric), 0)`,
        })
        .from(purchaseOrderLines)
        .innerJoin(purchaseOrders, eq(purchaseOrderLines.poId, purchaseOrders.id))
        .innerJoin(items, eq(purchaseOrderLines.itemId, items.id))
        .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
        .where(and(...poFilters, procurementItemFilter)),
      db
        .select({
          itemName: items.nameEn,
          uom: spotPurchases.uom,
          qty: sql<number>`COALESCE(${spotPurchases.quantity}::numeric, 0)`,
          categoryName: sql<string>`COALESCE(${itemCategories.name}, 'General')`,
          totalAmount: sql<number>`COALESCE(${spotPurchases.totalAmount}::numeric, 0)`,
        })
        .from(spotPurchases)
        .innerJoin(items, eq(spotPurchases.itemId, items.id))
        .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
        .where(and(...spotFilters, procurementItemFilter)),
      db
        .select({
          total: sql<number>`COALESCE(SUM(${salesTransactions.netAmount}::numeric), 0)`,
        })
        .from(salesTransactions)
        .where(and(...posSalesFilters)),
      db
        .select({
          total: sql<number>`COALESCE(SUM(${salesInvoices.grandTotal}::numeric), 0)`,
        })
        .from(salesInvoices)
        .where(and(...b2bSalesFilters)),
      fetchCategoryBenchmarks({ organizationId, locationId, basis }),
    ]);

    const totalSales = Number(posSalesAgg[0]?.total || 0) + Number(b2bSalesAgg[0]?.total || 0);

    const categorySpendMap = new Map<string, number>();
    const categoryItemsMap = new Map<string, Map<string, { spend: number; qty: number; uom: string }>>();

    const addDriverItem = (catName: string, itemName: string, spend: number, qty: number, uom: string) => {
      let itemMap = categoryItemsMap.get(catName);
      if (!itemMap) {
        itemMap = new Map();
        categoryItemsMap.set(catName, itemMap);
      }
      const prev = itemMap.get(itemName) || { spend: 0, qty: 0, uom: uom || "NOS" };
      itemMap.set(itemName, {
        spend: prev.spend + spend,
        qty: prev.qty + qty,
        uom: prev.uom || uom || "NOS",
      });
    };

    const poLinesByPoId = new Map<string, typeof poLinesRaw>();
    for (const line of poLinesRaw) {
      const arr = poLinesByPoId.get(line.poId) || [];
      arr.push(line);
      poLinesByPoId.set(line.poId, arr);
    }

    for (const po of posRaw) {
      const poSpend = Number(po.effectiveSpend || 0);
      if (poSpend <= 0) continue;
      const lines = poLinesByPoId.get(po.id) || [];
      const totalWeight = lines.reduce((s, l) => s + Number(l.lineWeight || 0), 0);
      if (totalWeight > 0) {
        for (const line of lines) {
          const share = poSpend * (Number(line.lineWeight || 0) / totalWeight);
          categorySpendMap.set(line.categoryName, (categorySpendMap.get(line.categoryName) || 0) + share);
          addDriverItem(line.categoryName, line.itemName, share, Number(line.qty || 0), line.uom);
        }
      }
    }

    for (const spot of spotLinesRaw) {
      const val = Number(spot.totalAmount || 0);
      if (val <= 0) continue;
      categorySpendMap.set(spot.categoryName, (categorySpendMap.get(spot.categoryName) || 0) + val);
      addDriverItem(spot.categoryName, spot.itemName, val, Number(spot.qty || 0), spot.uom);
    }

    const totalPurchase = Array.from(categorySpendMap.values()).reduce((s, v) => s + v, 0);

    const configByCat = new Map<string, CategoryBenchmarkConfigRow>();
    for (const cfg of benchmarkConfigRes.rows) {
      configByCat.set(cfg.categoryName.toLowerCase(), cfg);
    }

    const allCategoryNames = new Set<string>(categorySpendMap.keys());
    for (const cfg of benchmarkConfigRes.rows) {
      if (cfg.isActive && cfg.maxPct !== null) {
        allCategoryNames.add(cfg.categoryName);
      }
    }

    const rows: CategoryBenchmarkReportRow[] = Array.from(allCategoryNames).map((catName) => {
      const actualSpend = Math.round((categorySpendMap.get(catName) || 0) * 100) / 100;
      const pctOfPurchase = totalPurchase > 0 ? Math.round((actualSpend / totalPurchase) * 1000) / 10 : 0;
      const pctOfSales = totalSales > 0 ? Math.round((actualSpend / totalSales) * 1000) / 10 : 0;
      const actualPct = basis === "PCT_OF_SALES" ? pctOfSales : pctOfPurchase;

      const cfg = configByCat.get(catName.toLowerCase());
      const hasBenchmark = Boolean(cfg && cfg.isActive && cfg.maxPct !== null);
      const minPct = hasBenchmark ? cfg!.minPct : null;
      const maxPct = hasBenchmark ? cfg!.maxPct : null;

      let status: BenchmarkStatus = "NO_BENCHMARK";
      let variancePct: number | null = null;

      if (hasBenchmark && maxPct !== null && minPct !== null) {
        if (actualPct > maxPct) {
          status = "ABOVE_RANGE";
          variancePct = Math.round((actualPct - maxPct) * 10) / 10;
        } else if (actualPct < minPct) {
          status = "BELOW_RANGE";
          variancePct = Math.round((actualPct - minPct) * 10) / 10;
        } else {
          status = "WITHIN_RANGE";
          variancePct = 0;
        }
      }

      const itemMap = categoryItemsMap.get(catName);
      const topItems: BenchmarkDriverItem[] = itemMap
        ? Array.from(itemMap.entries())
            .map(([itemName, info]) => ({
              itemName,
              spend: Math.round(info.spend),
              qty: Math.round(info.qty * 100) / 100,
              uom: info.uom,
              avgRate: info.qty > 0 ? Math.round((info.spend / info.qty) * 100) / 100 : 0,
            }))
            .sort((a, b) => b.spend - a.spend)
            .slice(0, 8)
        : [];

      return {
        categoryName: catName,
        categoryId: cfg?.categoryId || null,
        actualSpend: Math.round(actualSpend),
        actualPct,
        pctOfPurchase,
        pctOfSales,
        minPct,
        maxPct,
        variancePct,
        status,
        topItems,
      };
    });

    const statusOrder: Record<BenchmarkStatus, number> = {
      ABOVE_RANGE: 0,
      BELOW_RANGE: 1,
      WITHIN_RANGE: 2,
      NO_BENCHMARK: 3,
    };
    rows.sort((a, b) => {
      if (statusOrder[a.status] !== statusOrder[b.status]) {
        return statusOrder[a.status] - statusOrder[b.status];
      }
      return b.actualSpend - a.actualSpend;
    });

    return {
      success: true,
      basis,
      totalPurchase: Math.round(totalPurchase),
      totalSales: Math.round(totalSales),
      withinCount: rows.filter((r) => r.status === "WITHIN_RANGE").length,
      aboveCount: rows.filter((r) => r.status === "ABOVE_RANGE").length,
      belowCount: rows.filter((r) => r.status === "BELOW_RANGE").length,
      unconfiguredCount: rows.filter((r) => r.status === "NO_BENCHMARK").length,
      rows,
    };
  } catch (error: any) {
    console.error("fetchCategoryBenchmarkReport error:", error);
    return {
      success: false,
      error: error.message || "Failed to generate benchmark report",
      basis: params.basis,
      totalPurchase: 0,
      totalSales: 0,
      withinCount: 0,
      aboveCount: 0,
      belowCount: 0,
      unconfiguredCount: 0,
      rows: [],
    };
  }
}
