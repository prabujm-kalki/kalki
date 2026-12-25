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

import { launchMarketingCampaign } from "@/domains/marketing/campaignService";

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
    expect(result.error).toContain("requires 2 body parameter(s)");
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
    expect(result.error).toContain("does not accept body parameters");
  });
});
