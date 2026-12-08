"use server";

import { db } from "@/db";
import {
  attendanceRegularizationRequests,
  attendanceSummaries,
  rawBiometricPunches,
  employees,
  payrollRuns,
  payslips,
  shiftDefinitions,
} from "@/db/schema";
import { eq, and, gte, lte, desc, ne, asc } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getSessionContext } from "@/domains/session/service";

export async function submitRegularizationRequest(payload: {
  date: string;
  requestedPunchType: string;
  requestedTime: Date;
  reason: string;
  organizationId: string;
  locationId: string;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) throw new Error("Unauthorized");
  
  const context = await getSessionContext(session.user);
  const scope = context.scopes.find(s => s.organizationId === payload.organizationId && s.locationId === payload.locationId);
  if (!scope) throw new Error("Forbidden");

  const empRecords = await db.select().from(employees).where(
    and(eq(employees.userId, session.user.id), eq(employees.organizationId, payload.organizationId))
  );
  const employee = empRecords[0];
  if (!employee) throw new Error("Employee not found");

  // Validate if punch type already exists on this date
  const startOfDay = new Date(payload.date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(payload.date);
  endOfDay.setHours(23, 59, 59, 999);

  const { gte, lte } = await import("drizzle-orm");

  const existingPunches = await db.select().from(rawBiometricPunches).where(
    and(
      eq(rawBiometricPunches.employeeId, employee.id),
      gte(rawBiometricPunches.punchTimestamp, startOfDay),
      lte(rawBiometricPunches.punchTimestamp, endOfDay)
    )
  );

  if (existingPunches.some(p => p.punchType === payload.requestedPunchType)) {
    return { error: `You have already recorded a ${payload.requestedPunchType.replace("_", " ")} on this date.` };
  }

  // Validate chronological order
  const tempPunches = [...existingPunches, { punchType: payload.requestedPunchType, punchTimestamp: payload.requestedTime }];

  const pi = tempPunches.find(p => p.punchType === "PUNCH_IN")?.punchTimestamp;
  const bi = tempPunches.find(p => p.punchType === "BREAK_IN")?.punchTimestamp;
  const bo = tempPunches.find(p => p.punchType === "BREAK_OUT")?.punchTimestamp;
  const po = tempPunches.find(p => p.punchType === "PUNCH_OUT")?.punchTimestamp;

  if (pi && bi && pi.getTime() > bi.getTime()) return { error: "Break In time cannot be earlier than Punch In time." };
  if (bi && bo && bi.getTime() > bo.getTime()) return { error: "Break Out time cannot be earlier than Break In time." };
  if (bo && po && bo.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Break Out time." };
  if (pi && po && pi.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Punch In time." };
  if (pi && bo && pi.getTime() > bo.getTime()) return { error: "Break Out time cannot be earlier than Punch In time." };
  if (bi && po && bi.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Break In time." };

  const existingRequests = await db.select().from(attendanceRegularizationRequests).where(
    and(
      eq(attendanceRegularizationRequests.employeeId, employee.id),
      eq(attendanceRegularizationRequests.date, payload.date),
      eq(attendanceRegularizationRequests.requestedPunchType, payload.requestedPunchType),
      eq(attendanceRegularizationRequests.status, "PENDING")
    )
  );

  if (existingRequests.length > 0) {
    return { error: `A regularization request for this date and punch type has already been submitted.` };
  }

  await db.insert(attendanceRegularizationRequests).values({
    organizationId: payload.organizationId,
    locationId: payload.locationId,
    employeeId: employee.id,
    date: payload.date,
    requestedPunchType: payload.requestedPunchType,
    requestedTime: payload.requestedTime,
    reason: payload.reason,
    status: "PENDING",
  });

  return { success: true };
}

export async function getMissingPunchTypesForDate(date: string, organizationId: string, locationId: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) throw new Error("Unauthorized");
  
  const empRecords = await db.select().from(employees).where(
    and(eq(employees.userId, session.user.id), eq(employees.organizationId, organizationId))
  );
  const employee = empRecords[0];
  if (!employee) return [];

  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  const { gte, lte } = await import("drizzle-orm");

  const existingPunches = await db.select().from(rawBiometricPunches).where(
    and(
      eq(rawBiometricPunches.employeeId, employee.id),
      gte(rawBiometricPunches.punchTimestamp, startOfDay),
      lte(rawBiometricPunches.punchTimestamp, endOfDay)
    )
  );

  const hasPI = existingPunches.some(p => p.punchType === "PUNCH_IN");
  const hasBI = existingPunches.some(p => p.punchType === "BREAK_IN");
  const hasBO = existingPunches.some(p => p.punchType === "BREAK_OUT");
  const hasPO = existingPunches.some(p => p.punchType === "PUNCH_OUT");

  const available = [];
  if (!hasPI) available.push({ value: "PUNCH_IN", label: "Punch IN" });
  if (!hasBI) available.push({ value: "BREAK_IN", label: "Break IN" });
  if (!hasBO) available.push({ value: "BREAK_OUT", label: "Break OUT" });
  if (!hasPO) available.push({ value: "PUNCH_OUT", label: "Punch OUT" });

  return available;
}

export async function processRegularizationRequest(requestId: string, action: "APPROVE" | "REJECT") {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };
    
    const context = await getSessionContext(session.user);
    
    const requests = await db.select().from(attendanceRegularizationRequests).where(eq(attendanceRegularizationRequests.id, requestId));
    const req = requests[0];
    if (!req) return { success: false, error: "Request not found" };
    if (req.status !== "PENDING") return { success: true };

    const scope = context.scopes.find(s => s.organizationId === req.organizationId && s.locationId === req.locationId);
    if (!scope) return { success: false, error: "Forbidden" };
    
    // Basic RBAC: owner or manager
    if (!context.isOwner) {
      const hasApprovalsAccess = scope.permissions.includes("attendance.approvals:execute");
      if (!hasApprovalsAccess) return { success: false, error: "Forbidden: Missing approvals permission" };
    }

    const managerRecords = await db.select().from(employees).where(
      and(eq(employees.userId, session.user.id), eq(employees.organizationId, req.organizationId))
    );
    const managerId = managerRecords[0]?.id;

    if (action === "REJECT") {
      await db.update(attendanceRegularizationRequests)
        .set({ status: "REJECTED", approvedBy: managerId })
        .where(eq(attendanceRegularizationRequests.id, requestId));
      return { success: true };
    }

    // If APPROVE
    await db.transaction(async (tx) => {
      await tx.update(attendanceRegularizationRequests)
        .set({ status: "APPROVED", approvedBy: managerId })
        .where(eq(attendanceRegularizationRequests.id, requestId));

      // Fetch employee to get biometricId
      const emps = await tx.select().from(employees).where(eq(employees.id, req.employeeId));
      const emp = emps[0];

      await tx.insert(rawBiometricPunches).values({
        organizationId: req.organizationId,
        locationId: req.locationId,
        employeeId: req.employeeId,
        biometricId: emp?.biometricId || req.employeeId,
        punchTimestamp: req.requestedTime,
        punchType: req.requestedPunchType,
        sourceType: "MANUAL_REGULARIZATION",
        machineId: "SYSTEM",
      });

      // Sync attendance_summaries for this employee & date
      const existingSummaries = await tx
        .select()
        .from(attendanceSummaries)
        .where(
          and(
            eq(attendanceSummaries.employeeId, req.employeeId),
            eq(attendanceSummaries.attendanceDate, req.date)
          )
        )
        .limit(1);

      const summary = existingSummaries[0];
      if (summary) {
        const firstIn =
          req.requestedPunchType === "PUNCH_IN"
            ? req.requestedTime
            : summary.firstPunchIn;
        const lastOut =
          req.requestedPunchType === "PUNCH_OUT"
            ? req.requestedTime
            : summary.lastPunchOut;

        let grossHours = Number(summary.grossHours || 0);
        let netHours = Number(summary.netHours || 0);
        let newStatus = summary.status;
        const breakMins = Number(summary.breakMinutes || 0);

        if (firstIn && lastOut) {
          grossHours = Math.max(
            0,
            (new Date(lastOut).getTime() - new Date(firstIn).getTime()) /
              (1000 * 60 * 60)
          );
          netHours = Math.max(0, grossHours - breakMins / 60);

          let minFull = 8;
          let minHalf = 4;
          const shiftId = summary.shiftDefinitionId || emp?.defaultShiftId;
          if (shiftId) {
            const shifts = await tx
              .select()
              .from(shiftDefinitions)
              .where(eq(shiftDefinitions.id, shiftId))
              .limit(1);
            if (shifts[0]) {
              minFull = Number(shifts[0].minHoursFullDay);
              minHalf = Number(shifts[0].minHoursHalfDay);
            }
          }

          if (netHours >= minFull) {
            newStatus = "PRESENT";
          } else if (netHours >= minHalf) {
            newStatus = "HALF_DAY";
          } else {
            newStatus = "ABSENT";
          }
        }

        await tx
          .update(attendanceSummaries)
          .set({
            firstPunchIn: firstIn,
            lastPunchOut: lastOut,
            grossHours: grossHours.toFixed(2),
            netHours: netHours.toFixed(2),
            status: newStatus,
            isRegularized: true,
            regularizationReason: req.reason,
            regularizedBy: session.user.id,
            regularizedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(attendanceSummaries.id, summary.id));
      }
    });

    return { success: true };
  } catch (err: any) {
    console.error("processRegularizationRequest error:", err);
    return { success: false, error: err?.message || "Failed to process regularization request" };
  }
}

export interface MissingPunchDay {
  date: string; // YYYY-MM-DD
  existingPunches: { punchType: string; time: string }[];
  missingPunches: {
    punchType: string;
    label: string;
    suggestedTime: string; // HH:mm
    pendingRequestId?: string;
    pendingRequestedTime?: string;
  }[];
}

export interface MissingPunchesSummary {
  success: boolean;
  lastPayrollEndDate: string | null;
  scanStartDate: string;
  totalMissingCount: number;
  pendingCount: number;
  days: MissingPunchDay[];
  error?: string;
}

function toDateKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function toHHmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export async function getMissingPunchesSinceLastPayroll(
  organizationId: string,
  locationId: string
): Promise<MissingPunchesSummary> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) {
      return { success: false, lastPayrollEndDate: null, scanStartDate: "", totalMissingCount: 0, pendingCount: 0, days: [], error: "Unauthorized" };
    }

    const empRecords = await db.select().from(employees).where(
      and(eq(employees.userId, session.user.id), eq(employees.organizationId, organizationId))
    );
    const employee = empRecords[0];
    if (!employee) {
      return { success: false, lastPayrollEndDate: null, scanStartDate: "", totalMissingCount: 0, pendingCount: 0, days: [], error: "Employee not found" };
    }

    // 1. Find last finalized/non-draft payroll run
    const latestRuns = await db
      .select({ periodEnd: payrollRuns.periodEnd })
      .from(payrollRuns)
      .innerJoin(payslips, eq(payslips.payrollRunId, payrollRuns.id))
      .where(
        and(
          eq(payrollRuns.organizationId, organizationId),
          eq(payrollRuns.locationId, locationId),
          eq(payslips.employeeId, employee.id),
          ne(payrollRuns.status, "DRAFT")
        )
      )
      .orderBy(desc(payrollRuns.periodEnd))
      .limit(1);

    const lastPayrollEndDate = latestRuns[0]?.periodEnd ?? null;

    const scanStart = new Date();
    if (lastPayrollEndDate) {
      const [y, m, d] = lastPayrollEndDate.split("-").map(Number);
      scanStart.setFullYear(y, m - 1, d + 1);
    } else {
      scanStart.setDate(scanStart.getDate() - 30);
    }
    scanStart.setHours(0, 0, 0, 0);

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(23, 59, 59, 999);

    const scanStartDateStr = toDateKey(scanStart);
    const yesterdayStr = toDateKey(yesterday);

    if (scanStart > yesterday) {
      return {
        success: true,
        lastPayrollEndDate,
        scanStartDate: scanStartDateStr,
        totalMissingCount: 0,
        pendingCount: 0,
        days: [],
      };
    }

    // 2. Fetch punches, existing regularization requests, and default shift
    const [punches, existingRequests, shifts] = await Promise.all([
      db
        .select()
        .from(rawBiometricPunches)
        .where(
          and(
            eq(rawBiometricPunches.employeeId, employee.id),
            gte(rawBiometricPunches.punchTimestamp, scanStart),
            lte(rawBiometricPunches.punchTimestamp, yesterday)
          )
        )
        .orderBy(asc(rawBiometricPunches.punchTimestamp)),
      db
        .select()
        .from(attendanceRegularizationRequests)
        .where(
          and(
            eq(attendanceRegularizationRequests.employeeId, employee.id),
            gte(attendanceRegularizationRequests.date, scanStartDateStr),
            lte(attendanceRegularizationRequests.date, yesterdayStr)
          )
        ),
      db
        .select()
        .from(shiftDefinitions)
        .where(
          and(
            eq(shiftDefinitions.organizationId, organizationId),
            eq(shiftDefinitions.locationId, locationId),
            eq(shiftDefinitions.isActive, true)
          )
        )
        .limit(1),
    ]);

    const defaultShift = shifts[0];
    const shiftStartHHmm = defaultShift?.startTime?.slice(0, 5) || "09:00";
    const shiftEndHHmm = defaultShift?.endTime?.slice(0, 5) || "18:00";

    // Group punches by date
    const punchesByDate = new Map<string, typeof punches>();
    for (const p of punches) {
      const key = toDateKey(new Date(p.punchTimestamp));
      if (!punchesByDate.has(key)) punchesByDate.set(key, []);
      punchesByDate.get(key)!.push(p);
    }

    const days: MissingPunchDay[] = [];
    let totalMissingCount = 0;
    let pendingCount = 0;

    // Sort dates descending (most recent first)
    const sortedDates = Array.from(punchesByDate.keys()).sort((a, b) => b.localeCompare(a));

    for (const dateStr of sortedDates) {
      const dayPunches = punchesByDate.get(dateStr)!;
      const hasPI = dayPunches.some(p => p.punchType === "PUNCH_IN");
      const hasBI = dayPunches.some(p => p.punchType === "BREAK_IN");
      const hasBO = dayPunches.some(p => p.punchType === "BREAK_OUT");
      const hasPO = dayPunches.some(p => p.punchType === "PUNCH_OUT");

      const missingTypes: { punchType: string; label: string; suggestedTime: string }[] = [];
      if (!hasPI && (hasPO || hasBI || hasBO)) {
        missingTypes.push({ punchType: "PUNCH_IN", label: "Punch IN", suggestedTime: shiftStartHHmm });
      }
      if (!hasBI && hasBO) {
        missingTypes.push({ punchType: "BREAK_IN", label: "Break IN", suggestedTime: "13:00" });
      }
      if (hasBI && !hasBO) {
        missingTypes.push({ punchType: "BREAK_OUT", label: "Break OUT", suggestedTime: "13:45" });
      }
      if (hasPI && !hasPO) {
        missingTypes.push({ punchType: "PUNCH_OUT", label: "Punch OUT", suggestedTime: shiftEndHHmm });
      }

      if (missingTypes.length === 0) continue;

      const dayRequests = existingRequests.filter(r => r.date === dateStr);
      const missingPunches = missingTypes.map(mt => {
        const pending = dayRequests.find(
          r => r.requestedPunchType === mt.punchType && r.status === "PENDING"
        );
        if (pending) {
          pendingCount++;
        } else {
          totalMissingCount++;
        }
        return {
          ...mt,
          pendingRequestId: pending?.id,
          pendingRequestedTime: pending ? toHHmm(new Date(pending.requestedTime)) : undefined,
        };
      });

      days.push({
        date: dateStr,
        existingPunches: dayPunches.map(p => ({
          punchType: p.punchType,
          time: toHHmm(new Date(p.punchTimestamp)),
        })),
        missingPunches,
      });
    }

    return {
      success: true,
      lastPayrollEndDate,
      scanStartDate: scanStartDateStr,
      totalMissingCount,
      pendingCount,
      days,
    };
  } catch (err: any) {
    console.error("getMissingPunchesSinceLastPayroll error:", err);
    return {
      success: false,
      lastPayrollEndDate: null,
      scanStartDate: "",
      totalMissingCount: 0,
      pendingCount: 0,
      days: [],
      error: err?.message || "Failed to load missing punches",
    };
  }
}

