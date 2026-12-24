import { db } from "@/db";
import { taskInstances, taskDefinitions, taskAuditLogs, vendorItems } from "@/db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";

export type ClosingStockEntry = {
  itemId: string;
  closingStock: number;
  parLevel?: number;
  openPoQty?: number;
};

export type SuggestedPoItem = {
  itemId: string;
  closingStock: number;
  suggestedOrderQty: number;
};

/**
 * Computes suggested PO quantities from EOD closing stock, par level, and open POs.
 */
export function computeSuggestedPoFromClosingStock(
  entries: ClosingStockEntry[]
): SuggestedPoItem[] {
  return entries.map((entry) => {
    const par = entry.parLevel ?? 0;
    const openPo = entry.openPoQty ?? 0;
    const suggestedOrderQty = Math.max(0, par - entry.closingStock - openPo);
    return {
      itemId: entry.itemId,
      closingStock: entry.closingStock,
      suggestedOrderQty,
    };
  });
}

/**
 * Submits EOD Closing Stock for a location:
 * 1. Marks the staff member's EOD Closing Stock task as completed (unlocking punch-out).
 * 2. Auto-feeds the closing stock snapshot into any pending PO Queue tasks for that location.
 */
export async function submitEodClosingStock(params: {
  organizationId: string;
  locationId: string;
  userId: string;
  taskId?: string;
  entries: ClosingStockEntry[];
}) {
  const { organizationId, locationId, userId, taskId, entries } = params;
  const now = new Date();
  const suggestedItems = computeSuggestedPoFromClosingStock(entries);

  return await db.transaction(async (tx) => {
    // 1. Complete the staff EOD Closing Stock gate task (only if targetTaskId is an eod_closing_stock task,
    //    NOT a Purchase Schedule PO Queue task which must stay open until a PO is actually created)
    let completedTaskId: string | null = null;
    let targetTaskId: string | undefined;

    if (taskId) {
      const [passedTask] = await tx
        .select({
          id: taskInstances.id,
          contextData: taskInstances.contextData,
        })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.id, taskId),
            eq(taskInstances.organizationId, organizationId)
          )
        )
        .limit(1);

      const passedCtx = (passedTask?.contextData as Record<string, unknown>) || {};
      if (passedTask && passedCtx.taskType === "eod_closing_stock" && !passedCtx.scheduleId) {
        targetTaskId = passedTask.id;
      }
    }

    if (!targetTaskId) {
      const [pendingEodTask] = await tx
        .select({ id: taskInstances.id })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.organizationId, organizationId),
            inArray(taskInstances.status, ["pending", "in_progress"]),
            sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
            sql`${taskInstances.contextData}->>'taskType' = 'eod_closing_stock'`
          )
        )
        .limit(1);
      if (pendingEodTask) targetTaskId = pendingEodTask.id;
    }

    if (targetTaskId) {
      const [updated] = await tx
        .update(taskInstances)
        .set({
          status: "completed",
          completedAt: now,
          updatedAt: now,
          completionData: {
            type: "eod_closing_stock",
            completedBy: userId,
            entries,
            submittedAt: now.toISOString(),
          },
        })
        .where(
          and(
            eq(taskInstances.id, targetTaskId),
            eq(taskInstances.organizationId, organizationId)
          )
        )
        .returning({ id: taskInstances.id });

      if (updated) {
        completedTaskId = updated.id;
        await tx.insert(taskAuditLogs).values({
          organizationId,
          taskInstanceId: updated.id,
          action: "COMPLETED",
          actorUserId: userId,
          metadata: { type: "eod_closing_stock", itemCount: entries.length },
        });
      }
    } else {
      // No pending eod_closing_stock task existed for this location; record a completed one
      // so the punch-out gate recognizes today's EOD Closing Stock submission.
      const [def] = await tx
        .select({ id: taskDefinitions.id })
        .from(taskDefinitions)
        .where(eq(taskDefinitions.organizationId, organizationId))
        .limit(1);

      if (def) {
        const [inserted] = await tx
          .insert(taskInstances)
          .values({
            organizationId,
            definitionId: def.id,
            status: "completed",
            priority: "high",
            assignedUserId: userId,
            completedAt: now,
            updatedAt: now,
            contextData: {
              locationId,
              taskType: "eod_closing_stock",
              title: "EOD Closing Stock",
            },
            completionData: {
              type: "eod_closing_stock",
              completedBy: userId,
              entries,
              submittedAt: now.toISOString(),
            },
          })
          .returning({ id: taskInstances.id });

        if (inserted) {
          completedTaskId = inserted.id;
        }
      }
    }

    // 2. Auto-feed pending PO Queue tasks for this location ONLY with items belonging to each task's vendor
    const pendingPoTasks = await tx
      .select({
        id: taskInstances.id,
        contextData: taskInstances.contextData,
      })
      .from(taskInstances)
      .where(
        and(
          eq(taskInstances.organizationId, organizationId),
          inArray(taskInstances.status, ["pending", "in_progress", "audit_pending"]),
          sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
          sql`${taskInstances.contextData}->>'scheduleId' IS NOT NULL`
        )
      );

    const taskVendorIds = Array.from(
      new Set(
        pendingPoTasks
          .map((t) => ((t.contextData as Record<string, unknown>)?.vendorId as string) || "")
          .filter(Boolean)
      )
    );

    const vendorItemMap = new Map<string, Set<string>>();
    if (taskVendorIds.length > 0) {
      const vLinks = await tx
        .select({
          vendorId: vendorItems.vendorId,
          itemId: vendorItems.itemId,
        })
        .from(vendorItems)
        .where(
          and(
            eq(vendorItems.organizationId, organizationId),
            eq(vendorItems.locationId, locationId),
            eq(vendorItems.isActive, true),
            inArray(vendorItems.vendorId, taskVendorIds)
          )
        );
      for (const link of vLinks) {
        if (!vendorItemMap.has(link.vendorId)) {
          vendorItemMap.set(link.vendorId, new Set());
        }
        vendorItemMap.get(link.vendorId)!.add(link.itemId);
      }
    }

    let fedQueueCount = 0;
    for (const poTask of pendingPoTasks) {
      const existingContext = (poTask.contextData as Record<string, unknown>) || {};
      const taskVendorId = (existingContext.vendorId as string) || "";
      if (!taskVendorId) continue;

      const allowedItemIds = vendorItemMap.get(taskVendorId);
      if (!allowedItemIds || allowedItemIds.size === 0) continue;

      const vendorEntries = entries.filter((e) => allowedItemIds.has(e.itemId));
      if (vendorEntries.length === 0) continue;

      const vendorSuggested = suggestedItems.filter((s) => allowedItemIds.has(s.itemId));
      await tx
        .update(taskInstances)
        .set({
          contextData: {
            ...existingContext,
            closingStockEntries: vendorEntries,
            suggestedPoItems: vendorSuggested,
            closingStockSubmittedAt: now.toISOString(),
            closingStockSubmittedBy: userId,
            actionUrl: `/purchasing/purchase-orders/create?vendorId=${taskVendorId}&taskId=${poTask.id}`,
          },
        })
        .where(eq(taskInstances.id, poTask.id));
      fedQueueCount++;
    }

    return {
      success: true,
      completedTaskId,
      fedQueueCount,
      suggestedItems,
    };
  });
}

