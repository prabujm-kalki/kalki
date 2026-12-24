export type DiscountType = "fixed" | "percent";

export interface DiscountCalculation {
  grossAmount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  netAmount: number;
  isValid: boolean;
  error?: string;
}

/**
 * Calculates net payable amount after applying either a fixed or percentage discount.
 */
export function calculateDiscount(
  grossAmountInput: number | string,
  discountType: DiscountType,
  discountValueInput: number | string
): DiscountCalculation {
  const grossAmount = Math.max(0, Number(grossAmountInput) || 0);
  const rawVal = Number(discountValueInput);

  if (discountValueInput !== "" && (!Number.isFinite(rawVal) || rawVal < 0)) {
    return {
      grossAmount,
      discountType,
      discountValue: 0,
      discountAmount: 0,
      netAmount: grossAmount,
      isValid: false,
      error: "Discount cannot be negative.",
    };
  }

  const discountValue = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;

  if (discountType === "percent" && discountValue > 100) {
    return {
      grossAmount,
      discountType,
      discountValue,
      discountAmount: grossAmount,
      netAmount: 0,
      isValid: false,
      error: "Percentage discount cannot exceed 100%.",
    };
  }

  const rawDiscount =
    discountType === "percent"
      ? (grossAmount * discountValue) / 100
      : discountValue;

  const roundedDiscount = Math.round(rawDiscount * 100) / 100;

  if (roundedDiscount > grossAmount + 0.001) {
    return {
      grossAmount,
      discountType,
      discountValue,
      discountAmount: grossAmount,
      netAmount: 0,
      isValid: false,
      error: "Discount cannot exceed the bill amount.",
    };
  }

  const discountAmount = Math.min(grossAmount, roundedDiscount);
  const netAmount = Math.max(0, Math.round((grossAmount - discountAmount) * 100) / 100);

  return {
    grossAmount,
    discountType,
    discountValue,
    discountAmount,
    netAmount,
    isValid: true,
  };
}
