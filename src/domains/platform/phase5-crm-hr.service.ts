import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  crmDeals,
  employeeAssets,
  employeeExpenseClaims,
  employees,
  people,
  salesOrders,
  salesTargets,
} from "@/db/schema";
import { getAccountsBySystemCategory } from "@/domains/finance/ledger";
import { createIntegrationJournal } from "@/domains/finance/integration";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";
import { PlatformServiceError } from "./global-search.service";

import { DEAL_STAGES, type DealStage } from "./crm-constants";
export { DEAL_STAGES, type DealStage };

async function requireScopePermission(
  actor: { id: string } | null,
  organizationId: string,
  locationId: string,
  permissions?: string[],
) {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const grants = await loadAuthorizationGrants(actor.id);
  const hasLocationAccess =
    grants.isOwner ||
    grants.organizationMemberships.includes(organizationId) ||
    grants.locationMemberships.some(
      (m) => m.organizationId === organizationId && m.locationId === locationId,
    );
  if (!hasLocationAccess) {
    throw new PlatformServiceError(
      "You do not have access to this organization or location",
      "FORBIDDEN",
    );
  }
  if (permissions && permissions.length > 0) {
    const ok = isAnyPermissionAuthorized(
      actor,
      { organizationId, locationId, permissions },
      grants,
    );
    if (!ok) {
      throw new PlatformServiceError("Insufficient permissions", "FORBIDDEN");
    }
  }
  return grants;
}

// ---------- CRM PIPELINE ----------
export async function listDeals(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "crm.customers:read",
    "sales.orders:read",
  ]);
  return db
    .select()
    .from(crmDeals)
    .where(
      and(
        eq(crmDeals.organizationId, input.organizationId),
        eq(crmDeals.locationId, input.locationId),
      ),
    )
    .orderBy(desc(crmDeals.updatedAt));
}

export async function createDeal(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    title: string;
    customerName: string;
    contactPhone?: string;
    stage?: DealStage;
    expectedValue?: number | string;
    probability?: number;
    expectedCloseDate?: string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "crm.customers:write",
    "sales.orders:write",
  ]);
  if (!input.title?.trim() || !input.customerName?.trim()) {
    throw new PlatformServiceError("title and customerName are required", "VALIDATION_ERROR");
  }
  const [created] = await db
    .insert(crmDeals)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      title: input.title.trim(),
      customerName: input.customerName.trim(),
      contactPhone: input.contactPhone?.trim() || null,
      stage: input.stage ?? "NEW",
      expectedValue: Number(input.expectedValue || 0).toFixed(2),
      probability: input.probability ?? 20,
      expectedCloseDate: input.expectedCloseDate || null,
    })
    .returning();
  return created;
}

export async function moveDealStage(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    dealId: string;
    stage: DealStage;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "crm.customers:write",
    "sales.orders:write",
  ]);
  if (!DEAL_STAGES.includes(input.stage)) {
    throw new PlatformServiceError("Invalid deal stage", "VALIDATION_ERROR");
  }
  const probMap: Record<DealStage, number> = {
    NEW: 20,
    QUALIFIED: 40,
    PROPOSAL: 65,
    NEGOTIATION: 80,
    WON: 100,
    LOST: 0,
  };
  const updated = await db
    .update(crmDeals)
    .set({
      stage: input.stage,
      probability: probMap[input.stage],
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(crmDeals.id, input.dealId),
        eq(crmDeals.organizationId, input.organizationId),
        eq(crmDeals.locationId, input.locationId),
      ),
    )
    .returning();
  if (updated.length === 0) {
    throw new PlatformServiceError("Deal not found in this location", "NOT_FOUND");
  }
  return updated[0];
}

