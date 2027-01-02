/**
 * Unit of Measure (UoM) normalization, compatibility, and conversion helpers
 * for Inventory, PO Receiving (GRN), EOD Counts, and Recipes/BOM.
 */

const UNIT_ALIASES: Record<string, string> = {
  // Mass
  mg: "mg",
  g: "g",
  gm: "g",
  gms: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  kgs: "kg",
  kilogram: "kg",
  kilograms: "kg",
  // Volume
  ml: "ml",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  l: "l",
  ltr: "l",
  ltrs: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  tsp: "tsp",
  teaspoon: "tsp",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  // Count / Discrete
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
  dz: "dozen",
  doz: "dozen",
  dozen: "dozen",
  // Containers / Packaging (item-specific conversion required to convert to base mass/vol)
  pkt: "packet",
  pkts: "packet",
  packet: "packet",
  packets: "packet",
  pack: "packet",
  packs: "packet",
  btl: "bottle",
  bottle: "bottle",
  bottles: "bottle",
  can: "can",
  cans: "can",
  box: "box",
  boxes: "box",
  bag: "bag",
  bags: "bag",
  sack: "sack",
  sacks: "sack",
  carton: "carton",
  cartons: "carton",
  crate: "crate",
  crates: "crate",
  tray: "tray",
  trays: "tray",
  tin: "tin",
  tins: "tin",
  jar: "jar",
  jars: "jar",
  tub: "tub",
  tubs: "tub",
  cup: "cup",
  cups: "cup",
  bowl: "bowl",
  bowls: "bowl",
  plate: "plate",
  plates: "plate",
  portion: "portion",
  portions: "portion",
  scoop: "scoop",
  scoops: "scoop",
  bundle: "bundle",
  bundles: "bundle",
};

const MASS_TO_G: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
};

const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  tsp: 5,
  tbsp: 15,
  l: 1000,
};

const COUNT_TO_PCS: Record<string, number> = {
  pcs: 1,
  dozen: 12,
};

export function normalizeUnit(unit: string): string {
  const cleaned = (unit || "").trim().toLowerCase();
  return UNIT_ALIASES[cleaned] ?? cleaned;
}

export function formatUnitLabel(unit: string): string {
  const n = normalizeUnit(unit);
  const labels: Record<string, string> = {
    g: "g",
    kg: "kg",
    mg: "mg",
    ml: "ml",
    l: "L",
    tsp: "tsp",
    tbsp: "tbsp",
    pcs: "pcs",
    dozen: "dozen",
    packet: "Packet",
    bottle: "Bottle",
    can: "Can",
    box: "Box",
    bag: "Bag",
    sack: "Sack",
    carton: "Carton",
    crate: "Crate",
    tray: "Tray",
    tin: "Tin",
    jar: "Jar",
    tub: "Tub",
    cup: "Cup",
    bowl: "Bowl",
    plate: "Plate",
    portion: "Portion",
    scoop: "Scoop",
    bundle: "Bundle",
  };
  return labels[n] ?? unit;
}

export function areUnitsDirectlyConvertible(fromUnit: string, toUnit: string): boolean {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (from === to) return true;
  if (from in MASS_TO_G && to in MASS_TO_G) return true;
  if (from in VOLUME_TO_ML && to in VOLUME_TO_ML) return true;
  if (from in COUNT_TO_PCS && to in COUNT_TO_PCS) return true;
  return false;
}

/**
 * Converts `quantity` from `fromUnit` to `toUnit`.
 * Supports mass (mg/g/kg), volume (ml/tsp/tbsp/l), and count (pcs/dozen).
 * Optionally applies item-level conversions (purchaseUnit/prepUnit -> baseUnit).
 */
export function convertQuantity(
  quantity: number,
  fromUnit: string,
  toUnit: string,
  itemConversion?: {
    baseUnit?: string | null;
    purchaseUnit?: string | null;
    purchaseUnitConversion?: number | string | null;
    prepUnit?: string | null;
    prepUnitConversion?: number | string | null;
  },
): number {
  const qty = Number(quantity) || 0;
  if (qty === 0) return 0;

  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);

  if (from === to) return qty;

  if (from in MASS_TO_G && to in MASS_TO_G) {
    return (qty * MASS_TO_G[from]) / MASS_TO_G[to];
  }

  if (from in VOLUME_TO_ML && to in VOLUME_TO_ML) {
    return (qty * VOLUME_TO_ML[from]) / VOLUME_TO_ML[to];
  }

  if (from in COUNT_TO_PCS && to in COUNT_TO_PCS) {
    return (qty * COUNT_TO_PCS[from]) / COUNT_TO_PCS[to];
  }

  if (itemConversion?.baseUnit) {
    const base = normalizeUnit(itemConversion.baseUnit);
    const pUnit = itemConversion.purchaseUnit ? normalizeUnit(itemConversion.purchaseUnit) : null;
    const pConv = Number(itemConversion.purchaseUnitConversion ?? 0);
    const prepUnit = itemConversion.prepUnit ? normalizeUnit(itemConversion.prepUnit) : null;
    const prepConv = Number(itemConversion.prepUnitConversion ?? 0);

    // Purchase -> Base (then Base -> target)
    if (pUnit && pConv > 0 && from === pUnit) {
      return convertQuantity(qty * pConv, base, to);
    }
    // Prep -> Base (then Base -> target)
    if (prepUnit && prepConv > 0 && from === prepUnit) {
      return convertQuantity(qty * prepConv, base, to);
    }
    // Base -> Purchase
    if (pUnit && pConv > 0 && to === pUnit && areUnitsDirectlyConvertible(from, base)) {
      return convertQuantity(qty, from, base) / pConv;
    }
    // Base -> Prep
    if (prepUnit && prepConv > 0 && to === prepUnit && areUnitsDirectlyConvertible(from, base)) {
      return convertQuantity(qty, from, base) / prepConv;
    }
  }

  return qty;
}

