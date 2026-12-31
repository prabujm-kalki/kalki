"use server";

import { db } from "@/db";
import {
  items,
  employees,
  people,
  taskInstances,
  taskDefinitions,
  purchaseSchedules,
  vendorItems,
  itemCategories,
} from "@/db/schema";
import { eq, ne, and, inArray, sql, desc, gte } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import crypto from "crypto";
import {
  submitEodClosingStock,
  type ClosingStockEntry,
} from "@/domains/purchasing/eodClosingStockService";
import {
  getEodGateAssignments,
  upsertEodGateAssignment,
  type EodGateTaskType,
} from "@/domains/attendance/eodGateAssignments";

/**
 * Dynamically resolves the review/approval role for purchasing workflows:
 * 1. Routine/Schedule's configured `reviewRoleId` (for vendor + location)
 * 2. Location's `locationPolicies.reviewRoleId`
 * 3. Submitter's reporting role (`businessRoles.reportsToRoleId`)
 * 4. Fallback to a role matching `%supervisor%` in the organization
 */
async function resolvePurchasingReviewRoleId(params: {
  organizationId: string;
  locationId: string;
  vendorId?: string | null;
  submitterUserId?: string | null;
}): Promise<string | null> {
  const { organizationId, locationId, vendorId, submitterUserId } = params;
  const { businessRoles, employees, employeeRoleAssignments, locationPolicies } = await import("@/db/schema");
  const { ilike, isNotNull } = await import("drizzle-orm");

  if (vendorId) {
    const [sched] = await db
      .select({ reviewRoleId: purchaseSchedules.reviewRoleId })
      .from(purchaseSchedules)
      .where(
        and(
          eq(purchaseSchedules.organizationId, organizationId),
          eq(purchaseSchedules.locationId, locationId),
          eq(purchaseSchedules.vendorId, vendorId),
          eq(purchaseSchedules.isActive, true),
          isNotNull(purchaseSchedules.reviewRoleId)
        )
      )
      .limit(1);
    if (sched?.reviewRoleId) return sched.reviewRoleId;
  }

  const [locPolicy] = await db
    .select({ reviewRoleId: locationPolicies.reviewRoleId })
    .from(locationPolicies)
    .where(
      and(
        eq(locationPolicies.organizationId, organizationId),
        eq(locationPolicies.locationId, locationId),
        isNotNull(locationPolicies.reviewRoleId)
      )
    )
    .limit(1);
  if (locPolicy?.reviewRoleId) return locPolicy.reviewRoleId;

  if (submitterUserId) {
    const [emp] = await db
      .select({ reportsToRoleId: businessRoles.reportsToRoleId })
      .from(employees)
      .innerJoin(employeeRoleAssignments, eq(employeeRoleAssignments.employeeId, employees.id))
      .innerJoin(businessRoles, eq(employeeRoleAssignments.roleId, businessRoles.id))
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.userId, submitterUserId),
          isNotNull(businessRoles.reportsToRoleId)
        )
      )
      .limit(1);
    if (emp?.reportsToRoleId) return emp.reportsToRoleId;
  }

  const [supRole] = await db
    .select({ id: businessRoles.id })
    .from(businessRoles)
    .where(and(eq(businessRoles.organizationId, organizationId), ilike(businessRoles.name, "%supervisor%")))
    .limit(1);

  return supRole?.id || null;
}

function getIstDayAndMinutes(): { todayShort: string; currentMinutes: number } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const weekday = (parts.find((p) => p.type === "weekday")?.value || "sun").toLowerCase().slice(0, 3);
  const hour = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10);
  const minute = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
  return { todayShort: weekday, currentMinutes: hour * 60 + minute };
}

function isScheduleDueToday(frequencyRule: string, reminderTime: string, ist: { todayShort: string; currentMinutes: number }): boolean {
  const rule = (frequencyRule || "").toLowerCase().trim();
  const dayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  let dayMatches = true;
  if (rule.includes("weekly") || dayNames.some((d) => rule.includes(d))) {
    dayMatches = rule.includes(ist.todayShort);
  }
  if (!dayMatches) return false;

  // Check trigger time (HH:MM or HH:MM AM/PM)
  const timeMatch = (reminderTime || "").trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
  if (!timeMatch) return true;
  let hour = parseInt(timeMatch[1], 10);
  const minute = parseInt(timeMatch[2], 10);
  const meridiem = timeMatch[3]?.toUpperCase();
  if (meridiem === "PM" && hour < 12) hour += 12;
  if (meridiem === "AM" && hour === 12) hour = 0;
  const triggerMinutes = hour * 60 + minute;
  return ist.currentMinutes >= triggerMinutes;
}

