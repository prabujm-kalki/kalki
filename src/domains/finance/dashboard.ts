import { db } from "@/db";
import {
  journalEntries,
  journalLineItems,
  accounts,
  accountGroups,
  salesInvoices,
  taskInstances,
  purchaseOrders,
  locationRoleAssignments,
  organizationRoleAssignments,
} from "@/db/schema";
import { eq, desc, and, sql, inArray, asc, isNull, or, lte, SQL } from "drizzle-orm";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isEmployeeOperationAuthorized } from "@/lib/authorization-policy";

type Actor = { id: string } | null;

type ResolvedAccountSets = {
  arAccountIds: string[];
  apAccountIds: string[];
  cashAccountIds: string[];
  revenueAccountIds: string[];
  cogsAccountIds: string[];
  opexAccountIds: string[];
};

const ACCOUNT_MAP_TTL_MS = 60_000;
const DASHBOARD_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 500;

const globalForFinanceCache = globalThis as unknown as {
  __financeAccountMapCache?: Map<string, { expiresAt: number; data: ResolvedAccountSets }>;
  __financeDashboardCache?: Map<string, { expiresAt: number; data: any }>;
};

const accountMapCache =
  globalForFinanceCache.__financeAccountMapCache ??
  (globalForFinanceCache.__financeAccountMapCache = new Map());

const dashboardCache =
  globalForFinanceCache.__financeDashboardCache ??
  (globalForFinanceCache.__financeDashboardCache = new Map());

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

/**
 * Invalidates cached finance dashboard metrics (and optionally account mappings)
 * for an organization after ledger or subledger mutations.
 */
export function invalidateFinanceDashboardCache(organizationId?: string) {
  if (!organizationId) {
    dashboardCache.clear();
    accountMapCache.clear();
    return;
  }
  const prefix = `${organizationId}:`;
  for (const key of dashboardCache.keys()) {
    if (key.startsWith(prefix)) {
      dashboardCache.delete(key);
    }
  }
  accountMapCache.delete(organizationId);
}

/**
 * Resolves all required finance dashboard account ID sets for an organization
 * using only 2 DB queries (cached in-memory for 60s).
 */
