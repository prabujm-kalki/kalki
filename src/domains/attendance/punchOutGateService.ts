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
  purchaseSchedules,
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

export type PunchOutGateRuleCode =
  | "eod_closing_stock"
  | "po_placed"
  | "cashier_eod_sale"
  | "supervisor_cash_flow";

export type GateRuleCode =
  | "PREVIOUS_DAY_REGULARIZATION"
  | PunchOutGateRuleCode;

export type GateRuleDetail = {
  enabled: boolean;
  assignedRoleNames: string[];
  acceptedStatuses: string[];
  enforceAfterSlaOnly: boolean;
  slaTime?: string;
};

export type AttendanceGateRulesConfig = {
  PREVIOUS_DAY_REGULARIZATION: boolean;
  eod_closing_stock: boolean;
  po_placed: boolean;
  cashier_eod_sale: boolean;
  supervisor_cash_flow: boolean;
  ruleDetails?: Partial<Record<PunchOutGateRuleCode, Partial<GateRuleDetail>>>;
};

export const DEFAULT_GATE_RULE_DETAILS: Record<
  PunchOutGateRuleCode,
  GateRuleDetail
> = {
  eod_closing_stock: {
    enabled: true,
    assignedRoleNames: ["Head Chef"],
    acceptedStatuses: ["completed", "audit_pending"],
    enforceAfterSlaOnly: true,
    slaTime: "21:30",
  },
  po_placed: {
    enabled: true,
    assignedRoleNames: ["Supervisor"],
    acceptedStatuses: ["completed", "audit_pending"],
    enforceAfterSlaOnly: true,
    slaTime: "22:00",
  },
  cashier_eod_sale: {
    enabled: true,
    assignedRoleNames: ["Cashier"],
    acceptedStatuses: ["CLOSED"],
    enforceAfterSlaOnly: false,
    slaTime: "",
  },
  supervisor_cash_flow: {
    enabled: true,
    assignedRoleNames: ["Supervisor"],
    acceptedStatuses: ["CLOSED"],
    enforceAfterSlaOnly: true,
    slaTime: "22:30",
  },
};

export const DEFAULT_GATE_RULES_CONFIG: AttendanceGateRulesConfig = {
  PREVIOUS_DAY_REGULARIZATION: true,
  eod_closing_stock: true,
  po_placed: true,
  cashier_eod_sale: true,
  supervisor_cash_flow: true,
  ruleDetails: DEFAULT_GATE_RULE_DETAILS,
};

export function normalizeRoleName(name: string): string {
  const cleaned = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (cleaned === "supervioser") return "supervisor";
  return cleaned;
}

export function resolveGateRuleDetail(
  config: AttendanceGateRulesConfig,
  code: PunchOutGateRuleCode
): GateRuleDetail {
  const base = DEFAULT_GATE_RULE_DETAILS[code];
  const saved = config.ruleDetails?.[code];
  return {
    enabled: config[code] ?? saved?.enabled ?? base.enabled,
    assignedRoleNames:
      Array.isArray(saved?.assignedRoleNames)
        ? saved.assignedRoleNames
        : base.assignedRoleNames,
    acceptedStatuses:
      Array.isArray(saved?.acceptedStatuses) && saved.acceptedStatuses.length > 0
        ? saved.acceptedStatuses
        : base.acceptedStatuses,
    enforceAfterSlaOnly:
      typeof saved?.enforceAfterSlaOnly === "boolean"
        ? saved.enforceAfterSlaOnly
        : base.enforceAfterSlaOnly,
    slaTime:
      typeof saved?.slaTime === "string" ? saved.slaTime : base.slaTime,
  };
}

