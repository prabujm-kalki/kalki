export type FailureCategory =
  | "TRAFFIC_RECOVERABLE"
  | "INVALID_OR_NO_WHATSAPP"
  | "OTHER_FAILED";

const TRAFFIC_RECOVERABLE_PATTERN =
  /too many messages|rate limit|throughput|130429|131056|80007|healthy ecosystem|ecosystem engagement|131049|something went wrong|131000|temporarily|timeout|try again|payment method|131042|131041/i;

const INVALID_OR_NO_WHATSAPP_PATTERN =
  /message undeliverable|131026|not a valid whatsapp|does not have whatsapp|incapable of receiving|invalid phone|invalid number|131008|131009|131050|131051|131031|blocked|opted out/i;

/**
 * Classifies a WhatsApp campaign delivery failure message into actionable categories
 * so operators can safely resend traffic/rate-limit/transient failures without
 * retrying invalid or non-WhatsApp numbers.
 */
export function classifyFailureReason(
  errorMessage: string | null | undefined
): FailureCategory {
  const msg = (errorMessage || "").trim();
  if (!msg) return "OTHER_FAILED";
  if (TRAFFIC_RECOVERABLE_PATTERN.test(msg)) {
    return "TRAFFIC_RECOVERABLE";
  }
  if (INVALID_OR_NO_WHATSAPP_PATTERN.test(msg)) {
    return "INVALID_OR_NO_WHATSAPP";
  }
  return "OTHER_FAILED";
}

export function isTrafficRecoverableError(
  errorMessage: string | null | undefined
): boolean {
  return classifyFailureReason(errorMessage) === "TRAFFIC_RECOVERABLE";
}

export function getFailureCategoryBadge(category: FailureCategory): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  switch (category) {
    case "TRAFFIC_RECOVERABLE":
      return {
        label: "Traffic / Recoverable",
        bg: "#fff7ed",
        color: "#c2410c",
        border: "#fdba74",
      };
    case "INVALID_OR_NO_WHATSAPP":
      return {
        label: "No WhatsApp / Invalid #",
        bg: "#fef2f2",
        color: "#991b1b",
        border: "#fecaca",
      };
    case "OTHER_FAILED":
    default:
      return {
        label: "Other Failure",
        bg: "#f1f5f9",
        color: "#475569",
        border: "#cbd5e1",
      };
  }
}
