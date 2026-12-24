"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getSessionContext } from "@/domains/session/service";
import { db } from "@/db";
import { 
  employees, 
  people, 
  rawBiometricPunches, 
  employeeLeaveBalances, 
  leaveTypes,
  taskInstances,
  taskDefinitions,
  businessRoles,
  authUsers,
  payslips,
  payrollRuns,
  payslipComponents,
} from "@/db/schema";
import { fetchAdvancesDashboardData } from "@/app/payroll/advances/actions";
import { getEmployeeOngoingInstallments } from "@/domains/payroll/advances/requests";
import { eq, and, desc, gte, lte, or, inArray } from "drizzle-orm";
import { getEffectiveUserAuthority } from "@/domains/session/delegationAuthority";

export interface EmployeeDashboardPulse {
  employee: {
    id: string;
    employeeCode: string;
    displayName: string;
    jobTitle?: string | null;
    photoUrl?: string | null;
  };
  attendanceToday: {
    status: "PUNCHED_IN" | "PUNCHED_OUT" | "ON_BREAK" | "NOT_PUNCHED";
    firstPunchIn?: string | null;
    lastPunchOut?: string | null;
    totalPunchesCount: number;
    punches: { punchType: string; time: string }[];
  };
  leaveSummary: {
    leaveTypeName: string;
    closingBalance: string;
    isPaid?: boolean;
    allowZeroBalance?: boolean;
  }[];
  assignedTasks: {
    id: string;
    title: string;
    priority: "HIGH" | "MEDIUM" | "LOW" | "NORMAL";
    status: "PENDING" | "IN_PROGRESS" | "ESCALATED" | "COMPLETED" | "OVERDUE";
    dueAt?: string | null;
    dueText?: string | null;
    actionUrl?: string | null;
    actionLabel?: string | null;
  }[];
  pendingDisbursementsCount?: number;
  ongoingInstallments?: {
    id: string;
    advanceTypeName: string;
    totalAmount: number;
    totalCount: number;
    paidCount: number;
    pendingCount: number;
    remainingAmount: number;
    nextDeductionAmount: number;
    nextDueDate: string | null;
  }[];
}

