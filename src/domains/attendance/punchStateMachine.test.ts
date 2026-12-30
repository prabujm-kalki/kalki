import { describe, expect, it } from "vitest";
import {
  resolveGuidedPunchState,
  validatePunchTransition,
} from "./punchStateMachine";

describe("punchStateMachine", () => {
  it("highlights only PUNCH_IN when there are no punches today", () => {
    const state = resolveGuidedPunchState([]);
    expect(state).toEqual({
      availableOptions: ["PUNCH_IN"],
      primaryOption: "PUNCH_IN",
      isShiftConcluded: false,
      lastPunchType: null,
    });
  });

  it("highlights BREAK_IN and keeps PUNCH_OUT as clickable fallback after PUNCH_IN", () => {
    const punchInTime = new Date("2026-12-30T05:30:00.000Z"); // 11:00 IST
    const now = new Date("2026-12-30T08:00:00.000Z"); // 13:30 IST (2.5h elapsed)
    const state = resolveGuidedPunchState(
      [{ punchType: "PUNCH_IN", punchTimestamp: punchInTime }],
      { now, shiftEndTime: "23:00:00", timeZone: "Asia/Kolkata" }
    );

    expect(state.primaryOption).toBe("BREAK_IN");
    expect(state.availableOptions).toEqual(["BREAK_IN", "PUNCH_OUT"]);
    expect(state.availableOptions).not.toContain("BREAK_OUT");
    expect(state.isShiftConcluded).toBe(false);
  });

  it("flips primaryOption to PUNCH_OUT near shift end even if BREAK_IN was skipped", () => {
    const punchInTime = new Date("2026-12-30T05:30:00.000Z"); // 11:00 IST
    const now = new Date("2026-12-30T16:30:00.000Z"); // 22:00 IST (60m before 23:00 shift end)
    const state = resolveGuidedPunchState(
      [{ punchType: "PUNCH_IN", punchTimestamp: punchInTime }],
      { now, shiftEndTime: "23:00:00", timeZone: "Asia/Kolkata" }
    );

    expect(state.primaryOption).toBe("PUNCH_OUT");
    expect(state.availableOptions).toEqual(["PUNCH_OUT", "BREAK_IN"]);
  });

  it("highlights BREAK_OUT and keeps PUNCH_OUT as clickable fallback after BREAK_IN", () => {
    const state = resolveGuidedPunchState([
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
      { punchType: "BREAK_IN", punchTimestamp: new Date("2026-12-30T08:00:00.000Z") },
    ]);

    expect(state.primaryOption).toBe("BREAK_OUT");
    expect(state.availableOptions).toEqual(["BREAK_OUT", "PUNCH_OUT"]);
  });

  it("highlights only PUNCH_OUT after BREAK_OUT", () => {
    const state = resolveGuidedPunchState([
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
      { punchType: "BREAK_IN", punchTimestamp: new Date("2026-12-30T08:00:00.000Z") },
      { punchType: "BREAK_OUT", punchTimestamp: new Date("2026-12-30T08:30:00.000Z") },
    ]);

    expect(state.primaryOption).toBe("PUNCH_OUT");
    expect(state.availableOptions).toEqual(["PUNCH_OUT"]);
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

  it("rejects BREAK_OUT without BREAK_IN and allows PUNCH_OUT directly after PUNCH_IN", () => {
    const punches = [
      { punchType: "PUNCH_IN", punchTimestamp: new Date("2026-12-30T05:30:00.000Z") },
    ];

    expect(validatePunchTransition(punches, "BREAK_OUT").allowed).toBe(false);
    expect(validatePunchTransition(punches, "PUNCH_IN").allowed).toBe(false);
    expect(validatePunchTransition(punches, "BREAK_IN").allowed).toBe(true);
    expect(validatePunchTransition(punches, "PUNCH_OUT").allowed).toBe(true);
  });
});
