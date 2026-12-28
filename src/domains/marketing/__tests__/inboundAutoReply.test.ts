import { describe, it, expect } from "vitest";
import {
  matchesAutoReplyKeywords,
  compute24hWindowState,
  buildJourneyLeadsFromMessages,
  WINDOW_24H_MS,
} from "../inboundAutoReply";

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

describe("compute24hWindowState", () => {
  it("reports open window with remaining time when inbound is within 24h", () => {
    const now = new Date("2026-12-27T12:00:00Z").getTime();
    const tenHoursAgo = new Date(now - 10 * 60 * 60 * 1000).toISOString();
    const state = compute24hWindowState(tenHoursAgo, now);

    expect(state.windowOpen).toBe(true);
    expect(state.remainingMs).toBe(14 * 60 * 60 * 1000);
  });

  it("reports expired window when inbound is older than 24h", () => {
    const now = new Date("2026-12-27T12:00:00Z").getTime();
    const expired = new Date(now - WINDOW_24H_MS - 1000).toISOString();
    const state = compute24hWindowState(expired, now);

    expect(state.windowOpen).toBe(false);
    expect(state.remainingMs).toBe(0);
  });
});

describe("buildJourneyLeadsFromMessages", () => {
  it("filters only matching journey leads, tracks 24h window from latest inbound, and flags DND/reply status", () => {
    const now = new Date("2026-12-27T12:00:00Z").getTime();
    const config = {
      keywords: ["How to Book"],
      matchMode: "EXACT" as const,
      replyText: "Booking steps...",
    };

    const rows = [
      // Lead 1: matched 5h ago, outbound sent 4h ago, customer replied 2h ago with count & refund question
      {
        direction: "INBOUND",
        senderNumber: "919876543210",
        recipientNumber: "911111111111",
        content: "How to Book",
        createdAt: new Date(now - 5 * 3600 * 1000).toISOString(),
        customerName: "Arun",
        whatsappConsent: true,
      },
      {
        direction: "OUTBOUND",
        senderNumber: "911111111111",
        recipientNumber: "919876543210",
        content: "Booking steps...",
        createdAt: new Date(now - 4 * 3600 * 1000).toISOString(),
      },
      {
        direction: "INBOUND",
        senderNumber: "919876543210",
        recipientNumber: "911111111111",
        content: "4 adults, what is the refund amount?",
        createdAt: new Date(now - 2 * 3600 * 1000).toISOString(),
      },
      // Lead 2: matched 30h ago, no outbound -> expired, unreplied, DND opted out
      {
        direction: "INBOUND",
        senderNumber: "919000000002",
        recipientNumber: "911111111111",
        content: "how to book",
        createdAt: new Date(now - 30 * 3600 * 1000).toISOString(),
        senderName: "Priya",
        whatsappConsent: false,
      },
      // Non-matching message from another user -> should be excluded
      {
        direction: "INBOUND",
        senderNumber: "919000000003",
        recipientNumber: "911111111111",
        content: "See 55+ Dishes Menu",
        createdAt: new Date(now - 1 * 3600 * 1000).toISOString(),
        senderName: "Karthik",
      },
    ];

    const { leads, summary } = buildJourneyLeadsFromMessages(rows, config, now);

    expect(summary.totalLeads).toBe(2);
    expect(summary.open24hCount).toBe(1);
    expect(summary.expiredCount).toBe(1);
    expect(summary.unrepliedCount).toBe(1);
    expect(summary.customerRepliedCount).toBe(1);
    expect(summary.optedOutCount).toBe(1);

    expect(leads[0].displayName).toBe("Arun");
    expect(leads[0].windowOpen).toBe(true);
    expect(leads[0].repliedAfterTrigger).toBe(true);
    expect(leads[0].customerRepliedAfterTrigger).toBe(true);
    expect(leads[0].latestInboundAfterTriggerText).toBe("4 adults, what is the refund amount?");
    expect(leads[0].searchableConversationText).toContain("refund amount");

    expect(leads[1].displayName).toBe("Priya");
    expect(leads[1].windowOpen).toBe(false);
    expect(leads[1].repliedAfterTrigger).toBe(false);
    expect(leads[1].customerRepliedAfterTrigger).toBe(false);
    expect(leads[1].latestInboundAfterTriggerText).toBeNull();
    expect(leads[1].optedOut).toBe(true);
  });
});
