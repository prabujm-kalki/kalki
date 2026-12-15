import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeSuggestedPoFromClosingStock } from "@/domains/purchasing/eodClosingStockService";

describe("Phase 1: EOD Closing Stock & PO Queue Feed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes suggested PO quantities from closing stock, par level, and open POs", () => {
    const result = computeSuggestedPoFromClosingStock([
      { itemId: "item-1", closingStock: 5, parLevel: 20, openPoQty: 3 },
      { itemId: "item-2", closingStock: 25, parLevel: 20, openPoQty: 0 },
      { itemId: "item-3", closingStock: 0, parLevel: 10, openPoQty: 10 },
    ]);

    expect(result).toEqual([
      { itemId: "item-1", closingStock: 5, suggestedOrderQty: 12 },
      { itemId: "item-2", closingStock: 25, suggestedOrderQty: 0 },
      { itemId: "item-3", closingStock: 0, suggestedOrderQty: 0 },
    ]);
  });
});
