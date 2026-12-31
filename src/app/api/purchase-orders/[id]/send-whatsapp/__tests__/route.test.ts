import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockSendWhatsAppTemplate = vi.fn();
const mockSendWhatsAppTextMessage = vi.fn();
const mockSendWhatsAppInteractiveButtons = vi.fn();
const mockIsWhatsApp24hWindowOpen = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({ user: { id: "user-1" } })),
    },
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/whatsapp", () => ({
  sendWhatsAppTemplate: (...args: any[]) => mockSendWhatsAppTemplate(...args),
  sendWhatsAppTextMessage: (...args: any[]) => mockSendWhatsAppTextMessage(...args),
  sendWhatsAppInteractiveButtons: (...args: any[]) => mockSendWhatsAppInteractiveButtons(...args),
  isWhatsApp24hWindowOpen: (...args: any[]) => mockIsWhatsApp24hWindowOpen(...args),
}));

let mockSelectQueue: any[] = [];
const mockUpdateWhere = vi.fn(async () => {});

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => {
        const result = mockSelectQueue.shift() ?? [];
        const chain: any = {
          where: () => chain,
          leftJoin: () => chain,
          orderBy: () => chain,
          limit: async () => result,
          then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
        };
        return chain;
      },
    }),
    update: () => ({
      set: () => ({
        where: mockUpdateWhere,
      }),
    }),
  },
}));

import { POST } from "../route";