// ---------- EXPENSE CLAIMS ----------
export async function submitExpenseClaim(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    employeeId: string;
    category: string;
    description: string;
    amount: number | string;
    expenseDate: string;
    receiptUrl?: string;
  },
) {
  const grants = await requireScopePermission(actor, input.organizationId, input.locationId);
  const [emp] = await db
    .select({ id: employees.id, userId: employees.userId })
    .from(employees)
    .where(
      and(
        eq(employees.id, input.employeeId),
        eq(employees.organizationId, input.organizationId),
        eq(employees.locationId, input.locationId),
      ),
    );
  if (!emp) {
    throw new PlatformServiceError("Employee not found in this location", "NOT_FOUND");
  }
  const isSelf = emp.userId === actor!.id;
  const canManage = isAnyPermissionAuthorized(
    actor!,
    {
      organizationId: input.organizationId,
      locationId: input.locationId,
      permissions: ["payroll.advances:write", "finance.invoices:write"],
    },
    grants,
  );
  if (!isSelf && !canManage) {
    throw new PlatformServiceError("Cannot submit expense claim for another employee", "FORBIDDEN");
  }

  const [claim] = await db
    .insert(employeeExpenseClaims)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      employeeId: input.employeeId,
      category: input.category.trim(),
      description: input.description.trim(),
      amount: Number(input.amount).toFixed(2),
      expenseDate: input.expenseDate.slice(0, 10),
      receiptUrl: input.receiptUrl || null,
      status: "PENDING",
    })
    .returning();
  return claim;
}

export async function listExpenseClaims(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId);
  return db
    .select({
      id: employeeExpenseClaims.id,
      employeeId: employeeExpenseClaims.employeeId,
      employeeName: people.displayName,
      category: employeeExpenseClaims.category,
      description: employeeExpenseClaims.description,
      amount: employeeExpenseClaims.amount,
      expenseDate: employeeExpenseClaims.expenseDate,
      receiptUrl: employeeExpenseClaims.receiptUrl,
      status: employeeExpenseClaims.status,
      createdAt: employeeExpenseClaims.createdAt,
    })
    .from(employeeExpenseClaims)
    .innerJoin(employees, eq(employeeExpenseClaims.employeeId, employees.id))
    .innerJoin(people, eq(employees.personId, people.id))
    .where(
      and(
        eq(employeeExpenseClaims.organizationId, input.organizationId),
        eq(employeeExpenseClaims.locationId, input.locationId),
      ),
    )
    .orderBy(desc(employeeExpenseClaims.createdAt))
    .limit(100);
}

export async function reviewExpenseClaim(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    claimId: string;
    action: "APPROVE" | "REJECT";
    reason?: string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "finance.invoices:write",
    "payroll.advances:write",
  ]);
  const nextStatus = input.action === "APPROVE" ? "APPROVED" : "REJECTED";
  const updated = await db
    .update(employeeExpenseClaims)
    .set({
      status: nextStatus,
      reviewedByUserId: actor!.id,
      reviewedAt: new Date(),
      rejectionReason: input.action === "REJECT" ? (input.reason || "Rejected") : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(employeeExpenseClaims.id, input.claimId),
        eq(employeeExpenseClaims.organizationId, input.organizationId),
        eq(employeeExpenseClaims.locationId, input.locationId),
      ),
    )
    .returning();
  if (updated.length === 0) {
    throw new PlatformServiceError("Expense claim not found in this location", "NOT_FOUND");
  }
  const claim = updated[0];
  let journalEntryId: string | null = null;

  if (input.action === "APPROVE") {
    try {
      const expenseAccounts = await getAccountsBySystemCategory(input.organizationId, "EXPENSE");
      const liabilityAccounts = await getAccountsBySystemCategory(input.organizationId, "LIABILITY");
      const assetAccounts =
        liabilityAccounts.length > 0
          ? []
          : await getAccountsBySystemCategory(input.organizationId, "ASSET");
      const creditAccountId = liabilityAccounts[0] ?? assetAccounts[0];
      const debitAccountId = expenseAccounts[0];
      const amountNum = Number(claim.amount || 0);

      if (debitAccountId && creditAccountId && amountNum > 0) {
        const res = await createIntegrationJournal(
          {
            organizationId: input.organizationId,
            locationId: input.locationId,
            sourceModule: "EXPENSE_CLAIM",
            sourceReferenceId: claim.id,
            entryDate: String(claim.expenseDate).slice(0, 10),
            narration: `Employee expense claim (${claim.category}): ${claim.description}`,
            totalAmount: amountNum,
            createdById: actor!.id,
            lines: [
              {
                accountId: debitAccountId,
                debit: amountNum,
                credit: 0,
                narration: `${claim.category} expense`,
                partyId: claim.employeeId,
                partyType: "EMPLOYEE",
              },
              {
                accountId: creditAccountId,
                debit: 0,
                credit: amountNum,
                narration: "Employee expense reimbursement payable",
                partyId: claim.employeeId,
                partyType: "EMPLOYEE",
              },
            ],
          },
          "PENDING_APPROVAL",
        );
        journalEntryId = res.journalId;
      }
    } catch {
      // Best-effort Finance integration; do not block claim approval if COA is unconfigured
    }
  }

  return { ...claim, journalEntryId };
}

