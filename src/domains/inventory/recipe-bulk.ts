export type PortionRule = {
  id: string;
  label: string;
  keywords: string[];
  multiplier: number;
};

export const DEFAULT_PORTION_RULES: PortionRule[] = [
  { id: "quarter", label: "Quarter (0.25x)", keywords: ["quarter", "qtr", "1/4"], multiplier: 0.25 },
  { id: "half", label: "Half (0.5x)", keywords: ["half", "1/2", "mini", "small"], multiplier: 0.5 },
  { id: "double", label: "Double (2x)", keywords: ["double", "jumbo", "family", "2x"], multiplier: 2 },
  { id: "full", label: "Full (1x)", keywords: ["full", "regular", "std", "plate", "large"], multiplier: 1 },
];

export type BulkRecipeLineInput = {
  ingredientItemId: string;
  vendorItemId?: string | null;
  quantity: number;
  unit: string;
  wastagePercent: number;
  notes?: string | null;
};

/**
 * Detects a portion multiplier from a dish title using configurable keyword rules.
 * Matches whole words (or exact fraction tokens like 1/2, 1/4) case-insensitively.
 */
export function detectPortionMultiplier(
  dishName: string,
  rules: PortionRule[] = DEFAULT_PORTION_RULES,
): { multiplier: number; matchedLabel: string | null } {
  const normalized = dishName.toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) return { multiplier: 1, matchedLabel: null };

  for (const rule of rules) {
    for (const rawKw of rule.keywords) {
      const kw = rawKw.trim().toLowerCase();
      if (!kw) continue;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
      if (pattern.test(normalized)) {
        return { multiplier: rule.multiplier, matchedLabel: rule.label };
      }
    }
  }
  return { multiplier: 1, matchedLabel: null };
}

/**
 * Scales a base ingredient quantity by a portion multiplier, rounded to 3 decimals.
 */
export function scaleRecipeQuantity(baseQuantity: number, multiplier: number): number {
  const scaled = Math.round(baseQuantity * multiplier * 1000) / 1000;
  return scaled > 0 ? scaled : 0.001;
}

/**
 * Merges incoming recipe lines with existing lines according to the bulk mode.
 * - REPLACE: discards existing lines and uses incomingLines.
 * - APPEND: keeps existing lines and adds/updates incomingLines by ingredientItemId.
 */
export function mergeRecipeLines(
  existingLines: BulkRecipeLineInput[],
  incomingLines: BulkRecipeLineInput[],
  mode: "APPEND" | "REPLACE",
): BulkRecipeLineInput[] {
  if (mode === "REPLACE" || existingLines.length === 0) {
    return incomingLines.map((l) => ({ ...l }));
  }

  const merged = existingLines.map((l) => ({ ...l }));
  const indexByIngredient = new Map(merged.map((l, idx) => [l.ingredientItemId, idx]));

  for (const incoming of incomingLines) {
    const existingIdx = indexByIngredient.get(incoming.ingredientItemId);
    if (existingIdx !== undefined) {
      merged[existingIdx] = {
        ...merged[existingIdx],
        quantity: incoming.quantity,
        unit: incoming.unit,
        wastagePercent: incoming.wastagePercent,
        vendorItemId: incoming.vendorItemId ?? merged[existingIdx].vendorItemId ?? null,
        notes: incoming.notes ?? merged[existingIdx].notes ?? null,
      };
    } else {
      indexByIngredient.set(incoming.ingredientItemId, merged.length);
      merged.push({ ...incoming });
    }
  }

  return merged;
}
