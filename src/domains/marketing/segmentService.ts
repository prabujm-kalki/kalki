import { db } from "@/db";
import { crmCustomerProfiles, customers, marketingSegments } from "@/db/schema";
import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import {
  normalizeSegmentRules,
  type MarketingSegmentDTO,
  type MarketingSegmentRules,
} from "./segmentTypes";

let ensureTablePromise: Promise<void> | null = null;

async function ensureMarketingSegmentsTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = db
      .execute(sql`
        CREATE TABLE IF NOT EXISTS marketing_segments (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
          location_id uuid REFERENCES locations(id) ON DELETE SET NULL,
          name varchar(120) NOT NULL,
          description text,
          rules jsonb NOT NULL DEFAULT '{}'::jsonb,
          is_active boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );
      `)
      .then(() => undefined)
      .catch((err) => {
        ensureTablePromise = null;
        throw err;
      });
  }
  return ensureTablePromise;
}

/**
 * Builds Drizzle SQL conditions against crmCustomerProfiles for a custom segment's rules.
 */
export function buildSegmentProfileConditions(rules: MarketingSegmentRules): SQL[] {
  const conditions: SQL[] = [];

  if (rules.minSpend !== null && rules.minSpend !== undefined) {
    conditions.push(gte(crmCustomerProfiles.monetarySpend, rules.minSpend.toFixed(2)));
  }
  if (rules.maxSpend !== null && rules.maxSpend !== undefined) {
    conditions.push(lte(crmCustomerProfiles.monetarySpend, rules.maxSpend.toFixed(2)));
  }
  if (rules.minOrders !== null && rules.minOrders !== undefined) {
    conditions.push(gte(crmCustomerProfiles.frequencyOrders, Math.floor(rules.minOrders)));
  }
  if (rules.maxOrders !== null && rules.maxOrders !== undefined) {
    conditions.push(lte(crmCustomerProfiles.frequencyOrders, Math.floor(rules.maxOrders)));
  }
  if (rules.recencyDaysMax !== null && rules.recencyDaysMax !== undefined) {
    conditions.push(lte(crmCustomerProfiles.recencyDays, Math.floor(rules.recencyDaysMax)));
  }
  if (rules.recencyDaysMin !== null && rules.recencyDaysMin !== undefined) {
    conditions.push(gte(crmCustomerProfiles.recencyDays, Math.floor(rules.recencyDaysMin)));
  }
  if (rules.rfmSegments && rules.rfmSegments.length > 0) {
    conditions.push(inArray(crmCustomerProfiles.rfmSegment, rules.rfmSegments));
  }
  if (rules.customerTypes && rules.customerTypes.length > 0) {
    conditions.push(inArray(crmCustomerProfiles.customerType, rules.customerTypes));
  }

  return conditions;
}

/**
 * Counts reachable, opted-in unique 10-digit phone recipients matching a custom segment's rules.
 */
export async function countSegmentRecipients(params: {
  organizationId: string;
  locationId?: string | null;
  rules: MarketingSegmentRules;
}): Promise<number> {
  const { organizationId, locationId, rules } = params;
  const conditions: SQL[] = [
    eq(customers.organizationId, organizationId),
    ...buildSegmentProfileConditions(rules),
  ];

  if (locationId && locationId !== "ALL") {
    conditions.push(eq(crmCustomerProfiles.preferredLocationId, locationId));
  }

  const rows = await db
    .select({
      phone: customers.phone,
      whatsappConsent: crmCustomerProfiles.whatsappConsent,
    })
    .from(customers)
    .leftJoin(crmCustomerProfiles, eq(customers.id, crmCustomerProfiles.customerId))
    .where(and(...conditions));

  const seenPhones = new Set<string>();
  for (const row of rows) {
    if (row.whatsappConsent === false) continue;
    if (!row.phone) continue;
    const digits = row.phone.trim().replace(/\D/g, "");
    if (digits.length < 10) continue;
    seenPhones.add(digits.slice(-10));
  }

  return seenPhones.size;
}