// ---------- EMPLOYEE ASSETS ----------
export async function assignEmployeeAsset(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    employeeId: string;
    assetTag: string;
    assetName: string;
    conditionOnIssue?: string;
    notes?: string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "employee.directory:update",
  ]);
  const [emp] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(
        eq(employees.id, input.employeeId),
        eq(employees.organizationId, input.organizationId),
        eq(employees.locationId, input.locationId),
      ),
    );
  if (!emp) {
    throw new PlatformServiceError("Employee not found in this location", "NOT_FOUND");
  }

  const [asset] = await db
    .insert(employeeAssets)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      employeeId: input.employeeId,
      assetTag: input.assetTag.trim(),
      assetName: input.assetName.trim(),
      conditionOnIssue: input.conditionOnIssue || "GOOD",
      notes: input.notes || null,
    })
    .returning();
  return asset;
}

export async function returnEmployeeAsset(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    assetId: string;
    conditionOnReturn?: string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "employee.directory:update",
  ]);
  const updated = await db
    .update(employeeAssets)
    .set({
      returnedAt: new Date(),
      conditionOnReturn: input.conditionOnReturn || "GOOD",
    })
    .where(
      and(
        eq(employeeAssets.id, input.assetId),
        eq(employeeAssets.organizationId, input.organizationId),
        eq(employeeAssets.locationId, input.locationId),
      ),
    )
    .returning();
  if (updated.length === 0) {
    throw new PlatformServiceError("Asset not found in this location", "NOT_FOUND");
  }
  return updated[0];
}

export async function listEmployeeAssets(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; employeeId?: string },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "employee.directory:read",
  ]);
  const conds = [
    eq(employeeAssets.organizationId, input.organizationId),
    eq(employeeAssets.locationId, input.locationId),
  ];
  if (input.employeeId) conds.push(eq(employeeAssets.employeeId, input.employeeId));
  return db
    .select()
    .from(employeeAssets)
    .where(and(...conds))
    .orderBy(desc(employeeAssets.assignedAt))
    .limit(100);
}

// ---------- SALES TARGETS ----------
function normalizePeriodMonth(periodMonth?: string): string {
  const value = periodMonth?.trim() || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(value)) {
    throw new PlatformServiceError("periodMonth must be in YYYY-MM format", "VALIDATION_ERROR");
  }
  return value;
}

export async function upsertSalesTarget(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    employeeId: string;
    periodMonth?: string;
    targetAmount: number | string;
    commissionPct?: number | string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "sales.orders:write",
    "crm.customers:write",
  ]);
  const periodMonth = normalizePeriodMonth(input.periodMonth);
  const targetNum = Number(input.targetAmount);
  if (!Number.isFinite(targetNum) || targetNum <= 0) {
    throw new PlatformServiceError("targetAmount must be greater than 0", "VALIDATION_ERROR");
  }
  const commissionNum = Number(input.commissionPct ?? 0);

  const [emp] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(
        eq(employees.id, input.employeeId),
        eq(employees.organizationId, input.organizationId),
        eq(employees.locationId, input.locationId),
      ),
    );
  if (!emp) {
    throw new PlatformServiceError("Employee not found in this location", "NOT_FOUND");
  }

  const [row] = await db
    .insert(salesTargets)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      employeeId: input.employeeId,
      periodMonth,
      targetAmount: targetNum.toFixed(2),
      commissionPct: (Number.isFinite(commissionNum) ? commissionNum : 0).toFixed(2),
    })
    .onConflictDoUpdate({
      target: [
        salesTargets.organizationId,
        salesTargets.locationId,
        salesTargets.employeeId,
        salesTargets.periodMonth,
      ],
      set: {
        targetAmount: targetNum.toFixed(2),
        commissionPct: (Number.isFinite(commissionNum) ? commissionNum : 0).toFixed(2),
      },
    })
    .returning();

  return row;
}