export function mergeAttendanceGateConfig(
  saved?: Partial<AttendanceGateRulesConfig> | null
): AttendanceGateRulesConfig {
  const base: AttendanceGateRulesConfig = {
    PREVIOUS_DAY_REGULARIZATION:
      saved?.PREVIOUS_DAY_REGULARIZATION ??
      DEFAULT_GATE_RULES_CONFIG.PREVIOUS_DAY_REGULARIZATION,
    eod_closing_stock:
      saved?.eod_closing_stock ?? DEFAULT_GATE_RULES_CONFIG.eod_closing_stock,
    po_placed: saved?.po_placed ?? DEFAULT_GATE_RULES_CONFIG.po_placed,
    cashier_eod_sale:
      saved?.cashier_eod_sale ?? DEFAULT_GATE_RULES_CONFIG.cashier_eod_sale,
    supervisor_cash_flow:
      saved?.supervisor_cash_flow ??
      DEFAULT_GATE_RULES_CONFIG.supervisor_cash_flow,
  };

  const ruleDetails: Record<PunchOutGateRuleCode, GateRuleDetail> = {
    eod_closing_stock: resolveGateRuleDetail(
      { ...base, ruleDetails: saved?.ruleDetails },
      "eod_closing_stock"
    ),
    po_placed: resolveGateRuleDetail(
      { ...base, ruleDetails: saved?.ruleDetails },
      "po_placed"
    ),
    cashier_eod_sale: resolveGateRuleDetail(
      { ...base, ruleDetails: saved?.ruleDetails },
      "cashier_eod_sale"
    ),
    supervisor_cash_flow: resolveGateRuleDetail(
      { ...base, ruleDetails: saved?.ruleDetails },
      "supervisor_cash_flow"
    ),
  };

  return { ...base, ruleDetails };
}

export function isSlaReached(params: {
  now?: Date;
  dueAt?: Date | null;
  enforceAfterSlaOnly: boolean;
  fallbackSlaTime?: string;
}): boolean {
  if (!params.enforceAfterSlaOnly) return true;
  const now = params.now ?? new Date();

  if (params.dueAt) {
    return now.getTime() >= new Date(params.dueAt).getTime();
  }

  if (params.fallbackSlaTime && /^\d{2}:\d{2}/.test(params.fallbackSlaTime)) {
    const [hh, mm] = params.fallbackSlaTime.slice(0, 5).split(":");
    const todayIst = getTodayIstDateString(now);
    const slaDate = new Date(`${todayIst}T${hh}:${mm}:00+05:30`);
    if (!Number.isNaN(slaDate.getTime())) {
      return now.getTime() >= slaDate.getTime();
    }
  }

  return true;
}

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
    return mergeAttendanceGateConfig(saved);
  } catch {
    return mergeAttendanceGateConfig();
  }
}

const TASK_TYPE_LABELS: Record<string, string> = {
  eod_closing_stock: "EOD Closing Stock",
  po_placed: "Purchase Order Placed",
  cashier_eod_sale: "Cashier EOD Sale Close",
  supervisor_cash_flow: "Daily Cash Flow",
};

/**
 * Pure evaluator: given a list of open tasks for an employee,
 * determines if punch-out is allowed based on accepted statuses and SLA timing.
 */
