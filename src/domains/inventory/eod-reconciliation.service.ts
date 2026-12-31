import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  inventoryLedger,
  items,
  posItemMappings,
  stockCountLines,
  stockCountSessions,
  vendorItems,
  vendors,
} from "@/db/schema";
import {
  appendLedgerEntry,
  computeBusinessDate,
  resolveEmployeeIdForLocation,
} from "./ledger-core";
import { getEffectiveInventorySettings } from "./settings.service";
import { submitEodClosingStock } from "@/domains/purchasing/eodClosingStockService";
import { processAccountingEvent } from "@/domains/finance/event-engine";

export type EodLineCalculationInput = {
  openingQty: number;
  receiptQty: number;
  transferInQty: number;
  transferOutQty: number;
  wasteQty: number;
  saleDeductionQty: number;
  adjustmentQty?: number;
  physicalRawQty: number;
  physicalPrepQty?: number;
  prepUnitConversion?: number | null;
  unitCost: number;
  tolerancePct?: number;
};

export type EodLineCalculationResult = {
  expectedQty: number;
  physicalQty: number;
  varianceQty: number;
  variancePct: number;
  varianceValue: number;
  status: "MATCHED" | "SHORTAGE" | "SURPLUS";
};

/**
 * Pure reconciliation formula for a single tracked item on a business day.
 * Expected = Opening + Receipts + TransferIn - TransferOut - Waste - SaleDeduction + PriorAdjustments
 * Variance = Physical - Expected (negative = Shortage, positive = Surplus)
 */
export function computeEodLineMetrics(input: EodLineCalculationInput): EodLineCalculationResult {
  const prepConv =
    input.prepUnitConversion && input.prepUnitConversion > 0 ? input.prepUnitConversion : 0;
  const physicalQty = Number(
    (Number(input.physicalRawQty || 0) + Number(input.physicalPrepQty || 0) * prepConv).toFixed(4),
  );
  const expectedQty = Number(
    (
      Number(input.openingQty || 0) +
      Number(input.receiptQty || 0) +
      Number(input.transferInQty || 0) -
      Number(input.transferOutQty || 0) -
      Number(input.wasteQty || 0) -
      Number(input.saleDeductionQty || 0) +
      Number(input.adjustmentQty || 0)
    ).toFixed(4),
  );

  const varianceQty = Number((physicalQty - expectedQty).toFixed(4));
  const denom =
    Math.abs(input.saleDeductionQty) > 0
      ? Math.abs(input.saleDeductionQty)
      : Math.max(Math.abs(input.openingQty + input.receiptQty + input.transferInQty), 0.0001);
  const variancePct =
    expectedQty === 0 && physicalQty === 0
      ? 0
      : Number(((varianceQty / denom) * 100).toFixed(2));
  const varianceValue = Number((varianceQty * Number(input.unitCost || 0)).toFixed(2));

  const tolerance = input.tolerancePct ?? 2;
  let status: "MATCHED" | "SHORTAGE" | "SURPLUS" = "MATCHED";
  if (Math.abs(varianceQty) > 0.001 && Math.abs(variancePct) > tolerance) {
    status = varianceQty < 0 ? "SHORTAGE" : "SURPLUS";
  }

  return {
    expectedQty,
    physicalQty,
    varianceQty,
    variancePct,
    varianceValue,
    status,
  };
}

const WASTE_EVENTS = new Set(["WASTE", "SHRINKAGE", "DAMAGE", "EXPIRY", "STAFF_MEAL"]);

