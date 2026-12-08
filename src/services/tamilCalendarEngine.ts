import {
  DEFAULT_CALENDAR_DEMAND_CONFIG,
  NallaNeramSlot,
} from "@/db/schema/tamilCalendar";

export const ERODE_COORDS = {
  latitude: 11.341,
  longitude: 77.7172,
  timezone: "Asia/Kolkata",
  utcOffsetHours: 5.5,
} as const;

export type DemandTier = "PEAK" | "HIGH" | "MEDIUM" | "NORMAL";
export type PakshamType = "valarpirai" | "theipirai";

export interface CalendarDemandConfigInput {
  allowedWeekdays: number[];
  excludedTamilMonths: string[];
  auspiciousThithis: string[];
  auspiciousNakshatrams: string[];
  peakTamilMonths: string[];
  lowTamilMonths: string[];
  valarpiraiMuhurthamWeight: number;
  theipiraiMuhurthamWeight: number;
  weekendWeight: number;
  peakTamilMonthWeight: number;
  lowTamilMonthPenalty: number;
  festivalWeight: number;
  peakThreshold: number;
  highThreshold: number;
  mediumThreshold: number;
}

export interface MuhurthamEvalInput {
  weekday: number; // 0 = Sun ... 6 = Sat
  tamilMonth: string;
  isKariNaal: boolean;
  thithi: string;
  nakshatram: string;
  paksham: PakshamType;
}

export interface MuhurthamEvalResult {
  isMuhurtham: boolean;
  muhurthamType: PakshamType | null;
}

export interface DemandPredictionInput {
  weekday: number;
  tamilMonth: string;
  isMuhurtham: boolean;
  muhurthamType: PakshamType | null;
  isFestival: boolean;
  festivalNameEn?: string | null;
}

export interface DemandPredictionResult {
  demandScore: number;
  demandTier: DemandTier;
  demandReasons: string[];
}

/**
 * Standard Tamil weekday Nalla Neram slots (IST).
 * 0 = Sunday ... 6 = Saturday
 */
export const TAMIL_NALLA_NERAM_BY_WEEKDAY: Record<number, NallaNeramSlot> = {
  0: { morning: "07:30 - 08:30", evening: "15:30 - 16:30" }, // Sunday
  1: { morning: "06:30 - 07:30", evening: "16:30 - 17:30" }, // Monday
  2: { morning: "07:30 - 08:30", evening: "16:30 - 17:30" }, // Tuesday
  3: { morning: "09:30 - 10:30", evening: "16:30 - 17:30" }, // Wednesday
  4: { morning: "10:30 - 11:30", evening: "16:30 - 17:30" }, // Thursday
  5: { morning: "09:30 - 10:30", evening: "16:30 - 17:30" }, // Friday
  6: { morning: "07:30 - 08:30", evening: "16:30 - 17:30" }, // Saturday
};

export const TAMIL_GOWRI_NALLA_NERAM_BY_WEEKDAY: Record<number, NallaNeramSlot> = {
  0: { morning: "10:30 - 11:30", evening: "13:30 - 14:30" },
  1: { morning: "09:00 - 10:00", evening: "19:30 - 20:30" },
  2: { morning: "10:30 - 11:30", evening: "19:30 - 20:30" },
  3: { morning: "10:30 - 11:30", evening: "18:30 - 19:30" },
  4: { morning: "12:00 - 13:00", evening: "18:30 - 19:30" },
  5: { morning: "12:00 - 13:00", evening: "18:30 - 19:30" },
  6: { morning: "10:30 - 11:30", evening: "19:30 - 20:30" },
};

export const RAHU_KALAM_BY_WEEKDAY: Record<number, string> = {
  0: "16:30 - 18:00",
  1: "07:30 - 09:00",
  2: "15:00 - 16:30",
  3: "12:00 - 13:30",
  4: "13:30 - 15:00",
  5: "10:30 - 12:00",
  6: "09:00 - 10:30",
};

export const YAMAGANDAM_BY_WEEKDAY: Record<number, string> = {
  0: "12:00 - 13:30",
  1: "10:30 - 12:00",
  2: "09:00 - 10:30",
  3: "07:30 - 09:00",
  4: "06:00 - 07:30",
  5: "15:00 - 16:30",
  6: "13:30 - 15:00",
};

export const KULIGAI_BY_WEEKDAY: Record<number, string> = {
  0: "15:00 - 16:30",
  1: "13:30 - 15:00",
  2: "12:00 - 13:30",
  3: "10:30 - 12:00",
  4: "09:00 - 10:30",
  5: "07:30 - 09:00",
  6: "06:00 - 07:30",
};

