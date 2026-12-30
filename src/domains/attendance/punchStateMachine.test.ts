import { describe, expect, it } from "vitest";
import {
  resolveGuidedPunchState,
  validatePunchTransition,
} from "./punchStateMachine";

describe("punchStateMachine", () => {
  it("highlights PUNCH_IN first and keeps all 4 buttons clickable before any punch", () => {
    const state = resolveGuidedPunchState([]);
    expect(state).toEqual({
      availableOptions: ["PUNCH_IN", "BREAK_OUT", "BREAK_IN", "PUNCH_OUT"],
      primaryOption: "PUNCH_IN",
      isShiftConcluded: false,
      lastPunchType: null,
    });

    // If employee forgot PUNCH_IN and taps BREAK_OUT directly, it is allowed
    expect(validatePunchTransition([], "BREAK_OUT").allowed).toBe(true);
  });

  it("highlights BREAK_OUT first and hides PUNCH_IN after PUNCH_IN", () => {
    const punchInTime = new Date("2026-12-30T05:30:00.000Z"); // 11:00 IST
    const now = new Date("2026-12-30T08:00:00.000Z"); // 13:30 IST (2.5h elapsed)
    const state = resolveGuidedPunchState(
      [{ punchType: "PUNCH_IN", punchTimestamp: punchInTime }],
      { now, shiftEndTime: "23:00:00", timeZone: "Asia/Kolkata" }
    );

    expect(state.primaryOption).toBe("BREAK_OUT");
    expect(state.availableOptions).toEqual(["BREAK_OUT", "BREAK_IN", "PUNCH_OUT"]);
    expect(state.availableOptions).not.toContain("PUNCH_IN");
    expect(state.isShiftConcluded).toBe(false);
  });

  it("flips primaryOption to PUNCH_OUT near shift end if BREAK_OUT was skipped", () => {
    const punchInTime = new Date("2026-12-30T05:30:00.000Z"); // 11:00 IST
    const now = new Date("2026-12-30T16:30:00.000Z"); // 22:00 IST (60m before 23:00 shift end)
    const state = resolveGuidedPunchState(
      [{ punchType: "PUNCH_IN", punchTimestamp: punchInTime }],
      { now, shiftEndTime: "23:00:00", timeZone: "Asia/Kolkata" }
    );

    expect(state.primaryOption).toBe("PUNCH_OUT");
    expect(state.availableOptions).toEqual(["PUNCH_OUT", "BREAK_OUT", "BREAK_IN"]);
  });

  it("highlights BREAK_IN first and moves BREAK_OUT to second place after BREAK_OUT", () => {
    const state = resolveGuidedPunchState([
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
      { punchType: "BREAK_OUT", punchTimestamp: new Date("2026-12-30T08:00:00.000Z") },
    ]);

    expect(state.primaryOption).toBe("BREAK_IN");
    expect(state.availableOptions).toEqual(["BREAK_IN", "BREAK_OUT", "PUNCH_OUT"]);
  });

  it("starts cycle from BREAK_IN if employee skipped PUNCH_IN and clicked BREAK_OUT", () => {
    const state = resolveGuidedPunchState([
      { punchType: "BREAK_OUT", punchTimestamp: new Date("2026-12-30T08:00:00.000Z") },
    ]);

    expect(state.primaryOption).toBe("BREAK_IN");
    expect(state.availableOptions).toEqual(["BREAK_IN", "BREAK_OUT", "PUNCH_OUT"]);
  });

  it("highlights PUNCH_OUT first with BREAK_IN and BREAK_OUT in 2nd/3rd after BREAK_IN", () => {
    const state = resolveGuidedPunchState([
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
      { punchType: "BREAK_OUT", punchTimestamp: new Date("2026-12-30T08:00:00.000Z") },
      { punchType: "BREAK_IN", punchTimestamp: new Date("2026-12-30T08:30:00.000Z") },
    ]);

    expect(state.primaryOption).toBe("PUNCH_OUT");
    expect(state.availableOptions).toEqual(["PUNCH_OUT", "BREAK_IN", "BREAK_OUT"]);
  });

  it("concludes the shift after PUNCH_OUT and blocks further punches", () => {
    const punches = [
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
      { punchType: "PUNCH_OUT", punchTimestamp: new Date("2026-12-30T17:30:00.000Z") },
    ];
    const state = resolveGuidedPunchState(punches);

    expect(state.isShiftConcluded).toBe(true);
    expect(state.availableOptions).toEqual([]);
    expect(state.primaryOption).toBeNull();

    expect(validatePunchTransition(punches, "BREAK_IN").allowed).toBe(false);
    expect(validatePunchTransition(punches, "BREAK_OUT").allowed).toBe(false);
    expect(validatePunchTransition(punches, "PUNCH_OUT").allowed).toBe(false);
    expect(validatePunchTransition(punches, "PUNCH_IN").allowed).toBe(false);
  });

  it("rejects duplicate PUNCH_IN after already punching in", () => {
    const punches = [
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
    ];
    expect(validatePunchTransition(punches, "PUNCH_IN").allowed).toBe(false);
  });
});