export async function fetchEmployeePersonalPulse(params?: {
  organizationId?: string;
  locationId?: string;
}): Promise<{
  success: boolean;
  isExecutive: boolean;
  data?: EmployeeDashboardPulse | null;
  error?: string;
}> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) {
      return { success: false, isExecutive: false, error: "Unauthorized" };
    }

    const context = await getSessionContext(session.user);
    const primaryScope = context.scopes[0];
    const organizationId = params?.organizationId || primaryScope?.organizationId;
    const locationId = params?.locationId || primaryScope?.locationId;

    if (!organizationId) {
      return { success: false, isExecutive: false, error: "No organization context" };
    }

    // Check if user has executive perimeter privileges:
    // Only organization owners or roles explicitly granted executive cockpit read permission
    const activeScope = context.scopes.find(
      s => s.organizationId === organizationId && (!locationId || s.locationId === locationId)
    ) || primaryScope;

    const permissions = activeScope?.permissions || [];
    const isExecutive = Boolean(
      context.isOwner ||
      permissions.includes("command-center.executive_cockpit:read") ||
      permissions.includes("dashboard.executive:view")
    );

    // 1. Fetch employee record for current user
    const [emp] = await db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        jobTitle: employees.jobTitle,
        photoUrl: employees.photoUrl,
        personFirstName: people.firstName,
        personLastName: people.lastName,
        personDisplayName: people.displayName,
      })
      .from(employees)
      .innerJoin(people, eq(people.id, employees.personId))
      .where(
        and(
          eq(employees.userId, session.user.id),
          eq(employees.organizationId, organizationId)
        )
      )
      .limit(1);

    if (!emp) {
      // If user is executive without employee profile, return isExecutive = true
      return { success: true, isExecutive, data: null };
    }

    const displayName = emp.personDisplayName || `${emp.personFirstName} ${emp.personLastName || ""}`.trim() || emp.employeeCode;

    // 2. Fetch today's punches for this employee
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const punches = await db
      .select({
        punchTime: rawBiometricPunches.punchTimestamp,
        punchType: rawBiometricPunches.punchType,
      })
      .from(rawBiometricPunches)
      .where(
        and(
          eq(rawBiometricPunches.employeeId, emp.id),
          gte(rawBiometricPunches.punchTimestamp, todayStart),
          lte(rawBiometricPunches.punchTimestamp, todayEnd)
        )
      )
      .orderBy(rawBiometricPunches.punchTimestamp);

    const formatTimeIST = (d: Date | string) =>
      new Date(d).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      });

    let punchStatus: "PUNCHED_IN" | "PUNCHED_OUT" | "ON_BREAK" | "NOT_PUNCHED" = "NOT_PUNCHED";
    let firstPunchIn: string | null = null;
    let lastPunchOut: string | null = null;

    if (punches.length > 0) {
      const inPunch = punches.find(p => p.punchType === "PUNCH_IN");
      if (inPunch) {
        firstPunchIn = formatTimeIST(inPunch.punchTime);
      }

      const last = punches[punches.length - 1];
      if (last.punchType === "PUNCH_IN" || last.punchType === "BREAK_OUT") {
        punchStatus = "PUNCHED_IN";
      } else if (last.punchType === "BREAK_IN") {
        punchStatus = "ON_BREAK";
      } else if (last.punchType === "PUNCH_OUT") {
        punchStatus = "PUNCHED_OUT";
        lastPunchOut = formatTimeIST(last.punchTime);
      }
    }

    // 3. Fetch leave balances summary
    const balances = await db
      .select({
        leaveTypeName: leaveTypes.name,
        closingBalance: employeeLeaveBalances.closingBalance,
        isPaid: leaveTypes.isPaid,
        allowZeroBalance: leaveTypes.allowZeroBalance,
      })
      .from(employeeLeaveBalances)
      .leftJoin(leaveTypes, eq(employeeLeaveBalances.leaveTypeId, leaveTypes.id))
      .where(eq(employeeLeaveBalances.employeeId, emp.id))
      .limit(6);

    // 4. Fetch personal assigned tasks today
    const authority = await getEffectiveUserAuthority(session.user.id, organizationId);
    let userRoleIds: string[] = authority.effectiveRoleIds || [];

    const { employeeRoleAssignments } = await import("@/db/schema");
    const roleRows = await db
      .select({ roleId: employeeRoleAssignments.roleId })
      .from(employeeRoleAssignments)
      .where(
        and(
          eq(employeeRoleAssignments.employeeId, emp.id),
          eq(employeeRoleAssignments.isActive, true)
        )
      );
    userRoleIds = [...new Set([...userRoleIds, ...roleRows.map(r => r.roleId)])];

    // Expand userRoleIds to any duplicate role records with the exact same name in this organization
    let expandedRoleIds = [...userRoleIds];
    if (userRoleIds.length > 0) {
      const { businessRoles } = await import("@/db/schema");
      const assignedRoleRows = await db
        .select({ name: businessRoles.name })
        .from(businessRoles)
        .where(inArray(businessRoles.id, userRoleIds));
      const roleNames = [...new Set(assignedRoleRows.map(r => r.name).filter(Boolean))];
      if (roleNames.length > 0) {
        const matchingRoles = await db
          .select({ id: businessRoles.id })
          .from(businessRoles)
          .where(
            and(
              eq(businessRoles.organizationId, organizationId),
              inArray(businessRoles.name, roleNames)
            )
          );
        expandedRoleIds = [...new Set([...expandedRoleIds, ...matchingRoles.map(r => r.id)])];
      }
    }

    const taskConditions = [
      eq(taskInstances.organizationId, organizationId),
      inArray(taskInstances.status, ["pending", "in_progress", "overdue", "audit_pending"])
    ];

    if (locationId) {
      const { sql } = await import("drizzle-orm");
      taskConditions.push(
        or(
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          sql`${taskInstances.contextData}->>'locationId' IS NULL`
        )!
      );
    }

    if (expandedRoleIds.length > 0) {
      const { sql } = await import("drizzle-orm");
      taskConditions.push(
        or(
          eq(taskInstances.assignedUserId, session.user.id),
          inArray(taskInstances.assignedRoleId, expandedRoleIds),
          inArray(sql`${taskInstances.contextData}->>'initialRoleId'`, expandedRoleIds)
        )!
      );
    } else {
      taskConditions.push(eq(taskInstances.assignedUserId, session.user.id));
    }

    const taskRows = await db
      .select({
        instance: taskInstances,
        definition: taskDefinitions,
      })
      .from(taskInstances)
      .leftJoin(taskDefinitions, eq(taskInstances.definitionId, taskDefinitions.id))
      .where(and(...taskConditions))
      .orderBy(desc(taskInstances.createdAt))
      .limit(10);

    const now = Date.now();
    const istDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(now));
    const startOfTodayIST = new Date(`${istDateStr}T00:00:00+05:30`);

    const filteredTaskRows = taskRows.filter(({ instance }) => {
      const ctx = (instance.contextData as Record<string, unknown>) || {};
      if (ctx.closingStockSubmittedAt) {
        return false;
      }
      if (instance.status === "completed") {
        return instance.completedAt ? new Date(instance.completedAt) >= startOfTodayIST : false;
      }
      if (instance.status === "audit_pending") {
        // Once escalated to audit_pending, only show to the current assigned user/role (auditor/manager),
        // not the original initialRoleId team who cannot clear an audit_pending task.
        const isDirectAssignee = instance.assignedUserId === session.user.id;
        const isAssignedRole = Boolean(
          instance.assignedRoleId && expandedRoleIds.includes(instance.assignedRoleId)
        );
        return isDirectAssignee || isAssignedRole;
      }
      return true;
    });

    const taskScheduleIds = Array.from(
      new Set(
        filteredTaskRows
          .map(({ instance }) => (instance.contextData as any)?.scheduleId)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      )
    );
    const scheduleLabelMap = new Map<string, string>();
    if (taskScheduleIds.length > 0) {
      const { purchaseSchedules } = await import("@/db/schema");
      const schedLabels = await db
        .select({ id: purchaseSchedules.id, displayLabel: purchaseSchedules.displayLabel })
        .from(purchaseSchedules)
        .where(inArray(purchaseSchedules.id, taskScheduleIds));
      for (const s of schedLabels) {
        if (s.displayLabel?.trim()) {
          scheduleLabelMap.set(s.id, s.displayLabel.trim());
        }
      }
    }

    const assignedTasks = filteredTaskRows.map(({ instance, definition }) => {
      const ctx: any = instance.contextData || {};
      const liveScheduleLabel = ctx.scheduleId ? scheduleLabelMap.get(ctx.scheduleId) : undefined;
      const dueTime = instance.dueAt ? new Date(instance.dueAt).getTime() : null;
      const scheduledDateStr: string | undefined = ctx.scheduledDate;
      const isPastScheduledDate = Boolean(scheduledDateStr && scheduledDateStr < istDateStr);
      const isMaxEscalated = instance.status === "audit_pending";
      const isOverdue = isMaxEscalated || (dueTime ? dueTime < now : isPastScheduledDate);

      let dueText: string | null = null;
      if (instance.dueAt) {
        const timeStr = formatTimeIST(instance.dueAt);
        const dueDateIST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(instance.dueAt));
        const todayIST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(now));
        const yesterdayIST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
          new Date(now - 24 * 60 * 60 * 1000)
        );
        if (dueDateIST === todayIST) {
          dueText = timeStr;
        } else if (dueDateIST === yesterdayIST) {
          dueText = `Yesterday, ${timeStr}`;
        } else {
          const shortDate = new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
          }).format(new Date(instance.dueAt));
          dueText = `${shortDate}, ${timeStr}`;
        }
        if (isMaxEscalated) {
          dueText = `${dueText} • Max Escalated (Level ${instance.escalationLevel || 3})`;
        } else if (instance.escalationLevel && instance.escalationLevel > 0) {
          dueText = `${dueText} • Escalated (Level ${instance.escalationLevel})`;
        }
      }

      const priorityMap: Record<string, "HIGH" | "MEDIUM" | "LOW" | "NORMAL"> = {
        HIGH: "HIGH",
        MEDIUM: "MEDIUM",
        LOW: "LOW",
        NORMAL: "NORMAL"
      };

      let actionUrl = ctx.actionUrl || (definition?.contextTemplate as any)?.actionUrl || `/tasks`;
      if (
        ctx.vendorId &&
        (actionUrl.includes("/purchasing/purchase-orders/create") ||
          actionUrl.includes("/purchasing/stock-assessment"))
      ) {
        actionUrl = `/purchasing/eod-stock-close?vendorId=${ctx.vendorId}&taskId=${instance.id}`;
      }

      return {
        id: instance.id,
        title: liveScheduleLabel || (typeof ctx.displayLabel === "string" && ctx.displayLabel.trim()) || ctx.title || definition?.title || "Task",
        priority: (definition?.priority ? priorityMap[definition.priority] : undefined) || "NORMAL",
        status: (instance.status === "completed"
          ? "COMPLETED"
          : isOverdue
            ? "OVERDUE"
            : instance.escalationLevel && instance.escalationLevel > 0
              ? "ESCALATED"
              : Boolean(ctx.closingStockSubmittedAt)
                ? "COMPLETED"
                : (instance.status?.toUpperCase() as any)) || "PENDING",
        dueAt: instance.dueAt ? instance.dueAt.toISOString() : null,
        dueText,
        actionUrl,
        actionLabel: ctx.actionLabel || (definition?.contextTemplate as any)?.actionLabel || "View Task",
      };
    });

    // 4b. Also include today's scheduled purchasing routines assigned to the user's roles
    // that haven't been spawned into taskInstances yet (e.g., before their reminderTime).
    if (userRoleIds.length > 0) {
      const { purchaseSchedules, vendors, businessRoles } = await import("@/db/schema");
      const { isNull } = await import("drizzle-orm");

      // Expand userRoleIds to any duplicate role records with the exact same name in this organization
      const assignedRoleRows = await db
        .select({ name: businessRoles.name })
        .from(businessRoles)
        .where(inArray(businessRoles.id, userRoleIds));
      const roleNames = [...new Set(assignedRoleRows.map(r => r.name).filter(Boolean))];
      let expandedRoleIds = [...userRoleIds];
      if (roleNames.length > 0) {
        const matchingRoles = await db
          .select({ id: businessRoles.id })
          .from(businessRoles)
          .where(
            and(
              eq(businessRoles.organizationId, organizationId),
              inArray(businessRoles.name, roleNames)
            )
          );
        expandedRoleIds = [...new Set([...expandedRoleIds, ...matchingRoles.map(r => r.id)])];
      }

      const istNow = new Date();
      const istDateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(istNow);
      const startOfTodayIST = new Date(`${istDateStr}T00:00:00+05:30`);
      const istWeekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" })
        .format(istNow)
        .toUpperCase(); // e.g. "FRI"
      const istDayOfMonth = String(Number(istDateStr.split("-")[2]));

      const scheduleConditions = [
        eq(purchaseSchedules.organizationId, organizationId),
        eq(purchaseSchedules.isActive, true),
        inArray(purchaseSchedules.responsibleRoleId, expandedRoleIds),
      ];
      if (locationId) {
        scheduleConditions.push(
          or(
            eq(purchaseSchedules.locationId, locationId),
            isNull(purchaseSchedules.locationId)
          )!
        );
      }

      const activeSchedules = await db
        .select({
          id: purchaseSchedules.id,
          vendorId: purchaseSchedules.vendorId,
          vendorName: vendors.name,
          frequencyRule: purchaseSchedules.frequencyRule,
          reminderTime: purchaseSchedules.reminderTime,
          displayLabel: purchaseSchedules.displayLabel,
          priority: purchaseSchedules.priority,
        })
        .from(purchaseSchedules)
        .leftJoin(vendors, eq(purchaseSchedules.vendorId, vendors.id))
        .where(and(...scheduleConditions));

      const { gte } = await import("drizzle-orm");
      const todayTaskRows = await db
        .select({ contextData: taskInstances.contextData })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.organizationId, organizationId),
            gte(taskInstances.createdAt, startOfTodayIST)
          )
        );

      const spawnedTodayScheduleIds = new Set(
        todayTaskRows
          .map((t) => (t.contextData as any)?.scheduleId)
          .filter(Boolean)
      );

      const priorityMap: Record<string, "HIGH" | "MEDIUM" | "LOW" | "NORMAL"> = {
        HIGH: "HIGH",
        MEDIUM: "MEDIUM",
        LOW: "LOW",
        NORMAL: "NORMAL"
      };

      for (const sched of activeSchedules) {
        if (spawnedTodayScheduleIds.has(sched.id)) continue;

        const rule = (sched.frequencyRule || "").toUpperCase();
        let isDueToday = false;
        if (rule === "DAILY") {
          isDueToday = true;
        } else if (rule.startsWith("WEEKLY:") || rule.startsWith("BIWEEKLY:")) {
          isDueToday = rule.split(":")[1] === istWeekday;
        } else if (rule.startsWith("MONTHLY:")) {
          isDueToday = rule.split(":")[1] === istDayOfMonth;
        }

        if (!isDueToday) continue;

        const todayShortDate = new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
        }).format(istNow);

        const currentIstTime = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(istNow);
        const isUpcoming = Boolean(sched.reminderTime && currentIstTime < sched.reminderTime);

        assignedTasks.push({
          id: `schedule-${sched.id}`,
          title: sched.displayLabel?.trim() || `${sched.vendorName || "Purchasing Routine"} (${sched.reminderTime})`,
          priority: priorityMap[sched.priority] || "NORMAL",
          status: isUpcoming ? ("UPCOMING" as any) : "PENDING",
          dueAt: null,
          dueText: isUpcoming
            ? `Today (${todayShortDate}) • Starts at ${sched.reminderTime}`
            : `Today (${todayShortDate}) • Scheduled at ${sched.reminderTime}`,
          actionUrl: `/purchasing/eod-stock-close?vendorId=${sched.vendorId}`,
          actionLabel: isUpcoming ? `Starts at ${sched.reminderTime}` : "Open Routine",
        });
      }

      // 4c. Include Purchase Orders pending approval assigned to the user's roles
      const { purchaseOrders } = await import("@/db/schema");
      const poApprovalConditions = [
        eq(purchaseOrders.organizationId, organizationId),
        eq(purchaseOrders.status, "pending_approval"),
        inArray(purchaseOrders.reviewRoleId, expandedRoleIds),
      ];
      if (locationId) {
        poApprovalConditions.push(eq(purchaseOrders.locationId, locationId));
      }
      const pendingApprovalPos = await db
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          vendorName: vendors.name,
        })
        .from(purchaseOrders)
        .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
        .where(and(...poApprovalConditions));

      for (const po of pendingApprovalPos) {
        assignedTasks.push({
          id: `po-approval-${po.id}`,
          title: `Approve PO: ${po.poNumber}${po.vendorName ? ` (${po.vendorName})` : ""}`,
          priority: "HIGH",
          status: "PENDING",
          dueAt: null,
          dueText: "Pending Approval",
          actionUrl: `/purchasing/dashboard?reviewPoId=${po.id}&organizationId=${organizationId}${locationId ? `&locationId=${locationId}` : ""}`,
          actionLabel: "Review & Approve",
        });
      }
    }

    const canSeeDisbursements = Boolean(
      context.isOwner ||
      permissions.some(p => p.includes("finance") || p.includes("payables") || p.includes("cashier")) ||
      emp.jobTitle?.toLowerCase().includes("cashier")
    );

    // 4d. Include Purchase Orders in Receive stage assigned to the team (processOwnerRoleId, schedule responsibleRoleId fallback, or creator)
    {
      const { purchaseOrders, vendors, purchaseSchedules } = await import("@/db/schema");
      const { isNull } = await import("drizzle-orm");

      let responsibleVendorIds: string[] = [];
      if (expandedRoleIds.length > 0) {
        const respScheds = await db
          .select({ vendorId: purchaseSchedules.vendorId })
          .from(purchaseSchedules)
          .where(
            and(
              eq(purchaseSchedules.organizationId, organizationId),
              eq(purchaseSchedules.isActive, true),
              inArray(purchaseSchedules.responsibleRoleId, expandedRoleIds),
              locationId ? eq(purchaseSchedules.locationId, locationId) : undefined
            )
          );
        responsibleVendorIds = Array.from(new Set(respScheds.map((s) => s.vendorId).filter(Boolean)));
      }

      const receiveOwnerClauses = [eq(purchaseOrders.createdByUserId, session.user.id)];
      if (expandedRoleIds.length > 0) {
        receiveOwnerClauses.push(inArray(purchaseOrders.processOwnerRoleId, expandedRoleIds));
        if (responsibleVendorIds.length > 0) {
          receiveOwnerClauses.push(
            and(
              isNull(purchaseOrders.processOwnerRoleId),
              inArray(purchaseOrders.vendorId, responsibleVendorIds)
            )!
          );
        }
      }
      const receiveOwnerFilter = or(...receiveOwnerClauses)!;

      const receiveConditions = [
        eq(purchaseOrders.organizationId, organizationId),
        inArray(purchaseOrders.status, ["pending_receipt", "sent_to_vendor", "ordered", "approved", "in_transit"]),
        isNull(purchaseOrders.receivedByUserId),
        receiveOwnerFilter,
      ];
      if (locationId) {
        receiveConditions.push(eq(purchaseOrders.locationId, locationId));
      }

      const pendingReceivePos = await db
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          vendorId: purchaseOrders.vendorId,
          locationId: purchaseOrders.locationId,
          vendorName: vendors.name,
        })
        .from(purchaseOrders)
        .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
        .where(and(...receiveConditions))
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(15);

      // Look up schedule displayLabel (e.g. "Vegetables", "Chicken") for each vendor+location
      const receiveVendorIds = Array.from(new Set(pendingReceivePos.map((p) => p.vendorId).filter(Boolean)));
      const receiveScheduleLabelByVendorLoc = new Map<string, string>();
      const receiveScheduleLabelByVendor = new Map<string, string>();
      if (receiveVendorIds.length > 0) {
        const { purchaseSchedules } = await import("@/db/schema");
        const schedRows = await db
          .select({
            vendorId: purchaseSchedules.vendorId,
            locationId: purchaseSchedules.locationId,
            displayLabel: purchaseSchedules.displayLabel,
          })
          .from(purchaseSchedules)
          .where(
            and(
              eq(purchaseSchedules.organizationId, organizationId),
              eq(purchaseSchedules.isActive, true),
              inArray(purchaseSchedules.vendorId, receiveVendorIds)
            )
          );
        for (const s of schedRows) {
          const lbl = s.displayLabel?.trim();
          if (!lbl) continue;
          if (s.locationId) {
            receiveScheduleLabelByVendorLoc.set(`${s.vendorId}__${s.locationId}`, lbl);
          }
          if (!receiveScheduleLabelByVendor.has(s.vendorId)) {
            receiveScheduleLabelByVendor.set(s.vendorId, lbl);
          }
        }
      }

      const tenantQs = `organizationId=${organizationId}${locationId ? `&locationId=${locationId}` : ""}`;
      for (const po of pendingReceivePos) {
        const displayLabel =
          (po.locationId && receiveScheduleLabelByVendorLoc.get(`${po.vendorId}__${po.locationId}`)) ||
          receiveScheduleLabelByVendor.get(po.vendorId) ||
          po.vendorName ||
          po.poNumber ||
          po.id.slice(0, 8).toUpperCase();
        const poRef = po.poNumber || po.id.slice(0, 8).toUpperCase();

        assignedTasks.push({
          id: `po-receive-${po.id}`,
          title: `Receive: ${displayLabel}`,
          priority: "HIGH",
          status: "PENDING",
          dueAt: null,
          dueText: `${poRef} • Receive Stage`,
          actionUrl: `/purchasing/receive/${po.id}?${tenantQs}&from=dashboard`,
          actionLabel: "Receive",
        });
      }

      // 4e. Include Received Purchase Orders awaiting Cashier Bill Audit on Cashier's main dashboard
      if (expandedRoleIds.length > 0 || canSeeDisbursements) {
        const cashierFilter =
          expandedRoleIds.length > 0 && canSeeDisbursements
            ? or(
                inArray(purchaseOrders.billReviewRoleId, expandedRoleIds),
                isNull(purchaseOrders.billReviewRoleId)
              )!
            : expandedRoleIds.length > 0
              ? inArray(purchaseOrders.billReviewRoleId, expandedRoleIds)
              : isNull(purchaseOrders.billReviewRoleId);

        const cashierConditions = [
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.status, "received"),
          cashierFilter,
        ];
        if (locationId) {
          cashierConditions.push(eq(purchaseOrders.locationId, locationId));
        }

        const pendingCashierPos = await db
          .select({
            id: purchaseOrders.id,
            poNumber: purchaseOrders.poNumber,
            vendorName: vendors.name,
          })
          .from(purchaseOrders)
          .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
          .where(and(...cashierConditions))
          .orderBy(desc(purchaseOrders.createdAt))
          .limit(15);

        for (const po of pendingCashierPos) {
          assignedTasks.push({
            id: `po-cashier-${po.id}`,
            title: `Cashier Bill Audit: ${po.poNumber || po.id.slice(0, 8).toUpperCase()}${po.vendorName ? ` (${po.vendorName})` : ""}`,
            priority: "HIGH",
            status: "PENDING",
            dueAt: null,
            dueText: "Goods Received • Verify Bill",
            actionUrl: `/finance/purchases-payables/audit-queue?${tenantQs}`,
            actionLabel: "Audit Bill",
          });
        }
      }
    }

    let pendingDisbursementsCount: number | undefined = undefined;
    if (canSeeDisbursements) {
      const advRes = await fetchAdvancesDashboardData(organizationId, locationId);
      if (advRes.success && advRes.data?.requests) {
        pendingDisbursementsCount = advRes.data.requests.filter(
          (r: any) => r.status === "APPROVED"
        ).length;
      }
    }

    const ongoingInstallments = await getEmployeeOngoingInstallments(emp.id);

    return {
      success: true,
      isExecutive,
      data: {
        pendingDisbursementsCount,
        ongoingInstallments,
        employee: {
          id: emp.id,
          employeeCode: emp.employeeCode,
          displayName,
          jobTitle: emp.jobTitle,
          photoUrl: emp.photoUrl,
        },
        attendanceToday: {
          status: punchStatus,
          firstPunchIn,
          lastPunchOut,
          totalPunchesCount: punches.length,
          punches: punches.map(p => ({
            punchType: p.punchType,
            time: formatTimeIST(p.punchTime)
          }))
        },
        leaveSummary: balances.map(b => ({
          leaveTypeName: b.leaveTypeName || "Leave",
          closingBalance: b.closingBalance || "0",
          isPaid: b.isPaid ?? true,
          allowZeroBalance: b.allowZeroBalance ?? false,
        })),
        assignedTasks,
      }
    };
  } catch (err: any) {
    console.error("fetchEmployeePersonalPulse error:", err);
    return { success: false, isExecutive: false, error: err.message };
  }
}