export async function listSalesTargetProgress(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    periodMonth?: string;
  },
) {
  await requireScopePermission(actor, input.organizationId, input.locationId, [
    "sales.orders:read",
    "crm.customers:read",
  ]);
  const periodMonth = normalizePeriodMonth(input.periodMonth);
  const [yr, mo] = periodMonth.split("-").map(Number);
  const monthStart = new Date(Date.UTC(yr, mo - 1, 1));
  const nextMonthStart = new Date(Date.UTC(yr, mo, 1));

  const [targetRows, wonDealRows, orderTotalRows] = await Promise.all([
    db
      .select({
        id: salesTargets.id,
        employeeId: salesTargets.employeeId,
        employeeName: people.displayName,
        employeeCode: employees.employeeCode,
        periodMonth: salesTargets.periodMonth,
        targetAmount: salesTargets.targetAmount,
        commissionPct: salesTargets.commissionPct,
      })
      .from(salesTargets)
      .innerJoin(employees, eq(salesTargets.employeeId, employees.id))
      .innerJoin(people, eq(employees.personId, people.id))
      .where(
        and(
          eq(salesTargets.organizationId, input.organizationId),
          eq(salesTargets.locationId, input.locationId),
          eq(salesTargets.periodMonth, periodMonth),
        ),
      )
      .orderBy(desc(salesTargets.targetAmount)),
    db
      .select({
        ownerEmployeeId: crmDeals.ownerEmployeeId,
        totalWon: sql<string>`COALESCE(SUM(${crmDeals.expectedValue}), 0)`,
      })
      .from(crmDeals)
      .where(
        and(
          eq(crmDeals.organizationId, input.organizationId),
          eq(crmDeals.locationId, input.locationId),
          eq(crmDeals.stage, "WON"),
          gte(crmDeals.updatedAt, monthStart),
          lt(crmDeals.updatedAt, nextMonthStart),
        ),
      )
      .groupBy(crmDeals.ownerEmployeeId),
    db
      .select({
        totalSales: sql<string>`COALESCE(SUM(${salesOrders.netAmount}), 0)`,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.organizationId, input.organizationId),
          eq(salesOrders.locationId, input.locationId),
          gte(salesOrders.orderTimestamp, monthStart),
          lt(salesOrders.orderTimestamp, nextMonthStart),
        ),
      ),
  ]);

  const wonByEmployee = new Map<string, number>();
  let totalWonDeals = 0;
  for (const r of wonDealRows) {
    const val = Number(r.totalWon || 0);
    totalWonDeals += val;
    if (r.ownerEmployeeId) {
      wonByEmployee.set(r.ownerEmployeeId, val);
    }
  }

  const totalLocationSales = Number(orderTotalRows[0]?.totalSales || 0);
  const targets = targetRows.map((t) => {
    const targetAmt = Number(t.targetAmount || 0);
    const achievedAmt = wonByEmployee.get(t.employeeId) ?? 0;
    const attainmentPct = targetAmt > 0 ? Math.round((achievedAmt / targetAmt) * 100) : 0;
    const commissionPct = Number(t.commissionPct || 0);
    const estimatedCommission = Number(((achievedAmt * commissionPct) / 100).toFixed(2));
    return {
      ...t,
      targetAmount: targetAmt,
      achievedAmount: achievedAmt,
      attainmentPct,
      commissionPct,
      estimatedCommission,
    };
  });

  const totalTarget = targets.reduce((sum, t) => sum + t.targetAmount, 0);

  return {
    periodMonth,
    targets,
    summary: {
      totalTarget,
      totalWonDeals,
      totalLocationSales,
      overallAttainmentPct:
        totalTarget > 0 ? Math.round(((totalWonDeals || totalLocationSales) / totalTarget) * 100) : 0,
    },
  };
}
