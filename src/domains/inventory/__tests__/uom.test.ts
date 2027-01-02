import { describe, it, expect } from "vitest";
import { convertQuantity, normalizeUnit, resolveGrnStockConversion } from "../uom";

describe("Inventory UoM Conversion", () => {
  it("normalizes common unit aliases", () => {
    expect(normalizeUnit("gms")).toBe("g");
    expect(normalizeUnit("Kilograms")).toBe("kg");
    expect(normalizeUnit("Ltr")).toBe("l");
    expect(normalizeUnit("Pieces")).toBe("pcs");
  });

  it("converts mass units accurately", () => {
    expect(convertQuantity(500, "g", "kg")).toBe(0.5);
    expect(convertQuantity(1.5, "kg", "g")).toBe(1500);
  });

  it("converts volume units accurately", () => {
    expect(convertQuantity(250, "ml", "l")).toBe(0.25);
    expect(convertQuantity(2, "l", "ml")).toBe(2000);
  });

  it("returns quantity unchanged for identical or incompatible units", () => {
    expect(convertQuantity(5, "pcs", "nos")).toBe(5);
    expect(convertQuantity(3, "pcs", "kg")).toBe(3);
  });

  it("converts fixed-pack GRN quantities and unit costs into base units", () => {
    const res = resolveGrnStockConversion({
      receivedOrderQty: 2,
      orderUnitRate: 240,
      baseUnit: "Bottle",
      purchaseUnit: "Crate",
      purchaseUnitConversion: 24,
    });
    expect(res.requiresDualUnit).toBe(true);
    expect(res.orderUnit).toBe("Crate");
    expect(res.stockQty).toBe(48);
    expect(res.stockUnitCost).toBe(10);
  });

  it("uses explicit counted stock quantity for catch-weight items (e.g. Kg -> Piece)", () => {
    const res = resolveGrnStockConversion({
      receivedOrderQty: 2,
      orderUnitRate: 170,
      receivedStockQty: 17,
      baseUnit: "NOS",
      purchaseUnit: "Kg",
      purchaseUnitConversion: 10,
    });
    expect(res.requiresDualUnit).toBe(true);
    expect(res.orderUnit).toBe("Kg");
    expect(res.stockQty).toBe(17);
    expect(res.stockUnitCost).toBe(20);
  });

  it("treats Piece and NOS as equivalent without dual-unit conversion", () => {
    const res = resolveGrnStockConversion({
      receivedOrderQty: 15,
      orderUnitRate: 15,
      baseUnit: "Piece",
      purchaseUnit: "NOS",
    });
    expect(res.requiresDualUnit).toBe(false);
    expect(res.stockQty).toBe(15);
    expect(res.stockUnitCost).toBe(15);
  });
});