/**
 * Standard Tamil Kari Naal (inauspicious solar days) by Tamil Month -> Tamil Day numbers.
 */
export const TAMIL_KARI_NAAL_MAP: Record<string, number[]> = {
  Chithirai: [6, 15],
  Vaikasi: [7, 16, 17],
  Aani: [1, 6],
  Aadi: [2, 10, 20],
  Aavani: [2, 9, 28],
  Purattasi: [16, 29],
  Aippasi: [6, 20],
  Karthigai: [1, 10, 17],
  Margazhi: [6, 9, 11],
  Thai: [1, 2, 3, 11, 17],
  Maasi: [15, 16, 17],
  Panguni: [6, 15, 19],
};

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

export function isKariNaalDay(tamilMonth: string, tamilDay: number): boolean {
  const days = TAMIL_KARI_NAAL_MAP[tamilMonth];
  if (!days) return false;
  return days.includes(tamilDay);
}

/**
 * Algorithmic Muhurtham Detector.
 * Evaluates whether a day qualifies as a Muhurtham based on configurable rules.
 */
export function evaluateMuhurtham(
  input: MuhurthamEvalInput,
  config: CalendarDemandConfigInput = DEFAULT_CALENDAR_DEMAND_CONFIG
): MuhurthamEvalResult {
  if (input.isKariNaal) {
    return { isMuhurtham: false, muhurthamType: null };
  }

  if (!config.allowedWeekdays.includes(input.weekday)) {
    return { isMuhurtham: false, muhurthamType: null };
  }

  const excludedMonths = config.excludedTamilMonths.map(normalizeName);
  if (excludedMonths.includes(normalizeName(input.tamilMonth))) {
    return { isMuhurtham: false, muhurthamType: null };
  }

  const auspiciousThithis = config.auspiciousThithis.map(normalizeName);
  if (!auspiciousThithis.includes(normalizeName(input.thithi))) {
    return { isMuhurtham: false, muhurthamType: null };
  }

  const auspiciousNakshatrams = config.auspiciousNakshatrams.map(normalizeName);
  if (!auspiciousNakshatrams.includes(normalizeName(input.nakshatram))) {
    return { isMuhurtham: false, muhurthamType: null };
  }

  return {
    isMuhurtham: true,
    muhurthamType: input.paksham,
  };
}

/**
 * Demand Prediction Function.
 * Computes demand_score (0–100), demand_tier, and human-readable demand_reasons.
 */
export function calculateDemandPrediction(
  input: DemandPredictionInput,
  config: CalendarDemandConfigInput = DEFAULT_CALENDAR_DEMAND_CONFIG
): DemandPredictionResult {
  let score = 0;
  const reasons: string[] = [];

  if (input.isMuhurtham) {
    if (input.muhurthamType === "valarpirai") {
      score += config.valarpiraiMuhurthamWeight;
      reasons.push("Valarpirai Muhurtham");
    } else {
      score += config.theipiraiMuhurthamWeight;
      reasons.push("Theipirai Muhurtham");
    }
  }

  // Weekend (Saturday = 6, Sunday = 0)
  if (input.weekday === 0 || input.weekday === 6) {
    score += config.weekendWeight;
    reasons.push(WEEKDAY_NAMES[input.weekday]);
  }

  const peakMonths = config.peakTamilMonths.map(normalizeName);
  const lowMonths = config.lowTamilMonths.map(normalizeName);
  const monthNorm = normalizeName(input.tamilMonth);

  if (peakMonths.includes(monthNorm)) {
    score += config.peakTamilMonthWeight;
    reasons.push(`Peak Wedding Month (${input.tamilMonth})`);
  } else if (lowMonths.includes(monthNorm)) {
    score += config.lowTamilMonthPenalty;
    reasons.push(`Low Season Month (${input.tamilMonth})`);
  }

  if (input.isFestival) {
    score += config.festivalWeight;
    reasons.push(
      input.festivalNameEn ? `Festival (${input.festivalNameEn})` : "Festival"
    );
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));

  let demandTier: DemandTier = "NORMAL";
  if (clampedScore >= config.peakThreshold) {
    demandTier = "PEAK";
  } else if (clampedScore >= config.highThreshold) {
    demandTier = "HIGH";
  } else if (clampedScore >= config.mediumThreshold) {
    demandTier = "MEDIUM";
  }

  return {
    demandScore: clampedScore,
    demandTier,
    demandReasons: reasons,
  };
}