async function resolveDashboardAccountSets(organizationId: string): Promise<ResolvedAccountSets> {
  const now = Date.now();
  const cached = accountMapCache.get(organizationId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const [allGroups, allAccounts] = await Promise.all([
    db
      .select({
        id: accountGroups.id,
        parentId: accountGroups.parentGroupId,
        systemCategory: accountGroups.systemCategory,
        code: accountGroups.code,
        name: accountGroups.name,
      })
      .from(accountGroups)
      .where(eq(accountGroups.organizationId, organizationId)),
    db
      .select({
        id: accounts.id,
        accountGroupId: accounts.accountGroupId,
        controlAccountType: accounts.controlAccountType,
        code: accounts.code,
        name: accounts.name,
      })
      .from(accounts)
      .where(eq(accounts.organizationId, organizationId)),
  ]);

  const childrenByParent = new Map<string, string[]>();
  for (const g of allGroups) {
    if (!g.parentId) continue;
    const list = childrenByParent.get(g.parentId);
    if (list) list.push(g.id);
    else childrenByParent.set(g.parentId, [g.id]);
  }

  const getGroupIdsForPredicate = (
    predicate: (g: (typeof allGroups)[number]) => boolean
  ): Set<string> => {
    const valid = new Set<string>();
    const queue = allGroups.filter(predicate).map((g) => g.id);
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (valid.has(id)) continue;
      valid.add(id);
      const children = childrenByParent.get(id);
      if (children) queue.push(...children);
    }
    return valid;
  };

  const getGroupIdsForCategory = (category: string): Set<string> =>
    getGroupIdsForPredicate((g) => g.systemCategory === category);

  const bankCashGroups = getGroupIdsForPredicate((g) => {
    const nameLower = (g.name || "").toLowerCase();
    return (
      g.systemCategory === "BANK_CASH" ||
      g.code === "1100" ||
      g.code === "CCE" ||
      nameLower.includes("cash") ||
      nameLower.includes("bank")
    );
  });
  const revenueGroups = getGroupIdsForCategory("REVENUE");
  const cogsGroups = getGroupIdsForCategory("COGS");
  const opexGroups = getGroupIdsForCategory("OPERATING_EXPENSE");

  const cashControlTypes = new Set(["CASH_AND_BANK", "CASH", "BANK"]);
  const cashCodes = new Set(["1110", "1120", "1130", "BANK-001", "CASH-001"]);

  const arAccountIds: string[] = [];
  const apAccountIds: string[] = [];
  const cashAccountIds: string[] = [];
  const revenueAccountIds: string[] = [];
  const cogsAccountIds: string[] = [];
  const opexAccountIds: string[] = [];

  for (const acc of allAccounts) {
    if (
      acc.controlAccountType === "CUSTOMER_RECEIVABLE" ||
      acc.controlAccountType === "ACCOUNTS_RECEIVABLE" ||
      acc.code === "1210" ||
      acc.code === "AR-CTRL"
    ) {
      arAccountIds.push(acc.id);
    }
    if (
      acc.controlAccountType === "VENDOR_PAYABLE" ||
      acc.controlAccountType === "ACCOUNTS_PAYABLE" ||
      acc.code === "2110" ||
      acc.code === "AP-CTRL"
    ) {
      apAccountIds.push(acc.id);
    }
    if (
      (acc.accountGroupId && bankCashGroups.has(acc.accountGroupId)) ||
      (acc.controlAccountType && cashControlTypes.has(acc.controlAccountType)) ||
      (acc.code && cashCodes.has(acc.code))
    ) {
      cashAccountIds.push(acc.id);
    }
    if (acc.accountGroupId && revenueGroups.has(acc.accountGroupId)) revenueAccountIds.push(acc.id);
    if (acc.accountGroupId && cogsGroups.has(acc.accountGroupId)) cogsAccountIds.push(acc.id);
    if (acc.accountGroupId && opexGroups.has(acc.accountGroupId)) opexAccountIds.push(acc.id);
  }

  const resolved: ResolvedAccountSets = {
    arAccountIds,
    apAccountIds,
    cashAccountIds,
    revenueAccountIds,
    cogsAccountIds,
    opexAccountIds,
  };
  setBoundedCache(accountMapCache, organizationId, { expiresAt: now + ACCOUNT_MAP_TTL_MS, data: resolved });
  return resolved;
}

/**
 * Fallback/subledger calculation for outstanding sales receivables as of current & prior dates
 * in a single query without correlated subqueries.
 */
async function getSalesReceivablesFallback(
  organizationId: string,
  locationId: string,
  asOfDate: string,
  priorAsOfDate: string,
  needCurr: boolean,
  needPrior: boolean
): Promise<{ curr: number; prior: number }> {
  if (!needCurr && !needPrior) return { curr: 0, prior: 0 };

  const locationFilter =
    locationId && locationId !== "ALL"
      ? sql`AND si.location_id = ${locationId}`
      : sql``;

  const res = await db.execute(sql`
    WITH alloc AS (
      SELECT invoice_id, SUM(CAST(amount_applied AS NUMERIC)) AS paid
      FROM sales_receipt_allocations
      GROUP BY invoice_id
    ),
    cn AS (
      SELECT applied_to_invoice_id AS invoice_id, SUM(CAST(applied_amount AS NUMERIC)) AS credited
      FROM credit_note_applications
      GROUP BY applied_to_invoice_id
    )
    SELECT
      COALESCE(SUM(CASE WHEN DATE(si.invoice_date) <= ${asOfDate}::date
        THEN GREATEST(0, CAST(si.total_amount AS NUMERIC) - COALESCE(alloc.paid, 0) - COALESCE(cn.credited, 0))
        ELSE 0 END), 0) AS curr_outstanding,
      COALESCE(SUM(CASE WHEN DATE(si.invoice_date) <= ${priorAsOfDate}::date
        THEN GREATEST(0, CAST(si.total_amount AS NUMERIC) - COALESCE(alloc.paid, 0) - COALESCE(cn.credited, 0))
        ELSE 0 END), 0) AS prior_outstanding
    FROM b2b_sales_invoices si
    LEFT JOIN alloc ON alloc.invoice_id = si.id
    LEFT JOIN cn ON cn.invoice_id = si.id
    WHERE si.organization_id = ${organizationId}
      AND si.payment_status != 'PAID'
      AND si.status != 'CANCELLED'
      AND DATE(si.invoice_date) <= ${asOfDate}::date
      ${locationFilter}
  `);

  const row = (res.rows?.[0] || {}) as Record<string, any>;
  return {
    curr: Number(row.curr_outstanding || 0),
    prior: Number(row.prior_outstanding || 0),
  };
}

