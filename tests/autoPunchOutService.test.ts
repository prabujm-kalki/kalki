import { describe, expect, it } from "vitest";
import {
  getTimeZoneDayContext,
  shouldAutoPunchOut,
} from "../src/domains/attendance/autoPunchOutService";

describe("autoPunchOutService", () => {
  describe("getTimeZoneDayContext", () => {
    it("resolves 18:35 IST (13:05 UTC) on the same IST calendar day", () => {
      const now = new Date("2026-12-22T13:05:00.000Z");
      const ctx = getTimeZoneDayContext(now, "Asia/Kolkata");

      expect(ctx.dateStr).toBe("2026-12-22");
      expect(ctx.currentHours).toBe(18);
      expect(ctx.currentMinutes).toBe(35);
      expect(ctx.currentInMinutes).toBe(18 * 60 + 35);
      expect(ctx.offset).toBe("+05:30");
      expect(ctx.startOfDay.toISOString()).toBe("2026-12-21T18:30:00.000Z");
      expect(ctx.endOfDay.toISOString()).toBe("2026-12-22T18:29:59.999Z");
    });

    it("resolves 23:00 IST (17:30 UTC) on Dec 22 rather than leaking to Dec 23", () => {
      const now = new Date("2026-12-22T17:30:00.000Z");
      const ctx = getTimeZoneDayContext(now, "Asia/Kolkata");

      expect(ctx.dateStr).toBe("2026-12-22");
      expect(ctx.currentHours).toBe(23);
      expect(ctx.currentMinutes).toBe(0);
    });

    it("handles IST midnight rollover (18:35 UTC = 00:05 IST next day)", () => {
      const now = new Date("2026-12-22T18:35:00.000Z");
      const ctx = getTimeZoneDayContext(now, "Asia/Kolkata");

      expect(ctx.dateStr).toBe("2026-12-23");
      expect(ctx.currentHours).toBe(0);
      expect(ctx.currentMinutes).toBe(5);
      expect(ctx.currentInMinutes).toBe(5);
    });
  });

  describe("shouldAutoPunchOut", () => {
    const punchOutAt = new Date("2026-12-22T18:35:00.000+05:30");

    it("returns true when employee punched in and never punched out", () => {
      expect(
        shouldAutoPunchOut(
          [
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T10:00:00.000+05:30"),
            },
          ],
          punchOutAt
        )
      ).toBe(true);
    });

    it("ignores break punches when checking for open PUNCH_IN", () => {
      expect(
        shouldAutoPunchOut(
          [
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T10:00:00.000+05:30"),
            },
            {
              punchType: "BREAK_IN",
              punchTimestamp: new Date("2026-12-22T13:00:00.000+05:30"),
            },
            {
              punchType: "BREAK_OUT",
              punchTimestamp: new Date("2026-12-22T13:30:00.000+05:30"),
            },
          ],
          punchOutAt
        )
      ).toBe(true);
    });

    it("returns false when employee already punched out", () => {
      expect(
        shouldAutoPunchOut(
          [
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T10:00:00.000+05:30"),
            },
            {
              punchType: "PUNCH_OUT",
              punchTimestamp: new Date("2026-12-22T18:15:00.000+05:30"),
            },
          ],
          punchOutAt
        )
      ).toBe(false);
    });

    it("returns true when employee punched out earlier and punched back in before auto punch-out time", () => {
      expect(
        shouldAutoPunchOut(
          [
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T10:00:00.000+05:30"),
            },
            {
              punchType: "PUNCH_OUT",
              punchTimestamp: new Date("2026-12-22T14:00:00.000+05:30"),
            },
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T15:00:00.000+05:30"),
            },
          ],
          punchOutAt
        )
      ).toBe(true);
    });

    it("returns false when the open PUNCH_IN occurred after auto punch-out time", () => {
      expect(
        shouldAutoPunchOut(
          [
            {
              punchType: "PUNCH_IN",
              punchTimestamp: new Date("2026-12-22T19:00:00.000+05:30"),
            },
          ],
          punchOutAt
        )
      ).toBe(false);
    });

    it("returns false when there are no punches", () => {
      expect(shouldAutoPunchOut([], punchOutAt)).toBe(false);
    });
  });
});
