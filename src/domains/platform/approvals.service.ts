import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  employeeExpenseClaims,
  employees,
  leaveRequests,
  people,
  purchaseOrders,
  salaryAdvances,
  vendors,
} from "@/db/schema";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";
import { PlatformServiceError } from "./global-search.service";
import { reviewExpenseClaim } from "./phase5-crm-hr.service";

export type ApprovalItemType =
  | "PURCHASE_ORDER"
  | "LEAVE_REQUEST"
  | "SALARY_ADVANCE"
  | "EXPENSE_CLAIM";

export interface UnifiedApprovalItem {
  id: string;
  itemType: ApprovalItemType;
  category: "PURCHASING" | "HR_ATTENDANCE" | "PAYROLL" | "EXPENSES";
  title: string;
  subtitle: string;
  amountOrDuration: string;
  status: string;
  createdAt: string;
  href: string;
  canAction: boolean;
}

export async function getPendingApprovals(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    category?: string | null;
  },
): Promise<{
  items: UnifiedApprovalItem[];
  counts: {
    total: number;
    purchasing: number;
    hrAttendance: number;
    payroll: number;
    expenses: number;
  };
}> {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const organizationId = input.organizationId?.trim();
  const locationId = input.locationId?.trim();

  if (!organizationId || !locationId) {
    throw new PlatformServiceError(
      "organizationId and locationId are required",
      "VALIDATION_ERROR",
    );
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

  const scopeQs = `organizationId=${encodeURIComponent(organizationId)}&locationId=${encodeURIComponent(locationId)}`;

  const canReadPo = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["purchasing.orders:read", "purchasing.orders:write"] },
    grants,
  );
  const canApprovePo = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["purchasing.orders:write"] },
    grants,
  );

  const canReadLeave = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["attendance.approvals:read", "attendance.approvals:approve"] },
    grants,
  );
  const canApproveLeave = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["attendance.approvals:approve"] },
    grants,
  );

  const canReadAdvances = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["payroll.advances:read", "payroll.advances:write"] },
    grants,
  );
  const canApproveAdvances = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["payroll.advances:write"] },
    grants,
  );

  const canReadExpenses = isAnyPermissionAuthorized(
    actor,
    {
      organizationId,
      locationId,
      permissions: [
        "finance.invoices:read",
        "finance.invoices:write",
        "payroll.advances:read",
        "payroll.advances:write",
      ],
    },
    grants,
  );
  const canApproveExpenses = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["finance.invoices:write", "payroll.advances:write"] },
    grants,
  );

  const [poRows, leaveRows, advanceRows, expenseRows] = await Promise.all([
    canReadPo
      ? db
          .select({
            id: purchaseOrders.id,
            poNumber: purchaseOrders.poNumber,
            status: purchaseOrders.status,
            totalAmount: purchaseOrders.totalAmount,
            createdAt: purchaseOrders.createdAt,
            vendorName: vendors.name,
          })
          .from(purchaseOrders)
          .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
          .where(
            and(
              eq(purchaseOrders.organizationId, organizationId),
              eq(purchaseOrders.locationId, locationId),
              inArray(purchaseOrders.status, ["draft", "pending_approval", "pending_review"]),
            ),
          )
          .orderBy(desc(purchaseOrders.createdAt))
          .limit(50)
      : Promise.resolve([]),
    canReadLeave
      ? db
          .select({
            id: leaveRequests.id,
            startDate: leaveRequests.startDate,
            endDate: leaveRequests.endDate,
            totalDays: leaveRequests.totalDays,
            reason: leaveRequests.reason,
            status: leaveRequests.status,
            createdAt: leaveRequests.createdAt,
            employeeName: people.displayName,
            employeeCode: employees.employeeCode,
          })
          .from(leaveRequests)
          .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
          .innerJoin(people, eq(employees.personId, people.id))
          .where(
            and(
              eq(leaveRequests.organizationId, organizationId),
              eq(leaveRequests.locationId, locationId),
              eq(leaveRequests.status, "PENDING"),
            ),
          )
          .orderBy(desc(leaveRequests.createdAt))
          .limit(50)
      : Promise.resolve([]),
    canReadAdvances
      ? db
          .select({
            id: salaryAdvances.id,
            amount: salaryAdvances.amount,
            reason: salaryAdvances.reason,
            status: salaryAdvances.status,
            createdAt: salaryAdvances.createdAt,
            employeeName: people.displayName,
            employeeCode: employees.employeeCode,
          })
          .from(salaryAdvances)
          .innerJoin(employees, eq(salaryAdvances.employeeId, employees.id))
          .innerJoin(people, eq(employees.personId, people.id))
          .where(
            and(
              eq(salaryAdvances.organizationId, organizationId),
              eq(salaryAdvances.locationId, locationId),
              eq(salaryAdvances.status, "PENDING"),
            ),
          )
          .orderBy(desc(salaryAdvances.createdAt))
          .limit(50)
      : Promise.resolve([]),
    canReadExpenses
      ? db
          .select({
            id: employeeExpenseClaims.id,
            category: employeeExpenseClaims.category,
            description: employeeExpenseClaims.description,
            amount: employeeExpenseClaims.amount,
            expenseDate: employeeExpenseClaims.expenseDate,
            status: employeeExpenseClaims.status,
            createdAt: employeeExpenseClaims.createdAt,
            employeeName: people.displayName,
            employeeCode: employees.employeeCode,
          })
          .from(employeeExpenseClaims)
          .innerJoin(employees, eq(employeeExpenseClaims.employeeId, employees.id))
          .innerJoin(people, eq(employees.personId, people.id))
          .where(
            and(
              eq(employeeExpenseClaims.organizationId, organizationId),
              eq(employeeExpenseClaims.locationId, locationId),
              eq(employeeExpenseClaims.status, "PENDING"),
            ),
          )
          .orderBy(desc(employeeExpenseClaims.createdAt))
          .limit(50)
      : Promise.resolve([]),
  ]);

  const purchasingItems: UnifiedApprovalItem[] = poRows.map((po) => ({
    id: po.id,
    itemType: "PURCHASE_ORDER",
    category: "PURCHASING",
    title: `${po.poNumber || `PO-${po.id.slice(0, 6)}`} — ${po.vendorName || "Vendor"}`,
    subtitle: `Status: ${po.status}`,
    amountOrDuration: `₹${Number(po.totalAmount || 0).toLocaleString("en-IN")}`,
    status: po.status,
    createdAt: po.createdAt.toISOString(),
    href: `/purchasing/purchase-orders/${po.id}?${scopeQs}`,
    canAction: canApprovePo,
  }));

  const hrItems: UnifiedApprovalItem[] = leaveRows.map((lv) => ({
    id: lv.id,
    itemType: "LEAVE_REQUEST",
    category: "HR_ATTENDANCE",
    title: `${lv.employeeName} (${lv.employeeCode}) — Leave Request`,
    subtitle: `${lv.startDate} to ${lv.endDate} • ${lv.reason}`,
    amountOrDuration: `${lv.totalDays} day(s)`,
    status: lv.status,
    createdAt: lv.createdAt.toISOString(),
    href: `/attendance/approvals?${scopeQs}`,
    canAction: canApproveLeave,
  }));

  const payrollItems: UnifiedApprovalItem[] = advanceRows.map((adv) => ({
    id: adv.id,
    itemType: "SALARY_ADVANCE",
    category: "PAYROLL",
    title: `${adv.employeeName} (${adv.employeeCode}) — Salary Advance`,
    subtitle: adv.reason || "Advance request",
    amountOrDuration: `₹${Number(adv.amount || 0).toLocaleString("en-IN")}`,
    status: adv.status,
    createdAt: adv.createdAt.toISOString(),
    href: `/payroll/advances?${scopeQs}`,
    canAction: canApproveAdvances,
  }));

  const expenseItems: UnifiedApprovalItem[] = expenseRows.map((exp) => ({
    id: exp.id,
    itemType: "EXPENSE_CLAIM",
    category: "EXPENSES",
    title: `${exp.employeeName} (${exp.employeeCode}) — ${exp.category} Claim`,
    subtitle: `${exp.expenseDate} • ${exp.description}`,
    amountOrDuration: `₹${Number(exp.amount || 0).toLocaleString("en-IN")}`,
    status: exp.status,
    createdAt: exp.createdAt.toISOString(),
    href: `/people?tab=expenses&${scopeQs}`,
    canAction: canApproveExpenses,
  }));

  const allItems = [...purchasingItems, ...hrItems, ...payrollItems, ...expenseItems].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const normalizedCategory = input.category?.toUpperCase();
  const filteredItems =
    normalizedCategory && normalizedCategory !== "ALL"
      ? allItems.filter((i) => i.category === normalizedCategory)
      : allItems;

  return {
    items: filteredItems,
    counts: {
      total: allItems.length,
      purchasing: purchasingItems.length,
      hrAttendance: hrItems.length,
      payroll: payrollItems.length,
      expenses: expenseItems.length,
    },
  };
}

