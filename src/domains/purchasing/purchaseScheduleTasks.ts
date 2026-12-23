import { db } from "@/db";
import { purchaseSchedules, taskDefinitions, taskInstances, locations, vendors, businessRoles } from "@/db/schema";
import { eq, and, gte, sql, inArray } from "drizzle-orm";
import crypto from "crypto";

export async function generateRoutinePurchaseTasks() {
  const allSchedules = await db
    .select({
      id: purchaseSchedules.id,
      organizationId: purchaseSchedules.organizationId,
      locationId: purchaseSchedules.locationId,
      vendorId: purchaseSchedules.vendorId,
      responsibleRoleId: purchaseSchedules.responsibleRoleId,
      frequencyRule: purchaseSchedules.frequencyRule,
      reminderTime: purchaseSchedules.reminderTime,
      displayLabel: purchaseSchedules.displayLabel,
      priority: purchaseSchedules.priority,
      taskDefinitionId: purchaseSchedules.taskDefinitionId,
      completionTimeMins: taskDefinitions.completionTimeMins,
      vendorName: vendors.name,
      locationName: locations.name,
    })
    .from(purchaseSchedules)
    .leftJoin(vendors, eq(purchaseSchedules.vendorId, vendors.id))
    .leftJoin(locations, eq(purchaseSchedules.locationId, locations.id))
    .leftJoin(taskDefinitions, eq(purchaseSchedules.taskDefinitionId, taskDefinitions.id))
    .where(and(eq(purchaseSchedules.isActive, true), eq(vendors.isActive, true)));

  const now = new Date();
  
  // Format current time, day of week, and day of month explicitly in Asia/Kolkata (IST)
  // This ensures identical behavior across local machines, cloud servers (UTC), and containers.
  const timeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const currentTimeStr = timeFormatter.format(now);
  
  const currentDayOfWeek = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "long"
  }).format(now);

  const currentDayOfMonth = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    day: "numeric"
  }).format(now);

  // Format current date in Asia/Kolkata (YYYY-MM-DD) representing the actual business cycle date
  const scheduledDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now); // e.g. "2026-11-02"

  let tasksCreated = 0;

  for (const schedule of allSchedules) {
    let effectiveReminderTime = schedule.reminderTime;

    // 1. Check if the scheduled time has been reached or passed
    if (currentTimeStr < effectiveReminderTime) {
      continue;
    }

    // 2. Check if the frequency matches today
    let isDayMatch = false;
    const rule = schedule.frequencyRule.toUpperCase();

    // Helper to check if current day matches a comma-separated list of day names/codes
    const matchesDayList = (daysStr: string) => {
      const dayTokens = daysStr.split(",").map(d => d.trim().toUpperCase());
      const currentShort = currentDayOfWeek.slice(0, 3).toUpperCase(); // e.g. "MON"
      const currentFull = currentDayOfWeek.toUpperCase();             // e.g. "MONDAY"
      return dayTokens.some(d => d === currentShort || d === currentFull);
    };

    if (rule === "DAILY") {
      isDayMatch = true;
    } else if (rule.startsWith("WEEKLY:")) {
      const days = rule.split(":")[1] || "";
      if (matchesDayList(days)) {
        isDayMatch = true;
      }
    } else if (rule.startsWith("BIWEEKLY:")) {
      const days = rule.split(":")[1] || "";
      if (matchesDayList(days)) {
        isDayMatch = true;
      }
    } else if (rule.startsWith("MONTHLY:")) {
      const day = rule.split(":")[1];
      if (day === currentDayOfMonth) {
        isDayMatch = true;
      }
    }

    if (!isDayMatch) {
      continue;
    }

    await db.transaction(async (tx) => {
      // 3. Prevent duplicate instances from concurrent cron workers
      // Use row-level lock on the schedule instead of advisory lock for better connection pooler compatibility
      await tx.execute(sql`SELECT id FROM purchase_schedules WHERE id = ${schedule.id} FOR NO KEY UPDATE`);

      // 4. Ensure a Task Definition exists or use the selected one
      if (!schedule.taskDefinitionId) {
        console.warn(`Schedule ${schedule.id} has no task execution policy linked. Skipping execution.`);
        return;
      }
      const defId = schedule.taskDefinitionId;

      // 5. Generate the Task Instance
      const taskId = crypto.randomUUID();
      
      const [def] = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.id, defId));
      if (!def) {
        console.warn(`Definition ${defId} not found.`);
        return;
      }
      
      // Calculate due date based on definition or default to 4 hours
      const completionMins = def.completionTimeMins || 240; 
      const dueAt = new Date(now.getTime() + completionMins * 60 * 1000);

      // Check if we already processed this schedule today (using IST business date)
      const startOfToday = new Date(`${scheduledDateStr}T00:00:00+05:30`);
      const tasksToday = await tx.select().from(taskInstances)
        .where(and(
          eq(taskInstances.definitionId, defId),
          gte(taskInstances.createdAt, startOfToday)
        ));
      if (tasksToday.some(t => (t.contextData as any)?.scheduleId === schedule.id)) {
        return; // Already generated or escalated today (prevents ghost tasks if time is edited)
      }

      // Check if there are any existing open tasks for this definition and vendor/schedule at this location
      const openTasks = await tx.select().from(taskInstances)
        .where(and(
          eq(taskInstances.definitionId, defId),
          inArray(taskInstances.status, ["pending", "in_progress", "overdue", "audit_pending"])
        ));

      const matchedOpen = openTasks.filter((t) => {
        const ctx = (t.contextData as any) || {};
        if (ctx.locationId && ctx.locationId !== schedule.locationId) return false;
        return (
          ctx.scheduleId === schedule.id ||
          (schedule.vendorId && ctx.vendorId === schedule.vendorId)
        );
      });

      const sameDayOpen = matchedOpen.find((t) => {
        const ctx = (t.contextData as any) || {};
        return ctx.scheduledDate === scheduledDateStr || new Date(t.createdAt) >= startOfToday;
      });
      if (sameDayOpen) {
        console.warn(`Schedule ${schedule.id} cycle skipped. Task ${sameDayOpen.id} is still open today.`);
        return;
      }

      const staleOpenIds = matchedOpen
        .filter((t) => {
          const ctx = (t.contextData as any) || {};
          const isPreviousDay = ctx.scheduledDate
            ? ctx.scheduledDate < scheduledDateStr
            : new Date(t.createdAt) < startOfToday;
          // Only auto-close previous-day tasks that were never started (no EOD closing stock submitted)
          return isPreviousDay && !ctx.closingStockSubmittedAt;
        })
        .map((t) => t.id);

      if (staleOpenIds.length > 0) {
        // Auto-close all stale uncompleted tasks from previous days so today's cycle can run cleanly
        await tx
          .update(taskInstances)
          .set({
            status: "cancelled",
            completedAt: now,
            completionData: {
              autoClosed: true,
              reason: "Automatically closed: superseded by new vendor schedule cycle",
              closedAt: now.toISOString(),
            },
          })
          .where(inArray(taskInstances.id, staleOpenIds));
      }

      const trimmedLabel = schedule.displayLabel?.trim() || null;
      const fallbackTitle = `${schedule.vendorName}_${schedule.frequencyRule.charAt(0) + schedule.frequencyRule.slice(1).toLowerCase()}_${schedule.reminderTime}`;

      await tx.insert(taskInstances).values({
        id: taskId,
        organizationId: schedule.organizationId,
        definitionId: defId,
        status: "pending",
        priority: schedule.priority,
        assignedRoleId: schedule.responsibleRoleId,
        dueAt: dueAt,
        contextData: {
          scheduleId: schedule.id,
          vendorId: schedule.vendorId,
          vendorName: schedule.vendorName,
          displayLabel: trimmedLabel,
          initialRoleId: schedule.responsibleRoleId,
          locationId: schedule.locationId,
          locationName: schedule.locationName,
          scheduledDate: scheduledDateStr,
          title: trimmedLabel || fallbackTitle,
          actionUrl: `/purchasing/eod-stock-close?vendorId=${schedule.vendorId}&taskId=${taskId}`
        }
      });
      tasksCreated++;
    });
  }

  return { success: true, tasksCreated };
}
