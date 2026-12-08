import { db } from "@/db";
import { rawBiometricPunches, employees, shiftDefinitions } from "@/db/schema";
import { and, eq, gte, lte, asc } from "drizzle-orm";

export type AttendanceStatus = "COMPLETE" | "INCOMPLETE_MISSING_PUNCHES";

export interface ValidatedAttendanceResult {
  employeeId: string;
  attendanceStatus: AttendanceStatus;
  totalWorkingHours: number; // For HOURLY logic
  totalFullDays: number;     // For DAILY/WEEKLY/MONTHLY logic
  totalHalfDays: number;
  totalAbsentDays: number;
  dailyRecords: Array<{ date: string; hours: number }>;
}

/**
 * End-to-End calculation of raw attendance data based on pay frequency.
 */
export async function fetchValidatedAttendance(
  employeeId: string,
  frequency: "HOURLY" | "DAILY" | "WEEKLY" | "MONTHLY",
  startDate: Date | string,
  endDate: Date | string
): Promise<ValidatedAttendanceResult> {
  const startStr = typeof startDate === "string" ? startDate : startDate.toISOString().split("T")[0];
  const endStr = typeof endDate === "string" ? endDate : endDate.toISOString().split("T")[0];

  const startDt = new Date(`${startStr}T00:00:00.000+05:30`);
  const endDt = new Date(`${endStr}T23:59:59.999+05:30`);

  const toIstDateStr = (d: Date): string => {
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().split("T")[0];
  };

  const toIstMinutes = (d: Date): number => {
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.getUTCHours() * 60 + ist.getUTCMinutes();
  };

  const parseTimeToMinutes = (timeStr: string | null | undefined): number | null => {
    if (!timeStr) return null;
    const parts = timeStr.split(":").map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  };

  // 1. Fetch all raw punches
  const punches = await db
    .select()
    .from(rawBiometricPunches)
    .where(
      and(
        eq(rawBiometricPunches.employeeId, employeeId),
        gte(rawBiometricPunches.punchTimestamp, startDt),
        lte(rawBiometricPunches.punchTimestamp, endDt)
      )
    )
    .orderBy(asc(rawBiometricPunches.punchTimestamp));

  // 2. Fetch Employee's shift configuration (if needed)
  let minHoursFullDay = 8;
  let minHoursHalfDay = 4;
  let shiftStartMinutes: number | null = null;
  let gracePeriodMinutes = 15;
  let maxMonthlyLateOccurrences = 3;
  let latePenaltyType = "HALF_DAY_DEDUCTION";
  
  if (frequency !== "HOURLY") {
    const empData = await db.select({ shiftId: employees.defaultShiftId }).from(employees).where(eq(employees.id, employeeId)).limit(1);
    const shiftId = empData[0]?.shiftId;
    if (shiftId) {
      const shiftData = await db.select().from(shiftDefinitions).where(eq(shiftDefinitions.id, shiftId)).limit(1);
      if (shiftData[0]) {
        minHoursFullDay = Number(shiftData[0].minHoursFullDay);
        minHoursHalfDay = Number(shiftData[0].minHoursHalfDay);
        shiftStartMinutes = parseTimeToMinutes(shiftData[0].startTime);
        gracePeriodMinutes = shiftData[0].gracePeriodMinutes ?? 15;
        maxMonthlyLateOccurrences = shiftData[0].maxMonthlyLateOccurrences ?? 3;
        latePenaltyType = shiftData[0].latePenaltyType ?? "HALF_DAY_DEDUCTION";
      }
    }
  }

  // 3. Group by IST Day
  const daysMap = new Map<string, any[]>();
  for (const p of punches) {
    const dateStr = toIstDateStr(p.punchTimestamp);
    if (!daysMap.has(dateStr)) daysMap.set(dateStr, []);
    daysMap.get(dateStr)!.push(p);
  }

  // To properly generate total days we also iterate over every date in the range
  let totalWorkingHours = 0;
  let totalFullDays = 0;
  let totalHalfDays = 0;
  let totalAbsentDays = 0;
  let lateOccurrences = 0;
  let hasIncompletePunches = false;
  const dailyRecords: Array<{ date: string; hours: number }> = [];

  const currentDt = new Date(`${startStr}T00:00:00.000Z`);
  const loopEndDt = new Date(`${endStr}T00:00:00.000Z`);
  while (currentDt <= loopEndDt) {
    const dateStr = currentDt.toISOString().split("T")[0];
    const dailyPunches = daysMap.get(dateStr) || [];
    currentDt.setUTCDate(currentDt.getUTCDate() + 1);

    if (dailyPunches.length === 0) {
      totalAbsentDays += 1;
      dailyRecords.push({ date: dateStr, hours: 0 });
      continue;
    }

    // Sort punches by time just in case
    dailyPunches.sort((a, b) => a.punchTimestamp.getTime() - b.punchTimestamp.getTime());

    const punchIn = dailyPunches.find(p => p.punchType === "PUNCH_IN");
    const breakIn = dailyPunches.find(p => p.punchType === "BREAK_IN");
    const breakOut = dailyPunches.find(p => p.punchType === "BREAK_OUT");
    const punchOut = dailyPunches.find(p => p.punchType === "PUNCH_OUT");

    // Missing Punch Validation
    if (!punchIn || !punchOut || (breakIn && !breakOut) || (!breakIn && breakOut)) {
      hasIncompletePunches = true;
      dailyRecords.push({ date: dateStr, hours: 0 });
      continue;
    }

    // Calculate Hours
    const grossMs = punchOut.punchTimestamp.getTime() - punchIn.punchTimestamp.getTime();
    let breakMs = 0;
    if (breakIn && breakOut) {
      breakMs = breakOut.punchTimestamp.getTime() - breakIn.punchTimestamp.getTime();
    }
    
    // Safety check in case break out is before break in (data error)
    if (breakMs < 0) breakMs = 0;
    
    const netMs = grossMs - breakMs;
    const netHours = Math.max(0, netMs / (1000 * 60 * 60));

    dailyRecords.push({ date: dateStr, hours: netHours });

    if (frequency === "HOURLY") {
      totalWorkingHours += netHours;
    } else {
      const punchMinutes = toIstMinutes(punchIn.punchTimestamp);
      const isLateAfterStart =
        shiftStartMinutes !== null && punchMinutes > shiftStartMinutes;
      const isLatePastGrace =
        shiftStartMinutes !== null &&
        punchMinutes > shiftStartMinutes + gracePeriodMinutes;

      // Count late occurrences: any punch after shift start (e.g. 11:05)
      if (isLateAfterStart) {
        lateOccurrences += 1;
      }

      if (netHours >= minHoursFullDay) {
        if (
          lateOccurrences > maxMonthlyLateOccurrences &&
          latePenaltyType === "HALF_DAY_DEDUCTION"
        ) {
          totalHalfDays += 1;
        } else if (
          isLatePastGrace &&
          lateOccurrences >= maxMonthlyLateOccurrences &&
          latePenaltyType === "ONE_HOUR_DEDUCTION"
        ) {
          // Deduct 1 hour from netHours and re-evaluate full/half day
          const penalizedHours = Math.max(0, netHours - 1);
          if (penalizedHours >= minHoursFullDay) {
            totalFullDays += 1;
          } else if (penalizedHours >= minHoursHalfDay) {
            totalHalfDays += 1;
          } else {
            totalAbsentDays += 1;
          }
        } else {
          totalFullDays += 1;
        }
      } else if (netHours >= minHoursHalfDay) {
        totalHalfDays += 1;
      } else {
        totalAbsentDays += 1; // Less than half day is absent
      }
    }
  }

  return {
    employeeId,
    attendanceStatus: hasIncompletePunches ? "INCOMPLETE_MISSING_PUNCHES" : "COMPLETE",
    totalWorkingHours,
    totalFullDays,
    totalHalfDays,
    totalAbsentDays,
    dailyRecords,
  };
}
