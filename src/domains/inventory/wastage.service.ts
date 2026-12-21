import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { items, vendorItems, wastageLogs, type WastageReasonCode } from "@/db/schema";
import {
  appendLedgerEntry,
  computeBusinessDate,
  resolveEmployeeIdForLocation,
} from "./ledger-core";
import { getEffectiveInventorySettings } from "./settings.service";
import { processAccountingEvent } from "@/domains/finance/event-engine";

function mapReasonToEventType(reason: WastageReasonCode) {
  switch (reason) {
    case "DAMAGE":
      return "DAMAGE" as const;
    case "EXPIRY":
      return "EXPIRY" as const;
    case "STAFF_MEAL":
      return "STAFF_MEAL" as const;
    case "PILFERAGE":
      return "SHRINKAGE" as const;
    default:
      return "WASTE" as const;
  }
}

export async function recordWastageLog(params: {
  organizationId: string;
  locationId: string;
  vendorItemId: string;
  quantity: number;
  reasonCode: WastageReasonCode;
  notes?: string | null;
  evidenceUrl?: string | null;
  businessDate?: string | null;
  userId: string;
  employeeId?: string | null;
}) {
  const settings = await getEffectiveInventorySettings(params.organizationId, params.locationId);
  const businessDate =
    params.businessDate || computeBusinessDate(new Date(), settings.businessDayStartTime);

  const [vItem] = await db
    .select({
      id: vendorItems.id,
      itemId: vendorItems.itemId,
      itemName: vendorItems.itemName,
      unitOfMeasure: vendorItems.unitOfMeasure,
      lastRate: vendorItems.lastRate,
      currentPrice: items.currentPrice,
    })
    .from(vendorItems)
    .leftJoin(items, eq(vendorItems.itemId, items.id))
    .where(
      and(
        eq(vendorItems.id, params.vendorItemId),
        eq(vendorItems.organizationId, params.organizationId),
        eq(vendorItems.locationId, params.locationId),
      ),
    )
    .limit(1);

  if (!vItem) throw new Error("Vendor item not found at this branch");

  const employeeId = await resolveEmployeeIdForLocation({
    organizationId: params.organizationId,
    locationId: params.locationId,
    userId: params.userId,
    preferredEmployeeId: params.employeeId,
  });
  if (!employeeId) throw new Error("No employee profile found at this location");

  const unitCost = Number(vItem.lastRate || vItem.currentPrice || 0);
  const totalValue = Number((params.quantity * unitCost).toFixed(2));
  const autoApprove = totalValue <= settings.requireWasteApprovalAboveAmount;

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(wastageLogs)
      .values({
        organizationId: params.organizationId,
        locationId: params.locationId,
        businessDate,
        itemId: vItem.itemId,
        vendorItemId: vItem.id,
        itemName: vItem.itemName,
        unitOfMeasure: vItem.unitOfMeasure,
        quantity: params.quantity.toFixed(4),
        unitCost: unitCost.toFixed(2),
        totalValue: totalValue.toFixed(2),
        reasonCode: params.reasonCode,
        notes: params.notes ?? null,
        evidenceUrl: params.evidenceUrl ?? null,
        status: autoApprove ? "APPROVED" : "PENDING_APPROVAL",
        recordedByEmployeeId: employeeId,
        recordedByUserId: params.userId,
        ...(autoApprove ? { approvedByUserId: params.userId, approvedAt: new Date() } : {}),
      })
      .returning();

    if (autoApprove) {
      const ledgerEntry = await appendLedgerEntry(tx, {
        organizationId: params.organizationId,
        locationId: params.locationId,
        vendorItemId: vItem.id,
        eventType: mapReasonToEventType(params.reasonCode),
        quantityChange: -Math.abs(params.quantity),
        recordedByEmployeeId: employeeId,
        referenceId: created.id,
        businessDate,
        unitCost: unitCost > 0 ? unitCost : null,
        sourceType: "WASTAGE",
        reasonCode: params.reasonCode,
        notes: params.notes || `Wastage [${params.reasonCode}] - ${vItem.itemName}`,
        allowNegativeStock: settings.allowNegativeStock,
      });

      const [updated] = await tx
        .update(wastageLogs)
        .set({ ledgerEntryId: ledgerEntry.id })
        .where(eq(wastageLogs.id, created.id))
        .returning();

      if (totalValue > 0) {
        try {
          await processAccountingEvent({
            organizationId: params.organizationId,
            locationId: params.locationId,
            triggeredByUserId: params.userId,
            sourceModule: "SYSTEM",
            sourceReferenceId: created.id,
            entryDate: new Date(),
            narration: `Wastage [${params.reasonCode}] - ${vItem.itemName}`,
            lines: [
              { mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INVENTORY_SHRINKAGE_EXPENSE", amount: totalValue, isDebit: true, narration: params.reasonCode },
              { mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INVENTORY_ASSET", amount: totalValue, isDebit: false, narration: "Stock reduction" },
            ],
          });
        } catch (err) {
          console.warn("Wastage finance event warning:", err instanceof Error ? err.message : err);
        }
      }
      return updated;
    }

    return created;
  });
}

export async function reviewWastageLog(params: {
  organizationId: string;
  locationId: string;
  logId: string;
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
    const [log] = await tx
      .select()
      .from(wastageLogs)
      .where(
        and(
          eq(wastageLogs.id, params.logId),
          eq(wastageLogs.organizationId, params.organizationId),
          eq(wastageLogs.locationId, params.locationId),
        ),
      )
      .limit(1);

    if (!log) throw new Error("Wastage log not found");
    if (log.status !== "PENDING_APPROVAL") return log;

    if (params.action === "REJECT") {
      const [rejected] = await tx
        .update(wastageLogs)
        .set({
          status: "REJECTED",
          approvedByUserId: params.reviewerUserId,
          approvedAt: new Date(),
          rejectionReason: params.rejectionReason ?? "Rejected by manager",
          updatedAt: new Date(),
        })
        .where(eq(wastageLogs.id, log.id))
        .returning();
      return rejected;
    }

    let ledgerEntryId: string | null = null;
    if (employeeId) {
      const entry = await appendLedgerEntry(tx, {
        organizationId: log.organizationId,
        locationId: log.locationId,
        vendorItemId: log.vendorItemId,
        eventType: mapReasonToEventType(log.reasonCode),
        quantityChange: -Math.abs(Number(log.quantity)),
        recordedByEmployeeId: employeeId,
        referenceId: log.id,
        businessDate: log.businessDate,
        unitCost: Number(log.unitCost || 0) || null,
        sourceType: "WASTAGE",
        reasonCode: log.reasonCode,
        notes: log.notes || `Approved wastage [${log.reasonCode}] - ${log.itemName}`,
      });
      ledgerEntryId = entry.id;
    }

    const [approved] = await tx
      .update(wastageLogs)
      .set({
        status: "APPROVED",
        approvedByUserId: params.reviewerUserId,
        approvedAt: new Date(),
        ledgerEntryId,
        updatedAt: new Date(),
      })
      .where(eq(wastageLogs.id, log.id))
      .returning();

    return approved;
  });
}

export async function listWastageLogs(organizationId: string, locationId: string, limit = 100) {
  return db
    .select()
    .from(wastageLogs)
    .where(and(eq(wastageLogs.organizationId, organizationId), eq(wastageLogs.locationId, locationId)))
    .orderBy(desc(wastageLogs.businessDate), desc(wastageLogs.createdAt))
    .limit(limit);
}