/**
 * Returns compatible unit choices for recipe lines based on an ingredient's storing unit
 * and optional prep/purchase units.
 */
export function getCompatibleUnits(item: {
  unit: string;
  prepUnit?: string | null;
  purchaseUnit?: string | null;
}): string[] {
  const base = normalizeUnit(item.unit);
  const byNorm = new Map<string, string>();
  const addUnit = (raw: string | null | undefined, preferCanonical = false) => {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) return;
    const norm = normalizeUnit(trimmed);
    if (!byNorm.has(norm)) {
      byNorm.set(norm, preferCanonical ? norm : trimmed);
    }
  };

  if (base in MASS_TO_G) {
    addUnit("kg", true);
    addUnit("g", true);
  } else if (base in VOLUME_TO_ML) {
    addUnit("ml", true);
    addUnit("l", true);
    addUnit("tbsp", true);
    addUnit("tsp", true);
  } else if (base in COUNT_TO_PCS) {
    addUnit("pcs", true);
    addUnit("dozen", true);
  } else {
    addUnit(item.unit);
  }

  addUnit(item.prepUnit);
  addUnit(item.purchaseUnit);

  return Array.from(byNorm.values());
}

/**
 * Matches a recipe line's unit against compatible options by normalized alias
 * so mixed-case/alias values (e.g. "Kg" vs "kg") don't produce duplicate <option>s.
 */
export function resolveCompatibleUnit(
  units: string[],
  currentUnit: string,
): { value: string; isExtra: boolean } {
  const norm = normalizeUnit(currentUnit);
  const match = units.find((u) => normalizeUnit(u) === norm);
  if (match) {
    return { value: match, isExtra: false };
  }
  return { value: currentUnit, isExtra: Boolean(currentUnit?.trim()) };
}

export const STANDARD_UNITS = [
  "kg",
  "g",
  "l",
  "ml",
  "pcs",
  "dozen",
  "Packet",
  "Bottle",
  "Can",
  "Box",
  "Carton",
  "Crate",
  "Bag",
  "Sack",
  "Tray",
  "Cup",
  "Bowl",
  "Portion",
  "Plate",
  "Tub",
  "Tin",
  "Jar",
  "Bundle",
] as const;

/**
 * Computes unit cost per base unit from vendor item / master item rate,
 * accounting for purchaseUnitConversion (e.g. Rs 2400 per Bag of 50 kg => Rs 48/kg).
 */
export function computeBaseUnitCost(params: {
  lastRate?: number | string | null;
  currentPrice?: number | string | null;
  purchaseUnit?: string | null;
  purchaseUnitConversion?: number | string | null;
  rateAppliesToPurchaseUnit?: boolean;
}): number {
  const lastRate = Number(params.lastRate ?? 0);
  const currentPrice = Number(params.currentPrice ?? 0);
  const baseRate = lastRate > 0 ? lastRate : currentPrice;
  if (baseRate <= 0) return 0;

  const pConv = Number(params.purchaseUnitConversion ?? 0);
  if (params.rateAppliesToPurchaseUnit && pConv > 0) {
    return Number((baseRate / pConv).toFixed(4));
  }
  return Number(baseRate.toFixed(4));
}

/**
 * Resolves the inventory stock quantity (in `baseUnit`) and per-base-unit cost
 * when receiving a PO line ordered in `purchaseUnit` (or `baseUnit`).
 * Supports explicit `receivedStockQuantity` overrides for catch-weight / variable-yield
 * items (e.g. ordered 2 Kg, counted 17 Pieces).
 */
export function resolveGrnStockConversion(params: {
  receivedOrderQty: number;
  orderUnitRate: number;
  receivedStockQty?: number | string | null;
  baseUnit: string;
  purchaseUnit?: string | null;
  purchaseUnitConversion?: number | string | null;
}): {
  orderUnit: string;
  baseUnit: string;
  requiresDualUnit: boolean;
  stockQty: number;
  stockUnitCost: number;
} {
  const orderQty = Number(params.receivedOrderQty) || 0;
  const orderRate = Number(params.orderUnitRate) || 0;
  const baseUnit = (params.baseUnit || "").trim() || "pcs";
  const orderUnit = (params.purchaseUnit || "").trim() || baseUnit;
  const requiresDualUnit = normalizeUnit(orderUnit) !== normalizeUnit(baseUnit);

  let stockQty = 0;
  if (orderQty > 0) {
    const explicitStock =
      params.receivedStockQty !== undefined &&
      params.receivedStockQty !== null &&
      String(params.receivedStockQty).trim() !== ""
        ? Number(params.receivedStockQty)
        : NaN;

    if (Number.isFinite(explicitStock) && explicitStock > 0) {
      stockQty = Number(explicitStock.toFixed(4));
    } else if (requiresDualUnit) {
      stockQty = Number(
        convertQuantity(orderQty, orderUnit, baseUnit, {
          baseUnit,
          purchaseUnit: params.purchaseUnit,
          purchaseUnitConversion: params.purchaseUnitConversion,
        }).toFixed(4),
      );
    } else {
      stockQty = Number(orderQty.toFixed(4));
    }
  }

  const stockUnitCost =
    stockQty > 0 && orderRate > 0
      ? Number(((orderQty * orderRate) / stockQty).toFixed(4))
      : orderRate > 0
        ? Number(orderRate.toFixed(4))
        : 0;

  return {
    orderUnit,
    baseUnit,
    requiresDualUnit,
    stockQty,
    stockUnitCost,
  };
}
