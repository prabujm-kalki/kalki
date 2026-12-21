import { db } from "@/db";
import {
  employees,
  taskInstances,
  rawBiometricPunches,
  attendanceRegularizationRequests,
  dayCloseRecords,
  employeeRoleAssignments,
  businessRoles,
  purchaseOrders,
} from "@/db/schema";
import { eq, ne, or, and, inArray, sql, gte, lt } from "drizzle-orm";
import { getEodDispatchStatus } from "../../lib/eod-dispatch";
import { getEodGateAssignments } from "./eodGateAssignments";

export type BlockingTaskSummary = {
  id: string;
  title: string;
  taskType: string;
  status: string;
};

export type PunchOutEligibilityResult = {
  allowed: boolean;
  reason?: string;
  blockingTasks: BlockingTaskSummary[];
};

export type GateRuleCode =
  | "PREVIOUS_DAY_REGULARIZATION"
  | "eod_closing_stock"
  | "po_placed"
  | "cashier_eod_sale"
  | "supervisor_cash_flow";

export type AttendanceGateRulesConfig = Record<GateRuleCode, boolean>;

export const DEFAULT_GATE_RULES_CONFIG: AttendanceGateRulesConfig = {
  PREVIOUS_DAY_REGULARIZATION: true,
  eod_closing_stock: true,
  po_placed: true,
  cashier_eod_sale: true,
  supervisor_cash_flow: true,
};

export async function getAttendanceGateConfig(
  organizationId: string
): Promise<AttendanceGateRulesConfig> {
  try {
    const rows = await db.execute(sql`
      SELECT config FROM attendance_gate_configs
      WHERE organization_id = ${organizationId}::uuid
      LIMIT 1
    `);
    const saved =
      (rows.rows?.[0]?.config as Partial<AttendanceGateRulesConfig>) || {};
    return { ...DEFAULT_GATE_RULES_CONFIG, ...saved };
  } catch {
    return { ...DEFAULT_GATE_RULES_CONFIG };
  }
}

const TASK_TYPE_LABELS: Record<string, string> = {
  eod_closing_stock: "EOD Closing Stock",
  po_placed: "Purchase Order Placed",
  cashier_eod_sale: "Cashier EOD Sale Close",
  supervisor_cash_flow: "Daily Cash Flow",
};

/**
 * Pure evaluator: given a list of pending/in-progress tasks for an employee,
 * determines if punch-out is allowed.
 */
export function evaluatePunchOutGate(
  tasks: Array<{
    id: string;
    status: string;
    contextData: Record<string, unknown> | null;
  }>,
  options?: {
    disabledTaskTypes?: string[];
  }
): PunchOutEligibilityResult {
  const disabled = new Set(options?.disabledTaskTypes || []);
  const blockingTasks: BlockingTaskSummary[] = [];

  for (const task of tasks) {
    if (task.status !== "pending" && task.status !== "in_progress" && task.status !== "overdue") {
      continue;
    }
    const ctx = task.contextData || {};
    const blocksPunchOut = ctx.blocksPunchOut === true || ctx.blocksPunchOut === "true";
    if (!blocksPunchOut) {
      continue;
    }

    const taskType = String(ctx.taskType || "mandatory_task");
    if (disabled.has(taskType)) {
      continue;
    }

    const title = String(
      ctx.title || TASK_TYPE_LABELS[taskType] || "Mandatory Daily Task"
    );

    blockingTasks.push({
      id: task.id,
      title,
      taskType,
      status: task.status,
    });
  }

  if (blockingTasks.length > 0) {
    const names = blockingTasks.map((t) => t.title).join(", ");
    return {
      allowed: false,
      reason: `Punch-out blocked: Please complete your pending mandatory task(s) first: ${names}`,
      blockingTasks,
    };
  }

  return {
    allowed: true,
    blockingTasks: [],
  };
}

/**
 * Pure evaluator for the Cashier EOD Sale Close + WhatsApp PDF/Excel dispatch gate.
 */
