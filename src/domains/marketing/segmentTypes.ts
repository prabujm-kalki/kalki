import type { MarketingSegmentRules } from "@/db/schema";

export type { MarketingSegmentRules };

export interface MarketingSegmentDTO {
  id: string;
  organizationId: string;
  locationId: string | null;
  name: string;
  description: string | null;
  rules: MarketingSegmentRules;
  isActive: boolean;
  recipientCount?: number;
  createdAt: string;
  updatedAt: string;
}

function parseOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function normalizeSegmentRules(input: unknown): MarketingSegmentRules {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const rfmSegments = Array.isArray(raw.rfmSegments)
    ? raw.rfmSegments
        .map((s) => String(s || "").trim().toUpperCase())
        .filter(Boolean)
    : [];
  const customerTypes = Array.isArray(raw.customerTypes)
    ? raw.customerTypes
        .map((s) => String(s || "").trim().toUpperCase())
        .filter(Boolean)
    : [];

  return {
    minSpend: parseOptionalNumber(raw.minSpend),
    maxSpend: parseOptionalNumber(raw.maxSpend),
    minOrders: parseOptionalNumber(raw.minOrders),
    maxOrders: parseOptionalNumber(raw.maxOrders),
    recencyDaysMax: parseOptionalNumber(raw.recencyDaysMax),
    recencyDaysMin: parseOptionalNumber(raw.recencyDaysMin),
    ...(rfmSegments.length > 0 ? { rfmSegments } : {}),
    ...(customerTypes.length > 0 ? { customerTypes } : {}),
  };
}

export interface SegmentMatchableCustomer {
  monetarySpend?: string | number | null;
  totalSpent?: string | number | null;
  frequencyOrders?: number | string | null;
  totalBillsCount?: number | string | null;
  recencyDays?: number | string | null;
  rfmSegment?: string | null;
  customerType?: string | null;
}

/**
 * Evaluates whether a customer profile matches a custom segment's rules.
 * Used for both client-side live previews and server-side validation.
 */
export function matchesSegmentRules(
  customer: SegmentMatchableCustomer,
  rules: MarketingSegmentRules
): boolean {
  const spend = Number(customer.monetarySpend ?? customer.totalSpent ?? 0);
  const orders = Number(customer.frequencyOrders ?? customer.totalBillsCount ?? 0);
  const recency =
    customer.recencyDays !== null && customer.recencyDays !== undefined
      ? Number(customer.recencyDays)
      : null;

  if (rules.minSpend !== null && rules.minSpend !== undefined && spend < rules.minSpend) {
    return false;
  }
  if (rules.maxSpend !== null && rules.maxSpend !== undefined && spend > rules.maxSpend) {
    return false;
  }
  if (rules.minOrders !== null && rules.minOrders !== undefined && orders < rules.minOrders) {
    return false;
  }
  if (rules.maxOrders !== null && rules.maxOrders !== undefined && orders > rules.maxOrders) {
    return false;
  }
  if (rules.recencyDaysMax !== null && rules.recencyDaysMax !== undefined) {
    if (recency === null || recency > rules.recencyDaysMax) return false;
  }
  if (rules.recencyDaysMin !== null && rules.recencyDaysMin !== undefined) {
    if (recency === null || recency < rules.recencyDaysMin) return false;
  }
  if (rules.rfmSegments && rules.rfmSegments.length > 0) {
    const seg = (customer.rfmSegment || "").toUpperCase();
    if (!rules.rfmSegments.includes(seg)) return false;
  }
  if (rules.customerTypes && rules.customerTypes.length > 0) {
    const cType = (customer.customerType || "").toUpperCase();
    if (!rules.customerTypes.includes(cType)) return false;
  }

  return true;
}

export function formatSegmentRuleSummary(rules: MarketingSegmentRules): string {
  const parts: string[] = [];
  if (rules.minSpend !== null && rules.minSpend !== undefined) {
    parts.push(`Min Spend: ₹${rules.minSpend.toLocaleString("en-IN")}`);
  }
  if (rules.maxSpend !== null && rules.maxSpend !== undefined) {
    parts.push(`Max Spend: ₹${rules.maxSpend.toLocaleString("en-IN")}`);
  }
  if (rules.minOrders !== null && rules.minOrders !== undefined) {
    parts.push(`Min Orders: ${rules.minOrders}`);
  }
  if (rules.maxOrders !== null && rules.maxOrders !== undefined) {
    parts.push(`Max Orders: ${rules.maxOrders}`);
  }
  if (rules.recencyDaysMax !== null && rules.recencyDaysMax !== undefined) {
    parts.push(`Visited ≤ ${rules.recencyDaysMax}d`);
  }
  if (rules.recencyDaysMin !== null && rules.recencyDaysMin !== undefined) {
    parts.push(`Inactive ≥ ${rules.recencyDaysMin}d`);
  }
  if (rules.rfmSegments && rules.rfmSegments.length > 0) {
    parts.push(`RFM: ${rules.rfmSegments.join(", ")}`);
  }
  return parts.length > 0 ? parts.join(" • ") : "All Reachable Customers";
}
