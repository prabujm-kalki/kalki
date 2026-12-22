import { describe, it, expect } from "vitest";
import {
  buildTamilMonthBoundaries,
  getTamilSolarDate,
  getTamilSolarDateFromBoundaries,
} from "../tamilCalendarSync";

describe("Tamil Calendar Sync - Astronomical Solar Months", () => {
  it("correctly transitions Margazhi 30 (Jan 14, 2027) -> Thai 1 (Jan 15, 2027)", () => {
    expect(getTamilSolarDate(2027, 1, 13)).toEqual({
      tamilMonth: "Margazhi",
      tamilDay: 29,
    });
    expect(getTamilSolarDate(2027, 1, 14)).toEqual({
      tamilMonth: "Margazhi",
      tamilDay: 30,
    });
    expect(getTamilSolarDate(2027, 1, 15)).toEqual({
      tamilMonth: "Thai",
      tamilDay: 1,
    });
  });

  it("handles 2026 Thai 1 (Jan 14) and 2027 Aani 1 (Jun 16) and 2028 Chithirai 1 (Apr 14)", () => {
    expect(getTamilSolarDate(2026, 1, 14)).toEqual({
      tamilMonth: "Thai",
      tamilDay: 1,
    });
    expect(getTamilSolarDate(2027, 6, 15)).toEqual({
      tamilMonth: "Vaikasi",
      tamilDay: 32,
    });
    expect(getTamilSolarDate(2027, 6, 16)).toEqual({
      tamilMonth: "Aani",
      tamilDay: 1,
    });
    expect(getTamilSolarDate(2028, 4, 13)).toEqual({
      tamilMonth: "Panguni",
      tamilDay: 31,
    });
    expect(getTamilSolarDate(2028, 4, 14)).toEqual({
      tamilMonth: "Chithirai",
      tamilDay: 1,
    });
  });

  it("produces contiguous 29-32 day Tamil months across 2026-2036 with no gaps", () => {
    const boundaries = buildTamilMonthBoundaries(2026, 2036);
    expect(boundaries.length).toBeGreaterThanOrEqual(132);

    for (let i = 1; i < boundaries.length; i++) {
      const prev = boundaries[i - 1];
      const curr = boundaries[i];
      const lengthDays = Math.round(
        (curr.startUtcMs - prev.startUtcMs) / 86_400_000
      );
      expect(lengthDays).toBeGreaterThanOrEqual(29);
      expect(lengthDays).toBeLessThanOrEqual(32);
    }

    // Spot check boundary lookup consistency
    const sample = getTamilSolarDateFromBoundaries(2027, 1, 14, boundaries);
    expect(sample).toEqual({ tamilMonth: "Margazhi", tamilDay: 30 });
  });
});
