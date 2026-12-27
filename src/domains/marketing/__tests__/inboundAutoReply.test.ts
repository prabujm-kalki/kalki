import { describe, it, expect } from "vitest";
import { matchesAutoReplyKeywords } from "../inboundAutoReply";

describe("matchesAutoReplyKeywords", () => {
  it("matches exact button reply case-insensitively and ignores whitespace", () => {
    const config = {
      keywords: ["C55", "See 55+ Dishes Menu"],
      matchMode: "EXACT" as const,
      replyText: "Here is our menu!",
    };

    expect(matchesAutoReplyKeywords("C55", config)).toBe(true);
    expect(matchesAutoReplyKeywords("  c55 ", config)).toBe(true);
    expect(matchesAutoReplyKeywords("see 55+ dishes menu", config)).toBe(true);
    expect(matchesAutoReplyKeywords("C55 menu", config)).toBe(false);
  });

  it("supports CONTAINS matchMode", () => {
    const config = {
      keywords: ["menu", "c55"],
      matchMode: "CONTAINS" as const,
    };

    expect(matchesAutoReplyKeywords("Hi, please send C55 details", config)).toBe(true);
    expect(matchesAutoReplyKeywords("Hello there", config)).toBe(false);
  });

  it("matches chained interactive button labels like Interested and How to book", () => {
    const config = {
      keywords: ["Interested", "How to book"],
      matchMode: "EXACT" as const,
      replyButtons: ["Call Now", "Book Table"],
    };

    expect(matchesAutoReplyKeywords("Interested", config)).toBe(true);
    expect(matchesAutoReplyKeywords("how to book", config)).toBe(true);
    expect(matchesAutoReplyKeywords("Not Interested", config)).toBe(false);
  });
});
