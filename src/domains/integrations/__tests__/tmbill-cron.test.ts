import { describe, expect, it } from "vitest";
import { getBusinessDayRange, isSyncDue } from "../tmbill-cron";

describe("tmbill-cron", () => {
  describe("getBusinessDayRange", () => {
    it("formats fromDate and toDate in Asia/Kolkata regardless of server timezone", () => {
      // 2027-01-02T16:25:00Z is 2027-01-02 21:55:00 IST
      const now = new Date("2027-01-02T16:25:00.000Z");
      const range = getBusinessDayRange("06:00", now, "Asia/Kolkata");

      expect(range).toEqual({
        fromDate: "2027-01-02 06:00:00",
        toDate: "2027-01-02 21:55:00",
      });
    });

    it("rolls business day back to previous calendar date when IST time is before businessDayStartTime", () => {
      // 2027-01-02T20:00:00Z is 2027-01-03 01:30:00 IST (before 02:00 cutoff)
      const now = new Date("2027-01-02T20:00:00.000Z");
      const range = getBusinessDayRange("02:00", now, "Asia/Kolkata");

      expect(range).toEqual({
        fromDate: "2027-01-02 02:00:00",
        toDate: "2027-01-03 01:30:00",
      });
    });
  });

  describe("isSyncDue", () => {
    it("returns true when there is no previous sync", () => {
      expect(isSyncDue(null, 15, new Date("2027-01-02T16:15:00.000Z"))).toBe(true);
    });

    it("skips 5-minute and 10-minute ticks for a 15-minute interval", () => {
      const lastSync = new Date("2027-01-02T16:00:00.100Z");
      expect(isSyncDue(lastSync, 15, new Date("2027-01-02T16:05:00.000Z"))).toBe(false);
      expect(isSyncDue(lastSync, 15, new Date("2027-01-02T16:10:00.000Z"))).toBe(false);
    });

    it("triggers on the 15-minute tick despite sub-second latency or sequential location delay", () => {
      const now = new Date("2027-01-02T16:15:00.000Z");
      // 14.998 min elapsed (same location, DB insert took 100ms)
      expect(isSyncDue("2027-01-02T16:00:00.100Z", 15, now)).toBe(true);
      // 14.73 min elapsed (second location started 16s after first)
      expect(isSyncDue("2027-01-02T16:00:16.000Z", 15, now)).toBe(true);
    });
  });
});
