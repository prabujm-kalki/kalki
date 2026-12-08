import {
  Observer,
  getPanchangam,
  tithiNames,
  nakshatraNames,
} from "@ishubhamx/panchangam-js";
import { db } from "@/db";
import {
  tamilCalendarDays,
  calendarDemandConfig,
  DEFAULT_CALENDAR_DEMAND_CONFIG,
  NewTamilCalendarDayRow,
} from "@/db/schema/tamilCalendar";
import { and, eq, gte, lte, inArray, sql } from "drizzle-orm";
import {
  ERODE_COORDS,
  TAMIL_NALLA_NERAM_BY_WEEKDAY,
  TAMIL_GOWRI_NALLA_NERAM_BY_WEEKDAY,
  RAHU_KALAM_BY_WEEKDAY,
  YAMAGANDAM_BY_WEEKDAY,
  KULIGAI_BY_WEEKDAY,
  isKariNaalDay,
  evaluateMuhurtham,
  calculateDemandPrediction,
  PakshamType,
  CalendarDemandConfigInput,
} from "./tamilCalendarEngine";

/**
 * Approximate Tamil Solar Month start dates (Gregorian month 1-12, day).
 * Chithirai (Apr 14), Vaikasi (May 15), Aani (Jun 15), Aadi (Jul 17),
 * Aavani (Aug 17), Purattasi (Sep 17), Aippasi (Oct 18), Karthigai (Nov 17),
 * Margazhi (Dec 16), Thai (Jan 14), Maasi (Feb 13), Panguni (Mar 15).
 */
const TAMIL_SOLAR_MONTHS: { name: string; startMonth: number; startDay: number }[] = [
  { name: "Thai", startMonth: 1, startDay: 14 },
  { name: "Maasi", startMonth: 2, startDay: 13 },
  { name: "Panguni", startMonth: 3, startDay: 15 },
  { name: "Chithirai", startMonth: 4, startDay: 14 },
  { name: "Vaikasi", startMonth: 5, startDay: 15 },
  { name: "Aani", startMonth: 6, startDay: 15 },
  { name: "Aadi", startMonth: 7, startDay: 17 },
  { name: "Aavani", startMonth: 8, startDay: 17 },
  { name: "Purattasi", startMonth: 9, startDay: 17 },
  { name: "Aippasi", startMonth: 10, startDay: 18 },
  { name: "Karthigai", startMonth: 11, startDay: 17 },
  { name: "Margazhi", startMonth: 12, startDay: 16 },
];

export function getTamilSolarDate(year: number, month: number, day: number): {
  tamilMonth: string;
  tamilDay: number;
} {
  const currentUtc = Date.UTC(year, month - 1, day);
  // Find the latest Tamil month start <= currentUtc
  let chosen = TAMIL_SOLAR_MONTHS[11]; // Margazhi from previous year
  let chosenStartUtc = Date.UTC(year - 1, 11, 16);

  for (const tm of TAMIL_SOLAR_MONTHS) {
    const startUtc = Date.UTC(year, tm.startMonth - 1, tm.startDay);
    if (startUtc <= currentUtc) {
      chosen = tm;
      chosenStartUtc = startUtc;
    }
  }

  const diffDays = Math.floor((currentUtc - chosenStartUtc) / 86_400_000) + 1;
  return {
    tamilMonth: chosen.name,
    tamilDay: Math.max(1, diffDays),
  };
}

