import { describe, it, expect } from "vitest";
import { computeEodLineMetrics, shouldAutoApproveEodSession } from "../eod-reconciliation.service";
import { convertQuantity } from "../uom";

describe("Inventory Bugfixes: EOD Auto-Post & Cross-Location Recipe Deduction", () => {
  it("auto-approves EOD session when autoPostEodAdjustment is true even with large variance", () => {
    const decision = shouldAutoApproveEodSession({
      sessionType: "EOD",
      autoPostEodAdjustment: true,
      varianceTolerancePct: 2,
      varianceAlertAmount: 500,
      lines: [
        { varianceQty: -3.2, variancePct: -39.02, varianceValue: -960, status: "SHORTAGE" },
      ],
    });
    expect(decision).toEqual({
      autoApprove: true,
      reason: "AUTO_POST_ENABLED",
      exceededLinesCount: 1,
    });
  });

  it("computes EOD difference metrics accurately for close stock vs expected", () => {
    const metrics = computeEodLineMetrics({
      openingQty: 10,
      receiptQty: 0,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 0,
      saleDeductionQty: 1.8,
      physicalRawQty: 5,
      unitCost: 300,
      tolerancePct: 2,
    });
    expect(metrics.expectedQty).toBe(8.2);
    expect(metrics.physicalQty).toBe(5);
    expect(metrics.varianceQty).toBe(-3.2);
    expect(metrics.status).toBe("SHORTAGE");
  });

  it("converts 100g chicken boneless to 0.1 Kg when branch unit is Kg", () => {
    const kg = convertQuantity(100, "g", "Kg");
    expect(kg).toBeCloseTo(0.1, 4);
  });
});
