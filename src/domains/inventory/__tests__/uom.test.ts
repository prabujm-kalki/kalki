import { describe, it, expect } from "vitest";
import { convertQuantity, normalizeUnit } from "../uom";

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
});