export async function executeApprovalAction(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    itemType: ApprovalItemType;
    itemId: string;
    action: "APPROVE" | "REJECT";
    reason?: string;
  },
): Promise<{ ok: true; status: string }> {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const { organizationId, locationId, itemType, itemId, action, reason } = input;
  if (!organizationId || !locationId || !itemType || !itemId || !action) {
    throw new PlatformServiceError("Missing required fields", "VALIDATION_ERROR");
  }

  const grants = await loadAuthorizationGrants(actor.id);

  if (itemType === "PURCHASE_ORDER") {
    const allowed = isAnyPermissionAuthorized(
      actor,
      { organizationId, locationId, permissions: ["purchasing.orders:write"] },
      grants,
    );
    if (!allowed) {
      throw new PlatformServiceError("Missing purchasing.orders:write permission", "FORBIDDEN");
    }
    const nextStatus = action === "APPROVE" ? "approved" : "rejected";
    const updated = await db
      .update(purchaseOrders)
      .set({
        status: nextStatus,
        approvedByUserId: action === "APPROVE" ? actor.id : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(purchaseOrders.id, itemId),
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.locationId, locationId),
        ),
      )
      .returning({ id: purchaseOrders.id });
    if (updated.length === 0) {
      throw new PlatformServiceError("Purchase order not found in this location", "NOT_FOUND");
    }
    return { ok: true, status: nextStatus };
  }

  if (itemType === "LEAVE_REQUEST") {
    const allowed = isAnyPermissionAuthorized(
      actor,
      { organizationId, locationId, permissions: ["attendance.approvals:approve"] },
      grants,
    );
    if (!allowed) {
      throw new PlatformServiceError("Missing attendance.approvals:approve permission", "FORBIDDEN");
    }
    const nextStatus = action === "APPROVE" ? "APPROVED" : "REJECTED";
    const updated = await db
      .update(leaveRequests)
      .set({
        status: nextStatus,
        actionedBy: actor.id,
        actionedAt: new Date(),
        rejectionReason: action === "REJECT" ? (reason || "Rejected via Approvals Inbox") : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(leaveRequests.id, itemId),
          eq(leaveRequests.organizationId, organizationId),
          eq(leaveRequests.locationId, locationId),
        ),
      )
      .returning({ id: leaveRequests.id });
    if (updated.length === 0) {
      throw new PlatformServiceError("Leave request not found in this location", "NOT_FOUND");
    }
    return { ok: true, status: nextStatus };
  }

  if (itemType === "SALARY_ADVANCE") {
    const allowed = isAnyPermissionAuthorized(
      actor,
      { organizationId, locationId, permissions: ["payroll.advances:write"] },
      grants,
    );
    if (!allowed) {
      throw new PlatformServiceError("Missing payroll.advances:write permission", "FORBIDDEN");
    }
    const nextStatus = action === "APPROVE" ? "APPROVED" : "REJECTED";
    const updated = await db
      .update(salaryAdvances)
      .set({
        status: nextStatus,
        dateGiven: action === "APPROVE" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(salaryAdvances.id, itemId),
          eq(salaryAdvances.organizationId, organizationId),
          eq(salaryAdvances.locationId, locationId),
        ),
      )
      .returning({ id: salaryAdvances.id });
    if (updated.length === 0) {
      throw new PlatformServiceError("Salary advance not found in this location", "NOT_FOUND");
    }
    return { ok: true, status: nextStatus };
  }

  if (itemType === "EXPENSE_CLAIM") {
    const updated = await reviewExpenseClaim(actor, {
      organizationId,
      locationId,
      claimId: itemId,
      action,
      reason: reason || "Rejected via Approvals Inbox",
    });
    return { ok: true, status: updated.status };
  }

  throw new PlatformServiceError("Unsupported approval item type", "VALIDATION_ERROR");
}