export async function submitBatchRegularizationRequests(payload: {
  date: string;
  items: { requestedPunchType: string; requestedTime: string }[]; // ISO or YYYY-MM-DDTHH:mm
  reason: string;
  organizationId: string;
  locationId: string;
}) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) return { error: "Unauthorized" };

    const context = await getSessionContext(session.user);
    const scope = context.scopes.find(
      s => s.organizationId === payload.organizationId && s.locationId === payload.locationId
    );
    if (!scope) return { error: "Forbidden" };

    const empRecords = await db.select().from(employees).where(
      and(eq(employees.userId, session.user.id), eq(employees.organizationId, payload.organizationId))
    );
    const employee = empRecords[0];
    if (!employee) return { error: "Employee not found" };

    if (!payload.items || payload.items.length === 0) {
      return { error: "Please select at least one missing punch time." };
    }
    if (!payload.reason?.trim()) {
      return { error: "Please provide a reason for regularization." };
    }

    // Payroll lock guard
    const latestRuns = await db
      .select({ periodEnd: payrollRuns.periodEnd })
      .from(payrollRuns)
      .innerJoin(payslips, eq(payslips.payrollRunId, payrollRuns.id))
      .where(
        and(
          eq(payrollRuns.organizationId, payload.organizationId),
          eq(payrollRuns.locationId, payload.locationId),
          eq(payslips.employeeId, employee.id),
          ne(payrollRuns.status, "DRAFT")
        )
      )
      .orderBy(desc(payrollRuns.periodEnd))
      .limit(1);

    if (latestRuns[0]?.periodEnd && payload.date <= latestRuns[0].periodEnd) {
      return { error: `Cannot regularize ${payload.date}: it falls within a locked payroll cycle.` };
    }

    const startOfDay = new Date(`${payload.date}T00:00:00`);
    const endOfDay = new Date(`${payload.date}T23:59:59.999`);

    const [existingPunches, existingRequests] = await Promise.all([
      db.select().from(rawBiometricPunches).where(
        and(
          eq(rawBiometricPunches.employeeId, employee.id),
          gte(rawBiometricPunches.punchTimestamp, startOfDay),
          lte(rawBiometricPunches.punchTimestamp, endOfDay)
        )
      ),
      db.select().from(attendanceRegularizationRequests).where(
        and(
          eq(attendanceRegularizationRequests.employeeId, employee.id),
          eq(attendanceRegularizationRequests.date, payload.date),
          eq(attendanceRegularizationRequests.status, "PENDING")
        )
      ),
    ]);

    const parsedItems = payload.items.map(item => ({
      punchType: item.requestedPunchType,
      punchTimestamp: new Date(item.requestedTime),
    }));

    for (const item of parsedItems) {
      if (isNaN(item.punchTimestamp.getTime())) {
        return { error: `Invalid time provided for ${item.punchType.replace("_", " ")}.` };
      }
      if (existingPunches.some(p => p.punchType === item.punchType)) {
        return { error: `You have already recorded a ${item.punchType.replace("_", " ")} on ${payload.date}.` };
      }
      if (existingRequests.some(r => r.requestedPunchType === item.punchType)) {
        return { error: `A pending request for ${item.punchType.replace("_", " ")} on ${payload.date} already exists.` };
      }
    }

    // Validate chronological order across existing + new punches
    const combined = [
      ...existingPunches.map(p => ({ punchType: p.punchType, punchTimestamp: new Date(p.punchTimestamp) })),
      ...parsedItems,
    ];
    const pi = combined.find(p => p.punchType === "PUNCH_IN")?.punchTimestamp;
    const bi = combined.find(p => p.punchType === "BREAK_IN")?.punchTimestamp;
    const bo = combined.find(p => p.punchType === "BREAK_OUT")?.punchTimestamp;
    const po = combined.find(p => p.punchType === "PUNCH_OUT")?.punchTimestamp;

    if (pi && bi && pi.getTime() > bi.getTime()) return { error: "Break In time cannot be earlier than Punch In time." };
    if (bi && bo && bi.getTime() > bo.getTime()) return { error: "Break Out time cannot be earlier than Break In time." };
    if (bo && po && bo.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Break Out time." };
    if (pi && po && pi.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Punch In time." };
    if (pi && bo && pi.getTime() > bo.getTime()) return { error: "Break Out time cannot be earlier than Punch In time." };
    if (bi && po && bi.getTime() > po.getTime()) return { error: "Punch Out time cannot be earlier than Break In time." };

    await db.transaction(async (tx) => {
      await tx.insert(attendanceRegularizationRequests).values(
        parsedItems.map(item => ({
          organizationId: payload.organizationId,
          locationId: payload.locationId,
          employeeId: employee.id,
          date: payload.date,
          requestedPunchType: item.punchType,
          requestedTime: item.punchTimestamp,
          reason: payload.reason.trim(),
          status: "PENDING",
        }))
      );
    });

    return { success: true, count: parsedItems.length };
  } catch (err: any) {
    console.error("submitBatchRegularizationRequests error:", err);
    return { error: err?.message || "Failed to submit regularization requests." };
  }
}