export function evaluateCashierEodGate(params: {
  isCashier: boolean;
  gateEnabled: boolean;
  isDayClosed: boolean;
  pdfSent: boolean;
  excelSent: boolean;
}): { blockingTask: BlockingTaskSummary; reason: string } | null {
  if (!params.isCashier || !params.gateEnabled) {
    return null;
  }

  if (!params.isDayClosed) {
    return {
      blockingTask: {
        id: "cashier_eod_sale",
        title: "Cashier EOD Sale Close",
        taskType: "cashier_eod_sale",
        status: "pending",
      },
      reason:
        "Punch-out blocked: Complete Cashier EOD Day Close and send both EOD PDF & Excel reports to the owner via WhatsApp first.",
    };
  }

  if (!params.pdfSent || !params.excelSent) {
    return {
      blockingTask: {
        id: "cashier_eod_sale",
        title: "Send EOD PDF & Excel to Owner (WhatsApp)",
        taskType: "cashier_eod_sale",
        status: "in_progress",
      },
      reason:
        "Punch-out blocked: EOD is closed, but you must send both the EOD PDF and Excel reports to the owner via WhatsApp before punching out.",
    };
  }

  return null;
}

function getTodayIstDateString(): string {
  const now = new Date();
  const istNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const y = istNow.getFullYear();
  const m = String(istNow.getMonth() + 1).padStart(2, "0");
  const d = String(istNow.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Checks whether an employee is eligible to punch out at a location
 * by verifying that no mandatory punch-out-blocking tasks (e.g. EOD Closing Stock
 * for staff, Purchase Order Placed for supervisor, or Cashier EOD + WhatsApp PDF/Excel)
 * remain pending.
 */
export async function checkPunchOutEligibility(params: {
  organizationId: string;
  locationId: string;
  employeeId: string;
}): Promise<PunchOutEligibilityResult> {
  const { organizationId, locationId, employeeId } = params;

  const [emp] = await db
    .select({
      id: employees.id,
      userId: employees.userId,
      jobTitle: employees.jobTitle,
    })
    .from(employees)
    .where(
      and(
        eq(employees.id, employeeId),
        eq(employees.organizationId, organizationId)
      )
    );

  if (!emp) {
    return { allowed: true, blockingTasks: [] };
  }

  const pendingTasks = await db
    .select({
      id: taskInstances.id,
      status: taskInstances.status,
      contextData: taskInstances.contextData,
      assignedUserId: taskInstances.assignedUserId,
    })
    .from(taskInstances)
    .where(
      and(
        eq(taskInstances.organizationId, organizationId),
        inArray(taskInstances.status, ["pending", "in_progress", "overdue"]),
        sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
        sql`${taskInstances.contextData}->>'blocksPunchOut' = 'true'`
      )
    );

  const employeeTasks = pendingTasks.filter((t) => {
    const ctx = (t.contextData as Record<string, unknown>) || {};
    if (ctx.employeeId && ctx.employeeId === emp.id) return true;
    if (emp.userId && t.assignedUserId === emp.userId) return true;
    return false;
  });

  const gateConfig = await getAttendanceGateConfig(organizationId);
  const disabledTaskTypes = (
    ["eod_closing_stock", "po_placed", "cashier_eod_sale", "supervisor_cash_flow"] as const
  ).filter((code) => !gateConfig[code]);

  const taskGateResult = evaluatePunchOutGate(
    employeeTasks.map((t) => ({
      id: t.id,
      status: t.status,
      contextData: (t.contextData as Record<string, unknown>) || null,
    })),
    { disabledTaskTypes }
  );

  // Persistent per-location EOD Gate Assignments (survives across days even after yesterday's task completed)
  const persistentAssignments = await getEodGateAssignments(organizationId, locationId);
  const todayStr = getTodayIstDateString();
  const startOfTodayIst = new Date(`${todayStr}T00:00:00+05:30`);
  const extraBlockingTasks: BlockingTaskSummary[] = [];

  if (
    gateConfig.eod_closing_stock &&
    persistentAssignments.eod_closing_stock?.employeeId === emp.id &&
    !taskGateResult.blockingTasks.some((b) => b.taskType === "eod_closing_stock")
  ) {
    const [doneStockToday] = await db
      .select({ id: taskInstances.id })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          eq(taskInstances.status, "completed"),
          gte(taskInstances.completedAt, startOfTodayIst),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          or(
            sql`${taskInstances.contextData}->>'taskType' = 'eod_closing_stock'`,
            sql`${taskInstances.completionData}->>'type' = 'eod_closing_stock'`
          )!
        )
      )
      .limit(1);

    if (!doneStockToday) {
      extraBlockingTasks.push({
        id: "persistent_eod_closing_stock",
        title: TASK_TYPE_LABELS.eod_closing_stock,
        taskType: "eod_closing_stock",
        status: "pending",
      });
    }
  }

  if (
    gateConfig.po_placed &&
    persistentAssignments.po_placed?.employeeId === emp.id &&
    !taskGateResult.blockingTasks.some((b) => b.taskType === "po_placed")
  ) {
    const [donePoTaskToday] = await db
      .select({ id: taskInstances.id })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          eq(taskInstances.status, "completed"),
          gte(taskInstances.completedAt, startOfTodayIst),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          or(
            sql`${taskInstances.contextData}->>'taskType' = 'po_placed'`,
            sql`${taskInstances.completionData}->>'type' = 'po_placed'`
          )!
        )
      )
      .limit(1);

    const [poCreatedToday] = donePoTaskToday
      ? [donePoTaskToday]
      : await db
          .select({ id: purchaseOrders.id })
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.organizationId, organizationId),
              eq(purchaseOrders.locationId, locationId),
              gte(purchaseOrders.createdAt, startOfTodayIst),
              ne(purchaseOrders.status, "cancelled"),
              ne(purchaseOrders.status, "draft")
            )
          )
          .limit(1);

    if (!poCreatedToday) {
      extraBlockingTasks.push({
        id: "persistent_po_placed",
        title: TASK_TYPE_LABELS.po_placed,
        taskType: "po_placed",
        status: "pending",
      });
    }
  }

  if (
    gateConfig.supervisor_cash_flow &&
    persistentAssignments.supervisor_cash_flow?.employeeId === emp.id &&
    !taskGateResult.blockingTasks.some((b) => b.taskType === "supervisor_cash_flow")
  ) {
    const [closedCashToday] = await db
      .select({ id: dayCloseRecords.id })
      .from(dayCloseRecords)
      .where(
        and(
          eq(dayCloseRecords.organizationId, organizationId),
          eq(dayCloseRecords.locationId, locationId),
          eq(dayCloseRecords.date, todayStr),
          eq(dayCloseRecords.status, "CLOSED")
        )
      )
      .limit(1);

    if (!closedCashToday) {
      extraBlockingTasks.push({
        id: "persistent_supervisor_cash_flow",
        title: TASK_TYPE_LABELS.supervisor_cash_flow,
        taskType: "supervisor_cash_flow",
        status: "pending",
      });
    }
  }

  const combinedBlockingTasks = [
    ...taskGateResult.blockingTasks,
    ...extraBlockingTasks,
  ];
  const mergedTaskGateResult: PunchOutEligibilityResult =
    combinedBlockingTasks.length > 0
      ? {
          allowed: false,
          reason: `Punch-out blocked: Please complete your pending mandatory task(s) first: ${combinedBlockingTasks.map((t) => t.title).join(", ")}`,
          blockingTasks: combinedBlockingTasks,
        }
      : { allowed: true, blockingTasks: [] };

  // Cashier EOD Sale Close + WhatsApp PDF & Excel Gate
  if (gateConfig.cashier_eod_sale) {
    let isCashier = (emp.jobTitle || "").toLowerCase().includes("cashier");

    if (!isCashier) {
      const assignedRoles = await db
        .select({ roleName: businessRoles.name })
        .from(employeeRoleAssignments)
        .innerJoin(businessRoles, eq(employeeRoleAssignments.roleId, businessRoles.id))
        .where(
          and(
            eq(employeeRoleAssignments.organizationId, organizationId),
            eq(employeeRoleAssignments.employeeId, emp.id),
            eq(employeeRoleAssignments.isActive, true)
          )
        );
      isCashier = assignedRoles.some((r) =>
        (r.roleName || "").toLowerCase().includes("cashier")
      );
    }

    if (isCashier) {
      const todayStr = getTodayIstDateString();
      const [closedRow] = await db
        .select({ id: dayCloseRecords.id })
        .from(dayCloseRecords)
        .where(
          and(
            eq(dayCloseRecords.organizationId, organizationId),
            eq(dayCloseRecords.locationId, locationId),
            eq(dayCloseRecords.date, todayStr),
            eq(dayCloseRecords.status, "CLOSED")
          )
        )
        .limit(1);

      const dispatch = await getEodDispatchStatus({
        organizationId,
        locationId,
        date: todayStr,
      });

      const cashierGate = evaluateCashierEodGate({
        isCashier,
        gateEnabled: gateConfig.cashier_eod_sale,
        isDayClosed: Boolean(closedRow),
        pdfSent: dispatch.pdfSent,
        excelSent: dispatch.excelSent,
      });

      if (cashierGate) {
        return {
          allowed: false,
          reason: cashierGate.reason,
          blockingTasks: [
            ...mergedTaskGateResult.blockingTasks,
            cashierGate.blockingTask,
          ],
        };
      }
    }
  }

  return mergedTaskGateResult;
}

