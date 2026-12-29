import { describe, expect, it } from "vitest";
import { encodeCode128 } from "../code128";
import { formatBarcodeCode } from "../../domains/inventory/barcode-reorder.service";

describe("formatBarcodeCode", () => {
  it("formats prefix, separator, and zero-padded serial", () => {
    expect(formatBarcodeCode("ITM", "-", 5, 1)).toBe("ITM-00001");
    expect(formatBarcodeCode("KAL", "", 6, 42)).toBe("KAL000042");
    expect(formatBarcodeCode("", "-", 4, 7)).toBe("0007");
    expect(formatBarcodeCode("ITM", "_", 3, 1234)).toBe("ITM_1234");
  });
});

describe("encodeCode128", () => {
  it("encodes ASCII strings into valid Code-128 bar segments with quiet zones", () => {
    const res = encodeCode128("ITM-00001");
    expect(res.segments.length).toBeGreaterThan(20);
    // 10 quiet-zone modules on each side + (start + 9 chars + checksum) * 11 + stop (13)
    expect(res.totalModules).toBe(10 + 11 * 11 + 13 + 10);
    expect(res.segments.every((s) => s.isBar && s.width >= 1 && s.width <= 4)).toBe(true);
  });

  it("returns empty segments for empty input", () => {
    expect(encodeCode128("")).toEqual({ segments: [], totalModules: 0 });
  });
});
