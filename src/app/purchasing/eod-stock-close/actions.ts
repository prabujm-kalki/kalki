"use server";

import { db } from "@/db";
import { items, employees, people, taskInstances, taskDefinitions } from "@/db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import crypto from "crypto";
import {
  submitEodClosingStock,
  type ClosingStockEntry,
} from "@/domains/purchasing/eodClosingStockService";

export async function fetchEodStockCloseData(params: {
  organizationId: string;
  locationId: string;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  const { organizationId, locationId } = params;

  const [orgItems, locEmployees, eodTasks, poTasks] = await Promise.all([
    db
      .select({
        id: items.id,
        name: items.nameEn,
        unit: items.unit,
      })
      .from(items)
      .where(
        and(
          eq(items.organizationId, organizationId),
          eq(items.locationId, locationId)
        )
      ),
    db
      .select({
        id: employees.id,
        name: people.displayName,
        userId: employees.userId,
      })
      .from(employees)
      .innerJoin(people, eq(employees.personId, people.id))
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.isActive, true)
        )
      ),
    db
      .select({
        id: taskInstances.id,
        status: taskInstances.status,
        assignedUserId: taskInstances.assignedUserId,
        contextData: taskInstances.contextData,
        completedAt: taskInstances.completedAt,
      })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          inArray(taskInstances.status, ["pending", "in_progress", "completed"]),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          sql`${taskInstances.contextData}->>'taskType' = 'eod_closing_stock'`
        )
      ),
    db
      .select({
        id: taskInstances.id,
        status: taskInstances.status,
        assignedUserId: taskInstances.assignedUserId,
        contextData: taskInstances.contextData,
        completedAt: taskInstances.completedAt,
      })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          inArray(taskInstances.status, ["pending", "in_progress", "completed"]),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          sql`${taskInstances.contextData}->>'taskType' = 'po_placed'`
        )
      ),
  ]);

  const activeTask =
    eodTasks.find((t) => t.status === "pending" || t.status === "in_progress") ||
    eodTasks[0] ||
    null;

  const activeSupervisorTask =
    poTasks.find((t) => t.status === "pending" || t.status === "in_progress") ||
    poTasks[0] ||
    null;

  return {
    items: orgItems,
    employees: locEmployees,
    activeTask: activeTask
      ? {
          id: activeTask.id,
          status: activeTask.status,
          assignedUserId: activeTask.assignedUserId,
          assignedEmployeeId:
            ((activeTask.contextData as Record<string, unknown>)?.employeeId as string) ||
            null,
          completedAt: activeTask.completedAt?.toISOString() || null,
        }
      : null,
    activeSupervisorTask: activeSupervisorTask
      ? {
          id: activeSupervisorTask.id,
          status: activeSupervisorTask.status,
          assignedUserId: activeSupervisorTask.assignedUserId,
          assignedEmployeeId:
            ((activeSupervisorTask.contextData as Record<string, unknown>)?.employeeId as string) ||
            null,
          completedAt: activeSupervisorTask.completedAt?.toISOString() || null,
        }
      : null,
  };
}

export async function assignEodStockClosePerson(params: {
  organizationId: string;
  locationId: string;
  employeeId: string;
  userId: string | null;
  taskType?: "eod_closing_stock" | "po_placed";
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  const { organizationId, locationId, employeeId, userId } = params;
  const taskType = params.taskType || "eod_closing_stock";
  const title = taskType === "po_placed" ? "Purchase Order Placed" : "EOD Closing Stock";
  const actionUrl =
    taskType === "po_placed"
      ? "/purchasing/purchase-orders"
      : "/purchasing/eod-stock-close";

  // Check if a pending/in_progress task already exists for this location & type
  const existing = await db
    .select({ id: taskInstances.id, contextData: taskInstances.contextData })
    .from(taskInstances)
    .where(
      and(
        eq(taskInstances.organizationId, organizationId),
        inArray(taskInstances.status, ["pending", "in_progress"]),
        sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
        sql`${taskInstances.contextData}->>'taskType' = ${taskType}`
      )
    );

  if (existing.length > 0) {
    const prevCtx = (existing[0].contextData as Record<string, unknown>) || {};
    await db
      .update(taskInstances)
      .set({
        assignedUserId: userId,
        contextData: {
          ...prevCtx,
          employeeId,
          blocksPunchOut: true,
          taskType,
          title,
        },
      })
      .where(eq(taskInstances.id, existing[0].id));

    return { success: true, taskId: existing[0].id };
  }

  // Find an inventory/purchasing task definition
  const [def] = await db
    .select({ id: taskDefinitions.id })
    .from(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.organizationId, organizationId),
        eq(taskDefinitions.module, "inventory")
      )
    );

  if (!def) {
    throw new Error(
      "No inventory task definition found for this organization. Please configure one in Settings > Tasks."
    );
  }

  const taskId = crypto.randomUUID();
  await db.insert(taskInstances).values({
    id: taskId,
    organizationId,
    definitionId: def.id,
    status: "pending",
    priority: "high",
    assignedUserId: userId,
    contextData: {
      locationId,
      employeeId,
      blocksPunchOut: true,
      taskType,
      title,
      actionUrl: `${actionUrl}?taskId=${taskId}`,
    },
  });

  return { success: true, taskId };
}

export async function submitEodStockCloseAction(params: {
  organizationId: string;
  locationId: string;
  taskId?: string;
  entries: ClosingStockEntry[];
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  return await submitEodClosingStock({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: session.user.id,
    taskId: params.taskId,
    entries: params.entries,
  });
}
