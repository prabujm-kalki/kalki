import { describe, it, expect } from "vitest";
import { computeEodLineMetrics, shouldAutoApproveEodSession } from "../eod-reconciliation.service";
import { computeSuggestedPoFromClosingStock } from "@/domains/purchasing/eodClosingStockService";
import { evaluatePunchOutGate } from "@/domains/attendance/punchOutGateService";

describe("Phase 2 Integration: EOD Reconciliation -> Variance Report -> PO Queue -> Punch-Out Gate", () => {
  it("calculates shortage, surplus, and matched items accurately with prep units and tolerance", () => {
    // Boneless Chicken: Open 5 + Receipt 10 - TransferOut 0 - Waste 0.2 - Sales 6.3 = Expected 8.5 kg
    // Physical: 7.5 raw kg + 3 cups (0.2 kg/cup) = 8.1 kg -> Shortage -0.4 kg = -Rs 120
    const chicken = computeEodLineMetrics({
      openingQty: 5,
      receiptQty: 10,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 0.2,
      saleDeductionQty: 6.3,
      physicalRawQty: 7.5,
      physicalPrepQty: 3,
      prepUnitConversion: 0.2,
      unitCost: 300,
      tolerancePct: 2,
    });
    expect(chicken.expectedQty).toBe(8.5);
    expect(chicken.physicalQty).toBe(8.1);
    expect(chicken.varianceQty).toBe(-0.4);
    expect(chicken.varianceValue).toBe(-120);
    expect(chicken.status).toBe("SHORTAGE");

    // Goli Soda: Open 12 + Receipt 48 - Sales 19 = Expected 41; Physical 39 -> Shortage -2 btl (-Rs 30)
    const soda = computeEodLineMetrics({
      openingQty: 12,
      receiptQty: 48,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 0,
      saleDeductionQty: 19,
      physicalRawQty: 39,
      unitCost: 15,
      tolerancePct: 2,
    });
    expect(soda.expectedQty).toBe(41);
    expect(soda.varianceQty).toBe(-2);
    expect(soda.varianceValue).toBe(-30);
    expect(soda.status).toBe("SHORTAGE");

    // Basmati Rice: Open 25 - Sales 7.5 = Expected 17.5; Physical 17.65 -> +0.15 / 25 = 0.6% (within 2% tolerance => MATCHED!)
    const riceMatch = computeEodLineMetrics({
      openingQty: 25,
      receiptQty: 0,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 0,
      saleDeductionQty: 7.5,
      physicalRawQty: 17.65,
      unitCost: 90,
      tolerancePct: 2,
    });
    expect(riceMatch.expectedQty).toBe(17.5);
    expect(riceMatch.status).toBe("MATCHED");

    // Egg: Open 90 + Receipt 60 - Waste 2 - Sales 85 = Expected 63; Physical 68 -> Surplus +5 pcs (+Rs 30)
    const eggSurplus = computeEodLineMetrics({
      openingQty: 90,
      receiptQty: 60,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 2,
      saleDeductionQty: 85,
      physicalRawQty: 68,
      unitCost: 6,
      tolerancePct: 2,
    });
    expect(eggSurplus.expectedQty).toBe(63);
    expect(eggSurplus.varianceQty).toBe(5);
    expect(eggSurplus.varianceValue).toBe(30);
    expect(eggSurplus.status).toBe("SURPLUS");
  });

  it("integrates EOD physical count into PO suggestions and punch-out gate unlocking", () => {
    const blocked = evaluatePunchOutGate([
      {
        id: "t-eod-1",
        status: "pending",
        contextData: { taskType: "eod_closing_stock", title: "EOD Closing Stock", blocksPunchOut: true },
      },
    ]);
    expect(blocked.allowed).toBe(false);

    const eodResult = computeEodLineMetrics({
      openingQty: 20,
      receiptQty: 0,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 1,
      saleDeductionQty: 11,
      physicalRawQty: 7,
      unitCost: 15,
      tolerancePct: 2,
    });
    expect(eodResult.expectedQty).toBe(8);
    expect(eodResult.varianceQty).toBe(-1);

    // Physical closing 7 feeds PO Queue with par=40 and openPo=12 => suggested=21
    const po = computeSuggestedPoFromClosingStock([
      { itemId: "goli-soda", closingStock: eodResult.physicalQty, parLevel: 40, openPoQty: 12 },
    ]);
    expect(po[0].suggestedOrderQty).toBe(21);

    const unblocked = evaluatePunchOutGate([
      {
        id: "t-eod-1",
        status: "completed",
        contextData: { taskType: "eod_closing_stock", title: "EOD Closing Stock", blocksPunchOut: true },
      },
    ]);
    expect(unblocked.allowed).toBe(true);
  });

  it("applies prior same-day adjustmentQty without double-counting on recount", () => {
    // Expected before prior adjustment: 10 - 3 = 7. Prior EOD adjustment posted: -1 => current expected = 6.
    // New physical count = 6 => variance = 0 (MATCHED).
    const recount = computeEodLineMetrics({
      openingQty: 10,
      receiptQty: 0,
      transferInQty: 0,
      transferOutQty: 0,
      wasteQty: 0,
      saleDeductionQty: 3,
      adjustmentQty: -1,
      physicalRawQty: 6,
      unitCost: 100,
      tolerancePct: 2,
    });
    expect(recount.expectedQty).toBe(6);
    expect(recount.varianceQty).toBe(0);
    expect(recount.status).toBe("MATCHED");
  });

  it("auto-approves within tolerance and flags huge variances for supervisor review", () => {
    const withinTol = shouldAutoApproveEodSession({
      sessionType: "EOD",
      autoPostEodAdjustment: false,
      varianceTolerancePct: 2,
      varianceAlertAmount: 500,
      lines: [
        { varianceQty: -0.1, variancePct: -1.5, varianceValue: -30, status: "MATCHED" },
        { varianceQty: 0, variancePct: 0, varianceValue: 0, status: "MATCHED" },
      ],
    });
    expect(withinTol).toEqual({
      autoApprove: true,
      reason: "WITHIN_TOLERANCE",
      exceededLinesCount: 0,
    });

    const hugePctVariance = shouldAutoApproveEodSession({
      sessionType: "EOD",
      autoPostEodAdjustment: false,
      varianceTolerancePct: 2,
      varianceAlertAmount: 500,
      lines: [
        { varianceQty: -5, variancePct: -25, varianceValue: -200, status: "SHORTAGE" },
      ],
    });
    expect(hugePctVariance).toEqual({
      autoApprove: false,
      reason: "REQUIRES_SUPERVISOR_REVIEW",
      exceededLinesCount: 1,
    });

    const hugeAmountVariance = shouldAutoApproveEodSession({
      sessionType: "EOD",
      autoPostEodAdjustment: false,
      varianceTolerancePct: 2,
      varianceAlertAmount: 500,
      lines: [
        { varianceQty: -1, variancePct: -1, varianceValue: -800, status: "MATCHED" },
      ],
    });
    expect(hugeAmountVariance).toEqual({
      autoApprove: false,
      reason: "REQUIRES_SUPERVISOR_REVIEW",
      exceededLinesCount: 1,
    });

    const forceAutoPost = shouldAutoApproveEodSession({
      sessionType: "EOD",
      autoPostEodAdjustment: true,
      varianceTolerancePct: 2,
      varianceAlertAmount: 500,
      lines: [
        { varianceQty: -5, variancePct: -25, varianceValue: -2000, status: "SHORTAGE" },
      ],
    });
    expect(forceAutoPost).toEqual({
      autoApprove: true,
      reason: "AUTO_POST_ENABLED",
      exceededLinesCount: 1,
    });
  });
});
