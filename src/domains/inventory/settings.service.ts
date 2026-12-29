import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { inventorySettings } from "@/db/schema";
import { wastageReasonCodes } from "@/db/schema/inventory";

export type EffectiveInventorySettings = {
  organizationId: string;
  locationId: string | null;
  autoDeductOnSale: boolean;
  inventoryStartDate: string | null;
  allowNegativeStock: boolean;
  blindEodCount: boolean;
  varianceTolerancePct: number;
  varianceAlertAmount: number;
  autoPostEodAdjustment: boolean;
  requireWasteApprovalAboveAmount: number;
  defaultWastageReason: (typeof wastageReasonCodes)[number];
  businessDayStartTime: string;
  barcodePrefix: string;
  barcodeSeparator: string;
  barcodeDigits: number;
  barcodeNextNumber: number;
  autoGenerateBarcode: boolean;
  isLocationOverride: boolean;
};

const DEFAULT_SETTINGS = {
  autoDeductOnSale: true,
  inventoryStartDate: null as string | null,
  allowNegativeStock: true,
  blindEodCount: false,
  varianceTolerancePct: 2,
  varianceAlertAmount: 500,
  autoPostEodAdjustment: false,
  requireWasteApprovalAboveAmount: 500,
  defaultWastageReason: "SPOILAGE" as (typeof wastageReasonCodes)[number],
  businessDayStartTime: "06:00",
  barcodePrefix: "ITM",
  barcodeSeparator: "-",
  barcodeDigits: 5,
  barcodeNextNumber: 1,
  autoGenerateBarcode: true,
};

function mapRow(
  row: typeof inventorySettings.$inferSelect,
  isLocationOverride: boolean,
): EffectiveInventorySettings {
  return {
    organizationId: row.organizationId,
    locationId: row.locationId,
    autoDeductOnSale: row.autoDeductOnSale,
    inventoryStartDate: row.inventoryStartDate,
    allowNegativeStock: row.allowNegativeStock,
    blindEodCount: row.blindEodCount,
    varianceTolerancePct: Number(row.varianceTolerancePct ?? 2),
    varianceAlertAmount: Number(row.varianceAlertAmount ?? 500),
    autoPostEodAdjustment: row.autoPostEodAdjustment,
    requireWasteApprovalAboveAmount: Number(row.requireWasteApprovalAboveAmount ?? 500),
    defaultWastageReason: row.defaultWastageReason,
    businessDayStartTime: row.businessDayStartTime || "06:00",
    barcodePrefix: row.barcodePrefix ?? "ITM",
    barcodeSeparator: row.barcodeSeparator ?? "-",
    barcodeDigits: Number(row.barcodeDigits ?? 5),
    barcodeNextNumber: Number(row.barcodeNextNumber ?? 1),
    autoGenerateBarcode: row.autoGenerateBarcode ?? true,
    isLocationOverride,
  };
}

export async function getEffectiveInventorySettings(
  organizationId: string,
  locationId?: string | null,
): Promise<EffectiveInventorySettings> {
  if (locationId) {
    const [locRow] = await db
      .select()
      .from(inventorySettings)
      .where(
        and(
          eq(inventorySettings.organizationId, organizationId),
          eq(inventorySettings.locationId, locationId),
        ),
      )
      .limit(1);
    if (locRow) return mapRow(locRow, true);
  }

  const [orgRow] = await db
    .select()
    .from(inventorySettings)
    .where(
      and(
        eq(inventorySettings.organizationId, organizationId),
        isNull(inventorySettings.locationId),
      ),
    )
    .limit(1);

  if (orgRow) return mapRow(orgRow, false);

  return {
    organizationId,
    locationId: locationId ?? null,
    ...DEFAULT_SETTINGS,
    isLocationOverride: false,
  };
}