describe("POST /api/purchase-orders/[id]/send-whatsapp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue = [];
  });

  function setupDefaultDbMocks(options?: {
    templates?: any[];
    whatsappConfig?: Record<string, any> | null;
    preferredLanguage?: string;
    lines?: any[];
  }) {
    mockSelectQueue = [
      // 1. purchaseOrders
      [
        {
          id: "po-1",
          poNumber: "Kalki_Fresh-25_12_2026-01",
          totalAmount: "0",
          status: "draft",
          publicToken: "tok-123",
          organizationId: "org-1",
          locationId: "loc-1",
          vendorId: "vendor-1",
        },
      ],
      // 2. vendors
      [
        {
          name: "Kalki Fresh",
          contactDetails: { phone: "9047354659" },
          poDeliveryMethod: "WHATSAPP",
          poWhatsappPreference: "TEXT_ONLY",
          preferredLanguage: options?.preferredLanguage ?? "en",
        },
      ],
      // 3. organizations
      [
        {
          name: "Kalki Groups",
          whatsappPoTemplate: "Kalki Restaurant Order Details\n{items}",
          whatsappDispatchMode: "API_AUTOMATED",
          whatsappContentFormat: "TEXT_ONLY",
          whatsappConfig: options?.whatsappConfig ?? {},
        },
      ],
      // 4. locations
      [{ name: "Anakalpalayam" }],
      // 5. purchaseOrderLines
      options?.lines ?? [
        {
          nameEn: "Tender Coconut (Elaneer)",
          nameTa: "இளநீர்",
          nameHi: "नारियल पानी",
          orderedQuantity: "100",
          purchaseUnit: "Piece",
          unit: "Piece",
        },
      ],
      // 6. whatsappTemplates
      options?.templates ?? [
        {
          name: "kalki_purchase_order_details",
          language: "en",
          variableCount: 5,
          category: "UTILITY",
        },
      ],
    ];
  }

  it("uses approved Meta PO template when 24h window is closed", async () => {
    setupDefaultDbMocks();
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.tpl.1" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({
        customPhone: "919047354659",
        customMessage: "Kalki Restaurant Order Details\nTender Coconut (Elaneer) - 100 Piece",
        isDefaultMessage: true,
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.dispatchedMode).toBe("template");
    expect(data.templateName).toBe("kalki_purchase_order_details");
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "919047354659",
      "kalki_purchase_order_details",
      [
        "Kalki Fresh",
        "Kalki_Fresh-25_12_2026-01",
        "Kalki Groups - Anakalpalayam",
        "1. Tender Coconut (Elaneer) - 100 Piece",
        expect.stringContaining("/public/po/tok-123"),
      ],
      "org-1",
      "en"
    );
    expect(mockSendWhatsAppTextMessage).not.toHaveBeenCalled();
  });

  it("uses interactive buttons when 24h window is open (preserving multi-line format)", async () => {
    setupDefaultDbMocks();
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(true);
    mockSendWhatsAppInteractiveButtons.mockResolvedValue({ success: true, messageId: "wamid.txt.1" });

    const multiLineMsg =
      "Kalki Restaurant - Anakalpalayam\n25.12.2026 order details:\nSmall Onion - 500 Kg\nBig Onion - 25 Kg";

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({
        customPhone: "919047354659",
        customMessage: multiLineMsg,
        isDefaultMessage: true,
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.dispatchedMode).toBe("interactive");
    expect(mockSendWhatsAppInteractiveButtons).toHaveBeenCalledWith(
      expect.objectContaining({
        mobileNumber: "919047354659",
        bodyText: multiLineMsg,
        organizationId: "org-1",
      })
    );
    expect(mockSendWhatsAppTemplate).not.toHaveBeenCalled();
  });

  it("maps 3-variable order-details template when 24h window is closed", async () => {
    setupDefaultDbMocks({
      whatsappConfig: { poTemplateName: "kalki_order_details", poTemplateLanguage: "en" },
      templates: [
        {
          name: "kalki_order_details",
          language: "en",
          variableCount: 3,
          bodyText: "{{1}}\n{{2}} order details:\n{{3}}",
        },
      ],
    });
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.tpl.3var" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.dispatchedMode).toBe("template");
    expect(data.templateName).toBe("kalki_order_details");
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "919047354659",
      "kalki_order_details",
      [
        "Kalki Groups - Anakalpalayam",
        expect.stringMatching(/^\d{2}\.\d{2}\.\d{4}$/),
        expect.stringMatching(/^1\. Tender Coconut \(Elaneer\) - 100 Piece \| View order details: .*\/public\/po\/tok-123$/),
      ],
      "org-1",
      "en"
    );
  });

  it("summarizes >10 items and sends public link in 5-var kalki_purchase_order_details template when 24h window is closed", async () => {
    const twelveLines = Array.from({ length: 12 }, (_, i) => ({
      nameEn: `Item ${i + 1}`,
      nameTa: `பொருள் ${i + 1}`,
      nameHi: `वस्तु ${i + 1}`,
      orderedQuantity: "5",
      purchaseUnit: "Kg",
      unit: "Kg",
    }));

    setupDefaultDbMocks({ lines: twelveLines });
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.tpl.5var.gt10" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.templateName).toBe("kalki_purchase_order_details");
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "919047354659",
      "kalki_purchase_order_details",
      [
        "Kalki Fresh",
        "Kalki_Fresh-25_12_2026-01",
        "Kalki Groups - Anakalpalayam",
        "Total Items: 12 (Please open the link below to view all items)",
        expect.stringContaining("/public/po/tok-123"),
      ],
      "org-1",
      "en"
    );
  });

  it("returns 400 with actionable error when 24h window is closed and no approved PO template exists", async () => {
    setupDefaultDbMocks({ templates: [] });
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain("24-hour WhatsApp service window is closed");
    expect(mockSendWhatsAppTextMessage).not.toHaveBeenCalled();
  });

  it("uses Tamil item names when vendor preferredLanguage is 'ta' and summarizes >10 items", async () => {
    const twelveLines = Array.from({ length: 12 }, (_, i) => ({
      nameEn: `Item ${i + 1}`,
      nameTa: `பொருள் ${i + 1}`,
      nameHi: `वस्तु ${i + 1}`,
      orderedQuantity: "5",
      purchaseUnit: "Kg",
      unit: "Kg",
    }));

    setupDefaultDbMocks({
      preferredLanguage: "ta",
      lines: twelveLines,
      templates: [
        {
          name: "kalki_po_notification_v2",
          language: "en",
          variableCount: 6,
          category: "UTILITY",
        },
      ],
    });
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.tpl.ta" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.templateName).toBe("kalki_po_notification_v2");
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "919047354659",
      "kalki_po_notification_v2",
      [
        "Kalki Fresh",
        "Kalki_Fresh-25_12_2026-01",
        expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/),
        "Kalki Groups - Anakalpalayam",
        expect.stringContaining("/public/po/tok-123"),
        "Total Items: 12 (Please open the link below to view all items)",
      ],
      "org-1",
      "en"
    );
  });

  it("sends Tamil item names in 6-var template when <=10 items", async () => {
    setupDefaultDbMocks({
      preferredLanguage: "ta",
      templates: [
        {
          name: "kalki_po_notification_v2",
          language: "en",
          variableCount: 6,
          category: "UTILITY",
        },
      ],
    });
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(false);
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.tpl.ta2" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    expect(res.status).toBe(200);
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "919047354659",
      "kalki_po_notification_v2",
      [
        "Kalki Fresh",
        "Kalki_Fresh-25_12_2026-01",
        expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/),
        "Kalki Groups - Anakalpalayam",
        expect.stringContaining("/public/po/tok-123"),
        "1. இளநீர் - 100 Piece",
      ],
      "org-1",
      "en"
    );
  });

  it("sends interactive confirmation buttons when 24h window is open", async () => {
    setupDefaultDbMocks();
    mockIsWhatsApp24hWindowOpen.mockResolvedValue(true);
    mockSendWhatsAppInteractiveButtons.mockResolvedValue({ success: true, messageId: "wamid.interactive.1" });

    const req = new NextRequest("http://localhost:3001/api/purchase-orders/po-1/send-whatsapp", {
      method: "POST",
      body: JSON.stringify({ customPhone: "919047354659", isDefaultMessage: true }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "po-1" }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.dispatchedMode).toBe("interactive");
    expect(json.messageId).toBe("wamid.interactive.1");
    expect(mockSendWhatsAppInteractiveButtons).toHaveBeenCalledWith(
      expect.objectContaining({
        mobileNumber: "919047354659",
        organizationId: "org-1",
        buttons: [
          { id: "po_confirm:po-1", title: "Confirm Order" },
          { id: "po_issue:po-1", title: "Need Changes" },
        ],
      })
    );
  });
});
