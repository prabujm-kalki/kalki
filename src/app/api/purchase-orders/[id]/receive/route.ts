import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  inventoryLedger,
  items,
  purchaseOrderLines,
  purchaseOrders,
  purchaseRoutingConfigs,
  vendorItems,
} from "@/db/schema";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  appendLedgerEntry,
  computeBusinessDate,
  getLocationBusinessDayStartTime,
  resolveEmployeeIdForLocation,
} from "@/domains/inventory/ledger-core";
import { resolveGrnStockConversion } from "@/domains/inventory/uom";
import { eq, and } from "drizzle-orm";
import { promises as fs } from "fs";
import path from "path";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    let receivedLines: any[] = [];
    let processOwnerAttachments: string[] | null = null;

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = await req.json();
      receivedLines = body.receivedLines;
      if (body.processOwnerAttachments) {
        processOwnerAttachments = body.processOwnerAttachments;
      }
    } else {
      const formData = await req.formData();
      const receivedLinesStr = formData.get("receivedLines");
      if (receivedLinesStr && typeof receivedLinesStr === "string") {
        receivedLines = JSON.parse(receivedLinesStr);
      }

      const proofFile = formData.get("processOwnerProof") as File | null;
      if (proofFile && proofFile.size > 0) {
        const uploadDir = path.join(process.cwd(), "public", "uploads", "process_owner");
        await fs.mkdir(uploadDir, { recursive: true });

        const fileExt = proofFile.name.split(".").pop();
        const fileName = `${id}_${Date.now()}.${fileExt}`;
        const filePath = path.join(uploadDir, fileName);

        const buffer = Buffer.from(await proofFile.arrayBuffer());
        await fs.writeFile(filePath, buffer);

        processOwnerAttachments = [`/uploads/process_owner/${fileName}`];
      }
    }

    if (!Array.isArray(receivedLines) || receivedLines.length === 0) {
      return NextResponse.json({ error: "Invalid payload format" }, { status: 400 });
    }

    const [po] = await db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, id));

    if (!po) {
      return NextResponse.json({ error: "PO not found" }, { status: 404 });
    }

    const recordedByEmployeeId = await resolveEmployeeIdForLocation({
      organizationId: po.organizationId,
      locationId: po.locationId,
      userId: user.id,
    });
    const startTime = await getLocationBusinessDayStartTime(po.organizationId, po.locationId);
    const businessDate = computeBusinessDate(new Date(), startTime);

    const allZero = receivedLines.every((l: any) => Number(l.receivedQuantity || 0) === 0);

    const result = await db.transaction(async (tx) => {
      let receiptsPosted = 0;

      for (const line of receivedLines) {
        let status = "PENDING";
        const rQty = Number(line.receivedQuantity || 0);
        const oQty = Number(line.orderedQuantity || 0);

        if (rQty === 0) status = "NOT_RECEIVED";
        else if (rQty === oQty) status = "OK";
        else status = "MODIFIED";

        const [poLine] = await tx
          .update(purchaseOrderLines)
          .set({
            receivedQuantity: rQty.toString(),
            receivingStatus: status,
          })
          .where(and(eq(purchaseOrderLines.id, line.id), eq(purchaseOrderLines.poId, po.id)))
          .returning();

        // Post RECEIPT to inventory_ledger idempotently for trackable items
        if (poLine && rQty > 0 && recordedByEmployeeId) {
          const [itemMeta] = await tx
            .select({
              id: items.id,
              nameEn: items.nameEn,
              unit: items.unit,
              purchaseUnit: items.purchaseUnit,
              purchaseUnitConversion: items.purchaseUnitConversion,
              currentPrice: items.currentPrice,
              isTrackable: items.isTrackable,
              isInventoryTracked: items.isInventoryTracked,
              itemType: items.itemType,
            })
            .from(items)
            .where(eq(items.id, poLine.itemId))
            .limit(1);

          if (
            itemMeta &&
            itemMeta.isTrackable !== false &&
            itemMeta.isInventoryTracked !== false &&
            itemMeta.itemType !== "EXPENSE"
          ) {
            let [vItem] = await tx
              .select()
              .from(vendorItems)
              .where(
                and(
                  eq(vendorItems.organizationId, po.organizationId),
                  eq(vendorItems.locationId, po.locationId),
                  eq(vendorItems.vendorId, po.vendorId),
                  eq(vendorItems.itemId, poLine.itemId),
                ),
              )
              .limit(1);

            if (!vItem) {
              const [anyVi] = await tx
                .select()
                .from(vendorItems)
                .where(
                  and(
                    eq(vendorItems.organizationId, po.organizationId),
                    eq(vendorItems.locationId, po.locationId),
                    eq(vendorItems.itemId, poLine.itemId),
                    eq(vendorItems.isActive, true),
                  ),
                )
                .limit(1);
              if (anyVi) {
                vItem = anyVi;
              } else {
                const [newVi] = await tx
                  .insert(vendorItems)
                  .values({
                    organizationId: po.organizationId,
                    locationId: po.locationId,
                    vendorId: po.vendorId,
                    itemId: poLine.itemId,
                    itemName: itemMeta.nameEn,
                    unitOfMeasure: itemMeta.unit,
                    lastRate: poLine.verifiedUnitRate || poLine.unitRate || itemMeta.currentPrice,
                    isActive: true,
                  })
                  .returning();
                vItem = newVi;
              }
            }

            const [existingLedger] = await tx
              .select({ id: inventoryLedger.id })
              .from(inventoryLedger)
              .where(
                and(
                  eq(inventoryLedger.organizationId, po.organizationId),
                  eq(inventoryLedger.locationId, po.locationId),
                  eq(inventoryLedger.referenceId, po.id),
                  eq(inventoryLedger.vendorItemId, vItem.id),
                  eq(inventoryLedger.eventType, "RECEIPT"),
                ),
              )
              .limit(1);

            if (!existingLedger) {
              const unitCost = Number(
                poLine.verifiedUnitRate || poLine.unitRate || vItem.lastRate || itemMeta.currentPrice || 0,
              );
              if (unitCost > 0) {
                await tx
                  .update(vendorItems)
                  .set({ lastRate: unitCost.toFixed(2), isActive: true, updatedAt: new Date() })
                  .where(eq(vendorItems.id, vItem.id));
              }

              const conv = resolveGrnStockConversion({
                receivedOrderQty: rQty,
                orderUnitRate: unitCost,
                receivedStockQty: line.receivedStockQuantity,
                baseUnit: itemMeta.unit,
                purchaseUnit: itemMeta.purchaseUnit,
                purchaseUnitConversion: itemMeta.purchaseUnitConversion,
              });

              if (conv.stockQty > 0) {
                const poLabel = po.poNumber || po.id.slice(0, 8);
                const grnNotes = conv.requiresDualUnit
                  ? `PO Receipt (GRN): ${poLabel} (${rQty} ${conv.orderUnit} → ${conv.stockQty} ${conv.baseUnit})`
                  : `PO Receipt (GRN): ${poLabel}`;

                await appendLedgerEntry(tx, {
                  organizationId: po.organizationId,
                  locationId: po.locationId,
                  vendorItemId: vItem.id,
                  eventType: "RECEIPT",
                  quantityChange: conv.stockQty,
                  recordedByEmployeeId,
                  referenceId: po.id,
                  businessDate,
                  unitCost: conv.stockUnitCost > 0 ? conv.stockUnitCost : null,
                  sourceType: "PO_GRN",
                  notes: grnNotes,
                });
                receiptsPosted++;
              }
            }
          }
        }
      }

      const [config] = await tx
        .select()
        .from(purchaseRoutingConfigs)
        .where(
          and(
            eq(purchaseRoutingConfigs.organizationId, po.organizationId),
            eq(purchaseRoutingConfigs.locationId, po.locationId),
          ),
        )
        .limit(1);

      const updateData: any = {
        status: allZero ? "cancelled" : "received",
        receivedByUserId: user.id,
        cashierBillAmount: allZero ? "0" : po.cashierBillAmount,
        updatedAt: new Date(),
      };

      if (!allZero && config && config.targetRoleId) {
        updateData.billReviewRoleId = config.targetRoleId;
      }

      if (processOwnerAttachments) {
        updateData.processOwnerAttachments = processOwnerAttachments;
      }

      await tx.update(purchaseOrders).set(updateData).where(eq(purchaseOrders.id, id));

      return { receiptsPosted };
    });

    try {
      revalidatePath("/");
      revalidatePath("/purchasing/dashboard");
    } catch {
      // Ignore revalidation errors in non-request contexts
    }

    return NextResponse.json({
      message: allZero
        ? "Purchase Order marked as Cancelled (0 items received)"
        : `Goods receipt processed successfully (${result.receiptsPosted} item(s) posted to inventory)`,
      status: allZero ? "cancelled" : "received",
      receiptsPosted: result.receiptsPosted,
    });
  } catch (error: any) {
    console.error("Error receiving PO:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 },
    );
  }
}
