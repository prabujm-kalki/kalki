import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockSelect,
  mockInsert,
  mockUpdate,
  mockDeductInventoryForSaleLines,
} = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDeductInventoryForSaleLines: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
  },
}));

vi.mock("@/domains/inventory/recipe-deduction.service", () => ({
  deductInventoryForSaleLines: mockDeductInventoryForSaleLines,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { convertQuotationToInvoice } from "@/app/sales/quotations/actions";

describe("convertQuotationToInvoice inventory deduction", () => {
  const quotation = {
    id: "quote-1",
    organizationId: "org-1",
    locationId: "loc-1",
    quotationNumber: "QT-2027-0001",
    status: "APPROVED",
    convertedInvoiceId: null,
    validUntil: null,
    customerId: "cust-1",
    customerName: "Acme Corp",
    customerGstin: "29ABCDE1234F1Z5",
    billingAddress: "123 Main St",
    subtotalAmount: "500.00",
    discountAmount: "0.00",
    taxableAmount: "500.00",
    cgstAmount: "25.00",
    sgstAmount: "25.00",
    igstAmount: "0.00",
    roundOffAmount: "0.00",
    grandTotal: "550.00",
  };

  const quotationLines = [
    {
      id: "ql-1",
      quotationId: "quote-1",
      itemId: "item-1",
      itemName: "Filter Coffee Powder",
      hsnCode: "0901",
      uom: "kg",
      quantity: "2.500",
      unitRate: "200.00",
      discountPercent: "0.00",
      discountAmount: "0.00",
      taxableAmount: "500.00",
      gstRate: "10.00",
      cgstAmount: "25.00",
      sgstAmount: "25.00",
      igstAmount: "0.00",
      lineTotal: "550.00",
    },
  ];

  const createdInvoice = {
    id: "inv-1",
    invoiceNumber: "INV-2027-0001",
    invoiceDate: new Date("2027-01-01T00:00:00Z"),
    grandTotal: "550.00",
  };

  beforeEach(() => {
    vi.clearAllMocks();

    // 1. select quotation
    // 2. select quotation lines
    // 3. select last invoice number
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: async () => [quotation],
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: async () => quotationLines,
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [],
            }),
          }),
        }),
      });

    // 1. insert invoice (with .returning())
    // 2. insert invoice lines
    mockInsert
      .mockReturnValueOnce({
        values: () => ({
          returning: async () => [createdInvoice],
        }),
      })
      .mockReturnValueOnce({
        values: async () => undefined,
      });

    // update quotation
    mockUpdate.mockReturnValueOnce({
      set: () => ({
        where: async () => undefined,
      }),
    });
  });

  it("calls deductInventoryForSaleLines with converted invoice and quotation lines", async () => {
    mockDeductInventoryForSaleLines.mockResolvedValueOnce({
      deductedCount: 1,
      skippedDuplicate: false,
      ignoredCount: 0,
      unmappedItems: [],
    });

    const result = await convertQuotationToInvoice("quote-1");

    expect(result.success).toBe(true);
    expect(result.data?.invoiceId).toBe("inv-1");
    expect(result.data?.stockDeduction).toEqual({
      deductedCount: 1,
      skippedDuplicate: false,
      ignoredCount: 0,
      unmappedItems: [],
    });

    expect(mockDeductInventoryForSaleLines).toHaveBeenCalledTimes(1);
    expect(mockDeductInventoryForSaleLines).toHaveBeenCalledWith({
      organizationId: "org-1",
      locationId: "loc-1",
      referenceId: "inv-1",
      saleTimestamp: createdInvoice.invoiceDate,
      sourceType: "KALKI_POS",
      providerName: "KALKI_POS",
      notesPrefix: "Quotation Conversion (QT-2027-0001 -> INV-2027-0001)",
      lines: [
        {
          itemId: "item-1",
          itemName: "Filter Coffee Powder",
          quantity: 2.5,
        },
      ],
    });
  });

  it("still returns success if inventory deduction throws", async () => {
    mockDeductInventoryForSaleLines.mockRejectedValueOnce(new Error("Insufficient stock"));

    const result = await convertQuotationToInvoice("quote-1");

    expect(result.success).toBe(true);
    expect(result.data?.invoiceId).toBe("inv-1");
    expect(result.data?.stockDeduction).toBeNull();
  });
});
