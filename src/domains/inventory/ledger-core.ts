import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { employees, inventoryLedger, inventoryEventTypes, tmbillConfigs, vendorItems } from "@/db/schema";

export type InventoryEventType = (typeof inventoryEventTypes)[number];

export const uuidSchema = z.string().uuid();

export function isValidUuid(value: string | null | undefined): value is string {
  return Boolean(value && uuidSchema.safeParse(value).success);
}

/**
 * Normalizes a dish title for safe exact matching across whitespace, casing, and embedded newlines
 * (e.g. "Kal Dosa \n(Veg Gravy)" -> "kal dosa (veg gravy)").
 */
export function normalizeDishTitle(title: string | null | undefined): string {
  return (title ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const DEFAULT_STRIPPED_ACCOMPANIMENTS = new Set([
  "veg gravy",
  "non veg gravy",
  "non-veg gravy",
  "sambar",
]);

/**
 * Strips trailing parenthetical accompaniment-only modifiers (such as
 * `(Veg Gravy)`, `(Non Veg Gravy)`, `(Sambar)`, or combinations joined by `,` / `and` / `&`)
 * from a POS dish title, while preserving portion/variant modifiers like `(Half)`, `(Full)`,
 * `(2 Piece)`, `(6 Pcs)`, `(Boneless)`.
 */
export function stripPosAccompanimentModifiers(
  title: string | null | undefined,
  accompaniments: ReadonlySet<string> = DEFAULT_STRIPPED_ACCOMPANIMENTS,
): string {
  const collapsed = (title ?? "").replace(/\s+/g, " ").trim();
  if (!collapsed) return "";

  const match = collapsed.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!match) return collapsed;

  const base = match[1].trim();
  const inner = match[2].trim();
  if (!base || !inner) return collapsed;

  const tokens = inner
    .split(/\s*(?:,|\band\b|&)\s*/i)
    .map((t) => t.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length > 0 && tokens.every((t) => accompaniments.has(t))) {
    return stripPosAccompanimentModifiers(base, accompaniments);
  }

  return collapsed;
}

/**
 * Normalizes a dish title after stripping accompaniment-only modifiers
 * (e.g. "Bun Parotta \n (Non Veg Gravy and Veg Gravy)" -> "bun parotta").
 */
export function normalizeBaseDishTitle(title: string | null | undefined): string {
  return normalizeDishTitle(stripPosAccompanimentModifiers(title));
}

/**
 * Simple Dice-coefficient similarity (0..1) for intelligent fuzzy matching of TM Bill dish names.
 */
export function computeTitleSimilarity(a: string, b: string): number {
  const s1 = normalizeDishTitle(a);
  const s2 = normalizeDishTitle(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return s1 === s2 ? 1 : 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const cnt = bigrams.get(bg) ?? 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      matches++;
    }
  }

  return (2 * matches) / (s1.length - 1 + (s2.length - 1));
}

/**
 * Computes restaurant business date (YYYY-MM-DD in IST) respecting a start cutoff (e.g. "06:00").
 */
export function computeBusinessDate(timestamp: Date = new Date(), businessDayStartTime = "06:00"): string {
  const [hStr, mStr] = (businessDayStartTime || "06:00").split(":");
  const startMinutes = (parseInt(hStr || "6", 10) || 6) * 60 + (parseInt(mStr || "0", 10) || 0);

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(timestamp);

  const y = Number(parts.find((p) => p.type === "year")?.value ?? timestamp.getUTCFullYear());
  const mo = Number(parts.find((p) => p.type === "month")?.value ?? timestamp.getUTCMonth() + 1);
  const d = Number(parts.find((p) => p.type === "day")?.value ?? timestamp.getUTCDate());
  const hh = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const mm = Number(parts.find((p) => p.type === "minute")?.value ?? 0);

  const currentMinutes = hh * 60 + mm;
  const utcDate = new Date(Date.UTC(y, mo - 1, d));
  if (currentMinutes < startMinutes) {
    utcDate.setUTCDate(utcDate.getUTCDate() - 1);
  }
  return utcDate.toISOString().slice(0, 10);
}