export interface MyLatestPayslip {
  id: string;
  periodStart: string;
  periodEnd: string;
  processedDate: string;
  status: string;
  employeeName: string;
  employeeCode: string;
  totalPresentDays: number;
  totalAbsentDays: number;
  grossAmount: number;
  deductionsAmount: number;
  netAmount: number;
  components: {
    componentName: string;
    type: string;
    amount: number;
  }[];
}

export async function fetchMyLatestPayslip(organizationId: string): Promise<{
  success: boolean;
  payslip?: MyLatestPayslip | null;
  error?: string;
}> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) {
      return { success: false, error: "Unauthorized" };
    }

    const empRows = await db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        displayName: people.displayName,
      })
      .from(employees)
      .leftJoin(people, eq(employees.personId, people.id))
      .where(
        and(
          eq(employees.userId, session.user.id),
          eq(employees.organizationId, organizationId)
        )
      )
      .limit(1);

    const emp = empRows[0];
    if (!emp) {
      return { success: false, error: "Employee record not found" };
    }

    const slipRows = await db
      .select({
        id: payslips.id,
        grossAmount: payslips.grossAmount,
        deductionsAmount: payslips.deductionsAmount,
        netAmount: payslips.netAmount,
        totalPresentDays: payslips.totalPresentDays,
        totalAbsentDays: payslips.totalAbsentDays,
        status: payslips.status,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
        runDate: payrollRuns.runDate,
      })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payslips.payrollRunId, payrollRuns.id))
      .where(eq(payslips.employeeId, emp.id))
      .orderBy(desc(payrollRuns.periodEnd), desc(payrollRuns.runDate))
      .limit(1);

    const slip = slipRows[0];
    if (!slip) {
      return { success: true, payslip: null };
    }

    const comps = await db
      .select({
        componentName: payslipComponents.componentName,
        type: payslipComponents.type,
        amount: payslipComponents.amount,
      })
      .from(payslipComponents)
      .where(eq(payslipComponents.payslipId, slip.id));

    return {
      success: true,
      payslip: {
        id: slip.id,
        periodStart: slip.periodStart,
        periodEnd: slip.periodEnd,
        processedDate: slip.runDate
          ? new Date(slip.runDate).toLocaleDateString("en-IN")
          : "",
        status: slip.status || "PROCESSED",
        employeeName: emp.displayName || "Employee",
        employeeCode: emp.employeeCode || "",
        totalPresentDays: Number(slip.totalPresentDays ?? 0),
        totalAbsentDays: Number(slip.totalAbsentDays ?? 0),
        grossAmount: Number(slip.grossAmount ?? 0),
        deductionsAmount: Number(slip.deductionsAmount ?? 0),
        netAmount: Number(slip.netAmount ?? 0),
        components: comps.map((c) => ({
          componentName: c.componentName,
          type: c.type,
          amount: Number(c.amount ?? 0),
        })),
      },
    };
  } catch (err: any) {
    console.error("fetchMyLatestPayslip error:", err);
    return { success: false, error: err?.message || "Failed to load payslip" };
  }
}

