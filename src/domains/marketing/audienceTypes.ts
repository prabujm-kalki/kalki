export type BuiltInAudienceType =
  | "ALL_CUSTOMERS"
  | "SEGMENT_CHAMPIONS"
  | "SEGMENT_LOYAL"
  | "SEGMENT_AT_RISK"
  | "SEGMENT_DORMANT"
  | "SEGMENT_NEW"
  | "CUSTOM_LIST";

export type CustomSegmentAudienceType = `CUSTOM_SEGMENT:${string}`;

export type CampaignAudienceType = BuiltInAudienceType | CustomSegmentAudienceType;

export const CUSTOM_SEGMENT_PREFIX = "CUSTOM_SEGMENT:";

export function isCustomSegmentAudience(input?: string | null): input is CustomSegmentAudienceType {
  return Boolean(input && input.trim().toUpperCase().startsWith(CUSTOM_SEGMENT_PREFIX));
}

export function extractCustomSegmentId(input?: string | null): string | null {
  if (!isCustomSegmentAudience(input)) return null;
  const id = input!.trim().slice(CUSTOM_SEGMENT_PREFIX.length).trim();
  return id || null;
}

export interface AudienceOption {
  value: CampaignAudienceType;
  label: string;
  rfmSegment?: string;
}

export const CAMPAIGN_AUDIENCE_OPTIONS: AudienceOption[] = [
  {
    value: "ALL_CUSTOMERS",
    label: "All ERP Customers (Registered 10-Digit Phones)",
  },
  {
    value: "SEGMENT_CHAMPIONS",
    label: "CRM Champions (VIP & Frequent Buyers)",
    rfmSegment: "CHAMPIONS",
  },
  {
    value: "SEGMENT_LOYAL",
    label: "Loyal Customers (Consistent Repeat Visits)",
    rfmSegment: "LOYAL",
  },
  {
    value: "SEGMENT_AT_RISK",
    label: "At-Risk Customers (Win-Back 60–120 Days)",
    rfmSegment: "AT_RISK",
  },
  {
    value: "SEGMENT_DORMANT",
    label: "Dormant / Inactive Customers (120+ Days)",
    rfmSegment: "DORMANT",
  },
  {
    value: "SEGMENT_NEW",
    label: "New Customers (Recent First-Time)",
    rfmSegment: "NEW",
  },
  {
    value: "CUSTOM_LIST",
    label: "Custom Phone Numbers List",
  },
];

const SEGMENT_TO_AUDIENCE_MAP: Record<string, CampaignAudienceType> = {
  ALL: "ALL_CUSTOMERS",
  ALL_CUSTOMERS: "ALL_CUSTOMERS",
  REACHABLE: "ALL_CUSTOMERS",
  CHAMPIONS: "SEGMENT_CHAMPIONS",
  SEGMENT_CHAMPIONS: "SEGMENT_CHAMPIONS",
  LOYAL: "SEGMENT_LOYAL",
  SEGMENT_LOYAL: "SEGMENT_LOYAL",
  AT_RISK: "SEGMENT_AT_RISK",
  SEGMENT_AT_RISK: "SEGMENT_AT_RISK",
  DORMANT: "SEGMENT_DORMANT",
  SEGMENT_DORMANT: "SEGMENT_DORMANT",
  NEW: "SEGMENT_NEW",
  SEGMENT_NEW: "SEGMENT_NEW",
  CUSTOM_LIST: "CUSTOM_LIST",
};

export function normalizeAudienceType(input?: string | null): CampaignAudienceType {
  if (!input) return "ALL_CUSTOMERS";
  const trimmed = input.trim();
  if (isCustomSegmentAudience(trimmed)) {
    const id = trimmed.slice(CUSTOM_SEGMENT_PREFIX.length).trim();
    return id ? `${CUSTOM_SEGMENT_PREFIX}${id}` : "ALL_CUSTOMERS";
  }
  const key = trimmed.toUpperCase();
  return SEGMENT_TO_AUDIENCE_MAP[key] || "ALL_CUSTOMERS";
}

export function getRfmSegmentForAudience(audienceType: CampaignAudienceType): string | null {
  const match = CAMPAIGN_AUDIENCE_OPTIONS.find((opt) => opt.value === audienceType);
  return match?.rfmSegment || null;
}
