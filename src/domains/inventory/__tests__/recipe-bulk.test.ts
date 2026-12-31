import { describe, it, expect } from "vitest";
import {
  detectPortionMultiplier,
  mergeRecipeLines,
  scaleRecipeQuantity,
  type BulkRecipeLineInput,
} from "../recipe-bulk";

describe("Bulk Recipe Helpers", () => {
  it("detects half, quarter, full, and double portions from dish titles", () => {
    expect(detectPortionMultiplier("Tandoori Chicken Half").multiplier).toBe(0.5);
    expect(detectPortionMultiplier("Tandoori Chicken (1/2)").multiplier).toBe(0.5);
    expect(detectPortionMultiplier("Chicken Tikka Qtr").multiplier).toBe(0.25);
    expect(detectPortionMultiplier("Tandoori Chicken Full").multiplier).toBe(1);
    expect(detectPortionMultiplier("Tandoori Platter Family").multiplier).toBe(2);
    expect(detectPortionMultiplier("Chicken 65 Boneless").multiplier).toBe(1);
  });

  it("does not false-match substrings inside unrelated words", () => {
    expect(detectPortionMultiplier("Carrot Halwa").multiplier).toBe(1);
  });

  it("scales recipe quantities cleanly to 3 decimals", () => {
    expect(scaleRecipeQuantity(250, 0.5)).toBe(125);
    expect(scaleRecipeQuantity(333, 0.25)).toBe(83.25);
    expect(scaleRecipeQuantity(100, 1.5)).toBe(150);
  });

  it("merges lines in APPEND mode without dropping existing ingredients", () => {
    const existing: BulkRecipeLineInput[] = [
      { ingredientItemId: "oil", quantity: 20, unit: "ml", wastagePercent: 0 },
      { ingredientItemId: "chicken", quantity: 100, unit: "g", wastagePercent: 0 },
    ];
    const incoming: BulkRecipeLineInput[] = [
      { ingredientItemId: "chicken", quantity: 250, unit: "g", wastagePercent: 5 },
      { ingredientItemId: "masala", quantity: 15, unit: "g", wastagePercent: 0 },
    ];

    const merged = mergeRecipeLines(existing, incoming, "APPEND");
    expect(merged).toHaveLength(3);
    expect(merged.find((l) => l.ingredientItemId === "oil")?.quantity).toBe(20);
    expect(merged.find((l) => l.ingredientItemId === "chicken")?.quantity).toBe(250);
    expect(merged.find((l) => l.ingredientItemId === "chicken")?.wastagePercent).toBe(5);
    expect(merged.find((l) => l.ingredientItemId === "masala")?.quantity).toBe(15);
  });

  it("replaces all lines in REPLACE mode", () => {
    const existing: BulkRecipeLineInput[] = [
      { ingredientItemId: "oil", quantity: 20, unit: "ml", wastagePercent: 0 },
    ];
    const incoming: BulkRecipeLineInput[] = [
      { ingredientItemId: "chicken", quantity: 250, unit: "g", wastagePercent: 0 },
    ];

    const replaced = mergeRecipeLines(existing, incoming, "REPLACE");
    expect(replaced).toHaveLength(1);
    expect(replaced[0].ingredientItemId).toBe("chicken");
  });
});