export const upsertInventorySettingsSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid().nullable().optional(),
  autoDeductOnSale: z.boolean().optional(),
  inventoryStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  allowNegativeStock: z.boolean().optional(),
  blindEodCount: z.boolean().optional(),
  varianceTolerancePct: z.number().min(0).max(100).optional(),
  varianceAlertAmount: z.number().min(0).optional(),
  autoPostEodAdjustment: z.boolean().optional(),
  requireWasteApprovalAboveAmount: z.number().min(0).optional(),
  defaultWastageReason: z.enum(wastageReasonCodes).optional(),
  businessDayStartTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  barcodePrefix: z.string().max(16).optional(),
  barcodeSeparator: z.string().max(4).optional(),
  barcodeDigits: z.number().int().min(1).max(12).optional(),
  barcodeNextNumber: z.number().int().min(1).optional(),
  autoGenerateBarcode: z.boolean().optional(),
});

export async function upsertInventorySettings(
  input: z.infer<typeof upsertInventorySettingsSchema>,
): Promise<EffectiveInventorySettings> {
  const parsed = upsertInventorySettingsSchema.parse(input);
  const scopeLocationId = parsed.locationId ?? null;

  const existing = await db
    .select()
    .from(inventorySettings)
    .where(
      scopeLocationId
        ? and(
            eq(inventorySettings.organizationId, parsed.organizationId),
            eq(inventorySettings.locationId, scopeLocationId),
          )
        : and(
            eq(inventorySettings.organizationId, parsed.organizationId),
            isNull(inventorySettings.locationId),
          ),
    )
    .limit(1);

  const values = {
    autoDeductOnSale: parsed.autoDeductOnSale ?? existing[0]?.autoDeductOnSale ?? true,
    inventoryStartDate:
      parsed.inventoryStartDate !== undefined
        ? parsed.inventoryStartDate
        : (existing[0]?.inventoryStartDate ?? null),
    allowNegativeStock: parsed.allowNegativeStock ?? existing[0]?.allowNegativeStock ?? true,
    blindEodCount: parsed.blindEodCount ?? existing[0]?.blindEodCount ?? false,
    varianceTolerancePct: String(
      parsed.varianceTolerancePct ?? Number(existing[0]?.varianceTolerancePct ?? 2),
    ),
    varianceAlertAmount: String(
      parsed.varianceAlertAmount ?? Number(existing[0]?.varianceAlertAmount ?? 500),
    ),
    autoPostEodAdjustment:
      parsed.autoPostEodAdjustment ?? existing[0]?.autoPostEodAdjustment ?? false,
    requireWasteApprovalAboveAmount: String(
      parsed.requireWasteApprovalAboveAmount ??
        Number(existing[0]?.requireWasteApprovalAboveAmount ?? 500),
    ),
    defaultWastageReason:
      parsed.defaultWastageReason ?? existing[0]?.defaultWastageReason ?? "SPOILAGE",
    businessDayStartTime:
      parsed.businessDayStartTime ?? existing[0]?.businessDayStartTime ?? "06:00",
    barcodePrefix:
      parsed.barcodePrefix !== undefined
        ? parsed.barcodePrefix.trim()
        : (existing[0]?.barcodePrefix ?? "ITM"),
    barcodeSeparator:
      parsed.barcodeSeparator !== undefined
        ? parsed.barcodeSeparator
        : (existing[0]?.barcodeSeparator ?? "-"),
    barcodeDigits: parsed.barcodeDigits ?? existing[0]?.barcodeDigits ?? 5,
    barcodeNextNumber: parsed.barcodeNextNumber ?? existing[0]?.barcodeNextNumber ?? 1,
    autoGenerateBarcode:
      parsed.autoGenerateBarcode ?? existing[0]?.autoGenerateBarcode ?? true,
    updatedAt: new Date(),
  };

  if (existing.length > 0) {
    const [updated] = await db
      .update(inventorySettings)
      .set(values)
      .where(eq(inventorySettings.id, existing[0].id))
      .returning();
    return mapRow(updated, Boolean(scopeLocationId));
  }

  const [created] = await db
    .insert(inventorySettings)
    .values({
      organizationId: parsed.organizationId,
      locationId: scopeLocationId,
      ...values,
    })
    .returning();

  return mapRow(created, Boolean(scopeLocationId));
}