/**
 * Returns the configured business day start time for a location (defaults to "06:00").
 */
export async function getLocationBusinessDayStartTime(
  organizationId: string,
  locationId: string | null,
): Promise<string> {
  try {
    if (locationId) {
      const [locCfg] = await db
        .select({ start: tmbillConfigs.businessDayStartTime })
        .from(tmbillConfigs)
        .where(
          and(
            eq(tmbillConfigs.organizationId, organizationId),
            eq(tmbillConfigs.locationId, locationId),
          ),
        )
        .limit(1);
      if (locCfg?.start) return locCfg.start;
    }
    const [orgCfg] = await db
      .select({ start: tmbillConfigs.businessDayStartTime })
      .from(tmbillConfigs)
      .where(eq(tmbillConfigs.organizationId, organizationId))
      .limit(1);
    return orgCfg?.start || "06:00";
  } catch {
    return "06:00";
  }
}

/**
 * Resolves a valid employeeId for attributing inventory_ledger entries.
 * Checks explicit employeeId -> userId at location -> any active employee at location -> any employee in org.
 */
export async function resolveEmployeeIdForLocation(params: {
  organizationId: string;
  locationId: string;
  userId?: string | null;
  preferredEmployeeId?: string | null;
}): Promise<string | null> {
  const { organizationId, locationId, userId, preferredEmployeeId } = params;
  if (preferredEmployeeId && isValidUuid(preferredEmployeeId)) return preferredEmployeeId;

  if (userId) {
    const [byUser] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.organizationId, organizationId), eq(employees.userId, userId)))
      .limit(1);
    if (byUser) return byUser.id;
  }

  const [byLoc] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.organizationId, organizationId), eq(employees.locationId, locationId)))
    .limit(1);
  if (byLoc) return byLoc.id;

  const [byOrg] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(eq(employees.organizationId, organizationId))
    .limit(1);
  return byOrg?.id ?? null;
}

/**
 * Resolves all vendorItemIds at a location that map to the same canonical itemId
 * so incoming/outgoing movements across multiple vendors share one stock balance.
 */
export async function resolveSiblingVendorItemIds(
  dbOrTx: any,
  organizationId: string,
  locationId: string,
  vendorItemId: string,
): Promise<{ itemId: string | null; vendorItemIds: string[] }> {
  const [vi] = await dbOrTx
    .select({ itemId: vendorItems.itemId })
    .from(vendorItems)
    .where(eq(vendorItems.id, vendorItemId))
    .limit(1);

  const itemId = vi?.itemId ?? null;
  if (!itemId) {
    return { itemId: null, vendorItemIds: [vendorItemId] };
  }

  const siblings = await dbOrTx
    .select({ id: vendorItems.id })
    .from(vendorItems)
    .where(
      and(
        eq(vendorItems.organizationId, organizationId),
        eq(vendorItems.locationId, locationId),
        eq(vendorItems.itemId, itemId),
      ),
    );

  const ids = siblings.map((s: { id: string }) => s.id);
  if (!ids.includes(vendorItemId)) ids.push(vendorItemId);
  return { itemId, vendorItemIds: ids };
}

/**
 * Fetches the latest unified stock balance for a vendorItemId (shared across all
 * vendor_items pointing to the same itemId at that location).
 */
export async function getLatestBalanceForVendorItem(
  dbOrTx: any,
  organizationId: string,
  locationId: string,
  vendorItemId: string,
  forUpdate = false,
): Promise<number> {
  const { vendorItemIds } = await resolveSiblingVendorItemIds(
    dbOrTx,
    organizationId,
    locationId,
    vendorItemId,
  );

  const baseQuery = dbOrTx
    .select({ balanceAfter: inventoryLedger.balanceAfter })
    .from(inventoryLedger)
    .where(
      and(
        eq(inventoryLedger.organizationId, organizationId),
        eq(inventoryLedger.locationId, locationId),
        inArray(inventoryLedger.vendorItemId, vendorItemIds),
      ),
    )
    .orderBy(desc(inventoryLedger.recordedAt), desc(inventoryLedger.id))
    .limit(1);

  const [latest] = forUpdate ? await baseQuery.for("update") : await baseQuery;
  return latest ? parseFloat(latest.balanceAfter) : 0;
}