export async function buildEodPreview(params: {
  organizationId: string;
  locationId: string;
  businessDate?: string | null;
}) {
  const { organizationId, locationId } = params;
  const settings = await getEffectiveInventorySettings(organizationId, locationId);
  const businessDate =
    params.businessDate || computeBusinessDate(new Date(), settings.businessDayStartTime);

  const [trackedRows, openingRes, dayLedgerRows, unmappedMappings, directMapRows, existingSessions] =
    await Promise.all([
      db
        .select({
          vendorItemId: vendorItems.id,
          itemId: vendorItems.itemId,
          itemName: vendorItems.itemName,
          vendorName: vendors.name,
          unitOfMeasure: vendorItems.unitOfMeasure,
          lastRate: vendorItems.lastRate,
          minimumStock: vendorItems.minimumStock,
          normalQuantity: vendorItems.normalQuantity,
          baseMinStock: items.baseMinStock,
          targetStock: items.targetStock,
          currentPrice: items.currentPrice,
          prepUnit: items.prepUnit,
          prepUnitConversion: items.prepUnitConversion,
          itemType: items.itemType,
          roundToWhole: items.roundToWhole,
          fridaySurge: items.fridaySurge,
          saturdaySurge: items.saturdaySurge,
        })
        .from(vendorItems)
        .innerJoin(vendors, eq(vendorItems.vendorId, vendors.id))
        .leftJoin(items, eq(vendorItems.itemId, items.id))
        .where(
          and(
            eq(vendorItems.organizationId, organizationId),
            eq(vendorItems.locationId, locationId),
            eq(vendorItems.isActive, true),
            sql`(${items.isActive} IS NULL OR ${items.isActive} = true)`,
            sql`(${items.isTrackable} IS NULL OR ${items.isTrackable} = true)`,
            sql`(${items.isInventoryTracked} IS NULL OR ${items.isInventoryTracked} = true)`,
            sql`(${items.itemType} IS NULL OR ${items.itemType} != 'EXPENSE')`,
          ),
        )
        .orderBy(vendorItems.itemName),
      // Opening stock = latest unified item balance strictly before businessDate
      db.execute<{ itemKey: string; balanceAfter: string }>(sql`
        SELECT DISTINCT ON (COALESCE(vi.item_id, il.vendor_item_id))
          COALESCE(vi.item_id, il.vendor_item_id) AS "itemKey",
          il.balance_after AS "balanceAfter"
        FROM inventory_ledger il
        LEFT JOIN vendor_items vi ON vi.id = il.vendor_item_id
        WHERE il.organization_id = ${organizationId}
          AND il.location_id = ${locationId}
          AND COALESCE(il.business_date, (il.recorded_at AT TIME ZONE 'Asia/Kolkata')::date) < ${businessDate}::date
        ORDER BY COALESCE(vi.item_id, il.vendor_item_id), il.recorded_at DESC, il.id DESC
      `),
      // Movements on businessDate
      db
        .select({
          vendorItemId: inventoryLedger.vendorItemId,
          eventType: inventoryLedger.eventType,
          quantityChange: inventoryLedger.quantityChange,
          businessDate: inventoryLedger.businessDate,
          recordedAt: inventoryLedger.recordedAt,
        })
        .from(inventoryLedger)
        .where(
          and(
            eq(inventoryLedger.organizationId, organizationId),
            eq(inventoryLedger.locationId, locationId),
            sql`COALESCE(${inventoryLedger.businessDate}, (${inventoryLedger.recordedAt} AT TIME ZONE 'Asia/Kolkata')::date) = ${businessDate}::date`,
          ),
        ),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(posItemMappings)
        .where(
          and(
            eq(posItemMappings.organizationId, organizationId),
            eq(posItemMappings.stockMode, "UNMAPPED"),
            eq(posItemMappings.isActive, true),
            sql`${posItemMappings.soldQty30d} > 0`,
          ),
        ),
      db
        .select({ vendorItemId: posItemMappings.vendorItemId, itemId: posItemMappings.internalItemId })
        .from(posItemMappings)
        .where(
          and(
            eq(posItemMappings.organizationId, organizationId),
            eq(posItemMappings.stockMode, "DIRECT"),
            eq(posItemMappings.isActive, true),
          ),
        ),
      db
        .select()
        .from(stockCountSessions)
        .where(
          and(
            eq(stockCountSessions.organizationId, organizationId),
            eq(stockCountSessions.locationId, locationId),
            eq(stockCountSessions.businessDate, businessDate),
          ),
        )
        .orderBy(desc(stockCountSessions.createdAt))
        .limit(1),
    ]);

  const openingRows = Array.isArray((openingRes as any).rows)
    ? (openingRes as any).rows
    : (openingRes as any);
  const openingMap = new Map<string, number>();
  for (const r of openingRows ?? []) {
    openingMap.set(r.itemKey, Number(r.balanceAfter) || 0);
  }

  const viToKey = new Map<string, string>();
  const dedupedTracked = new Map<string, (typeof trackedRows)[number] & { vendorNames: string[] }>();
  for (const row of trackedRows) {
    const key = row.itemId ?? row.vendorItemId;
    viToKey.set(row.vendorItemId, key);
    const existing = dedupedTracked.get(key);
    if (!existing) {
      dedupedTracked.set(key, {
        ...row,
        vendorNames: row.vendorName ? [row.vendorName] : [],
      });
    } else {
      if (row.vendorName && !existing.vendorNames.includes(row.vendorName)) {
        existing.vendorNames.push(row.vendorName);
      }
      if ((!existing.lastRate || Number(existing.lastRate) <= 0) && row.lastRate && Number(row.lastRate) > 0) {
        existing.lastRate = row.lastRate;
      }
      if (Number(row.minimumStock || 0) > Number(existing.minimumStock || 0)) {
        existing.minimumStock = row.minimumStock;
      }
      if (Number(row.normalQuantity || 0) > Number(existing.normalQuantity || 0)) {
        existing.normalQuantity = row.normalQuantity;
      }
    }
  }

  const directViSet = new Set(directMapRows.map((d) => d.vendorItemId).filter(Boolean) as string[]);
  const directItemSet = new Set(directMapRows.map((d) => d.itemId).filter(Boolean) as string[]);

  const aggMap = new Map<
    string,
    {
      receipt: number;
      transferIn: number;
      transferOut: number;
      waste: number;
      saleDeduction: number;
      openingAdded: number;
      adjustment: number;
    }
  >();
  for (const m of dayLedgerRows) {
    const key = viToKey.get(m.vendorItemId) ?? m.vendorItemId;
    let agg = aggMap.get(key);
    if (!agg) {
      agg = {
        receipt: 0,
        transferIn: 0,
        transferOut: 0,
        waste: 0,
        saleDeduction: 0,
        openingAdded: 0,
        adjustment: 0,
      };
      aggMap.set(key, agg);
    }
    const q = Number(m.quantityChange || 0);
    if (m.eventType === "OPENING" || m.eventType === "OPENING_STOCK") {
      agg.openingAdded += q;
    } else if (m.eventType === "RECEIPT" || m.eventType === "PRODUCTION_IN") {
      agg.receipt += q;
    } else if (m.eventType === "TRANSFER_IN") {
      agg.transferIn += q;
    } else if (m.eventType === "TRANSFER_OUT") {
      agg.transferOut += Math.abs(q);
    } else if (m.eventType === "SALE_DEDUCTION") {
      agg.saleDeduction += Math.abs(q);
    } else if (m.eventType === "SALE_REVERSAL") {
      agg.saleDeduction -= Math.abs(q);
    } else if (m.eventType === "ADJUSTMENT") {
      agg.adjustment += q;
    } else if (WASTE_EVENTS.has(m.eventType) || m.eventType === "PRODUCTION_OUT") {
      agg.waste += Math.abs(q);
    }
  }

  // Deduplicate by canonical itemId (or vendorItemId when unlinked) and enrich with expected metrics
  const itemsPreview = Array.from(dedupedTracked.values()).map((row) => {
    const key = row.itemId ?? row.vendorItemId;
    const agg = aggMap.get(key) ?? {
      receipt: 0,
      transferIn: 0,
      transferOut: 0,
      waste: 0,
      saleDeduction: 0,
      openingAdded: 0,
      adjustment: 0,
    };
    const openingQty = Number(((openingMap.get(key) ?? 0) + agg.openingAdded).toFixed(4));
    const expectedQty = Number(
      (
        openingQty +
        agg.receipt +
        agg.transferIn -
        agg.transferOut -
        agg.waste -
        agg.saleDeduction +
        agg.adjustment
      ).toFixed(4),
    );
    const isDirect =
      directViSet.has(row.vendorItemId) ||
      (row.itemId ? directItemSet.has(row.itemId) : false) ||
      row.itemType === "PRODUCT";
    const unitCost = Number(row.lastRate || row.currentPrice || 0);
    const minStock = Number(row.minimumStock || row.baseMinStock || 0);
    const targetStock = Number(row.normalQuantity || row.targetStock || 0);

    return {
      vendorItemId: row.vendorItemId,
      itemId: row.itemId,
      itemName: row.itemName,
      vendorName: row.vendorNames.join(", "),
      stockMode: isDirect ? ("DIRECT" as const) : ("RAW_MATERIAL" as const),
      unitOfMeasure: row.unitOfMeasure,
      prepUnit: row.prepUnit,
      prepUnitConversion: row.prepUnitConversion ? Number(row.prepUnitConversion) : null,
      unitCost: Number(unitCost.toFixed(2)),
      minStock,
      targetStock,
      roundToWhole: Boolean(row.roundToWhole),
      fridaySurge: Number(row.fridaySurge || 0),
      saturdaySurge: Number(row.saturdaySurge || 0),
      openingQty,
      receiptQty: Number(agg.receipt.toFixed(4)),
      transferInQty: Number(agg.transferIn.toFixed(4)),
      transferOutQty: Number(agg.transferOut.toFixed(4)),
      wasteQty: Number(agg.waste.toFixed(4)),
      saleDeductionQty: Number(agg.saleDeduction.toFixed(4)),
      adjustmentQty: Number(agg.adjustment.toFixed(4)),
      expectedQty,
    };
  });

  return {
    businessDate,
    blindCount: settings.blindEodCount,
    varianceTolerancePct: settings.varianceTolerancePct,
    varianceAlertAmount: settings.varianceAlertAmount,
    autoPostEodAdjustment: settings.autoPostEodAdjustment,
    unmappedSalesCount: unmappedMappings[0]?.cnt ?? 0,
    existingSession: existingSessions[0] ?? null,
    items: itemsPreview,
  };
}