/**
 * Fallback/subledger calculation for outstanding vendor payables as of current & prior dates
 * from supplier_invoices minus payments and purchase_debit_notes.
 */
async function getPayablesFallback(
  organizationId: string,
  locationId: string,
  asOfDate: string,
  priorAsOfDate: string,
  needCurr: boolean,
  needPrior: boolean
): Promise<{ curr: number; prior: number }> {
  if (!needCurr && !needPrior) return { curr: 0, prior: 0 };

  const hasLocation = Boolean(locationId && locationId !== "ALL");
  const invLocFilter = hasLocation ? sql`AND location_id = ${locationId}` : sql``;
  const payLocFilter = hasLocation ? sql`AND location_id = ${locationId}` : sql``;
  const dnLocFilter = hasLocation ? sql`AND location_id = ${locationId}` : sql``;

  const res = await db.execute(sql`
    SELECT
      GREATEST(0,
        COALESCE((SELECT SUM(CAST(total_amount AS NUMERIC)) FROM supplier_invoices WHERE organization_id = ${organizationId} AND status != 'DRAFT' AND DATE(invoice_date) <= ${asOfDate}::date ${invLocFilter}), 0)
        - COALESCE((SELECT SUM(CAST(amount AS NUMERIC)) FROM payments WHERE organization_id = ${organizationId} AND DATE(payment_date) <= ${asOfDate}::date ${payLocFilter}), 0)
        - COALESCE((SELECT SUM(CAST(amount AS NUMERIC)) FROM purchase_debit_notes WHERE organization_id = ${organizationId} AND DATE(note_date) <= ${asOfDate}::date ${dnLocFilter}), 0)
      ) AS curr_outstanding,
      GREATEST(0,
        COALESCE((SELECT SUM(CAST(total_amount AS NUMERIC)) FROM supplier_invoices WHERE organization_id = ${organizationId} AND status != 'DRAFT' AND DATE(invoice_date) <= ${priorAsOfDate}::date ${invLocFilter}), 0)
        - COALESCE((SELECT SUM(CAST(amount AS NUMERIC)) FROM payments WHERE organization_id = ${organizationId} AND DATE(payment_date) <= ${priorAsOfDate}::date ${payLocFilter}), 0)
        - COALESCE((SELECT SUM(CAST(amount AS NUMERIC)) FROM purchase_debit_notes WHERE organization_id = ${organizationId} AND DATE(note_date) <= ${priorAsOfDate}::date ${dnLocFilter}), 0)
      ) AS prior_outstanding
  `);

  const row = (res.rows?.[0] || {}) as Record<string, any>;
  return {
    curr: Number(row.curr_outstanding || 0),
    prior: Number(row.prior_outstanding || 0),
  };
}

