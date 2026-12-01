import { db } from "@/db";
import { employees, rawBiometricPunches, shiftDefinitions } from "@/db/schema";
import { and, eq, gte, lte, isNotNull } from "drizzle-orm";

/**
 * Auto Punch-Out Scheduler
 *
 * Runs every minute. For each active shift with `autoPunchOutEnabled = true`
 * and a valid `autoPunchOutTime`, once the current time reaches or passes
 * `autoPunchOutTime` for today, any active employee assigned to that shift
 * who has punched in today (`PUNCH_IN`) but has NOT punched out (`PUNCH_OUT`)
 * is automatically punched out at `autoPunchOutTime`.
 */
export async function runAutoPunchOut(now: Date = new Date()) {
  const currentHours = now.getHours();
  const currentMinutes = now.getMinutes();
  const currentInMinutes = currentHours * 60 + currentMinutes;

  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);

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

    const punchOutTimestamp = new Date(now);
    punchOutTimestamp.setHours(targetH, targetM, 0, 0);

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
        })
        .from(rawBiometricPunches)
        .where(
          and(
            eq(rawBiometricPunches.employeeId, emp.id),
            gte(rawBiometricPunches.punchTimestamp, startOfDay),
            lte(rawBiometricPunches.punchTimestamp, endOfDay)
          )
        );

      const hasPunchedIn = punchesToday.some((p) => p.punchType === "PUNCH_IN");
      const hasPunchedOut = punchesToday.some((p) => p.punchType === "PUNCH_OUT");

      if (hasPunchedIn && !hasPunchedOut) {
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