export type AutoApproveDecision = {
  autoApprove: boolean;
  reason: "OPENING_COUNT" | "AUTO_POST_ENABLED" | "WITHIN_TOLERANCE" | "REQUIRES_SUPERVISOR_REVIEW";
  exceededLinesCount: number;
};

/**
 * Industry-standard EOD auto-post policy:
 * - OPENING counts and orgs with autoPostEodAdjustment=true post immediately.
 * - Otherwise, if all lines are within varianceTolerancePct and varianceAlertAmount,
 *   auto-approve so actual stock = physical closing stock with zero friction.
 * - Any line exceeding tolerance or alert amount flags the session for supervisor review.
 */
export function shouldAutoApproveEodSession(params: {
  sessionType: "EOD" | "OPENING" | "AUDIT";
  autoPostEodAdjustment: boolean;
  varianceTolerancePct: number;
  varianceAlertAmount: number;
  lines: Array<{
    varianceQty: number;
    variancePct: number;
    varianceValue: number;
    status: "MATCHED" | "SHORTAGE" | "SURPLUS";
  }>;
}): AutoApproveDecision {
  const tolerancePct = Math.max(0, Number(params.varianceTolerancePct ?? 2));
  const alertAmount = Math.max(0, Number(params.varianceAlertAmount ?? 500));

  const exceededLinesCount = params.lines.filter((line) => {
    if (Math.abs(line.varianceQty) <= 0.001) return false;
    const pctExceeded = Math.abs(line.variancePct) > tolerancePct;
    const amtExceeded = alertAmount > 0 && Math.abs(line.varianceValue) > alertAmount;
    return pctExceeded || amtExceeded;
  }).length;

  if (params.sessionType === "OPENING") {
    return { autoApprove: true, reason: "OPENING_COUNT", exceededLinesCount };
  }
  if (params.autoPostEodAdjustment) {
    return { autoApprove: true, reason: "AUTO_POST_ENABLED", exceededLinesCount };
  }
  if (exceededLinesCount === 0) {
    return { autoApprove: true, reason: "WITHIN_TOLERANCE", exceededLinesCount: 0 };
  }
  return { autoApprove: false, reason: "REQUIRES_SUPERVISOR_REVIEW", exceededLinesCount };
}

