import { describe, it, expect } from "vitest";
import { scorePosMappingCandidate, suggestStockModeForDish } from "../mapping.service";
import { convertQuantity } from "../uom";
import { normalizeDishTitle } from "../ledger-core";
import { computeVarianceReport } from "../variance.service";

describe("Phase 1 Integration: Two-Track TM Bill Dish Mapping & Deduction Math", () => {
  it("correctly classifies Track A / B / C suggestions on real TM Bill dish names", () => {
    // Track C: Charges / Advances / Non-stock
    expect(suggestStockModeForDish("AC Charge", "Food")).toBe("NONE");
    expect(suggestStockModeForDish("Advance", "Bulk Orders")).toBe("NONE");
    expect(suggestStockModeForDish("Auto Rent", "Food")).toBe("NONE");
    expect(suggestStockModeForDish("Packing Charge", "Food")).toBe("NONE");

    // Track B: Direct Resale (1:1)
    expect(suggestStockModeForDish("Goli Soda", "Food")).toBe("DIRECT");
    expect(suggestStockModeForDish("Goli Soda - PetBottle", "Food")).toBe("DIRECT");
    expect(suggestStockModeForDish("Water Bottle", "Desserts")).toBe("DIRECT");
    expect(suggestStockModeForDish("Bisleri Water", "Food")).toBe("DIRECT");
    expect(suggestStockModeForDish("Ice Cream Rs35", "Food")).toBe("DIRECT");
    expect(suggestStockModeForDish("Ice Creams", "Food")).toBe("DIRECT");

    // Track A candidates (require recipe configuration)
    expect(suggestStockModeForDish("Chicken Fried Rice", "Food")).toBe("UNMAPPED");
    expect(suggestStockModeForDish("Boneless Chicken Fried Rice", "Food")).toBe("UNMAPPED");
    expect(suggestStockModeForDish("Egg Fried Rice", "Food")).toBe("UNMAPPED");
  });

  it("matches exact dish names despite TM Bill whitespace/newline anomalies", () => {
    expect(normalizeDishTitle("Kal Dosa \n(Veg Gravy and Non Veg Gravy)")).toBe(
      normalizeDishTitle("kal dosa (veg gravy and non veg gravy)"),
    );
    expect(normalizeDishTitle("Chicken   Fried\tRice")).toBe("chicken fried rice");
  });

  it("simulates Track A (Chicken Fried Rice) + Track B (Goli Soda) + Track C (AC Charge) full bill deduction", () => {
    // 40 plates Chicken Fried Rice: 50g boneless chicken (+5% wastage), 1 egg, 50g basmati rice
    const platesSold = 40;
    const chickenDeductKg = convertQuantity(50 * 1.05 * platesSold, "g", "kg");
    const eggDeductPcs = convertQuantity(1 * platesSold, "pcs", "NOS");
    const riceDeductKg = convertQuantity(50 * platesSold, "g", "kg");

    expect(chickenDeductKg).toBeCloseTo(2.1, 4);
    expect(eggDeductPcs).toBe(40);
    expect(riceDeductKg).toBeCloseTo(2.0, 4);

    // 2 crates Goli Soda received (1 crate = 24 bottles) and 19 bottles sold
    const sodaReceived = convertQuantity(2, "Crate", "Bottle", {
      baseUnit: "Bottle",
      purchaseUnit: "Crate",
      purchaseUnitConversion: 24,
    });
    const sodaOpening = 12;
    const sodaSold = 19;
    const sodaExpected = sodaOpening + sodaReceived - sodaSold;

    expect(sodaReceived).toBe(48);
    expect(sodaExpected).toBe(41);

    // Ledger variance check across both tracks
    const report = computeVarianceReport([
      { vendorItemId: "vi-chk", itemName: "Boneless Chicken", unitOfMeasure: "kg", eventType: "SALE_DEDUCTION", quantityChange: -chickenDeductKg, unitCost: 300 },
      { vendorItemId: "vi-chk", itemName: "Boneless Chicken", unitOfMeasure: "kg", eventType: "CONSUMPTION", quantityChange: -2.2, unitCost: 300 },
      { vendorItemId: "vi-soda", itemName: "Goli Soda", unitOfMeasure: "Bottle", eventType: "RECEIPT", quantityChange: sodaReceived, unitCost: 15 },
      { vendorItemId: "vi-soda", itemName: "Goli Soda", unitOfMeasure: "Bottle", eventType: "SALE_DEDUCTION", quantityChange: -sodaSold, unitCost: 15 },
      { vendorItemId: "vi-soda", itemName: "Goli Soda", unitOfMeasure: "Bottle", eventType: "WASTE", quantityChange: -2, unitCost: 15 },
    ]);

    const chk = report.find((r) => r.vendorItemId === "vi-chk")!;
    expect(chk.theoreticalUsage).toBe(2.1);
    expect(chk.actualUsage).toBe(2.2);
    expect(chk.varianceQty).toBe(0.1);
    expect(chk.varianceCost).toBe(30);

    const soda = report.find((r) => r.vendorItemId === "vi-soda")!;
    expect(soda.theoreticalUsage).toBe(19);
    expect(soda.receiptQty).toBe(48);
    expect(soda.wasteQty).toBe(2);
  });

  it("prioritizes exact normalizedTitle over reused TM Bill item IDs", () => {
    const loc = "loc-avalpoondurai";
    const candidates = [
      { locationId: null, externalItemId: "4377819", normalizedTitle: "parotta (veg gravy)", stockMode: "RECIPE" },
      { locationId: null, externalItemId: "4377819", normalizedTitle: "parotta (non veg gravy)", stockMode: "RECIPE" },
      { locationId: null, externalItemId: "2111010", normalizedTitle: "tandoori 1/2", stockMode: "RECIPE" },
      { locationId: null, externalItemId: "2111010", normalizedTitle: "roti", stockMode: "RECIPE" },
    ];

    const nonVegQuery = { locationId: loc, externalItemId: "4377819", normalizedTitle: "parotta (non veg gravy)" };
    const nonVegWinner = [...candidates].sort(
      (a, b) => scorePosMappingCandidate(b, nonVegQuery) - scorePosMappingCandidate(a, nonVegQuery),
    )[0];
    expect(nonVegWinner.normalizedTitle).toBe("parotta (non veg gravy)");

    const rotiQuery = { locationId: loc, externalItemId: "2111010", normalizedTitle: "roti" };
    const rotiWinner = [...candidates].sort(
      (a, b) => scorePosMappingCandidate(b, rotiQuery) - scorePosMappingCandidate(a, rotiQuery),
    )[0];
    expect(rotiWinner.normalizedTitle).toBe("roti");
  });
});
