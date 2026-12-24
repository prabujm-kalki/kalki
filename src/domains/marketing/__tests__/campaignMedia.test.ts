import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            {
              whatsappConfig: {
                phoneNumberId: "1234567890",
                apiToken: "test-token",
              },
            },
          ],
        }),
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoNothing: async () => {},
      }),
    }),
  },
}));

import { sendWhatsAppTemplate } from "@/lib/whatsapp";

describe("sendWhatsAppTemplate with headerMedia", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("includes IMAGE header component with mediaId and body parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.img.1" }] }),
    });
    global.fetch = fetchMock as any;

    const result = await sendWhatsAppTemplate(
      "9842771993",
      "christmas_combo_offer",
      ["Prabhu", "25% OFF"],
      "org-1",
      "en",
      { type: "IMAGE", mediaId: "media_poster_999" }
    );

    expect(result.success).toBe(true);
    expect(result.messageId).toBe("wamid.img.1");

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.to).toBe("919842771993");
    expect(body.template.name).toBe("christmas_combo_offer");
    expect(body.template.components).toEqual([
      {
        type: "header",
        parameters: [{ type: "image", image: { id: "media_poster_999" } }],
      },
      {
        type: "body",
        parameters: [
          { type: "text", text: "Prabhu" },
          { type: "text", text: "25% OFF" },
        ],
      },
    ]);
  });

  it("includes VIDEO header component with link and returns errorCode on rate limit", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      json: async () => ({
        error: { message: "Rate limit hit", code: 130429 },
      }),
    });
    global.fetch = fetchMock as any;

    const result = await sendWhatsAppTemplate(
      "9842771993",
      "christmas_video_promo",
      [],
      "org-1",
      "en",
      { type: "VIDEO", link: "https://cdn.example.com/christmas.mp4" }
    );

    expect(result.success).toBe(false);
    expect(result.status).toBe(429);
    expect(result.errorCode).toBe(130429);

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.template.components).toEqual([
      {
        type: "header",
        parameters: [
          { type: "video", video: { link: "https://cdn.example.com/christmas.mp4" } },
        ],
      },
    ]);
  });
});
