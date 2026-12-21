import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { employees, inventoryLedger, inventoryEventTypes, tmbillConfigs } from "@/db/schema";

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
 * Fetches latest balance for every vendorItemId at a location in ONE query (no N+1).
 */
export async function getLatestBalancesMap(
  organizationId: string,
  locationId: string,
): Promise<Map<string, number>> {
  const res = await db.execute<{ vendorItemId: string; balanceAfter: string }>(sql`
    SELECT DISTINCT ON (vendor_item_id)
      vendor_item_id AS "vendorItemId",
      balance_after AS "balanceAfter"
    FROM inventory_ledger
    WHERE organization_id = ${organizationId}
      AND location_id = ${locationId}
    ORDER BY vendor_item_id, recorded_at DESC, id DESC
  `);

  const rows = Array.isArray((res as any).rows) ? (res as any).rows : (res as any);
  const map = new Map<string, number>();
  for (const r of rows ?? []) {
    map.set(r.vendorItemId, Number(r.balanceAfter) || 0);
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
  const [latest] = await tx
    .select({ balanceAfter: inventoryLedger.balanceAfter })
    .from(inventoryLedger)
    .where(
      and(
        eq(inventoryLedger.organizationId, params.organizationId),
        eq(inventoryLedger.locationId, params.locationId),
        eq(inventoryLedger.vendorItemId, params.vendorItemId),
      ),
    )
    .orderBy(desc(inventoryLedger.recordedAt), desc(inventoryLedger.id))
    .limit(1)
    .for("update");

  const currentBalance = latest ? parseFloat(latest.balanceAfter) : 0;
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
