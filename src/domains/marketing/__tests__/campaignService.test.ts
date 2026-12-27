import { describe, it, expect, vi, beforeEach } from "vitest";

const selectMock = vi.fn();

vi.mock("@/db", () => ({
  db: {
    select: (...args: any[]) => selectMock(...args),
    insert: () => ({
      values: () => ({
        returning: async () => [{ id: "camp-1" }],
      }),
    }),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/domains/marketing/campaignDispatcher", () => ({
  runCampaignQueueInBackground: vi.fn(),
}));

import { launchMarketingCampaign, previewCampaignAudienceCount } from "@/domains/marketing/campaignService";
import { normalizeAudienceType, getRfmSegmentForAudience } from "@/domains/marketing/audienceTypes";

describe("launchMarketingCampaign template validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockTemplateLookup(templateRow: { variableCount: number; headerType: string | null } | null) {
    selectMock.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => (templateRow ? [templateRow] : []),
        }),
      }),
    }));
  }

  it("rejects campaign when template expects 2 parameters but 0 are provided", async () => {
    mockTemplateLookup({ variableCount: 2, headerType: "IMAGE" });

    const result = await launchMarketingCampaign({
      organizationId: "org-1",
      name: "Christmas test",
      templateName: "christmas_combo_offer",
      templateLanguage: "en",
      audienceType: "CUSTOM_LIST",
      customNumbers: ["9840433215"],
      templateParams: [],
      headerMediaType: "IMAGE",
      headerMediaId: "4229566503840089",
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("requires 2 parameter(s)");
  });

  it("rejects campaign when template requires IMAGE header but no media is provided", async () => {
    mockTemplateLookup({ variableCount: 2, headerType: "IMAGE" });

    const result = await launchMarketingCampaign({
      organizationId: "org-1",
      name: "Christmas test",
      templateName: "christmas_combo_offer",
      templateLanguage: "en",
      audienceType: "CUSTOM_LIST",
      customNumbers: ["9840433215"],
      templateParams: ["{{name}}", "25% OFF"],
      headerMediaType: null,
      headerMediaId: null,
      headerMediaUrl: null,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("requires a IMAGE header");
  });

  it("rejects campaign when template expects 0 parameters but 1 is provided", async () => {
    mockTemplateLookup({ variableCount: 0, headerType: "NONE" });

    const result = await launchMarketingCampaign({
      organizationId: "org-1",
      name: "Hello test",
      templateName: "hello_world",
      templateLanguage: "en_US",
      audienceType: "CUSTOM_LIST",
      customNumbers: ["9840433215"],
      templateParams: ["extra"],
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("does not accept variable parameters");
  });
});

describe("audienceTypes & previewCampaignAudienceCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes CRM segment names to CampaignAudienceType", () => {
    expect(normalizeAudienceType("CHAMPIONS")).toBe("SEGMENT_CHAMPIONS");
    expect(normalizeAudienceType("LOYAL")).toBe("SEGMENT_LOYAL");
    expect(normalizeAudienceType("AT_RISK")).toBe("SEGMENT_AT_RISK");
    expect(normalizeAudienceType("DORMANT")).toBe("SEGMENT_DORMANT");
    expect(normalizeAudienceType("NEW")).toBe("SEGMENT_NEW");
    expect(normalizeAudienceType("ALL")).toBe("ALL_CUSTOMERS");
    expect(normalizeAudienceType("CUSTOM_LIST")).toBe("CUSTOM_LIST");
    expect(getRfmSegmentForAudience("SEGMENT_CHAMPIONS")).toBe("CHAMPIONS");
    expect(getRfmSegmentForAudience("ALL_CUSTOMERS")).toBeNull();
  });

  it("excludes opted-out, invalid/leading-zero, and previously undeliverable phones and deduplicates in previewCampaignAudienceCount", async () => {
    selectMock
      .mockImplementationOnce(() => ({
        from: () => ({
          leftJoin: () => ({
            where: async () => [
              { id: "c1", phone: "+91 9840433215", name: "Alice", whatsappConsent: true },
              { id: "c2", phone: "9840433215", name: "Alice Dup", whatsappConsent: true },
              { id: "c3", phone: "9999988888", name: "Opted Out", whatsappConsent: false },
              { id: "c4", phone: "12345", name: "Short Phone", whatsappConsent: true },
              { id: "c5", phone: "0894790568", name: "Leading Zero 9-digit", whatsappConsent: true },
              { id: "c6", phone: "9111122222", name: "Undeliverable", whatsappConsent: true },
              { id: "c7", phone: "9876543210", name: "Bob", whatsappConsent: null },
            ],
          }),
        }),
      }))
      .mockImplementationOnce(() => ({
        from: () => ({
          innerJoin: () => ({
            where: async () => [{ recipientPhone: "919111122222" }],
          }),
        }),
      }));

    const res = await previewCampaignAudienceCount({
      organizationId: "org-1",
      audienceType: "SEGMENT_CHAMPIONS",
    });

    expect(res.success).toBe(true);
    expect(res.count).toBe(2);
  });
});