export async function fetchEodStockCloseData(params: {
  organizationId: string;
  locationId: string;
  vendorId?: string | null;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  const { organizationId, locationId, vendorId } = params;

  // Current time in IST (Asia/Kolkata)
  const istNow = getIstDayAndMinutes();

  const [activeSchedules, orgItems, locEmployees, eodTasks, poTasks] = await Promise.all([
    db
      .select({
        id: purchaseSchedules.id,
        vendorId: purchaseSchedules.vendorId,
        frequencyRule: purchaseSchedules.frequencyRule,
        reminderTime: purchaseSchedules.reminderTime,
        displayLabel: purchaseSchedules.displayLabel,
      })
      .from(purchaseSchedules)
      .where(
        and(
          eq(purchaseSchedules.organizationId, organizationId),
          eq(purchaseSchedules.locationId, locationId),
          eq(purchaseSchedules.isActive, true)
        )
      ),
    db
      .select({
        id: items.id,
        name: items.nameEn,
        nameEn: items.nameEn,
        nameTa: items.nameTa,
        nameHi: items.nameHi,
        imageUrl: items.imageUrl,
        unit: items.unit,
        purchaseUnit: items.purchaseUnit,
        prepUnit: items.prepUnit,
        prepUnitConversion: items.prepUnitConversion,
      })
      .from(items)
      .where(
        and(
          eq(items.organizationId, organizationId),
          eq(items.locationId, locationId),
          eq(items.isActive, true),
          ne(items.itemType, "EXPENSE")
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
          eq(employees.locationId, locationId),
          eq(employees.isActive, true),
          inArray(employees.status, ["ACTIVE", "NOTICE_PERIOD"])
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

  const todayIstStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const startOfTodayIst = new Date(`${todayIstStr}T00:00:00+05:30`);
  const activeTask =
    eodTasks.find((t) => t.status === "pending" || t.status === "in_progress") ||
    eodTasks.find((t) => t.status === "completed" && t.completedAt && new Date(t.completedAt) >= startOfTodayIst) ||
    null;

  const activeSupervisorTask =
    poTasks.find((t) => t.status === "pending" || t.status === "in_progress") ||
    poTasks[0] ||
    null;

  const completedTodayTasks = await db
    .select({ contextData: taskInstances.contextData })
    .from(taskInstances)
    .where(
      and(
        eq(taskInstances.organizationId, organizationId),
        eq(taskInstances.status, "completed"),
        gte(taskInstances.completedAt, startOfTodayIst)
      )
    );

  const completedTodayScheduleIds = new Set(
    completedTodayTasks
      .map((t) => (t.contextData as any)?.scheduleId)
      .filter(Boolean)
  );

  const dueSchedules = vendorId
    ? activeSchedules.filter((s) => s.vendorId === vendorId)
    : activeSchedules.filter(
        (s) =>
          !completedTodayScheduleIds.has(s.id) &&
          isScheduleDueToday(s.frequencyRule, s.reminderTime, istNow)
      );

  type ScheduleGroup = {
    scheduleId: string;
    displayLabel: string | null;
    reminderTime: string;
    frequencyRule: string;
    items: Array<{
      id: string;
      name: string;
      nameEn: string;
      nameTa: string;
      nameHi: string;
      imageUrl: string | null;
      unit: string | null;
      secondaryUnit: string | null;
      prepUnit: string | null;
      prepUnitConversion: number | null;
    }>;
  };

  const scheduleGroups: ScheduleGroup[] = [];
  if (dueSchedules.length > 0) {
    const dueVendorIds = Array.from(new Set(dueSchedules.map((s) => s.vendorId)));
    const linkedVendorItems = await db
      .select({
        vendorId: vendorItems.vendorId,
        itemId: vendorItems.itemId,
        itemName: vendorItems.itemName,
        sortOrder: vendorItems.sortOrder,
      })
      .from(vendorItems)
      .where(
        and(
          eq(vendorItems.organizationId, organizationId),
          eq(vendorItems.locationId, locationId),
          eq(vendorItems.isActive, true),
          inArray(vendorItems.vendorId, dueVendorIds)
        )
      );

    for (const sched of dueSchedules) {
      const vItems = linkedVendorItems.filter((vi) => vi.vendorId === sched.vendorId);
      const idSet = new Set(vItems.map((vi) => vi.itemId).filter(Boolean));
      const nameSet = new Set(
        vItems.map((vi) => (vi.itemName || "").trim().toLowerCase()).filter(Boolean)
      );
      const orderById = new Map<string, number>();
      const orderByName = new Map<string, number>();
      for (const vi of vItems) {
        const orderVal = vi.sortOrder ?? 0;
        if (vi.itemId) orderById.set(vi.itemId, orderVal);
        if (vi.itemName) orderByName.set(vi.itemName.trim().toLowerCase(), orderVal);
      }
      const matched = orgItems
        .filter(
          (item) =>
            idSet.has(item.id) ||
            nameSet.has((item.name || "").trim().toLowerCase())
        )
        .map((item) => {
          const altUnit =
            item.prepUnit && item.prepUnit !== item.unit
              ? item.prepUnit
              : item.purchaseUnit && item.purchaseUnit !== item.unit
              ? item.purchaseUnit
              : null;
          return {
            id: item.id,
            name: item.name,
            nameEn: item.nameEn,
            nameTa: item.nameTa,
            nameHi: item.nameHi,
            imageUrl: item.imageUrl || null,
            unit: item.unit,
            secondaryUnit: altUnit,
            prepUnit: item.prepUnit || null,
            prepUnitConversion: item.prepUnitConversion ? Number(item.prepUnitConversion) : null,
          };
        })
        .sort((a, b) => {
          const orderA = orderById.get(a.id) ?? orderByName.get((a.name || "").trim().toLowerCase()) ?? 0;
          const orderB = orderById.get(b.id) ?? orderByName.get((b.name || "").trim().toLowerCase()) ?? 0;
          if (orderA !== orderB) return orderA - orderB;
          return (a.nameEn || a.name || "").localeCompare(b.nameEn || b.name || "");
        });

      scheduleGroups.push({
        scheduleId: sched.id,
        displayLabel: sched.displayLabel?.trim() || null,
        reminderTime: sched.reminderTime,
        frequencyRule: sched.frequencyRule,
        items: matched,
      });
    }
  }

  const savedGateMap = await getEodGateAssignments(organizationId, locationId);

  return {
    scheduleGroups,
    scheduleDriven: activeSchedules.length > 0,
    dueScheduleCount: dueSchedules.length,
    employees: locEmployees,
    savedAssignments: {
      eod_closing_stock: savedGateMap.eod_closing_stock?.employeeId || null,
      po_placed: savedGateMap.po_placed?.employeeId || null,
      supervisor_cash_flow: savedGateMap.supervisor_cash_flow?.employeeId || null,
    },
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
  taskType?: EodGateTaskType;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  try {
    const { organizationId, locationId, employeeId, userId } = params;
    if (!userId) {
      return { success: false as const, error: "Selected employee does not have a linked user account." };
    }
    const taskType: EodGateTaskType = params.taskType || "eod_closing_stock";

    // Persist assignment across days so it never resets to Unassigned tomorrow
    await upsertEodGateAssignment({
      organizationId,
      locationId,
      taskType,
      employeeId,
      userId,
    });

    if (taskType === "supervisor_cash_flow") {
      return { success: true as const, taskId: null };
    }

    const title = taskType === "po_placed" ? "Purchase Order Placed" : "EOD Closing Stock";
    const actionUrl =
      taskType === "po_placed"
        ? "/purchasing/purchase-orders/create"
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

  // Find or auto-create a task definition
  let [def] = await db
    .select({ id: taskDefinitions.id })
    .from(taskDefinitions)
    .where(
      and(
        eq(taskDefinitions.organizationId, organizationId),
        inArray(taskDefinitions.module, ["inventory", "purchasing"])
      )
    );

  if (!def) {
    [def] = await db
      .select({ id: taskDefinitions.id })
      .from(taskDefinitions)
      .where(eq(taskDefinitions.organizationId, organizationId))
      .limit(1);
  }

  if (!def) {
    const defId = crypto.randomUUID();
    await db.insert(taskDefinitions).values({
      id: defId,
      organizationId,
      module: "purchasing",
      title: "EOD Stock Close",
      description: "Auto-created task definition for EOD Stock Close",
      triggerType: "manual",
      priority: "high",
      evidenceRequirementType: "none",
    });
    def = { id: defId };
  }

  let assignedRoleId: string | null = null;
  let assignedUserId: string | null = userId;
  if (taskType === "po_placed") {
    const resolvedRoleId = await resolvePurchasingReviewRoleId({
      organizationId,
      locationId,
      submitterUserId: userId,
    });
    if (resolvedRoleId) {
      assignedRoleId = resolvedRoleId;
      assignedUserId = null;
    }
  }

  const taskId = crypto.randomUUID();
  await db.insert(taskInstances).values({
    id: taskId,
    organizationId,
    definitionId: def.id,
    status: "pending",
    priority: "high",
    assignedRoleId,
    assignedUserId,
    contextData: {
      locationId,
      employeeId,
      blocksPunchOut: true,
      taskType,
      title,
      actionUrl: `${actionUrl}?taskId=${taskId}`,
    },
  });

  return { success: true as const, taskId };
  } catch (err) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Failed to assign person",
    };
  }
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

  const res = await submitEodClosingStock({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: session.user.id,
    taskId: params.taskId,
    entries: params.entries,
  });

  // Unify with Inventory EOD Reconciliation: compute variance & update actual stock
  // (auto-posts within tolerance or when autoPostEodAdjustment=true; flags huge variances for review).
  let eodReconciliation: {
    sessionId: string;
    status: string;
    autoApproved: boolean;
    exceededLinesCount: number;
    matchedItems: number;
    shortageCount: number;
    surplusCount: number;
  } | null = null;
  try {
    const { submitEodCountByItemIds } = await import("@/domains/inventory/eod-reconciliation.service");
    const reconResult = await submitEodCountByItemIds({
      organizationId: params.organizationId,
      locationId: params.locationId,
      userId: session.user.id,
      taskInstanceId: res.completedTaskId ?? params.taskId ?? null,
      entries: params.entries.map((e) => ({
        itemId: e.itemId,
        closingStock: e.closingStock,
      })),
    });
    if (reconResult?.session) {
      eodReconciliation = {
        sessionId: reconResult.session.id,
        status: reconResult.session.status,
        autoApproved: reconResult.autoApproveDecision.autoApprove,
        exceededLinesCount: reconResult.autoApproveDecision.exceededLinesCount,
        matchedItems: reconResult.session.matchedItems,
        shortageCount: reconResult.session.shortageCount,
        surplusCount: reconResult.session.surplusCount,
      };
    }
  } catch (reconErr) {
    console.error("Inventory EOD reconciliation warning on kitchen stock close:", reconErr);
  }

  // Auto-generate tentative PO(s) in pending_approval from closing stock + item targets
  try {
    const { purchaseOrders, purchaseOrderLines, vendorItems, items, vendors } = await import("@/db/schema");
    const itemIds = params.entries.map((e) => e.itemId).filter(Boolean);
    if (itemIds.length > 0) {
      const [itemRows, vItemRows] = await Promise.all([
        db
          .select({
            id: items.id,
            targetStock: items.targetStock,
            baseMinStock: items.baseMinStock,
            currentPrice: items.currentPrice,
          })
          .from(items)
          .where(inArray(items.id, itemIds)),
        db
          .select({
            vendorId: vendorItems.vendorId,
            itemId: vendorItems.itemId,
            vendorName: vendors.name,
          })
          .from(vendorItems)
          .innerJoin(vendors, eq(vendorItems.vendorId, vendors.id))
          .where(
            and(
              eq(vendorItems.organizationId, params.organizationId),
              eq(vendorItems.locationId, params.locationId),
              eq(vendorItems.isActive, true),
              inArray(vendorItems.itemId, itemIds)
            )
          ),
      ]);

      const itemMap = new Map(itemRows.map((i) => [i.id, i]));
      const byVendor = new Map<string, { vendorName: string; lines: { itemId: string; qty: number; rate: number }[] }>();

      for (const entry of params.entries) {
        const itemMeta = itemMap.get(entry.itemId);
        const vLink = vItemRows.find((vi) => vi.itemId === entry.itemId);
        if (!itemMeta || !vLink) continue;

        const targetQty = Number(itemMeta.targetStock || itemMeta.baseMinStock || 0);
        const closingQty = Number(entry.closingStock ?? (entry as { closingQty?: number }).closingQty ?? 0);
        const orderQty = targetQty > 0 ? Math.max(0, Math.round((targetQty - closingQty) * 100) / 100) : 0;

        // Always include all assessed items in the tentative PO (with qty 0 if stock >= target)
        // so the supervisor can review and manually add quantities if needed for tomorrow.
        const rate = Number(itemMeta.currentPrice || 0);
        if (!byVendor.has(vLink.vendorId)) {
          byVendor.set(vLink.vendorId, { vendorName: vLink.vendorName, lines: [] });
        }
        byVendor.get(vLink.vendorId)!.lines.push({ itemId: entry.itemId, qty: orderQty, rate });
      }

      const istDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      const vendorIdsForPo = Array.from(byVendor.keys());
      const skipPoVendorIds = new Set<string>();
      if (vendorIdsForPo.length > 0) {
        const skipRows = await db
          .select({ vendorId: purchaseSchedules.vendorId })
          .from(purchaseSchedules)
          .where(
            and(
              eq(purchaseSchedules.organizationId, params.organizationId),
              eq(purchaseSchedules.locationId, params.locationId),
              eq(purchaseSchedules.isActive, true),
              eq(purchaseSchedules.skipPo, true),
              inArray(purchaseSchedules.vendorId, vendorIdsForPo)
            )
          );
        for (const r of skipRows) {
          skipPoVendorIds.add(r.vendorId);
        }
      }

      const { purchaseRoutingConfigs, employeeRoleAssignments: empRoleAssign } = await import("@/db/schema");
      const [routingConfig] = await db
        .select({ targetRoleId: purchaseRoutingConfigs.targetRoleId })
        .from(purchaseRoutingConfigs)
        .where(
          and(
            eq(purchaseRoutingConfigs.organizationId, params.organizationId),
            eq(purchaseRoutingConfigs.locationId, params.locationId)
          )
        )
        .limit(1);

      const [submitterEmp] = await db
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            eq(employees.userId, session.user.id),
            eq(employees.organizationId, params.organizationId)
          )
        )
        .limit(1);

      let submitterRoleId: string | null = null;
      if (submitterEmp?.id) {
        const [empRole] = await db
          .select({ roleId: empRoleAssign.roleId })
          .from(empRoleAssign)
          .where(and(eq(empRoleAssign.employeeId, submitterEmp.id), eq(empRoleAssign.isActive, true)))
          .limit(1);
        submitterRoleId = empRole?.roleId || null;
      }

      const scheduleRoleRows = vendorIdsForPo.length > 0
        ? await db
            .select({
              vendorId: purchaseSchedules.vendorId,
              responsibleRoleId: purchaseSchedules.responsibleRoleId,
              billReviewRoleId: purchaseSchedules.billReviewRoleId,
            })
            .from(purchaseSchedules)
            .where(
              and(
                eq(purchaseSchedules.organizationId, params.organizationId),
                eq(purchaseSchedules.locationId, params.locationId),
                eq(purchaseSchedules.isActive, true),
                inArray(purchaseSchedules.vendorId, vendorIdsForPo)
              )
            )
        : [];
      const scheduleRoleByVendor = new Map(scheduleRoleRows.map((s) => [s.vendorId, s]));

      for (const [vId, group] of byVendor.entries()) {
        if (group.lines.length === 0 || skipPoVendorIds.has(vId)) continue;
        const totalAmount = group.lines.reduce((sum, l) => sum + l.qty * l.rate, 0);
        const cleanPrefix = group.vendorName.replace(/[^A-Za-z0-9]/g, "_").slice(0, 12);
        const poNumber = `${cleanPrefix}-${istDate}-${Math.floor(10 + Math.random() * 90)}`;

        const reviewRoleId = await resolvePurchasingReviewRoleId({
          organizationId: params.organizationId,
          locationId: params.locationId,
          vendorId: vId,
          submitterUserId: session.user.id,
        });
        const schedMeta = scheduleRoleByVendor.get(vId);
        const processOwnerRoleId = schedMeta?.responsibleRoleId || submitterRoleId || null;
        const billReviewRoleId = schedMeta?.billReviewRoleId || routingConfig?.targetRoleId || null;

        const [newPo] = await db
          .insert(purchaseOrders)
          .values({
            organizationId: params.organizationId,
            locationId: params.locationId,
            vendorId: vId,
            poNumber,
            totalAmount: totalAmount.toFixed(2),
            paymentMethod: "credit",
            status: "pending_approval",
            publicToken: crypto.randomUUID(),
            processOwnerRoleId,
            reviewRoleId,
            billReviewRoleId,
            createdByUserId: session.user.id,
          })
          .returning({ id: purchaseOrders.id });

        if (newPo?.id) {
          await db.insert(purchaseOrderLines).values(
            group.lines.map((l) => ({
              poId: newPo.id,
              itemId: l.itemId,
              orderedQuantity: l.qty.toString(),
              unitRate: l.rate.toFixed(2),
            }))
          );

          // Link any pending Purchase Schedule PO Queue task for this vendor+location to the new PO
          const matchingTasks = await db
            .select({ id: taskInstances.id, completionData: taskInstances.completionData })
            .from(taskInstances)
            .where(
              and(
                eq(taskInstances.organizationId, params.organizationId),
                inArray(taskInstances.status, ["pending", "in_progress", "audit_pending"]),
                sql`${taskInstances.contextData}->>'locationId' = ${params.locationId}`,
                sql`${taskInstances.contextData}->>'vendorId' = ${vId}`,
                sql`${taskInstances.contextData}->>'scheduleId' IS NOT NULL`
              )
            );

          for (const mt of matchingTasks) {
            const prevComp = (mt.completionData as Record<string, unknown>) || {};
            await db
              .update(taskInstances)
              .set({
                status: "completed",
                completedAt: new Date(),
                completionData: {
                  ...prevComp,
                  poId: newPo.id,
                  purchaseOrderId: newPo.id,
                },
              })
              .where(eq(taskInstances.id, mt.id));
          }
        }
      }
    }
  } catch (autoPoErr) {
    console.error("Auto-PO generation on EOD stock close failed:", autoPoErr);
  }

  try {
    const { revalidatePath } = await import("next/cache");
    revalidatePath("/");
    revalidatePath("/purchasing/dashboard");
    revalidatePath("/tasks");
    revalidatePath("/inventory");
    revalidatePath("/inventory/eod-count");
  } catch {
    // ignore revalidation errors in non-request contexts
  }

  return {
    ...res,
    eodReconciliation,
  };
}

export async function getLatestEodClosingStockForSchedule(params: {
  organizationId: string;
  locationId: string;
  scheduleId?: string | null;
  taskId?: string | null;
}): Promise<Record<string, number>> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return {};
  }

  const { organizationId, locationId, scheduleId, taskId } = params;
  // Never leak closing stock from arbitrary jobs when opening a direct PO without schedule/task context
  if (!scheduleId && !taskId) {
    return {};
  }

  const conditions = [
    eq(taskInstances.organizationId, organizationId),
    inArray(taskInstances.status, ["pending", "in_progress", "completed"]),
    sql`${taskInstances.contextData}->>'locationId' = ${locationId}`,
    sql`${taskInstances.contextData}->'closingStockEntries' IS NOT NULL`,
  ];
  if (taskId) {
    conditions.push(eq(taskInstances.id, taskId));
  } else if (scheduleId) {
    conditions.push(sql`${taskInstances.contextData}->>'scheduleId' = ${scheduleId}`);
  }

  const rows = await db
    .select({ contextData: taskInstances.contextData })
    .from(taskInstances)
    .where(and(...conditions))
    .orderBy(desc(taskInstances.createdAt))
    .limit(1);

  if (rows.length === 0) return {};

  const ctx = (rows[0].contextData as Record<string, unknown>) || {};
  const entries = (ctx.closingStockEntries as ClosingStockEntry[]) || [];
  const map: Record<string, number> = {};
  for (const entry of entries) {
    if (entry.itemId && typeof entry.closingStock === "number") {
      map[entry.itemId] = entry.closingStock;
    }
  }
  return map;
}