export async function submitEodCountSession(params: {
  organizationId: string;
  locationId: string;
  businessDate?: string;
  sessionType?: "EOD" | "OPENING" | "AUDIT";
  userId: string;
  employeeId?: string | null;
  taskInstanceId?: string | null;
  notes?: string | null;
  skipPoQueueFeed?: boolean;
  entries: Array<{
    vendorItemId: string;
    physicalRawQty: number;
    physicalPrepQty?: number;
    reasonCode?: string | null;
    notes?: string | null;
  }>;
}) {
  const settings = await getEffectiveInventorySettings(params.organizationId, params.locationId);
  const businessDate =
    params.businessDate || computeBusinessDate(new Date(), settings.businessDayStartTime);
  const preview = await buildEodPreview({
    organizationId: params.organizationId,
    locationId: params.locationId,
    businessDate,
  });

  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: params.userId,
    preferredEmployeeId: params.employeeId,
  });

  const previewMap = new Map(preview.items.map((p) => [p.vendorItemId, p]));

  let matchedItems = 0;
  let shortageCount = 0;
  let surplusCount = 0;
  let totalShortageValue = 0;
  let totalSurplusValue = 0;

  const computedLines = params.entries
    .map((e) => {
      const meta = previewMap.get(e.vendorItemId);
      if (!meta) return null;

      const metrics = computeEodLineMetrics({
        openingQty: meta.openingQty,
        receiptQty: meta.receiptQty,
        transferInQty: meta.transferInQty,
        transferOutQty: meta.transferOutQty,
        wasteQty: meta.wasteQty,
        saleDeductionQty: meta.saleDeductionQty,
        adjustmentQty: meta.adjustmentQty,
        physicalRawQty: e.physicalRawQty,
        physicalPrepQty: e.physicalPrepQty ?? 0,
        prepUnitConversion: meta.prepUnitConversion,
        unitCost: meta.unitCost,
        tolerancePct: settings.varianceTolerancePct,
      });

      if (metrics.status === "MATCHED") matchedItems++;
      else if (metrics.status === "SHORTAGE") {
        shortageCount++;
        totalShortageValue += Math.abs(metrics.varianceValue);
      } else {
        surplusCount++;
        totalSurplusValue += Math.abs(metrics.varianceValue);
      }

      return { meta, input: e, metrics };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const session = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(stockCountSessions)
      .values({
        organizationId: params.organizationId,
        locationId: params.locationId,
        businessDate,
        sessionType: params.sessionType ?? "EOD",
        status: "SUBMITTED",
        submittedByUserId: params.userId,
        submittedByEmployeeId: employeeId,
        taskInstanceId: params.taskInstanceId ?? null,
        totalItems: computedLines.length,
        matchedItems,
        shortageCount,
        surplusCount,
        totalShortageValue: totalShortageValue.toFixed(2),
        totalSurplusValue: totalSurplusValue.toFixed(2),
        unmappedSalesCount: preview.unmappedSalesCount,
        blindCount: settings.blindEodCount,
        notes: params.notes ?? null,
      })
      .returning();

    if (computedLines.length > 0) {
      await tx.insert(stockCountLines).values(
        computedLines.map(({ meta, input, metrics }) => ({
          sessionId: created.id,
          itemId: meta.itemId,
          vendorItemId: meta.vendorItemId,
          itemName: meta.itemName,
          stockMode: meta.stockMode,
          unitOfMeasure: meta.unitOfMeasure,
          prepUnit: meta.prepUnit,
          prepUnitConversion: meta.prepUnitConversion !== null ? String(meta.prepUnitConversion) : null,
          openingQty: String(meta.openingQty),
          receiptQty: String(meta.receiptQty),
          transferInQty: String(meta.transferInQty),
          transferOutQty: String(meta.transferOutQty),
          wasteQty: String(meta.wasteQty),
          saleDeductionQty: String(meta.saleDeductionQty),
          expectedQty: String(metrics.expectedQty),
          physicalRawQty: String(input.physicalRawQty),
          physicalPrepQty: String(input.physicalPrepQty ?? 0),
          physicalQty: String(metrics.physicalQty),
          varianceQty: String(metrics.varianceQty),
          variancePct: String(metrics.variancePct),
          unitCost: String(meta.unitCost),
          varianceValue: String(metrics.varianceValue),
          status: metrics.status,
          reasonCode: input.reasonCode ?? null,
          notes: input.notes ?? null,
        })),
      );
    }

    return created;
  });

  // Unify with existing Purchasing PO Queue & Attendance Punch-Out Gate (enter stock once!)
  let poQueueFeed = null;
  if (!params.skipPoQueueFeed && (params.sessionType ?? "EOD") === "EOD") {
    try {
      const closingEntries = computedLines
        .filter((l) => Boolean(l.meta.itemId))
        .map((l) => ({
          itemId: l.meta.itemId!,
          closingStock: l.metrics.physicalQty,
          parLevel: l.meta.targetStock || l.meta.minStock,
          openPoQty: 0,
        }));

      poQueueFeed = await submitEodClosingStock({
        organizationId: params.organizationId,
        locationId: params.locationId,
        userId: params.userId,
        taskId: params.taskInstanceId ?? undefined,
        entries: closingEntries,
      });
    } catch (feedErr) {
      console.warn("PO Queue feed warning after EOD stock count:", feedErr);
    }
  }

  // Smart auto-post: auto-approve when OPENING, autoPostEodAdjustment=true, or all lines are within tolerance.
  // Large variances stay in SUBMITTED status so a supervisor can review & approve before posting to ledger.
  const autoApproveDecision = shouldAutoApproveEodSession({
    sessionType: params.sessionType ?? "EOD",
    autoPostEodAdjustment: settings.autoPostEodAdjustment,
    varianceTolerancePct: settings.varianceTolerancePct,
    varianceAlertAmount: settings.varianceAlertAmount,
    lines: computedLines.map((l) => l.metrics),
  });

  if (autoApproveDecision.autoApprove) {
    await reviewEodCountSession({
      organizationId: params.organizationId,
      locationId: params.locationId,
      sessionId: session.id,
      reviewerUserId: params.userId,
      action: "APPROVE",
    });
  }

  const detail = await getEodSessionDetail(params.organizationId, session.id);
  return {
    session: detail?.session ?? session,
    lines: detail?.lines ?? [],
    poQueueFeed,
    autoApproveDecision,
  };
}