export function evaluatePunchOutGate(
  tasks: Array<{
    id: string;
    status: string;
    dueAt?: Date | null;
    contextData: Record<string, unknown> | null;
  }>,
  options?: {
    disabledTaskTypes?: string[];
    now?: Date;
    ruleDetails?: Partial<Record<PunchOutGateRuleCode, GateRuleDetail>>;
  }
): PunchOutEligibilityResult {
  const disabled = new Set(options?.disabledTaskTypes || []);
  const now = options?.now ?? new Date();
  const blockingTasks: BlockingTaskSummary[] = [];

  for (const task of tasks) {
    const ctx = task.contextData || {};
    const blocksPunchOut = ctx.blocksPunchOut === true || ctx.blocksPunchOut === "true";
    if (!blocksPunchOut) {
      continue;
    }

    const taskType = String(ctx.taskType || "mandatory_task");
    if (disabled.has(taskType)) {
      continue;
    }

    const detail =
      taskType in DEFAULT_GATE_RULE_DETAILS
        ? options?.ruleDetails?.[taskType as PunchOutGateRuleCode]
        : undefined;

    const acceptedStatuses =
      detail?.acceptedStatuses ??
      (Array.isArray(ctx.acceptedStatuses)
        ? (ctx.acceptedStatuses as string[])
        : ["completed"]);

    if (acceptedStatuses.includes(task.status)) {
      continue;
    }

    if (
      task.status !== "pending" &&
      task.status !== "in_progress" &&
      task.status !== "overdue" &&
      task.status !== "audit_pending"
    ) {
      continue;
    }

    const enforceAfterSlaOnly =
      detail?.enforceAfterSlaOnly ?? Boolean(ctx.enforceAfterSlaOnly);

    if (
      !isSlaReached({
        now,
        dueAt: task.dueAt ?? null,
        enforceAfterSlaOnly,
        fallbackSlaTime: detail?.slaTime,
      })
    ) {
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
 * Evaluates today's open routine purchase schedule tasks for punch-out gates:
 * - `eod_closing_stock`: blocks if any open scheduled task has not had closing stock submitted.
 * - `po_placed`: blocks if any open scheduled task (unless `skipPo` is true) is still pending PO placement.
 */
export function evaluateScheduledPurchaseGateTasks(
  tasks: Array<{
    id: string;
    status: string;
    contextData: Record<string, unknown> | null;
    skipPo?: boolean;
  }>
): {
  missingClosingStockTasks: BlockingTaskSummary[];
  pendingPoTasks: BlockingTaskSummary[];
} {
  const openStatuses = new Set(["pending", "in_progress", "overdue", "audit_pending"]);
  const missingClosingStockTasks: BlockingTaskSummary[] = [];
  const pendingPoTasks: BlockingTaskSummary[] = [];

  for (const task of tasks) {
    if (!openStatuses.has(task.status)) continue;
    const ctx = task.contextData || {};
    if (!ctx.scheduleId) continue;

    const label = String(
      ctx.displayLabel || ctx.vendorName || ctx.title || "Scheduled Purchase"
    );

    if (!ctx.closingStockSubmittedAt) {
      missingClosingStockTasks.push({
        id: task.id,
        title: `EOD Closing Stock (${label})`,
        taskType: "eod_closing_stock",
        status: task.status,
      });
    }

    if (!task.skipPo) {
      pendingPoTasks.push({
        id: task.id,
        title: `Purchase Order Placed (${label})`,
        taskType: "po_placed",
        status: task.status,
      });
    }
  }

  return { missingClosingStockTasks, pendingPoTasks };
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

function getTodayIstDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(now);
}

function employeeMatchesGateRoles(
  empRoleNames: string[],
  jobTitle: string | null,
  targetRoleNames: string[]
): boolean {
  if (targetRoleNames.length === 0) return false;
  const targets = targetRoleNames.map(normalizeRoleName);
  const hasAssignedRole = empRoleNames.some((r) =>
    targets.includes(normalizeRoleName(r))
  );
  if (hasAssignedRole) return true;

  if (jobTitle) {
    const normJob = normalizeRoleName(jobTitle);
    return targets.some((t) => normJob.includes(t) || t.includes(normJob));
  }
  return false;
}

/**
 * Checks whether an employee is eligible to punch out at a location
 * by evaluating task-wise punch-out gates using Role + SLA + Accepted Statuses.
 */
export async function checkPunchOutEligibility(params: {
  organizationId: string;
  locationId: string;
  employeeId: string;
}): Promise<PunchOutEligibilityResult> {
  const { organizationId, locationId, employeeId } = params;
  const now = new Date();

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

  const assignedRoles = await db
    .select({
      roleId: employeeRoleAssignments.roleId,
      roleName: businessRoles.name,
    })
    .from(employeeRoleAssignments)
    .innerJoin(
      businessRoles,
      eq(employeeRoleAssignments.roleId, businessRoles.id)
    )
    .where(
      and(
        eq(employeeRoleAssignments.organizationId, organizationId),
        eq(employeeRoleAssignments.employeeId, emp.id),
        eq(employeeRoleAssignments.isActive, true)
      )
    );

  const empRoleIds = new Set(assignedRoles.map((r) => r.roleId));
  const empRoleNames = assignedRoles.map((r) => r.roleName || "");

  const gateConfig = await getAttendanceGateConfig(organizationId);
  const ruleDetails: Record<PunchOutGateRuleCode, GateRuleDetail> = {
    eod_closing_stock: resolveGateRuleDetail(gateConfig, "eod_closing_stock"),
    po_placed: resolveGateRuleDetail(gateConfig, "po_placed"),
    cashier_eod_sale: resolveGateRuleDetail(gateConfig, "cashier_eod_sale"),
    supervisor_cash_flow: resolveGateRuleDetail(
      gateConfig,
      "supervisor_cash_flow"
    ),
  };

  const disabledTaskTypes = (
    [
      "eod_closing_stock",
      "po_placed",
      "cashier_eod_sale",
      "supervisor_cash_flow",
    ] as const
  ).filter((code) => !ruleDetails[code].enabled);

  const pendingTasks = await db
    .select({
      id: taskInstances.id,
      status: taskInstances.status,
      dueAt: taskInstances.dueAt,
      contextData: taskInstances.contextData,
      assignedUserId: taskInstances.assignedUserId,
      assignedRoleId: taskInstances.assignedRoleId,
    })
    .from(taskInstances)
    .where(
      and(
        eq(taskInstances.organizationId, organizationId),
        inArray(taskInstances.status, [
          "pending",
          "in_progress",
          "overdue",
          "audit_pending",
        ]),
        sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
        sql`${taskInstances.contextData}->>'blocksPunchOut' = 'true'`
      )
    );

  const employeeTasks = pendingTasks.filter((t) => {
    const ctx = (t.contextData as Record<string, unknown>) || {};
    if (ctx.employeeId && ctx.employeeId === emp.id) return true;
    if (emp.userId && t.assignedUserId === emp.userId) return true;
    if (t.assignedRoleId && empRoleIds.has(t.assignedRoleId)) return true;

    const taskType = String(ctx.taskType || "");
    if (taskType in DEFAULT_GATE_RULE_DETAILS) {
      const detail = ruleDetails[taskType as PunchOutGateRuleCode];
      if (
        employeeMatchesGateRoles(
          empRoleNames,
          emp.jobTitle,
          detail.assignedRoleNames
        )
      ) {
        return true;
      }
    }
    return false;
  });

  const taskGateResult = evaluatePunchOutGate(
    employeeTasks.map((t) => ({
      id: t.id,
      status: t.status,
      dueAt: t.dueAt,
      contextData: (t.contextData as Record<string, unknown>) || null,
    })),
    { disabledTaskTypes, now, ruleDetails }
  );

  // Persistent per-location EOD Gate Assignments (fallback/override) + Role-based EOD Gates
  const persistentAssignments = await getEodGateAssignments(
    organizationId,
    locationId
  );
  const todayStr = getTodayIstDateString(now);
  const startOfTodayIst = new Date(`${todayStr}T00:00:00+05:30`);
  const extraBlockingTasks: BlockingTaskSummary[] = [];

  const appliesToEmployee = (code: PunchOutGateRuleCode) => {
    const detail = ruleDetails[code];
    if (!detail.enabled) return false;
    if (
      !isSlaReached({
        now,
        enforceAfterSlaOnly: detail.enforceAfterSlaOnly,
        fallbackSlaTime: detail.slaTime,
      })
    ) {
      return false;
    }
    const assignedMatch =
      code !== "cashier_eod_sale" &&
      persistentAssignments[code]?.employeeId === emp.id;
    return (
      assignedMatch ||
      employeeMatchesGateRoles(
        empRoleNames,
        emp.jobTitle,
        detail.assignedRoleNames
      )
    );
  };

  type TaskStatus = (typeof taskInstances.$inferSelect)["status"];

  const checkStockGate =
    appliesToEmployee("eod_closing_stock") &&
    !taskGateResult.blockingTasks.some((b) => b.taskType === "eod_closing_stock");
  const checkPoGate =
    appliesToEmployee("po_placed") &&
    !taskGateResult.blockingTasks.some((b) => b.taskType === "po_placed");

  let scheduledGate: ReturnType<typeof evaluateScheduledPurchaseGateTasks> = {
    missingClosingStockTasks: [],
    pendingPoTasks: [],
  };

  if (checkStockGate || checkPoGate) {
    const todayScheduledTasks = await db
      .select({
        id: taskInstances.id,
        status: taskInstances.status,
        contextData: taskInstances.contextData,
      })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          inArray(taskInstances.status, [
            "pending",
            "in_progress",
            "overdue",
            "audit_pending",
          ]),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          sql`${taskInstances.contextData}->>'scheduleId' IS NOT NULL`,
          or(
            sql`${taskInstances.contextData}->>'scheduledDate' = ${todayStr}`,
            gte(taskInstances.createdAt, startOfTodayIst)
          )!
        )
      );

    const scheduleIds = Array.from(
      new Set(
        todayScheduledTasks
          .map((t) => ((t.contextData as Record<string, unknown>)?.scheduleId as string) || "")
          .filter(Boolean)
      )
    );

    const skipPoScheduleIds = new Set<string>();
    if (scheduleIds.length > 0) {
      const skipRows = await db
        .select({ id: purchaseSchedules.id })
        .from(purchaseSchedules)
        .where(
          and(
            inArray(purchaseSchedules.id, scheduleIds),
            eq(purchaseSchedules.skipPo, true)
          )
        );
      for (const r of skipRows) {
        skipPoScheduleIds.add(r.id);
      }
    }

    scheduledGate = evaluateScheduledPurchaseGateTasks(
      todayScheduledTasks.map((t) => {
        const ctx = (t.contextData as Record<string, unknown>) || null;
        const sid = ctx?.scheduleId ? String(ctx.scheduleId) : "";
        return {
          id: t.id,
          status: t.status,
          contextData: ctx,
          skipPo: sid ? skipPoScheduleIds.has(sid) : false,
        };
      })
    );
  }

  if (checkStockGate) {
    if (scheduledGate.missingClosingStockTasks.length > 0) {
      extraBlockingTasks.push(...scheduledGate.missingClosingStockTasks);
    } else {
      const accepted = ruleDetails.eod_closing_stock.acceptedStatuses as TaskStatus[];
      const [doneStockToday] = await db
        .select({ id: taskInstances.id })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.organizationId, organizationId),
            sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
            or(
              and(
                inArray(taskInstances.status, accepted),
                gte(sql`COALESCE(${taskInstances.completedAt}, ${taskInstances.updatedAt})`, startOfTodayIst),
                or(
                  sql`${taskInstances.contextData}->>'taskType' = 'eod_closing_stock'`,
                  sql`${taskInstances.completionData}->>'type' = 'eod_closing_stock'`
                )!
              ),
              sql`(${taskInstances.contextData}->>'closingStockSubmittedAt')::timestamptz >= ${startOfTodayIst.toISOString()}::timestamptz`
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
  }

  if (checkPoGate) {
    if (scheduledGate.pendingPoTasks.length > 0) {
      extraBlockingTasks.push(...scheduledGate.pendingPoTasks);
    } else {
      const accepted = ruleDetails.po_placed.acceptedStatuses as TaskStatus[];
      const [donePoTaskToday] = await db
        .select({ id: taskInstances.id })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.organizationId, organizationId),
            inArray(taskInstances.status, accepted),
            gte(sql`COALESCE(${taskInstances.completedAt}, ${taskInstances.updatedAt})`, startOfTodayIst),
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
  }

  if (
    appliesToEmployee("supervisor_cash_flow") &&
    !taskGateResult.blockingTasks.some(
      (b) => b.taskType === "supervisor_cash_flow"
    )
  ) {
    const accepted = ruleDetails.supervisor_cash_flow.acceptedStatuses;
    const [doneCashFlowTaskToday] = await db
      .select({ id: taskInstances.id })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          inArray(taskInstances.status, accepted as TaskStatus[]),
          gte(sql`COALESCE(${taskInstances.completedAt}, ${taskInstances.updatedAt})`, startOfTodayIst),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          or(
            sql`${taskInstances.contextData}->>'taskType' = 'supervisor_cash_flow'`,
            sql`${taskInstances.completionData}->>'type' = 'supervisor_cash_flow'`
          )!
        )
      )
      .limit(1);

    const [closedCashToday] =
      doneCashFlowTaskToday || !accepted.includes("CLOSED")
        ? [doneCashFlowTaskToday]
        : await db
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
  const cashierDetail = ruleDetails.cashier_eod_sale;
  if (
    cashierDetail.enabled &&
    isSlaReached({
      now,
      enforceAfterSlaOnly: cashierDetail.enforceAfterSlaOnly,
      fallbackSlaTime: cashierDetail.slaTime,
    })
  ) {
    const isCashier = employeeMatchesGateRoles(
      empRoleNames,
      emp.jobTitle,
      cashierDetail.assignedRoleNames
    );

    if (isCashier) {
      const [closedRow] = cashierDetail.acceptedStatuses.includes("CLOSED")
        ? await db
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
            .limit(1)
        : [undefined];

      const dispatch = await getEodDispatchStatus({
        organizationId,
        locationId,
        date: todayStr,
      });

      const cashierGate = evaluateCashierEodGate({
        isCashier,
        gateEnabled: cashierDetail.enabled,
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
  const hasUnclosedYesterdayBreak = breakOutCount !== breakInCount;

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
