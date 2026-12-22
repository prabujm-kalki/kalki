import {
  Observer,
  getPanchangam,
  tithiNames,
  nakshatraNames,
  findSankrantisInRange,
  getSunset,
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
 * Sidereal Rashi index (0 = Mesha/Aries .. 11 = Meena/Pisces) to Tamil Solar Month name.
 */
const RASHI_TO_TAMIL_MONTH: readonly string[] = [
  "Chithirai", // 0: Mesha
  "Vaikasi",   // 1: Vrishabha
  "Aani",      // 2: Mithuna
  "Aadi",      // 3: Karkata
  "Aavani",    // 4: Simha
  "Purattasi", // 5: Kanya
  "Aippasi",   // 6: Tula
  "Karthigai", // 7: Vrischika
  "Margazhi",  // 8: Dhanus
  "Thai",      // 9: Makara
  "Maasi",     // 10: Kumbha
  "Panguni",   // 11: Meena
];

export interface TamilMonthBoundary {
  tamilMonth: string;
  startDateStr: string;
  startUtcMs: number;
}

/**
 * Computes exact Tamil solar month start dates using Surya Sankranti times
 * and the Tamil Nadu sunset rule (if Sankranti occurs after sunset in IST,
 * the month begins on the following Gregorian day).
 */
export function buildTamilMonthBoundaries(
  startYear: number,
  endYear: number,
  observer: Observer = new Observer(
    ERODE_COORDS.latitude,
    ERODE_COORDS.longitude,
    0
  )
): TamilMonthBoundary[] {
  const rangeStart = new Date(Date.UTC(startYear - 1, 10, 1));
  const rangeEnd = new Date(Date.UTC(endYear + 1, 1, 15));
  const sankrantis = findSankrantisInRange(rangeStart, rangeEnd);

  const boundaries: TamilMonthBoundary[] = [];
  for (const s of sankrantis) {
    const tamilMonth = RASHI_TO_TAMIL_MONTH[s.rashi];
    if (!tamilMonth) continue;

    const exact = new Date(s.exactTime);
    const istDate = exact.toLocaleDateString("en-CA", {
      timeZone: ERODE_COORDS.timezone,
    });
    const sunset = getSunset(new Date(`${istDate}T06:30:00Z`), observer);

    let startDateStr = istDate;
    if (sunset && exact.getTime() > sunset.getTime()) {
      const nextDay = new Date(`${istDate}T00:00:00Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      startDateStr = nextDay.toISOString().slice(0, 10);
    }

    const [sy, sm, sd] = startDateStr.split("-").map(Number);
    boundaries.push({
      tamilMonth,
      startDateStr,
      startUtcMs: Date.UTC(sy, sm - 1, sd),
    });
  }

  boundaries.sort((a, b) => a.startUtcMs - b.startUtcMs);
  return boundaries;
}

export function getTamilSolarDateFromBoundaries(
  year: number,
  month: number,
  day: number,
  boundaries: TamilMonthBoundary[]
): {
  tamilMonth: string;
  tamilDay: number;
} {
  const currentUtc = Date.UTC(year, month - 1, day);
  let chosen = boundaries[0];

  for (const b of boundaries) {
    if (b.startUtcMs <= currentUtc) {
      chosen = b;
    } else {
      break;
    }
  }

  const diffDays = Math.floor((currentUtc - chosen.startUtcMs) / 86_400_000) + 1;
  return {
    tamilMonth: chosen.tamilMonth,
    tamilDay: Math.max(1, diffDays),
  };
}

export function getTamilSolarDate(
  year: number,
  month: number,
  day: number,
  observer?: Observer
): {
  tamilMonth: string;
  tamilDay: number;
} {
  const boundaries = buildTamilMonthBoundaries(year, year, observer);
  return getTamilSolarDateFromBoundaries(year, month, day, boundaries);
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
  config: CalendarDemandConfigInput,
  boundaries?: TamilMonthBoundary[]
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

  const { tamilMonth, tamilDay } = boundaries
    ? getTamilSolarDateFromBoundaries(y, m, d, boundaries)
    : getTamilSolarDate(y, m, d, observer);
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
  const boundaries = buildTamilMonthBoundaries(startYear, endYear, observer);

  const rowsToUpsert: NewTamilCalendarDayRow[] = [];
  const cursor = new Date(Date.UTC(startYear, 0, 1));
  const endUtc = Date.UTC(endYear, 11, 31);

  while (cursor.getTime() <= endUtc) {
    const dateStr = cursor.toISOString().slice(0, 10);
    if (!overriddenSet.has(dateStr)) {
      rowsToUpsert.push(
        generateTamilCalendarDay(dateStr, observer, config, boundaries)
      );
    } else {
      // Preserve manual Muhurtham/festival overrides, but keep Tamil solar month/day accurate
      const [y, m, d] = dateStr.split("-").map(Number);
      const { tamilMonth, tamilDay } = getTamilSolarDateFromBoundaries(
        y,
        m,
        d,
        boundaries
      );
      await db
        .update(tamilCalendarDays)
        .set({ tamilMonth, tamilDay, updatedAt: new Date() })
        .where(eq(tamilCalendarDays.gregorianDate, dateStr));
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