export type PunchInEligibilityResult = {
  allowed: boolean;
  reason?: string;
};

/**
 * Pure evaluator: blocks PUNCH_IN if yesterday had a PUNCH_IN without a PUNCH_OUT,
 * or an unclosed BREAK_IN without a BREAK_OUT, and no regularization request has
 * been submitted for yesterday.
 */
export function evaluatePunchInGate(params: {
  hasYesterdayPunchIn: boolean;
  hasYesterdayPunchOut: boolean;
  hasUnclosedYesterdayBreak?: boolean;
  hasRegularizationRequest: boolean;
}): PunchInEligibilityResult {
  const missingPunchOut = params.hasYesterdayPunchIn && !params.hasYesterdayPunchOut;
  const missingBreakOut = Boolean(params.hasUnclosedYesterdayBreak);

  if ((missingPunchOut || missingBreakOut) && !params.hasRegularizationRequest) {
    let reason: string;
    if (missingPunchOut && missingBreakOut) {
      reason =
        "Punch-in blocked: Yesterday's punch-out and break-out are missing. Please submit a regularization request first.";
    } else if (missingBreakOut) {
      reason =
        "Punch-in blocked: Yesterday's break-out is missing. Please submit a regularization request first.";
    } else {
      reason =
        "Punch-in blocked: Yesterday's punch-out is missing. Please submit a regularization request first.";
    }

    return {
      allowed: false,
      reason,
    };
  }
  return { allowed: true };
}

