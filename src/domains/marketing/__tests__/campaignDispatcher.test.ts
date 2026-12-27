import { describe, it, expect, vi, beforeEach } from "vitest";

const selectMock = vi.fn();
const executeMock = vi.fn();
const updateMock = vi.fn();

vi.mock("@/db", () => ({
  pool: { connect: vi.fn() },
  db: {
    select: (...args: any[]) => selectMock(...args),
    execute: (...args: any[]) => executeMock(...args),
    update: (...args: any[]) => updateMock(...args),
  },
}));

vi.mock("@/lib/whatsapp", () => ({
  sendWhatsAppTemplate: vi.fn(),
}));

import { processCampaignBatch } from "@/domains/marketing/campaignDispatcher";

describe("processCampaignBatch pacing & cooldown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockCampaignAndOrg(campaignStatus = "RUNNING") {
    let callIdx = 0;
    selectMock.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            callIdx++;
            if (callIdx === 1) {
              return [
                {
                  id: "camp-1",
                  organizationId: "org-1",
                  locationId: null,
                  status: campaignStatus,
                  templateName: "new_year_buffet_video",
                  templateLanguage: "en",
                  templateParams: [],
                  paramMappings: [],
                  headerMediaType: null,
                  headerMediaId: null,
                  headerMediaUrl: null,
                },
              ];
            }
            return [{ whatsappConfig: { campaignPacing: { batchSize: 25, concurrency: 2 } } }];
          },
        }),
      }),
    }));
  }

  it("pauses claiming new rows when rate-limit cooldown rows exist", async () => {
    mockCampaignAndOrg("RUNNING");
    executeMock
      .mockResolvedValueOnce({ rows: [] }) // stale PROCESSING recovery
      .mockResolvedValueOnce({ rows: [{ cnt: 12 }] }) // coolingDownCount > 0
      .mockResolvedValueOnce({ rows: [{ cnt: 50 }] }); // getRemainingCount

    const result = await processCampaignBatch("camp-1");

    expect(result.status).toBe("RUNNING");
    expect(result.cooldownActive).toBe(true);
    expect(result.processed).toBe(0);
    expect(result.remaining).toBe(50);
    expect(executeMock).toHaveBeenCalledTimes(3);
  });

  it("returns immediately when campaign is not RUNNING", async () => {
    mockCampaignAndOrg("PAUSED");

    const result = await processCampaignBatch("camp-1");

    expect(result.status).toBe("PAUSED");
    expect(result.processed).toBe(0);
    expect(executeMock).not.toHaveBeenCalled();
  });
});
