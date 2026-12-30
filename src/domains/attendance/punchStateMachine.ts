export type PunchType = "PUNCH_IN" | "BREAK_IN" | "BREAK_OUT" | "PUNCH_OUT";

export interface DailyPunchRecord {
  punchType: string;
  punchTimestamp: Date;
}

export interface GuidedPunchState {
  availableOptions: PunchType[];
  primaryOption: PunchType | null;
  isShiftConcluded: boolean;
  lastPunchType: PunchType | null;
}

const DEFAULT_BUSINESS_TIMEZONE = "Asia/Kolkata";
const SHIFT_END_FLIP_WINDOW_MINUTES = 90;
const ELAPSED_HOURS_FLIP_THRESHOLD = 8;

function getMinutesInTimeZone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

/**
 * Determines whether an employee who is currently `PUNCH_IN` (without a break)
 * should have `PUNCH_OUT` highlighted as the primary action instead of `BREAK_IN`.
 */
function shouldFlipToPunchOut(
  firstPunchIn: Date,
  now: Date,
  shiftEndTime?: string | null,
  timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): boolean {
  const elapsedMs = now.getTime() - firstPunchIn.getTime();
  if (elapsedMs >= ELAPSED_HOURS_FLIP_THRESHOLD * 60 * 60 * 1000) {
    return true;
  }

  const endMinutes = parseTimeToMinutes(shiftEndTime);
  if (endMinutes !== null) {
    const nowMinutes = getMinutesInTimeZone(now, timeZone);
    // Flip if within 90 minutes before shift end, or already past shift end
    if (nowMinutes >= endMinutes - SHIFT_END_FLIP_WINDOW_MINUTES) {
      return true;
    }
  }

  return false;
}

/**
 * Computes the allowed punch actions and the single highlighted next step
 * (`primaryOption`) for the selfie kiosk based on today's ordered punches.
 */
export function resolveGuidedPunchState(
  punches: ReadonlyArray<DailyPunchRecord>,
  options?: {
    now?: Date;
    shiftEndTime?: string | null;
    timeZone?: string;
  }
): GuidedPunchState {
  const now = options?.now ?? new Date();
  const timeZone = options?.timeZone ?? process.env.BUSINESS_TIMEZONE ?? DEFAULT_BUSINESS_TIMEZONE;

  if (punches.length === 0) {
    return {
      availableOptions: ["PUNCH_IN"],
      primaryOption: "PUNCH_IN",
      isShiftConcluded: false,
      lastPunchType: null,
    };
  }

  const last = punches[punches.length - 1].punchType as PunchType;

  if (last === "PUNCH_OUT") {
    return {
      availableOptions: [],
      primaryOption: null,
      isShiftConcluded: true,
      lastPunchType: "PUNCH_OUT",
    };
  }

  if (last === "PUNCH_IN") {
    const firstPunchIn =
      punches.find((p) => p.punchType === "PUNCH_IN")?.punchTimestamp ??
      punches[0].punchTimestamp;
    const flipToOut = shouldFlipToPunchOut(
      firstPunchIn,
      now,
      options?.shiftEndTime,
      timeZone
    );

    return {
      availableOptions: flipToOut ? ["PUNCH_OUT", "BREAK_IN"] : ["BREAK_IN", "PUNCH_OUT"],
      primaryOption: flipToOut ? "PUNCH_OUT" : "BREAK_IN",
      isShiftConcluded: false,
      lastPunchType: "PUNCH_IN",
    };
  }

  if (last === "BREAK_IN") {
    return {
      availableOptions: ["BREAK_OUT", "PUNCH_OUT"],
      primaryOption: "BREAK_OUT",
      isShiftConcluded: false,
      lastPunchType: "BREAK_IN",
    };
  }

  if (last === "BREAK_OUT") {
    return {
      availableOptions: ["PUNCH_OUT"],
      primaryOption: "PUNCH_OUT",
      isShiftConcluded: false,
      lastPunchType: "BREAK_OUT",
    };
  }

  // Fallback for any unexpected historical punchType
  return {
    availableOptions: ["PUNCH_OUT"],
    primaryOption: "PUNCH_OUT",
    isShiftConcluded: false,
    lastPunchType: last,
  };
}

/**
 * Server-side transition guard for `recordSelfiePunch`.
 * Rejects out-of-order punches (e.g., BREAK_OUT without BREAK_IN, or any punch after PUNCH_OUT).
 */
export function validatePunchTransition(
  punches: ReadonlyArray<DailyPunchRecord>,
  requestedType: PunchType
): { allowed: boolean; reason?: string } {
  const state = resolveGuidedPunchState(punches);

  if (state.isShiftConcluded) {
    return {
      allowed: false,
      reason: "Day shift already concluded. You have already punched out for today.",
    };
  }

  if (state.availableOptions.includes(requestedType)) {
    return { allowed: true };
  }

  if (state.lastPunchType === null) {
    return {
      allowed: false,
      reason: "Please Punch IN first before recording breaks or Punch OUT.",
    };
  }

  if (requestedType === "PUNCH_IN") {
    return {
      allowed: false,
      reason: "You have already punched in today.",
    };
  }

  if (requestedType === "BREAK_OUT" && state.lastPunchType !== "BREAK_IN") {
    return {
      allowed: false,
      reason: "Please punch Break IN before punching Break OUT.",
    };
  }

  if (requestedType === "BREAK_IN" && state.lastPunchType === "BREAK_IN") {
    return {
      allowed: false,
      reason: "You are already on a break. Please punch Break OUT or Punch OUT.",
    };
  }

  if (requestedType === "BREAK_IN" && state.lastPunchType === "BREAK_OUT") {
    return {
      allowed: false,
      reason: "Break already completed. Please Punch OUT when leaving.",
    };
  }

  return {
    allowed: false,
    reason: `Invalid punch sequence: ${requestedType} is not allowed after ${state.lastPunchType}.`,
  };
}
