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
    status: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE";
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

    const taskConditions = [
      eq(taskInstances.organizationId, organizationId),
      eq(taskInstances.status, "pending")
    ];

    if (userRoleIds.length > 0) {
      taskConditions.push(
        or(
          eq(taskInstances.assignedUserId, session.user.id),
          inArray(taskInstances.assignedRoleId, userRoleIds)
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
      .innerJoin(taskDefinitions, eq(taskInstances.definitionId, taskDefinitions.id))
      .where(and(...taskConditions))
      .orderBy(desc(taskInstances.createdAt))
      .limit(10);

    const now = Date.now();
    const assignedTasks = taskRows.map(({ instance, definition }) => {
      const ctx: any = instance.contextData || {};
      const dueTime = instance.dueAt ? new Date(instance.dueAt).getTime() : null;
      const isOverdue = dueTime ? dueTime < now : false;

      let dueText: string | null = null;
      if (instance.dueAt) {
        dueText = formatTimeIST(instance.dueAt);
      }

      const priorityMap: Record<string, "HIGH" | "MEDIUM" | "LOW" | "NORMAL"> = {
        HIGH: "HIGH",
        MEDIUM: "MEDIUM",
        LOW: "LOW",
        NORMAL: "NORMAL"
      };

      return {
        id: instance.id,
        title: ctx.title || definition.title,
        priority: priorityMap[definition.priority] || "NORMAL",
        status: (isOverdue ? "OVERDUE" : (instance.status as any)) || "PENDING",
        dueAt: instance.dueAt ? instance.dueAt.toISOString() : null,
        dueText,
        actionUrl: ctx.actionUrl || (definition.contextTemplate as any)?.actionUrl || `/tasks`,
        actionLabel: ctx.actionLabel || (definition.contextTemplate as any)?.actionLabel || "View Task",
      };
    });

    const canSeeDisbursements = Boolean(
      context.isOwner ||
      permissions.some(p => p.includes("finance") || p.includes("payables") || p.includes("cashier")) ||
      emp.jobTitle?.toLowerCase().includes("cashier")
    );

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