/**
 * Fetches latest balance keyed by canonical item key (itemId when linked, else vendorItemId).
 */
export async function getLatestItemBalancesMap(
  organizationId: string,
  locationId: string,
): Promise<Map<string, number>> {
  const res = await db.execute<{ itemKey: string; balanceAfter: string }>(sql`
    SELECT DISTINCT ON (COALESCE(vi.item_id, il.vendor_item_id))
      COALESCE(vi.item_id, il.vendor_item_id) AS "itemKey",
      il.balance_after AS "balanceAfter"
    FROM inventory_ledger il
    LEFT JOIN vendor_items vi ON vi.id = il.vendor_item_id
    WHERE il.organization_id = ${organizationId}
      AND il.location_id = ${locationId}
    ORDER BY COALESCE(vi.item_id, il.vendor_item_id), il.recorded_at DESC, il.id DESC
  `);

  const rows = Array.isArray((res as any).rows) ? (res as any).rows : (res as any);
  const map = new Map<string, number>();
  for (const r of rows ?? []) {
    map.set(r.itemKey, Number(r.balanceAfter) || 0);
  }
  return map;
}

/**
 * Fetches latest balance for every vendorItemId at a location in ONE query (no N+1),
 * unified per canonical itemId so multi-vendor items share one stock balance.
 */
export async function getLatestBalancesMap(
  organizationId: string,
  locationId: string,
): Promise<Map<string, number>> {
  const [itemBalances, viRows] = await Promise.all([
    getLatestItemBalancesMap(organizationId, locationId),
    db
      .select({ id: vendorItems.id, itemId: vendorItems.itemId })
      .from(vendorItems)
      .where(
        and(
          eq(vendorItems.organizationId, organizationId),
          eq(vendorItems.locationId, locationId),
        ),
      ),
  ]);

  const map = new Map<string, number>();
  for (const vi of viRows) {
    const key = vi.itemId ?? vi.id;
    map.set(vi.id, itemBalances.get(key) ?? 0);
  }
  return map;
}

/**
 * Appends a single row to inventory_ledger safely inside a transaction,
 * locking the latest balance row with FOR UPDATE to eliminate race conditions.
 */
export async function appendLedgerEntry(
  tx: any,
  params: {
    organizationId: string;
    locationId: string;
    vendorItemId: string;
    eventType: InventoryEventType;
    quantityChange: number;
    recordedByEmployeeId: string;
    referenceId?: string | null;
    notes?: string | null;
    businessDate?: string | null;
    unitCost?: number | null;
    sourceType?: string | null;
    reasonCode?: string | null;
    allowNegativeStock?: boolean;
  },
) {
  const currentBalance = await getLatestBalanceForVendorItem(
    tx,
    params.organizationId,
    params.locationId,
    params.vendorItemId,
    true,
  );
  const newBalance = Number((currentBalance + params.quantityChange).toFixed(4));

  if (params.allowNegativeStock === false && newBalance < 0) {
    throw new Error(
      `Insufficient stock: current balance is ${currentBalance}, attempted change is ${params.quantityChange}.`,
    );
  }

  const businessDate = params.businessDate || computeBusinessDate(new Date());

  const [entry] = await tx
    .insert(inventoryLedger)
    .values({
      organizationId: params.organizationId,
      locationId: params.locationId,
      vendorItemId: params.vendorItemId,
      eventType: params.eventType,
      quantityChange: params.quantityChange.toFixed(4),
      balanceAfter: newBalance.toFixed(4),
      businessDate,
      unitCost: params.unitCost !== undefined && params.unitCost !== null ? Number(params.unitCost).toFixed(4) : null,
      sourceType: params.sourceType ?? null,
      reasonCode: params.reasonCode ?? null,
      referenceId: params.referenceId ?? null,
      notes: params.notes ?? null,
      recordedBy: params.recordedByEmployeeId,
    })
    .returning();

  return entry;
}