/**
 * Bridges itemId-based kitchen closing stock submissions (/purchasing/eod-stock-close)
 * into the Inventory EOD Reconciliation engine so every closing count creates a variance
 * record and updates actual stock (auto-posting within tolerance or flagging huge variances).
 */
export async function submitEodCountByItemIds(params: {
  organizationId: string;
  locationId: string;
  userId: string;
  taskInstanceId?: string | null;
  businessDate?: string;
  notes?: string | null;
  entries: Array<{
    itemId: string;
    closingStock: number;
    reasonCode?: string | null;
    notes?: string | null;
  }>;
}) {
  if (params.entries.length === 0) return null;

  const preview = await buildEodPreview({
    organizationId: params.organizationId,
    locationId: params.locationId,
    businessDate: params.businessDate,
  });

  const itemToVendorItemId = new Map<string, string>();
  for (const row of preview.items) {
    if (row.itemId && !itemToVendorItemId.has(row.itemId)) {
      itemToVendorItemId.set(row.itemId, row.vendorItemId);
    }
  }

  const mappedEntries = params.entries
    .map((e) => {
      const vendorItemId = itemToVendorItemId.get(e.itemId);
      if (!vendorItemId) return null;
      return {
        vendorItemId,
        physicalRawQty: Math.max(0, Number(e.closingStock || 0)),
        physicalPrepQty: 0,
        reasonCode: e.reasonCode ?? null,
        notes: e.notes ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (mappedEntries.length === 0) {
    return null;
  }

  return submitEodCountSession({
    organizationId: params.organizationId,
    locationId: params.locationId,
    businessDate: params.businessDate ?? preview.businessDate,
    sessionType: "EOD",
    userId: params.userId,
    taskInstanceId: params.taskInstanceId ?? null,
    notes: params.notes ?? "Submitted from Kitchen EOD Stock Close",
    skipPoQueueFeed: true,
    entries: mappedEntries,
  });
}

export async function reviewEodCountSession(params: {
  organizationId: string;
  locationId: string;
  sessionId: string;
  reviewerUserId: string;
  action: "APPROVE" | "REJECT";
  rejectionReason?: string | null;
}) {
  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: params.reviewerUserId,
  });

  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(stockCountSessions)
      .where(
        and(
          eq(stockCountSessions.id, params.sessionId),
          eq(stockCountSessions.organizationId, params.organizationId),
          eq(stockCountSessions.locationId, params.locationId),
        ),
      )
      .limit(1);

    if (!session) throw new Error("EOD count session not found");
    if (session.status === "APPROVED") return { session, adjustedCount: 0, alreadyApproved: true };

    if (params.action === "REJECT") {
      const [rejected] = await tx
        .update(stockCountSessions)
        .set({
          status: "REJECTED",
          approvedByUserId: params.reviewerUserId,
          approvedAt: new Date(),
          rejectionReason: params.rejectionReason ?? "Rejected by supervisor",
          updatedAt: new Date(),
        })
        .where(eq(stockCountSessions.id, session.id))
        .returning();
      return { session: rejected, adjustedCount: 0, alreadyApproved: false };
    }

    const lines = await tx
      .select()
      .from(stockCountLines)
      .where(eq(stockCountLines.sessionId, session.id));

    let adjustedCount = 0;
    let totalShrinkageLoss = 0;

    if (employeeId) {
      for (const line of lines) {
        const variance = Number(line.varianceQty || 0);
        if (Math.abs(variance) < 0.0001) continue;

        const isOpening = session.sessionType === "OPENING";
        const eventType = isOpening ? "OPENING_STOCK" : "ADJUSTMENT";
        const unitCost = Number(line.unitCost || 0);

        const entry = await appendLedgerEntry(tx, {
          organizationId: session.organizationId,
          locationId: session.locationId,
          vendorItemId: line.vendorItemId,
          eventType,
          quantityChange: variance,
          recordedByEmployeeId: employeeId,
          referenceId: session.id,
          businessDate: session.businessDate,
          unitCost: unitCost > 0 ? unitCost : null,
          sourceType: isOpening ? "OPENING" : "EOD_COUNT",
          reasonCode: line.reasonCode || (isOpening ? "OPENING" : variance < 0 ? "EOD_SHORTAGE" : "EOD_SURPLUS"),
          notes: `EOD ${session.businessDate}: Expected ${line.expectedQty}, Physical ${line.physicalQty} ${line.unitOfMeasure}`,
        });

        await tx
          .update(stockCountLines)
          .set({ ledgerEntryId: entry.id })
          .where(eq(stockCountLines.id, line.id));

        if (!isOpening && variance < 0 && unitCost > 0) {
          totalShrinkageLoss += Math.abs(variance) * unitCost;
        }
        adjustedCount++;
      }
    }

    const [approved] = await tx
      .update(stockCountSessions)
      .set({
        status: "APPROVED",
        approvedByUserId: params.reviewerUserId,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(stockCountSessions.id, session.id))
      .returning();

    if (totalShrinkageLoss > 0) {
      try {
        await processAccountingEvent({
          organizationId: session.organizationId,
          locationId: session.locationId,
          triggeredByUserId: params.reviewerUserId,
          sourceModule: "SYSTEM",
          sourceReferenceId: session.id,
          entryDate: new Date(),
          narration: `EOD Stock Reconciliation Shortage (${session.businessDate})`,
          lines: [
            {
              mappingType: "SYSTEM_DEFAULT",
              sourceReferenceId: "INVENTORY_SHRINKAGE_EXPENSE",
              amount: totalShrinkageLoss,
              isDebit: true,
              narration: "EOD stock shortage write-off",
            },
            {
              mappingType: "SYSTEM_DEFAULT",
              sourceReferenceId: "INVENTORY_ASSET",
              amount: totalShrinkageLoss,
              isDebit: false,
              narration: "Stock balance adjustment",
            },
          ],
        });
      } catch (err) {
        console.warn("EOD finance event warning:", err instanceof Error ? err.message : err);
      }
    }

    return { session: approved, adjustedCount, alreadyApproved: false };
  });
}

export async function listEodSessions(organizationId: string, locationId: string, limit = 30) {
  return db
    .select()
    .from(stockCountSessions)
    .where(
      and(
        eq(stockCountSessions.organizationId, organizationId),
        eq(stockCountSessions.locationId, locationId),
      ),
    )
    .orderBy(desc(stockCountSessions.businessDate), desc(stockCountSessions.createdAt))
    .limit(limit);
}

export async function getEodSessionDetail(organizationId: string, sessionId: string) {
  const [session] = await db
    .select()
    .from(stockCountSessions)
    .where(and(eq(stockCountSessions.id, sessionId), eq(stockCountSessions.organizationId, organizationId)))
    .limit(1);

  if (!session) return null;

  const lines = await db
    .select()
    .from(stockCountLines)
    .where(eq(stockCountLines.sessionId, session.id))
    .orderBy(stockCountLines.itemName);

  return { session, lines };
}
