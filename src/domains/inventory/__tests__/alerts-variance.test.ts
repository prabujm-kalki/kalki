import { describe, it, expect } from "vitest";
import { computeLowStockAlerts } from "../alerts.service";
import { computeVarianceReport } from "../variance.service";

describe("Low-Stock Alerts & Auto-PO Suggestions", () => {
  it("flags OUT_OF_STOCK and LOW_STOCK items and calculates suggested order qty", () => {
    const alerts = computeLowStockAlerts([
      {
        vendorItemId: "vi-1",
        itemName: "Basmati Rice",
        vendorId: "v-1",
        vendorName: "Metro Foods",
        unitOfMeasure: "kg",
        currentBalance: 0,
        minimumStock: 10,
        normalQuantity: 50,
        lastRate: 80,
      },
      {
        vendorItemId: "vi-2",
        itemName: "Cooking Oil",
        vendorId: "v-1",
        vendorName: "Metro Foods",
        unitOfMeasure: "l",
        currentBalance: 5,
        minimumStock: 10,
        normalQuantity: null,
        lastRate: 150,
      },
      {
        vendorItemId: "vi-3",
        itemName: "Salt",
        vendorId: "v-1",
        vendorName: "Metro Foods",
        unitOfMeasure: "kg",
        currentBalance: 25,
        minimumStock: 5,
        normalQuantity: 30,
        lastRate: 20,
      },
    ]);

    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({
      vendorItemId: "vi-1",
      severity: "OUT_OF_STOCK",
      deficit: 10,
      suggestedOrderQty: 50,
      estimatedCost: 4000,
    });
    expect(alerts[1]).toMatchObject({
      vendorItemId: "vi-2",
      severity: "LOW_STOCK",
      deficit: 5,
      suggestedOrderQty: 15, // target = 2 * 10 = 20, 20 - 5 = 15
      estimatedCost: 2250,
    });
  });
});

describe("Theoretical vs Actual Variance Report", () => {
  it("computes theoretical usage, actual usage, and variance", () => {
    const report = computeVarianceReport([
      { vendorItemId: "vi-1", itemName: "Chicken", unitOfMeasure: "kg", eventType: "SALE_DEDUCTION", quantityChange: -4.5 },
      { vendorItemId: "vi-1", itemName: "Chicken", unitOfMeasure: "kg", eventType: "SALE_REVERSAL", quantityChange: 0.5 },
      { vendorItemId: "vi-1", itemName: "Chicken", unitOfMeasure: "kg", eventType: "CONSUMPTION", quantityChange: -4.2 },
      { vendorItemId: "vi-1", itemName: "Chicken", unitOfMeasure: "kg", eventType: "WASTE", quantityChange: -0.3 },
    ]);

    expect(report).toHaveLength(1);
    expect(report[0]).toEqual({
      vendorItemId: "vi-1",
      itemName: "Chicken",
      unitOfMeasure: "kg",
      theoreticalUsage: 4,
      actualUsage: 4.5,
      varianceQty: 0.5,
    });
  });
});
