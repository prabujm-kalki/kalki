import { db } from "@/db";
import { tmbillConfigs, tmbillSyncLogs, employees } from "@/db/schema";
import { eq, and, desc, inArray, isNull } from "drizzle-orm";
import { TMBillService } from "./tmbill.service";

const DEFAULT_TIMEZONE = "Asia/Kolkata";

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * Extracts wall-clock date/time components for a Date in the given IANA timezone.
 */
function getZonedParts(date: Date, timeZone: string = DEFAULT_TIMEZONE): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parseInt(parts.find((p) => p.type === type)?.value || "0", 10);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function formatZonedParts(parts: ZonedDateParts): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`;
}

/**
 * Calculates the start and end timestamps ("YYYY-MM-DD HH:mm:ss" in store local timezone)
 * for the current sync window based on the location's configured businessDayStartTime.
 */
export function getBusinessDayRange(
  businessDayStartTime: string = "06:00",
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIMEZONE
) {
  const [hStr, mStr] = businessDayStartTime.split(":");
  const startHour = parseInt(hStr || "6", 10);
  const startMinute = parseInt(mStr || "0", 10);

  const currentParts = getZonedParts(now, timeZone);

  let startYear = currentParts.year;
  let startMonth = currentParts.month;
  let startDay = currentParts.day;

  // If the current local time is before today's business day cutoff, the business day began yesterday
  if (
    currentParts.hour < startHour ||
    (currentParts.hour === startHour && currentParts.minute < startMinute)
  ) {
    const prevDay = new Date(Date.UTC(startYear, startMonth - 1, startDay - 1));
    startYear = prevDay.getUTCFullYear();
    startMonth = prevDay.getUTCMonth() + 1;
    startDay = prevDay.getUTCDate();
  }

  const fromDate = formatZonedParts({
    year: startYear,
    month: startMonth,
    day: startDay,
    hour: startHour,
    minute: startMinute,
    second: 0,
  });
  const toDate = formatZonedParts(currentParts);

  return { fromDate, toDate };
}

/**
 * Determines whether a sync is due given the last successful sync timestamp and configured interval.
 * Applies a small tolerance so sub-second DB latency or sequential multi-location runs do not
 * cause a 15-minute sync to slip to the next 5-minute cron tick (20 minutes).
 */
export function isSyncDue(
  lastSyncStartedAt: Date | string | null | undefined,
  intervalMinutes: number,
  now: Date = new Date()
): boolean {
  if (!lastSyncStartedAt) return true;
  const lastSyncTime = new Date(lastSyncStartedAt).getTime();
  if (Number.isNaN(lastSyncTime)) return true;

  const elapsedMinutes = (now.getTime() - lastSyncTime) / (1000 * 60);
  const toleranceMinutes = Math.min(2, intervalMinutes * 0.15);
  return elapsedMinutes >= intervalMinutes - toleranceMinutes;
}

/**
 * Executes automated TMBill sales sync for all active configurations where
 * autoSyncEnabled is true and the sync interval has elapsed.
 */
export async function runTMBillAutoSync() {
  // 1. Fetch all configurations that have auto-sync enabled
  const activeConfigs = await db
    .select()
    .from(tmbillConfigs)
    .where(eq(tmbillConfigs.autoSyncEnabled, true));

  if (activeConfigs.length === 0) {
    return { success: true, processedCount: 0, message: "No active TMBill configs with auto-sync enabled." };
  }

  // 2. Fetch a valid employee ID to act as createdUserId for sales invoices
  const [firstEmployee] = await db.select().from(employees).limit(1);
  const systemUserId = firstEmployee?.id || "00000000-0000-0000-0000-000000000000";

  let syncedCount = 0;

  for (const config of activeConfigs) {
    try {
      const intervalMinutes = config.autoSyncIntervalMinutes || 60;
      const now = new Date();

      // 3. Check when this configuration last completed an ORDERS sync
      const logConditions = [
        eq(tmbillSyncLogs.organizationId, config.organizationId),
        config.locationId
          ? eq(tmbillSyncLogs.locationId, config.locationId)
          : isNull(tmbillSyncLogs.locationId),
        eq(tmbillSyncLogs.syncType, "ORDERS"),
        inArray(tmbillSyncLogs.status, ["SUCCESS", "PARTIAL"]),
      ];

      const [lastLog] = await db
        .select()
        .from(tmbillSyncLogs)
        .where(and(...logConditions))
        .orderBy(desc(tmbillSyncLogs.startedAt))
        .limit(1);

      if (!isSyncDue(lastLog?.startedAt, intervalMinutes, now)) {
        continue;
      }

      // 4. Calculate sync date range in store timezone (IST) based on businessDayStartTime
      const { fromDate, toDate } = getBusinessDayRange(config.businessDayStartTime, now);

      console.log(
        `[TMBILL AUTO-SYNC] Running auto-sync for Org: ${config.organizationId}, Loc: ${config.locationId || "ALL"} from ${fromDate} to ${toDate}`
      );

      // 5. Instantiate service, pull orders from TMBill API, and push to sales invoices
      const service = new TMBillService(config.organizationId, config.locationId);
      const syncResult = await service.syncOrders(fromDate, toDate);
      const invoicesCreated = await service.pushToSalesInvoices(systemUserId, fromDate, toDate);

      console.log(
        `[TMBILL AUTO-SYNC] Completed. Orders processed: ${syncResult?.totalProcessed || 0}, Invoices created: ${invoicesCreated}`
      );

      syncedCount++;
    } catch (err) {
      console.error(
        `[TMBILL AUTO-SYNC ERROR] Failed syncing for Org ${config.organizationId}, Loc ${config.locationId}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { success: true, processedCount: syncedCount };
}