function toSegmentDTO(
  row: typeof marketingSegments.$inferSelect,
  recipientCount?: number
): MarketingSegmentDTO {
  return {
    id: row.id,
    organizationId: row.organizationId,
    locationId: row.locationId,
    name: row.name,
    description: row.description,
    rules: normalizeSegmentRules(row.rules),
    isActive: row.isActive,
    ...(recipientCount !== undefined ? { recipientCount } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listMarketingSegments(params: {
  organizationId: string;
  locationId?: string | null;
  includeCounts?: boolean;
}): Promise<MarketingSegmentDTO[]> {
  await ensureMarketingSegmentsTable();
  const { organizationId, locationId, includeCounts = false } = params;

  const conditions: SQL[] = [
    eq(marketingSegments.organizationId, organizationId),
    eq(marketingSegments.isActive, true),
  ];

  // Scope branch-created segments to their own branch while still allowing org-wide (locationId IS NULL) segments
  if (locationId && locationId !== "ALL") {
    conditions.push(
      or(eq(marketingSegments.locationId, locationId), isNull(marketingSegments.locationId))!
    );
  }

  const rows = await db
    .select()
    .from(marketingSegments)
    .where(and(...conditions))
    .orderBy(desc(marketingSegments.createdAt));

  if (!includeCounts) {
    return rows.map((row) => toSegmentDTO(row));
  }

  return Promise.all(
    rows.map(async (row) => {
      const normalizedRules = normalizeSegmentRules(row.rules);
      const count = await countSegmentRecipients({
        organizationId,
        locationId: locationId ?? row.locationId,
        rules: normalizedRules,
      });
      return toSegmentDTO(row, count);
    })
  );
}

export async function getMarketingSegmentById(
  segmentId: string,
  organizationId: string
): Promise<MarketingSegmentDTO | null> {
  await ensureMarketingSegmentsTable();
  const [row] = await db
    .select()
    .from(marketingSegments)
    .where(
      and(
        eq(marketingSegments.id, segmentId),
        eq(marketingSegments.organizationId, organizationId),
        eq(marketingSegments.isActive, true)
      )
    )
    .limit(1);

  return row ? toSegmentDTO(row) : null;
}

function segmentNameScopeConditions(
  organizationId: string,
  locationId: string | null,
  name: string
): SQL[] {
  return [
    eq(marketingSegments.organizationId, organizationId),
    locationId ? eq(marketingSegments.locationId, locationId) : isNull(marketingSegments.locationId),
    eq(marketingSegments.isActive, true),
    ilike(marketingSegments.name, name),
  ];
}

export async function createMarketingSegment(params: {
  organizationId: string;
  locationId?: string | null;
  name: string;
  description?: string | null;
  rules: MarketingSegmentRules;
}): Promise<{ success: boolean; data?: MarketingSegmentDTO; error?: string }> {
  await ensureMarketingSegmentsTable();
  const cleanName = params.name.trim();
  if (!cleanName) {
    return { success: false, error: "Segment name is required." };
  }

  const scopedLocationId =
    params.locationId && params.locationId !== "ALL" ? params.locationId : null;

  const existing = await db
    .select({ id: marketingSegments.id })
    .from(marketingSegments)
    .where(and(...segmentNameScopeConditions(params.organizationId, scopedLocationId, cleanName)))
    .limit(1);

  if (existing.length > 0) {
    return {
      success: false,
      error: `A segment named "${cleanName}" already exists.`,
    };
  }

  const normalizedRules = normalizeSegmentRules(params.rules);
  const [created] = await db
    .insert(marketingSegments)
    .values({
      organizationId: params.organizationId,
      locationId: scopedLocationId,
      name: cleanName,
      description: params.description?.trim() || null,
      rules: normalizedRules,
      isActive: true,
    })
    .returning();

  const recipientCount = await countSegmentRecipients({
    organizationId: params.organizationId,
    locationId: params.locationId,
    rules: normalizedRules,
  });

  return { success: true, data: toSegmentDTO(created, recipientCount) };
}

export async function updateMarketingSegment(params: {
  segmentId: string;
  organizationId: string;
  name?: string;
  description?: string | null;
  rules?: MarketingSegmentRules;
}): Promise<{ success: boolean; data?: MarketingSegmentDTO; error?: string }> {
  const [existing] = await db
    .select()
    .from(marketingSegments)
    .where(
      and(
        eq(marketingSegments.id, params.segmentId),
        eq(marketingSegments.organizationId, params.organizationId),
        eq(marketingSegments.isActive, true)
      )
    )
    .limit(1);

  if (!existing) {
    return { success: false, error: "Segment not found." };
  }

  const nextName = params.name !== undefined ? params.name.trim() : existing.name;
  if (!nextName) {
    return { success: false, error: "Segment name cannot be empty." };
  }

  if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const duplicate = await db
      .select({ id: marketingSegments.id })
      .from(marketingSegments)
      .where(
        and(
          ...segmentNameScopeConditions(
            params.organizationId,
            existing.locationId ?? null,
            nextName
          )
        )
      )
      .limit(1);
    if (duplicate.length > 0) {
      return { success: false, error: `A segment named "${nextName}" already exists.` };
    }
  }

  const nextRules =
    params.rules !== undefined
      ? normalizeSegmentRules(params.rules)
      : normalizeSegmentRules(existing.rules);

  const [updated] = await db
    .update(marketingSegments)
    .set({
      name: nextName,
      description:
        params.description !== undefined
          ? params.description?.trim() || null
          : existing.description,
      rules: nextRules,
      updatedAt: new Date(),
    })
    .where(eq(marketingSegments.id, params.segmentId))
    .returning();

  const recipientCount = await countSegmentRecipients({
    organizationId: params.organizationId,
    locationId: updated.locationId,
    rules: nextRules,
  });

  return { success: true, data: toSegmentDTO(updated, recipientCount) };
}

export async function deleteMarketingSegment(params: {
  segmentId: string;
  organizationId: string;
}): Promise<{ success: boolean; error?: string }> {
  const [deleted] = await db
    .update(marketingSegments)
    .set({ isActive: false, updatedAt: new Date() })
    .where(
      and(
        eq(marketingSegments.id, params.segmentId),
        eq(marketingSegments.organizationId, params.organizationId)
      )
    )
    .returning({ id: marketingSegments.id });

  if (!deleted) {
    return { success: false, error: "Segment not found." };
  }

  return { success: true };
}
