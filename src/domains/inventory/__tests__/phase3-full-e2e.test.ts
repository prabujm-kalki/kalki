import { describe, it, expect } from "vitest";
import { convertQuantity } from "../uom";
import { computeEodLineMetrics } from "../eod-reconciliation.service";
import { computeLowStockAlerts } from "../alerts.service";
import { computeVarianceReport } from "../variance.service";
import { suggestStockModeForDish } from "../mapping.service";
import { computeSuggestedPoFromClosingStock } from "@/domains/purchasing/eodClosingStockService";
import { evaluatePunchOutGate } from "@/domains/attendance/punchOutGateService";

describe("Overall End-to-End Inventory Integration (Phases 0–3)", () => {
  it("runs complete restaurant day lifecycle: Opening -> GRN -> Transfer -> Batch Prep -> TM Bill Sales -> Wastage -> EOD -> Variance Report -> Next-Day Opening & Auto-PO", () => {
    // 1. Track classification from TM Bill names
    expect(suggestStockModeForDish("Chicken Fried Rice", "Food")).toBe("UNMAPPED");
    expect(suggestStockModeForDish("Goli Soda", "Food")).toBe("DIRECT");
    expect(suggestStockModeForDish("AC Charge", "Food")).toBe("NONE");

    // 2. Day starts with Opening Stock
    const chickenOpeningKg = 5;
    const sodaOpeningBtl = 12;

    // 3. PO GRN receives 10 kg Chicken & 2 Crates (48 bottles) Goli Soda
    const chickenGrnKg = 10;
    const sodaGrnBtl = convertQuantity(2, "Crate", "Bottle", {
      baseUnit: "Bottle",
      purchaseUnit: "Crate",
      purchaseUnitConversion: 24,
    });
    expect(sodaGrnBtl).toBe(48);

    // 4. Inter-branch transfer: sends 2 kg Chicken to Avalpoondurai, receives 6 bottles Goli Soda from Erode
    const chickenTransferOut = 2;
    const sodaTransferIn = 6;

    // 5. Batch Prep: 1 kg raw chicken marinated -> counts as production out inside transferOut/waste bucket
    const chickenPrepOut = 1;

    // 6. TM Bill sells 40 plates Chicken Fried Rice (50g chicken + 5% wastage each = 2.1kg) & 22 bottles Goli Soda
    const chickenSoldKg = convertQuantity(40 * 50 * 1.05, "g", "kg");
    const sodaSoldBtl = 22;

    // 7. Staff logs 0.2 kg chicken wastage & 1 broken soda bottle
    const chickenWaste = 0.2;
    const sodaWaste = 1;

    // 8. EOD Closing Stock entered on mobile (Chicken: 9 kg raw + 2 cups @ 0.2kg = 9.4 kg; Soda: 42 bottles)
    const chickenEod = computeEodLineMetrics({
      openingQty: chickenOpeningKg,
      receiptQty: chickenGrnKg,
      transferInQty: 0,
      transferOutQty: chickenTransferOut,
      wasteQty: chickenWaste + chickenPrepOut,
      saleDeductionQty: chickenSoldKg,
      physicalRawQty: 9.0,
      physicalPrepQty: 2,
      prepUnitConversion: 0.2,
      unitCost: 300,
      tolerancePct: 2,
    });
    // Expected = 5 + 10 - 2 - 1.2 - 2.1 = 9.7 kg; Physical = 9.4 kg => -0.3 kg (-Rs 90)
    expect(chickenEod.expectedQty).toBe(9.7);
    expect(chickenEod.physicalQty).toBe(9.4);
    expect(chickenEod.varianceQty).toBe(-0.3);
    expect(chickenEod.varianceValue).toBe(-90);
    expect(chickenEod.status).toBe("SHORTAGE");

    const sodaEod = computeEodLineMetrics({
      openingQty: sodaOpeningBtl,
      receiptQty: sodaGrnBtl,
      transferInQty: sodaTransferIn,
      transferOutQty: 0,
      wasteQty: sodaWaste,
      saleDeductionQty: sodaSoldBtl,
      physicalRawQty: 42,
      unitCost: 15,
      tolerancePct: 2,
    });
    // Expected = 12 + 48 + 6 - 1 - 22 = 43; Physical = 42 => -1 btl (-Rs 15)
    expect(sodaEod.expectedQty).toBe(43);
    expect(sodaEod.physicalQty).toBe(42);
    expect(sodaEod.varianceQty).toBe(-1);
    expect(sodaEod.varianceValue).toBe(-15);
    expect(sodaEod.status).toBe("SHORTAGE");

    // 9. Variance report reflects theoretical vs actual loss + cost
    const variance = computeVarianceReport([
      { vendorItemId: "vi-chk", itemName: "Chicken", unitOfMeasure: "kg", eventType: "SALE_DEDUCTION", quantityChange: -chickenSoldKg, unitCost: 300 },
      { vendorItemId: "vi-chk", itemName: "Chicken", unitOfMeasure: "kg", eventType: "WASTE", quantityChange: -chickenWaste, unitCost: 300 },
      { vendorItemId: "vi-chk", itemName: "Chicken", unitOfMeasure: "kg", eventType: "ADJUSTMENT", quantityChange: -0.3, unitCost: 300 },
      { vendorItemId: "vi-chk", itemName: "Chicken", unitOfMeasure: "kg", eventType: "CONSUMPTION", quantityChange: -chickenSoldKg, unitCost: 300 },
    ]);
    expect(variance[0].varianceQty).toBe(0.5);
    expect(variance[0].varianceCost).toBe(150);

    // 10. Approved physical closing becomes next-day opening AND triggers low-stock PO & punch-out gate unlock
    const alerts = computeLowStockAlerts([
      {
        vendorItemId: "vi-chk",
        itemName: "Chicken",
        vendorId: "v-1",
        vendorName: "Fresh Poultry",
        unitOfMeasure: "kg",
        currentBalance: chickenEod.physicalQty,
        minimumStock: 10,
        normalQuantity: 25,
        lastRate: 300,
        openPoQty: 5,
        avgDailyUsage: 3.1,
        roundToWhole: true,
      },
    ]);
    expect(alerts[0].suggestedOrderQty).toBe(11); // ceil(25 - 9.4 - 5 = 10.6) => 11
    expect(alerts[0].severity).toBe("LOW_STOCK");

    const poFeed = computeSuggestedPoFromClosingStock([
      { itemId: "chicken", closingStock: chickenEod.physicalQty, parLevel: 25, openPoQty: 5 },
    ]);
    expect(poFeed[0].suggestedOrderQty).toBeCloseTo(10.6, 2);

    const gateAfter = evaluatePunchOutGate([
      {
        id: "eod-task-1",
        status: "completed",
        contextData: { taskType: "eod_closing_stock", title: "EOD Closing Stock", blocksPunchOut: true },
      },
    ]);
    expect(gateAfter.allowed).toBe(true);
  });
});
