import { db } from "@/db";
import { employees, taskInstances } from "@/db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";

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

/**
 * Pure evaluator: given a list of pending/in-progress tasks for an employee,
 * determines if punch-out is allowed.
 */
export function evaluatePunchOutGate(
  tasks: Array<{
    id: string;
    status: string;
    contextData: Record<string, unknown> | null;
  }>
): PunchOutEligibilityResult {
  const blockingTasks: BlockingTaskSummary[] = [];

  for (const task of tasks) {
    if (task.status !== "pending" && task.status !== "in_progress") {
      continue;
    }
    const ctx = task.contextData || {};
    const blocksPunchOut = ctx.blocksPunchOut === true || ctx.blocksPunchOut === "true";
    if (!blocksPunchOut) {
      continue;
    }

    const taskType = String(ctx.taskType || "mandatory_task");
    const title = String(
      ctx.title ||
        (taskType === "eod_closing_stock"
          ? "EOD Closing Stock"
          : taskType === "po_placed"
          ? "Purchase Order Placed"
          : "Mandatory Daily Task")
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
 * Checks whether an employee is eligible to punch out at a location
 * by verifying that no mandatory punch-out-blocking tasks (e.g. EOD Closing Stock
 * for staff, or Purchase Order Placed for supervisor) remain pending.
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
        inArray(taskInstances.status, ["pending", "in_progress"]),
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

  return evaluatePunchOutGate(
    employeeTasks.map((t) => ({
      id: t.id,
      status: t.status,
      contextData: (t.contextData as Record<string, unknown>) || null,
    }))
  );
}