/**
 * Checks whether an employee is eligible to punch in today by verifying
 * that yesterday's punch-out was not missed (or has a regularization request).
 */
export async function checkPunchInEligibility(params: {
  organizationId: string;
  locationId: string;
  employeeId: string;
}): Promise<PunchInEligibilityResult> {
  const { organizationId, locationId, employeeId } = params;

  const gateConfig = await getAttendanceGateConfig(organizationId);
  if (!gateConfig.PREVIOUS_DAY_REGULARIZATION) {
    return { allowed: true };
  }

  const now = new Date();
  const istNow = new Date(
    now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  const startOfTodayIst = new Date(
    istNow.getFullYear(),
    istNow.getMonth(),
    istNow.getDate()
  );
  const startOfYesterdayIst = new Date(
    startOfTodayIst.getTime() - 24 * 60 * 60 * 1000
  );
  const yesterdayStr = `${startOfYesterdayIst.getFullYear()}-${String(
    startOfYesterdayIst.getMonth() + 1
  ).padStart(2, "0")}-${String(startOfYesterdayIst.getDate()).padStart(2, "0")}`;

  const yesterdayPunches = await db
    .select({ punchType: rawBiometricPunches.punchType })
    .from(rawBiometricPunches)
    .where(
      and(
        eq(rawBiometricPunches.organizationId, organizationId),
        eq(rawBiometricPunches.locationId, locationId),
        eq(rawBiometricPunches.employeeId, employeeId),
        gte(rawBiometricPunches.punchTimestamp, startOfYesterdayIst),
        lt(rawBiometricPunches.punchTimestamp, startOfTodayIst)
      )
    );

  const hasYesterdayPunchIn = yesterdayPunches.some(
    (p) => p.punchType === "PUNCH_IN"
  );
  const hasYesterdayPunchOut = yesterdayPunches.some(
    (p) => p.punchType === "PUNCH_OUT"
  );
  const breakInCount = yesterdayPunches.filter(
    (p) => p.punchType === "BREAK_IN"
  ).length;
  const breakOutCount = yesterdayPunches.filter(
    (p) => p.punchType === "BREAK_OUT"
  ).length;
  const hasUnclosedYesterdayBreak = breakInCount > breakOutCount;

  if ((!hasYesterdayPunchIn || hasYesterdayPunchOut) && !hasUnclosedYesterdayBreak) {
    return { allowed: true };
  }

  const regRequests = await db
    .select({ id: attendanceRegularizationRequests.id })
    .from(attendanceRegularizationRequests)
    .where(
      and(
        eq(attendanceRegularizationRequests.organizationId, organizationId),
        eq(attendanceRegularizationRequests.locationId, locationId),
        eq(attendanceRegularizationRequests.employeeId, employeeId),
        eq(attendanceRegularizationRequests.date, yesterdayStr)
      )
    );

  return evaluatePunchInGate({
    hasYesterdayPunchIn,
    hasYesterdayPunchOut,
    hasUnclosedYesterdayBreak,
    hasRegularizationRequest: regRequests.length > 0,
  });
}