export interface PunchDetailItem {
  id: string;
  punchType: string;
  time: string;
  isoTime: string;
  source: string | null;
}

export interface DailyAttendanceRecord {
  date: string; // YYYY-MM-DD in IST
  displayDate: string; // e.g. "Mon, 14 Dec"
  firstIn: string | null;
  lastOut: string | null;
  totalMinutes: number;
  durationFormatted: string;
  status: "COMPLETE" | "INCOMPLETE" | "ACTIVE";
  punches: PunchDetailItem[];
}

export interface MyAttendanceDetails {
  monthLabel: string;
  year: number;
  month: number; // 1-12
  summary: {
    daysPresent: number;
    totalHoursFormatted: string;
    avgHoursFormatted: string;
    incompleteDays: number;
    totalPunches: number;
  };
  days: DailyAttendanceRecord[];
}

function formatDurationMinutes(totalMins: number): string {
  if (totalMins <= 0) return "0h 0m";
  const hrs = Math.floor(totalMins / 60);
  const mins = Math.round(totalMins % 60);
  return `${hrs}h ${mins}m`;
}

export async function fetchMyAttendanceDetails(
  organizationId: string,
  year?: number,
  month?: number // 1-12
): Promise<{
  success: boolean;
  data?: MyAttendanceDetails;
  error?: string;
}> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) {
      return { success: false, error: "Unauthorized" };
    }

    const [emp] = await db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
      })
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.userId, session.user.id)
        )
      )
      .limit(1);

    if (!emp) {
      return { success: false, error: "Employee record not found" };
    }

    // Determine target year/month in IST
    const nowIst = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
    );
    const targetYear = year ?? nowIst.getFullYear();
    const targetMonth = month ?? nowIst.getMonth() + 1; // 1-12

    // Build IST month boundaries in UTC
    const startIstStr = `${targetYear}-${String(targetMonth).padStart(2, "0")}-01T00:00:00+05:30`;
    const nextMonthYear = targetMonth === 12 ? targetYear + 1 : targetYear;
    const nextMonth = targetMonth === 12 ? 1 : targetMonth + 1;
    const endIstStr = `${nextMonthYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+05:30`;

    const startDate = new Date(startIstStr);
    const endDate = new Date(endIstStr);

    const punchRows = await db
      .select({
        id: rawBiometricPunches.id,
        punchType: rawBiometricPunches.punchType,
        punchTime: rawBiometricPunches.punchTimestamp,
      })
      .from(rawBiometricPunches)
      .where(
        and(
          eq(rawBiometricPunches.organizationId, organizationId),
          eq(rawBiometricPunches.employeeId, emp.id),
          gte(rawBiometricPunches.punchTimestamp, startDate),
          lte(rawBiometricPunches.punchTimestamp, new Date(endDate.getTime() - 1))
        )
      )
      .orderBy(rawBiometricPunches.punchTimestamp);

    const todayIstKey = nowIst.toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    });

    // Group punches by IST date (YYYY-MM-DD)
    const grouped = new Map<string, typeof punchRows>();
    for (const row of punchRows) {
      const dateKey = new Date(row.punchTime).toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
      });
      const list = grouped.get(dateKey) || [];
      list.push(row);
      grouped.set(dateKey, list);
    }

    const days: DailyAttendanceRecord[] = [];
    let totalMinutesAll = 0;
    let incompleteDays = 0;

    // Sort dates descending (most recent first)
    const sortedDates = Array.from(grouped.keys()).sort((a, b) =>
      b.localeCompare(a)
    );

    for (const dateKey of sortedDates) {
      const dayPunches = grouped.get(dateKey) || [];
      const firstInRow = dayPunches.find((p) => p.punchType === "PUNCH_IN");
      const lastOutRow = [...dayPunches]
        .reverse()
        .find((p) => p.punchType === "PUNCH_OUT");

      // Calculate working minutes from PUNCH_IN -> PUNCH_OUT pairs
      let dayMinutes = 0;
      let openInTime: number | null = null;
      for (const p of dayPunches) {
        const ts = new Date(p.punchTime).getTime();
        if (p.punchType === "PUNCH_IN" || p.punchType === "BREAK_END") {
          if (openInTime === null) openInTime = ts;
        } else if (p.punchType === "PUNCH_OUT" || p.punchType === "BREAK_START") {
          if (openInTime !== null) {
            dayMinutes += Math.max(0, (ts - openInTime) / 60000);
            openInTime = null;
          }
        }
      }

      const lastPunch = dayPunches[dayPunches.length - 1];
      const isStillOpen =
        openInTime !== null ||
        (lastPunch &&
          (lastPunch.punchType === "PUNCH_IN" ||
            lastPunch.punchType === "BREAK_END" ||
            lastPunch.punchType === "BREAK_START"));

      let status: "COMPLETE" | "INCOMPLETE" | "ACTIVE" = "COMPLETE";
      if (isStillOpen) {
        if (dateKey === todayIstKey) {
          status = "ACTIVE";
        } else {
          status = "INCOMPLETE";
          incompleteDays += 1;
        }
      }

      totalMinutesAll += dayMinutes;

      const displayDate = new Date(`${dateKey}T12:00:00+05:30`).toLocaleDateString(
        "en-IN",
        {
          timeZone: "Asia/Kolkata",
          weekday: "short",
          day: "2-digit",
          month: "short",
        }
      );

      days.push({
        date: dateKey,
        displayDate,
        firstIn: firstInRow
          ? new Date(firstInRow.punchTime).toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
          : null,
        lastOut: lastOutRow
          ? new Date(lastOutRow.punchTime).toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
          : null,
        totalMinutes: Math.round(dayMinutes),
        durationFormatted: formatDurationMinutes(dayMinutes),
        status,
        punches: dayPunches.map((p) => ({
          id: p.id,
          punchType: p.punchType,
          time: new Date(p.punchTime).toLocaleTimeString("en-IN", {
            timeZone: "Asia/Kolkata",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
          }),
          isoTime: new Date(p.punchTime).toISOString(),
          source: null,
        })),
      });
    }

    const daysPresent = days.length;
    const avgMinutes = daysPresent > 0 ? totalMinutesAll / daysPresent : 0;

    const monthLabel = new Date(
      `${targetYear}-${String(targetMonth).padStart(2, "0")}-15T12:00:00+05:30`
    ).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      month: "long",
      year: "numeric",
    });

    return {
      success: true,
      data: {
        monthLabel,
        year: targetYear,
        month: targetMonth,
        summary: {
          daysPresent,
          totalHoursFormatted: formatDurationMinutes(totalMinutesAll),
          avgHoursFormatted: formatDurationMinutes(avgMinutes),
          incompleteDays,
          totalPunches: punchRows.length,
        },
        days,
      },
    };
  } catch (err: any) {
    console.error("fetchMyAttendanceDetails error:", err);
    return {
      success: false,
      error: err?.message || "Failed to load attendance details",
    };
  }
}
