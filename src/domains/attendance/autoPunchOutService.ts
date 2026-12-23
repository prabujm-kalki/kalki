import { db } from "@/db";
import { employees, rawBiometricPunches, shiftDefinitions } from "@/db/schema";
import { and, asc, eq, gte, lte, isNotNull } from "drizzle-orm";

const DEFAULT_BUSINESS_TIMEZONE = "Asia/Kolkata";

export type TimeZoneDayContext = {
  dateStr: string;
  currentHours: number;
  currentMinutes: number;
  currentInMinutes: number;
  offset: string;
  startOfDay: Date;
  endOfDay: Date;
};

/**
 * Resolves the wall-clock date, time, UTC offset, and day boundaries for `now`
 * in the configured IANA timezone (defaults to `BUSINESS_TIMEZONE` or `Asia/Kolkata`).
 */
export function getTimeZoneDayContext(
  now: Date = new Date(),
  timeZone: string = process.env.BUSINESS_TIMEZONE || DEFAULT_BUSINESS_TIMEZONE
): TimeZoneDayContext {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const dateStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
  const currentHours = Number(getPart("hour"));
  const currentMinutes = Number(getPart("minute"));
  const currentInMinutes = currentHours * 60 + currentMinutes;

  const offsetPart = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  })
    .formatToParts(now)
    .find((p) => p.type === "timeZoneName")?.value;

  const offsetMatch = offsetPart?.match(/GMT([+-]\d{2}:\d{2})/);
  const offset = offsetMatch ? offsetMatch[1] : "+00:00";

  const startOfDay = new Date(`${dateStr}T00:00:00.000${offset}`);
  const endOfDay = new Date(`${dateStr}T23:59:59.999${offset}`);

  return {
    dateStr,
    currentHours,
    currentMinutes,
    currentInMinutes,
    offset,
    startOfDay,
    endOfDay,
  };
}

/**
 * Determines whether an employee's ordered punches for the day leave an open
 * `PUNCH_IN` at or before `punchOutTimestamp` that still needs an auto punch-out.
 */
export function shouldAutoPunchOut(
  punchesToday: ReadonlyArray<{ punchType: string; punchTimestamp: Date }>,
  punchOutTimestamp: Date
): boolean {
  const inOutPunches = punchesToday.filter(
    (p) => p.punchType === "PUNCH_IN" || p.punchType === "PUNCH_OUT"
  );
  if (inOutPunches.length === 0) return false;

  const lastInOut = inOutPunches[inOutPunches.length - 1];
  return (
    lastInOut.punchType === "PUNCH_IN" &&
    lastInOut.punchTimestamp.getTime() <= punchOutTimestamp.getTime()
  );
}

/**
 * Auto Punch-Out Scheduler
 *
 * Runs every minute. For each active shift with `autoPunchOutEnabled = true`
 * and a valid `autoPunchOutTime`, once the current wall-clock time in the
 * business timezone reaches or passes `autoPunchOutTime` for today, any active
 * employee assigned to that shift whose latest IN/OUT punch today is an open
 * `PUNCH_IN` at or before `autoPunchOutTime` is automatically punched out at
 * `autoPunchOutTime`.
 */
export async function runAutoPunchOut(
  now: Date = new Date(),
  timeZone: string = process.env.BUSINESS_TIMEZONE || DEFAULT_BUSINESS_TIMEZONE
) {
  const { dateStr, currentInMinutes, offset, startOfDay, endOfDay } =
    getTimeZoneDayContext(now, timeZone);

  // 1. Fetch active shifts with auto punch-out enabled
  const shifts = await db
    .select({
      id: shiftDefinitions.id,
      organizationId: shiftDefinitions.organizationId,
      locationId: shiftDefinitions.locationId,
      name: shiftDefinitions.name,
      autoPunchOutTime: shiftDefinitions.autoPunchOutTime,
    })
    .from(shiftDefinitions)
    .where(
      and(
        eq(shiftDefinitions.isActive, true),
        eq(shiftDefinitions.autoPunchOutEnabled, true),
        isNotNull(shiftDefinitions.autoPunchOutTime)
      )
    );

  if (shifts.length === 0) {
    return { success: true, punchedOutCount: 0 };
  }

  let punchedOutCount = 0;

  for (const shift of shifts) {
    if (!shift.autoPunchOutTime) continue;

    const [hStr, mStr] = shift.autoPunchOutTime.split(":");
    const targetH = Number(hStr);
    const targetM = Number(mStr);
    if (Number.isNaN(targetH) || Number.isNaN(targetM)) continue;

    const targetInMinutes = targetH * 60 + targetM;
    // Only trigger once the configured auto punch-out time has been reached today
    if (currentInMinutes < targetInMinutes) continue;

    const hh = String(targetH).padStart(2, "0");
    const mm = String(targetM).padStart(2, "0");
    const punchOutTimestamp = new Date(`${dateStr}T${hh}:${mm}:00.000${offset}`);

    // 2. Find active employees assigned to this shift
    const shiftEmployees = await db
      .select({
        id: employees.id,
        organizationId: employees.organizationId,
        locationId: employees.locationId,
        biometricId: employees.biometricId,
      })
      .from(employees)
      .where(
        and(
          eq(employees.defaultShiftId, shift.id),
          eq(employees.status, "ACTIVE")
        )
      );

    for (const emp of shiftEmployees) {
      const punchesToday = await db
        .select({
          id: rawBiometricPunches.id,
          punchType: rawBiometricPunches.punchType,
          punchTimestamp: rawBiometricPunches.punchTimestamp,
        })
        .from(rawBiometricPunches)
        .where(
          and(
            eq(rawBiometricPunches.employeeId, emp.id),
            gte(rawBiometricPunches.punchTimestamp, startOfDay),
            lte(rawBiometricPunches.punchTimestamp, endOfDay)
          )
        )
        .orderBy(asc(rawBiometricPunches.punchTimestamp));

      if (shouldAutoPunchOut(punchesToday, punchOutTimestamp)) {
        await db.insert(rawBiometricPunches).values({
          organizationId: emp.organizationId,
          locationId: emp.locationId,
          employeeId: emp.id,
          biometricId: emp.biometricId || "AUTO_PUNCH_OUT",
          machineId: "AUTO_PUNCH_OUT",
          punchTimestamp: punchOutTimestamp,
          punchType: "PUNCH_OUT",
          sourceType: "AUTO_PUNCH_OUT",
        });
        punchedOutCount++;
      }
    }
  }

  return { success: true, punchedOutCount };
}