/**
 * Marks the supervisor's daily "Purchase Order Placed" task as completed
 * once a PO is placed, unlocking the supervisor's punch-out.
 */
export async function completeSupervisorPoPlacedTask(params: {
  organizationId: string;
  locationId: string;
  supervisorUserId: string;
  purchaseOrderId: string;
  taskId?: string;
}) {
  const { organizationId, locationId, supervisorUserId, purchaseOrderId, taskId } = params;
  const now = new Date();

  const whereClause = taskId
    ? and(
        eq(taskInstances.id, taskId),
        eq(taskInstances.organizationId, organizationId)
      )
    : and(
        eq(taskInstances.organizationId, organizationId),
        inArray(taskInstances.status, ["pending", "in_progress"]),
        sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
        sql`${taskInstances.contextData}->>'taskType' = 'po_placed'`
      );

  const updated = await db
    .update(taskInstances)
    .set({
      status: "completed",
      completedAt: now,
      updatedAt: now,
      completionData: {
        type: "po_placed",
        completedBy: supervisorUserId,
        purchaseOrderId,
        completedAt: now.toISOString(),
      },
    })
    .where(whereClause)
    .returning({ id: taskInstances.id });

  for (const row of updated) {
    await db.insert(taskAuditLogs).values({
      organizationId,
      taskInstanceId: row.id,
      action: "COMPLETED",
      actorUserId: supervisorUserId,
      metadata: { type: "po_placed", purchaseOrderId },
    });
  }

  return {
    success: true,
    completedCount: updated.length,
    completedTaskIds: updated.map((r) => r.id),
  };
}