export async function getFinanceDashboardMetrics(
  actor: Actor,
  organizationId: string,
  locationId: string,
  periodFilter?: { startDate?: string; endDate?: string }
) {
  if (!actor) throw new Error("Authentication required");

  const today = new Date().toISOString().split("T")[0];
  const asOfDate = periodFilter?.endDate || today;
  const startDate = periodFilter?.startDate;

  const cacheKey = `${organizationId}:${locationId}:${startDate || ""}:${asOfDate}:${actor.id}`;
  const cached = dashboardCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const normalizedLocId = locationId === "ALL" ? "" : locationId;

  // Run authorization grants + account mapping resolution in parallel
  const [grants, accountSets] = await Promise.all([
    loadAuthorizationGrants(actor.id),
    resolveDashboardAccountSets(organizationId),
  ]);

  const allowed = isEmployeeOperationAuthorized(
    { id: actor.id },
    {
      organizationId,
      locationId: normalizedLocId,
      permission: "finance.dashboard:read",
    },
    grants
  );
  if (!allowed) throw new Error("Access denied");

  const {
    arAccountIds,
    apAccountIds,
    cashAccountIds,
    revenueAccountIds,
    cogsAccountIds,
    opexAccountIds,
  } = accountSets;

  // Calculate prior period dates
  const currStart = startDate
    ? new Date(startDate)
    : (() => {
        const d = new Date(asOfDate);
        return new Date(d.getFullYear(), d.getMonth(), 1);
      })();
  const currEnd = new Date(asOfDate);
  const durationMs = currEnd.getTime() - currStart.getTime();
  const priorEnd = new Date(currStart.getTime() - 24 * 60 * 60 * 1000);
  const priorStart = new Date(priorEnd.getTime() - durationMs);
  const priorStartStr = priorStart.toISOString().split("T")[0];
  const priorEndStr = priorEnd.toISOString().split("T")[0];

  const allBalanceAccountIds = Array.from(
    new Set([
      ...cashAccountIds,
      ...arAccountIds,
      ...apAccountIds,
      ...revenueAccountIds,
      ...cogsAccountIds,
      ...opexAccountIds,
    ])
  );

  const sumCond = (condition: SQL | undefined, expr: SQL) =>
    condition
      ? sql<string>`COALESCE(SUM(CASE WHEN ${condition} THEN ${expr} ELSE 0 END), 0)`
      : sql<string>`0`;

  const accIn = (ids: string[]): SQL | undefined =>
    ids.length > 0 ? inArray(journalLineItems.accountId, ids) : undefined;

  const combineConds = (...parts: Array<SQL | undefined>): SQL | undefined => {
    const valid = parts.filter((p): p is SQL => Boolean(p));
    return valid.length === parts.length ? and(...valid) : undefined;
  };

  const drMinusCr = sql`${journalLineItems.debit} - ${journalLineItems.credit}`;
  const crMinusDr = sql`${journalLineItems.credit} - ${journalLineItems.debit}`;

  const currAsOfCond = lte(journalEntries.entryDate, asOfDate);
  const priorAsOfCond = lte(journalEntries.entryDate, priorEndStr);
  const currPeriodCond = startDate
    ? and(sql`${journalEntries.entryDate} >= ${startDate}`, lte(journalEntries.entryDate, asOfDate))
    : lte(journalEntries.entryDate, asOfDate);
  const priorPeriodCond = and(
    sql`${journalEntries.entryDate} >= ${priorStartStr}`,
    lte(journalEntries.entryDate, priorEndStr)
  );

  const consolidatedBalancesPromise =
    allBalanceAccountIds.length === 0
      ? Promise.resolve([
          {
            cashCurr: "0",
            arCurr: "0",
            apCurr: "0",
            revCurr: "0",
            cogsCurr: "0",
            opexCurr: "0",
            cashPrior: "0",
            arPrior: "0",
            apPrior: "0",
            revPrior: "0",
            cogsPrior: "0",
            opexPrior: "0",
          },
        ])
      : db
          .select({
            cashCurr: sumCond(combineConds(currAsOfCond, accIn(cashAccountIds)), drMinusCr),
            arCurr: sumCond(combineConds(currAsOfCond, accIn(arAccountIds)), drMinusCr),
            apCurr: sumCond(combineConds(currAsOfCond, accIn(apAccountIds)), crMinusDr),
            revCurr: sumCond(combineConds(currPeriodCond, accIn(revenueAccountIds)), crMinusDr),
            cogsCurr: sumCond(combineConds(currPeriodCond, accIn(cogsAccountIds)), drMinusCr),
            opexCurr: sumCond(combineConds(currPeriodCond, accIn(opexAccountIds)), drMinusCr),
            cashPrior: sumCond(combineConds(priorAsOfCond, accIn(cashAccountIds)), drMinusCr),
            arPrior: sumCond(combineConds(priorAsOfCond, accIn(arAccountIds)), drMinusCr),
            apPrior: sumCond(combineConds(priorAsOfCond, accIn(apAccountIds)), crMinusDr),
            revPrior: sumCond(combineConds(priorPeriodCond, accIn(revenueAccountIds)), crMinusDr),
            cogsPrior: sumCond(combineConds(priorPeriodCond, accIn(cogsAccountIds)), drMinusCr),
            opexPrior: sumCond(combineConds(priorPeriodCond, accIn(opexAccountIds)), drMinusCr),
          })
          .from(journalLineItems)
          .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
          .where(
            and(
              eq(journalEntries.organizationId, organizationId),
              eq(journalEntries.status, "POSTED"),
              lte(journalEntries.entryDate, asOfDate),
              inArray(journalLineItems.accountId, allBalanceAccountIds),
              locationId && locationId !== "ALL"
                ? eq(journalLineItems.locationId, locationId)
                : undefined
            )
          );

  const nilUuid = "00000000-0000-0000-0000-000000000000";
  const revIds = revenueAccountIds.length ? revenueAccountIds : [nilUuid];
  const expIds = [...cogsAccountIds, ...opexAccountIds];
  const expIdsSafe = expIds.length ? expIds : [nilUuid];
  const cogsIdsSafe = cogsAccountIds.length ? cogsAccountIds : [nilUuid];

  const trendPromise = db
    .select({
      name: sql<string>`to_char(${journalEntries.entryDate}, 'Mon')`,
      month_sort: sql<string>`to_char(${journalEntries.entryDate}, 'YYYY-MM')`,
      revenue: sql<number>`SUM(CASE WHEN ${inArray(journalLineItems.accountId, revIds)} THEN ${journalLineItems.credit} - ${journalLineItems.debit} ELSE 0 END)`,
      expense: sql<number>`SUM(CASE WHEN ${inArray(journalLineItems.accountId, expIdsSafe)} THEN ${journalLineItems.debit} - ${journalLineItems.credit} ELSE 0 END)`,
      profit: sql<number>`(SUM(CASE WHEN ${inArray(journalLineItems.accountId, revIds)} THEN ${journalLineItems.credit} - ${journalLineItems.debit} ELSE 0 END) 
        - SUM(CASE WHEN ${inArray(journalLineItems.accountId, expIdsSafe)} THEN ${journalLineItems.debit} - ${journalLineItems.credit} ELSE 0 END))`,
      grossProfit: sql<number>`(SUM(CASE WHEN ${inArray(journalLineItems.accountId, revIds)} THEN ${journalLineItems.credit} - ${journalLineItems.debit} ELSE 0 END) 
        - SUM(CASE WHEN ${inArray(journalLineItems.accountId, cogsIdsSafe)} THEN ${journalLineItems.debit} - ${journalLineItems.credit} ELSE 0 END))`,
    })
    .from(journalEntries)
    .innerJoin(journalLineItems, eq(journalEntries.id, journalLineItems.journalEntryId))
    .where(
      and(
        eq(journalEntries.organizationId, organizationId),
        eq(journalEntries.status, "POSTED"),
        locationId !== "ALL" ? eq(journalLineItems.locationId, locationId) : undefined,
        sql`${journalEntries.entryDate} >= current_date - interval '6 months'`
      )
    )
    .groupBy(
      sql`to_char(${journalEntries.entryDate}, 'Mon')`,
      sql`to_char(${journalEntries.entryDate}, 'YYYY-MM')`
    )
    .orderBy(asc(sql`to_char(${journalEntries.entryDate}, 'YYYY-MM')`));

  const locRoleConds = [
    eq(locationRoleAssignments.userId, actor.id),
    eq(locationRoleAssignments.organizationId, organizationId),
  ];
  if (locationId !== "ALL") {
    locRoleConds.push(eq(locationRoleAssignments.locationId, locationId));
  }

  // Run all independent queries in parallel
  const [
    [balRow],
    trendResult,
    [{ count: unifiedInboxCount }],
    [{ count: draftCount }],
    locRoles,
    orgRoles,
    recentEntries,
  ] = await Promise.all([
    consolidatedBalancesPromise,
    trendPromise.catch((err: any) => {
      console.error("TREND QUERY FAILED WITH ERROR:", err);
      throw new Error(`Trend Query Postgres Error: ${err.message}`);
    }),
    db
      .select({ count: sql`count(*)`.mapWith(Number) })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          eq(taskInstances.status, "pending"),
          eq(taskInstances.assignedUserId, actor.id)
        )
      ),
    db
      .select({ count: sql`count(*)`.mapWith(Number) })
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, organizationId), eq(journalEntries.status, "DRAFT"))),
    db
      .select({ roleId: locationRoleAssignments.roleId })
      .from(locationRoleAssignments)
      .where(and(...locRoleConds)),
    db
      .select({ roleId: organizationRoleAssignments.roleId })
      .from(organizationRoleAssignments)
      .where(
        and(
          eq(organizationRoleAssignments.userId, actor.id),
          eq(organizationRoleAssignments.organizationId, organizationId)
        )
      ),
    db
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.organizationId, organizationId), eq(journalEntries.status, "POSTED")))
      .orderBy(desc(journalEntries.entryDate))
      .limit(8),
  ]);

  const cashBalance = parseFloat(balRow?.cashCurr || "0");
  const ledgerReceivables = parseFloat(balRow?.arCurr || "0");
  const ledgerPayables = parseFloat(balRow?.apCurr || "0");
  const revenue = parseFloat(balRow?.revCurr || "0");
  const cogs = parseFloat(balRow?.cogsCurr || "0");
  const operatingExpenses = parseFloat(balRow?.opexCurr || "0");
  const grossProfit = revenue - cogs;
  const operatingProfit = grossProfit - operatingExpenses;

  const pCashBalance = parseFloat(balRow?.cashPrior || "0");
  const pLedgerReceivables = parseFloat(balRow?.arPrior || "0");
  const pLedgerPayables = parseFloat(balRow?.apPrior || "0");
  const pRevenue = parseFloat(balRow?.revPrior || "0");
  const pCogs = parseFloat(balRow?.cogsPrior || "0");
  const pExpenses = parseFloat(balRow?.opexPrior || "0");
  const pGross = pRevenue - pCogs;
  const pOperating = pGross - pExpenses;

  const isSystemOwner = grants.isOwner;
  const userRoleIds = [...locRoles.map((r) => r.roleId), ...orgRoles.map((r) => r.roleId)];

  const auditConditions = [
    eq(purchaseOrders.organizationId, organizationId),
    inArray(purchaseOrders.status, ["received", "audited"]),
  ];
  if (locationId && locationId !== "ALL") {
    auditConditions.push(eq(purchaseOrders.locationId, locationId));
  }
  if (isSystemOwner) {
    const ownerOrConds = [
      eq(purchaseOrders.status, "audited"),
      isNull(purchaseOrders.billReviewRoleId),
    ];
    if (userRoleIds.length > 0) ownerOrConds.push(inArray(purchaseOrders.billReviewRoleId, userRoleIds));
    auditConditions.push(or(...ownerOrConds)!);
  } else if (userRoleIds.length > 0) {
    auditConditions.push(
      or(isNull(purchaseOrders.billReviewRoleId), inArray(purchaseOrders.billReviewRoleId, userRoleIds))!
    );
  } else {
    auditConditions.push(isNull(purchaseOrders.billReviewRoleId));
  }

  const billsConditions = [
    eq(purchaseOrders.organizationId, organizationId),
    eq(purchaseOrders.status, "accounts_pending"),
  ];
  if (locationId && locationId !== "ALL") {
    billsConditions.push(eq(purchaseOrders.locationId, locationId));
  }
  if (isSystemOwner) {
    const sysOwnerOrConds = [
      isNull(purchaseOrders.billReviewRoleId),
      eq(purchaseOrders.status, "accounts_pending"),
    ];
    if (userRoleIds.length > 0) sysOwnerOrConds.push(inArray(purchaseOrders.billReviewRoleId, userRoleIds));
    billsConditions.push(or(...sysOwnerOrConds)!);
  } else if (userRoleIds.length > 0) {
    billsConditions.push(
      or(isNull(purchaseOrders.billReviewRoleId), inArray(purchaseOrders.billReviewRoleId, userRoleIds))!
    );
  } else {
    billsConditions.push(isNull(purchaseOrders.billReviewRoleId));
  }

  const recentEntryIds = recentEntries.map((e) => e.id);

  // Run remaining dependent queries in parallel:
  // 1) Sales receivables fallback (if ledger AR is <= 0, e.g. Sales/Quotation invoices without JEs)
  // 2) Payables fallback (if ledger AP is <= 0)
  // 3) Combined purchaseOrders count for audit + pendingBills
  // 4) Single batch query for all recentEntries' journalLineItems
  const [salesArFallback, payablesFallback, [poCounts], recentLines] = await Promise.all([
    getSalesReceivablesFallback(
      organizationId,
      locationId,
      asOfDate,
      priorEndStr,
      ledgerReceivables <= 0,
      pLedgerReceivables <= 0
    ),
    getPayablesFallback(
      organizationId,
      locationId,
      asOfDate,
      priorEndStr,
      ledgerPayables <= 0,
      pLedgerPayables <= 0
    ),
    db
      .select({
        auditCount: sql<number>`COUNT(CASE WHEN ${and(...auditConditions)} THEN 1 END)`.mapWith(Number),
        pendingBillsCount: sql<number>`COUNT(CASE WHEN ${and(...billsConditions)} THEN 1 END)`.mapWith(Number),
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, organizationId),
          locationId && locationId !== "ALL" ? eq(purchaseOrders.locationId, locationId) : undefined,
          inArray(purchaseOrders.status, ["received", "audited", "accounts_pending"])
        )
      ),
    recentEntryIds.length > 0
      ? db
          .select()
          .from(journalLineItems)
          .where(inArray(journalLineItems.journalEntryId, recentEntryIds))
      : Promise.resolve([]),
  ]);

  const receivablesBalance = ledgerReceivables > 0 ? ledgerReceivables : salesArFallback.curr;
  const pReceivablesBalance = pLedgerReceivables > 0 ? pLedgerReceivables : salesArFallback.prior;
  const payablesBalance = ledgerPayables > 0 ? ledgerPayables : payablesFallback.curr;
  const pPayablesBalance = pLedgerPayables > 0 ? pLedgerPayables : payablesFallback.prior;

  const getPct = (curr: number, prev: number) => {
    if (prev === 0) return curr === 0 ? undefined : curr > 0 ? 100 : -100;
    return ((curr - prev) / Math.abs(prev)) * 100;
  };

  const comparisons = {
    cashBalancePct: getPct(cashBalance, pCashBalance),
    receivablesBalancePct: getPct(receivablesBalance, pReceivablesBalance),
    payablesBalancePct: getPct(payablesBalance, pPayablesBalance),
    revenuePct: getPct(revenue, pRevenue),
    expensesPct: getPct(operatingExpenses, pExpenses),
    grossProfitPct: getPct(grossProfit, pGross),
    operatingProfitPct: getPct(operatingProfit, pOperating),
  };

  const trendData = (trendResult as any[]).map((r) => ({
    name: r.name,
    revenue: Number(r.revenue || 0),
    expense: Number(r.expense || 0),
    profit: Number(r.profit || 0),
    grossProfit: Number(r.grossProfit || 0),
  }));

  const linesByEntryId = new Map<string, any[]>();
  for (const l of recentLines) {
    const debit = parseFloat(l.debit);
    const credit = parseFloat(l.credit);
    const isDebit = debit > 0;
    const formatted = {
      id: l.id,
      isDebit,
      amount: isDebit ? debit : credit,
      narration: l.narration,
    };
    const arr = linesByEntryId.get(l.journalEntryId);
    if (arr) arr.push(formatted);
    else linesByEntryId.set(l.journalEntryId, [formatted]);
  }

  const enrichedEntries = recentEntries.map((entry) => ({
    ...entry,
    lines: linesByEntryId.get(entry.id) || [],
  }));

  const result = {
    cashBalance,
    receivablesBalance,
    payablesBalance,
    revenue,
    cogs,
    grossProfit,
    operatingExpenses,
    operatingProfit,
    pendingApprovals: unifiedInboxCount,
    pendingAudits: poCounts?.auditCount ?? 0,
    pendingBills: poCounts?.pendingBillsCount ?? 0,
    drafts: draftCount,
    unreconciledBankFeeds: 0,
    unsettledInterBranch: 0,
    overdueCustomerInvoices: 0,
    overdueVendorBills: 0,
    recentEntries: enrichedEntries,
    comparisons,
    trendData,
  };

  setBoundedCache(dashboardCache, cacheKey, { expiresAt: Date.now() + DASHBOARD_TTL_MS, data: result });
  return result;
}
