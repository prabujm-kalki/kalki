import { describe, it, expect } from "vitest";
import {
  evaluateMuhurtham,
  calculateDemandPrediction,
  isKariNaalDay,
} from "../tamilCalendarEngine";
import { DEFAULT_CALENDAR_DEMAND_CONFIG } from "@/db/schema/tamilCalendar";

describe("Tamil Calendar Engine - evaluateMuhurtham", () => {
  it("marks valid auspicious day as valarpirai muhurtham", () => {
    const result = evaluateMuhurtham(
      {
        weekday: 0, // Sunday
        tamilMonth: "Thai",
        isKariNaal: false,
        thithi: "Dwitiya",
        nakshatram: "Rohini",
        paksham: "valarpirai",
      },
      DEFAULT_CALENDAR_DEMAND_CONFIG
    );

    expect(result.isMuhurtham).toBe(true);
    expect(result.muhurthamType).toBe("valarpirai");
  });

  it("excludes Kari Naal days even if thithi and nakshatram are auspicious", () => {
    expect(isKariNaalDay("Thai", 1)).toBe(true);
    const result = evaluateMuhurtham(
      {
        weekday: 0,
        tamilMonth: "Thai",
        isKariNaal: true,
        thithi: "Dwitiya",
        nakshatram: "Rohini",
        paksham: "valarpirai",
      },
      DEFAULT_CALENDAR_DEMAND_CONFIG
    );

    expect(result.isMuhurtham).toBe(false);
    expect(result.muhurthamType).toBeNull();
  });

  it("excludes Aadi, Purattasi, and Margazhi months", () => {
    const result = evaluateMuhurtham(
      {
        weekday: 4, // Thursday
        tamilMonth: "Aadi",
        isKariNaal: false,
        thithi: "Panchami",
        nakshatram: "Hasta",
        paksham: "valarpirai",
      },
      DEFAULT_CALENDAR_DEMAND_CONFIG
    );

    expect(result.isMuhurtham).toBe(false);
    expect(result.muhurthamType).toBeNull();
  });
});

describe("Tamil Calendar Engine - calculateDemandPrediction", () => {
  it("computes PEAK tier for Valarpirai Muhurtham on Sunday in Thai", () => {
    const result = calculateDemandPrediction(
      {
        weekday: 0, // Sunday (+20)
        tamilMonth: "Thai", // Peak (+15)
        isMuhurtham: true, // Valarpirai (+55)
        muhurthamType: "valarpirai",
        isFestival: false,
      },
      DEFAULT_CALENDAR_DEMAND_CONFIG
    );

    expect(result.demandScore).toBe(90);
    expect(result.demandTier).toBe("PEAK");
    expect(result.demandReasons).toContain("Valarpirai Muhurtham");
    expect(result.demandReasons).toContain("Sunday");
    expect(result.demandReasons).toContain("Peak Wedding Month (Thai)");
  });

  it("clamps low-season penalty to 0 minimum", () => {
    const result = calculateDemandPrediction(
      {
        weekday: 2, // Tuesday (0)
        tamilMonth: "Aadi", // Low (-25)
        isMuhurtham: false,
        muhurthamType: null,
        isFestival: false,
      },
      DEFAULT_CALENDAR_DEMAND_CONFIG
    );

    expect(result.demandScore).toBe(0);
    expect(result.demandTier).toBe("NORMAL");
  });
});