function formatTimeRangeIST(
  slot: { start?: Date; end?: Date } | null | undefined,
  fallback: string
): string {
  if (!slot?.start || !slot?.end) return fallback;
  const fmt = (d: Date) =>
    d.toLocaleTimeString("en-IN", {
      timeZone: ERODE_COORDS.timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  return `${fmt(slot.start)} - ${fmt(slot.end)}`;
}

export function generateTamilCalendarDay(
  dateStr: string,
  observer: Observer,
  config: CalendarDemandConfigInput
): NewTamilCalendarDayRow {
  const [y, m, d] = dateStr.split("-").map(Number);
  // Use 06:00 IST for sunrise-aligned Panchangam
  const dateObj = new Date(`${dateStr}T06:00:00+05:30`);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

  const panchangam = getPanchangam(dateObj, observer, {
    timezoneOffset: 330,
  });

  const tithiIdx = typeof panchangam.tithi === "number" ? panchangam.tithi % 15 : 0;
  const thithiName = tithiNames[tithiIdx] || "Pratipada";

  const nakshatraIdx =
    typeof panchangam.nakshatra === "number" ? panchangam.nakshatra : 0;
  const nakshatramName = nakshatraNames[nakshatraIdx] || "Ashwini";

  const paksham: PakshamType =
    panchangam.paksha === "Shukla" ? "valarpirai" : "theipirai";

  const tamilYear =
    panchangam.samvat?.samvatsara || `Vikram ${panchangam.samvat?.vikram ?? y}`;

  const { tamilMonth, tamilDay } = getTamilSolarDate(y, m, d);
  const isKariNaal = isKariNaalDay(tamilMonth, tamilDay);

  const festivals = Array.isArray(panchangam.festivals)
    ? panchangam.festivals
    : [];
  const primaryFestival = festivals[0];
  const isFestival = festivals.length > 0;
  const festivalNameEn = primaryFestival?.name || null;

  const muhurthamEval = evaluateMuhurtham(
    {
      weekday,
      tamilMonth,
      isKariNaal,
      thithi: thithiName,
      nakshatram: nakshatramName,
      paksham,
    },
    config
  );

  const demand = calculateDemandPrediction(
    {
      weekday,
      tamilMonth,
      isMuhurtham: muhurthamEval.isMuhurtham,
      muhurthamType: muhurthamEval.muhurthamType,
      isFestival,
      festivalNameEn,
    },
    config
  );

  return {
    gregorianDate: dateStr,
    tamilMonth,
    tamilDay,
    tamilYear,
    thithi: thithiName,
    paksham,
    nakshatram: nakshatramName,
    nallaNeram: TAMIL_NALLA_NERAM_BY_WEEKDAY[weekday],
    gowriNallaNeram: TAMIL_GOWRI_NALLA_NERAM_BY_WEEKDAY[weekday],
    rahuKalam: formatTimeRangeIST(
      panchangam.rahuKalamStart && panchangam.rahuKalamEnd
        ? { start: panchangam.rahuKalamStart, end: panchangam.rahuKalamEnd }
        : undefined,
      RAHU_KALAM_BY_WEEKDAY[weekday]
    ),
    yamagandam: formatTimeRangeIST(
      panchangam.yamagandaKalam,
      YAMAGANDAM_BY_WEEKDAY[weekday]
    ),
    kuligai: formatTimeRangeIST(
      panchangam.gulikaKalam,
      KULIGAI_BY_WEEKDAY[weekday]
    ),
    isKariNaal,
    isMuhurtham: muhurthamEval.isMuhurtham,
    muhurthamType: muhurthamEval.muhurthamType,
    isManualOverride: false,
    isFestival,
    festivalNameEn,
    festivalNameTa: null,
    demandScore: demand.demandScore,
    demandTier: demand.demandTier,
    demandReasons: demand.demandReasons,
    updatedAt: new Date(),
  };
}

export async function syncTamilCalendarRange(
  startYear = 2026,
  endYear = 2036
): Promise<{
  totalProcessed: number;
  upserted: number;
  skippedManualOverrides: number;
}> {
  const configRows = await db.select().from(calendarDemandConfig).limit(1);
  const config: CalendarDemandConfigInput =
    configRows[0] ?? DEFAULT_CALENDAR_DEMAND_CONFIG;

  const observer = new Observer(
    ERODE_COORDS.latitude,
    ERODE_COORDS.longitude,
    0
  );

  const startDateStr = `${startYear}-01-01`;
  const endDateStr = `${endYear}-12-31`;

  // Fetch all manually overridden dates in range so we never overwrite them
  const overriddenRows = await db
    .select({ gregorianDate: tamilCalendarDays.gregorianDate })
    .from(tamilCalendarDays)
    .where(
      and(
        eq(tamilCalendarDays.isManualOverride, true),
        gte(tamilCalendarDays.gregorianDate, startDateStr),
        lte(tamilCalendarDays.gregorianDate, endDateStr)
      )
    );

  const overriddenSet = new Set(overriddenRows.map((r) => r.gregorianDate));

  const rowsToUpsert: NewTamilCalendarDayRow[] = [];
  const cursor = new Date(Date.UTC(startYear, 0, 1));
  const endUtc = Date.UTC(endYear, 11, 31);

  while (cursor.getTime() <= endUtc) {
    const dateStr = cursor.toISOString().slice(0, 10);
    if (!overriddenSet.has(dateStr)) {
      rowsToUpsert.push(generateTamilCalendarDay(dateStr, observer, config));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Batch upsert in chunks of 500
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rowsToUpsert.length; i += CHUNK_SIZE) {
    const chunk = rowsToUpsert.slice(i, i + CHUNK_SIZE);
    await db
      .insert(tamilCalendarDays)
      .values(chunk)
      .onConflictDoUpdate({
        target: tamilCalendarDays.gregorianDate,
        set: {
          tamilMonth: sql`excluded.tamil_month`,
          tamilDay: sql`excluded.tamil_day`,
          tamilYear: sql`excluded.tamil_year`,
          thithi: sql`excluded.thithi`,
          paksham: sql`excluded.paksham`,
          nakshatram: sql`excluded.nakshatram`,
          nallaNeram: sql`excluded.nalla_neram`,
          gowriNallaNeram: sql`excluded.gowri_nalla_neram`,
          rahuKalam: sql`excluded.rahu_kalam`,
          yamagandam: sql`excluded.yamagandam`,
          kuligai: sql`excluded.kuligai`,
          isKariNaal: sql`excluded.is_kari_naal`,
          isMuhurtham: sql`excluded.is_muhurtham`,
          muhurthamType: sql`excluded.muhurtham_type`,
          isFestival: sql`excluded.is_festival`,
          festivalNameEn: sql`excluded.festival_name_en`,
          demandScore: sql`excluded.demand_score`,
          demandTier: sql`excluded.demand_tier`,
          demandReasons: sql`excluded.demand_reasons`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return {
    totalProcessed: rowsToUpsert.length + overriddenSet.size,
    upserted: rowsToUpsert.length,
    skippedManualOverrides: overriddenSet.size,
  };
}
