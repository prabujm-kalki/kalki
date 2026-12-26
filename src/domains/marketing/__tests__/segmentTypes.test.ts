import { describe, expect, it } from "vitest";
import {
  extractCustomSegmentId,
  isCustomSegmentAudience,
  normalizeAudienceType,
} from "../audienceTypes";
import {
  formatSegmentRuleSummary,
  matchesSegmentRules,
  normalizeSegmentRules,
} from "../segmentTypes";

describe("audienceTypes custom segment helpers", () => {
  it("recognizes and preserves CUSTOM_SEGMENT:<uuid> values", () => {
    const segId = "123e4567-e89b-12d3-a456-426614174000";
    const value = `CUSTOM_SEGMENT:${segId}`;

    expect(isCustomSegmentAudience(value)).toBe(true);
    expect(extractCustomSegmentId(value)).toBe(segId);
    expect(normalizeAudienceType(value)).toBe(value);
    expect(normalizeAudienceType(`  custom_segment:${segId}  `)).toBe(value);
  });

  it("handles built-in audience types unchanged", () => {
    expect(isCustomSegmentAudience("CHAMPIONS")).toBe(false);
    expect(extractCustomSegmentId("CHAMPIONS")).toBeNull();
    expect(normalizeAudienceType("champions")).toBe("SEGMENT_CHAMPIONS");
  });
});

describe("segmentTypes rule normalization and matching", () => {
  it("normalizes optional numeric rules cleanly", () => {
    const rules = normalizeSegmentRules({
      minSpend: "1000",
      maxSpend: "",
      minOrders: 2,
      recencyDaysMax: "invalid",
      rfmSegments: ["champions", " loyal "],
    });

    expect(rules).toEqual({
      minSpend: 1000,
      maxSpend: null,
      minOrders: 2,
      maxOrders: null,
      recencyDaysMax: null,
      recencyDaysMin: null,
      rfmSegments: ["CHAMPIONS", "LOYAL"],
    });
  });

  it("filters customers by minSpend >= 1000", () => {
    const rules = normalizeSegmentRules({ minSpend: 1000 });

    expect(matchesSegmentRules({ monetarySpend: "999.99" }, rules)).toBe(false);
    expect(matchesSegmentRules({ monetarySpend: "1000.00" }, rules)).toBe(true);
    expect(matchesSegmentRules({ monetarySpend: 2500 }, rules)).toBe(true);
    expect(matchesSegmentRules({ monetarySpend: null }, rules)).toBe(false);
  });

  it("evaluates combined spend, order count, recency, and RFM rules", () => {
    const rules = normalizeSegmentRules({
      minSpend: 1000,
      minOrders: 2,
      recencyDaysMax: 30,
      rfmSegments: ["CHAMPIONS", "LOYAL"],
    });

    expect(
      matchesSegmentRules(
        {
          monetarySpend: "1500",
          frequencyOrders: 3,
          recencyDays: 15,
          rfmSegment: "LOYAL",
        },
        rules
      )
    ).toBe(true);

    expect(
      matchesSegmentRules(
        {
          monetarySpend: "1500",
          frequencyOrders: 1,
          recencyDays: 15,
          rfmSegment: "LOYAL",
        },
        rules
      )
    ).toBe(false);

    expect(
      matchesSegmentRules(
        {
          monetarySpend: "1500",
          frequencyOrders: 3,
          recencyDays: 45,
          rfmSegment: "LOYAL",
        },
        rules
      )
    ).toBe(false);
  });

  it("formats rule summary for UI display", () => {
    expect(formatSegmentRuleSummary({ minSpend: 1000 })).toBe("Min Spend: ₹1,000");
    expect(formatSegmentRuleSummary({ minSpend: 1000, minOrders: 2 })).toBe(
      "Min Spend: ₹1,000 • Min Orders: 2"
    );
  });
});
