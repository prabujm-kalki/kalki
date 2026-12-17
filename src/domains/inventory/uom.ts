/**
 * Unit of Measure (UoM) normalization and conversion helper for Inventory & Recipes.
 */

const UNIT_ALIASES: Record<string, string> = {
  g: "g",
  gm: "g",
  gms: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  kgs: "kg",
  kilogram: "kg",
  kilograms: "kg",
  ml: "ml",
  milliliter: "ml",
  milliliters: "ml",
  l: "l",
  ltr: "l",
  ltrs: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  pc: "pcs",
  pcs: "pcs",
  piece: "pcs",
  pieces: "pcs",
  no: "pcs",
  nos: "pcs",
  unit: "pcs",
  units: "pcs",
  ea: "pcs",
  each: "pcs",
};

// Conversion factors to base unit within each family
const MASS_TO_G: Record<string, number> = {
  g: 1,
  kg: 1000,
};

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  l: 1000,
};

export function normalizeUnit(unit: string): string {
  const cleaned = unit.trim().toLowerCase();
  return UNIT_ALIASES[cleaned] ?? cleaned;
}

/**
 * Converts `quantity` from `fromUnit` to `toUnit`.
 * Returns `quantity` unchanged if units are in the same normalized form or incompatible.
 */
export function convertQuantity(quantity: number, fromUnit: string, toUnit: string): number {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);

  if (from === to) return quantity;

  if (from in MASS_TO_G && to in MASS_TO_G) {
    return (quantity * MASS_TO_G[from]) / MASS_TO_G[to];
  }

  if (from in VOLUME_TO_ML && to in VOLUME_TO_ML) {
    return (quantity * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to];
  }

  // Incompatible or custom units: return as-is
  return quantity;
}
