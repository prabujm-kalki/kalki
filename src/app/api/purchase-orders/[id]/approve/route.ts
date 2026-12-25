import { NextResponse } from "next/server";
import { db } from "@/db";
import { purchaseOrders, purchaseOrderLines, vendorItems, approvalLimits, vendors, organizations, items } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuthenticatedUser } from "@/lib/authorization";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const user = await requireAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [currentPo] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, resolvedParams.id));
    if (!currentPo) {
      return NextResponse.json({ error: "Purchase Order not found" }, { status: 404 });
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    
    const action = body?.action || 'accept';
    let nextStatus = 'approved';
    let finalTotalAmount = Number(currentPo.totalAmount || 0);
    let finalCashierBillAmount = currentPo.cashierBillAmount;
    let newLinesToInsert: any[] = [];
    const hasLineChanges = body && body.lines && Array.isArray(body.lines);

    if (action === 'reject' || action === 'cancel') {
      nextStatus = action === 'cancel' ? 'cancelled' : 'rejected';
    } else if (currentPo.status === 'audited') {
      if (action === 'return') nextStatus = 'pending_receipt';
      else nextStatus = 'accounts_pending';
      finalTotalAmount = Number(currentPo.totalAmount || 0);
    }

    if (hasLineChanges) {
      const hasInvalidItem = body.lines.some((l: any) => !l.itemId);
      if (hasInvalidItem) return NextResponse.json({ error: "Missing itemId in payload" }, { status: 400 });

      const isApprovingOrder = action !== 'reject' && action !== 'cancel' && action !== 'return' && currentPo.status !== 'audited';
      if (isApprovingOrder) {
        const hasPositiveQty = body.lines.some((l: any) => Number(l.orderedQuantity || 0) > 0);
        if (!hasPositiveQty) {
          return NextResponse.json(
            { error: "Cannot approve a Purchase Order with zero ordered items. Enter at least one quantity greater than 0 or reject/cancel the PO." },
            { status: 400 }
          );
        }
      }
      
      let newTotal = 0;
      
      newLinesToInsert = body.lines.map((l: any) => {
        const qty = currentPo.status === 'audited' ? l.receivedQuantity : l.orderedQuantity;
        newTotal += (Number(qty || 0) * Number(l.unitRate || 0)) || 0;
        return {
          poId: resolvedParams.id,
          itemId: l.itemId,
          orderedQuantity: String(l.orderedQuantity || 0),
          receivedQuantity: l.receivedQuantity != null ? String(l.receivedQuantity) : (currentPo.status === 'audited' ? String(l.orderedQuantity || 0) : null), 
          unitRate: String(l.unitRate || 0)
        };
      });
      
      if (currentPo.status === 'audited' && newTotal > 0) {
        finalCashierBillAmount = newTotal.toString();
      } else if (currentPo.status !== 'audited') {
        finalTotalAmount = newTotal;
      }
    } else if (action !== 'reject' && action !== 'cancel' && action !== 'return' && currentPo.status !== 'audited') {
      const existingLines = await db
        .select({ orderedQuantity: purchaseOrderLines.orderedQuantity })
        .from(purchaseOrderLines)
        .where(eq(purchaseOrderLines.poId, resolvedParams.id));
      const hasPositiveQty = existingLines.some((l) => Number(l.orderedQuantity || 0) > 0);
      if (!hasPositiveQty) {
        return NextResponse.json(
          { error: "Cannot approve a Purchase Order with zero ordered items. Enter at least one quantity greater than 0 or reject/cancel the PO." },
          { status: 400 }
        );
      }
    }

    let nextReviewRoleId = currentPo.reviewRoleId;

    // --- APPROVAL LIMITS LOGIC ---
    if (action !== 'reject' && action !== 'cancel' && (currentPo.status === 'draft' || currentPo.status === 'pending_review')) {
      if (currentPo.status === 'pending_review' && currentPo.cashierBillAmount) {
        // This was escalated from the Cashier Bill Audit phase!
        nextStatus = 'accounts_pending';
      } else {
        // PO Approval Phase or Draft Phase: Check if current reviewer's limit is sufficient
        let roleToCheck = currentPo.status === 'draft' ? currentPo.processOwnerRoleId : currentPo.reviewRoleId;
        
        if (roleToCheck) {
          let checkingRoleId: string | null = roleToCheck;
          let finalRoleId: string | null = null;
          let requiresEscalation = false;
          const { businessRoles } = await import('@/db/schema');
  
          while (checkingRoleId) {
            const [limitRecord] = await db.select().from(approvalLimits).where(
              and(
                eq(approvalLimits.organizationId, currentPo.organizationId),
                eq(approvalLimits.roleId, checkingRoleId),
                eq(approvalLimits.module, 'purchase_orders'),
                eq(approvalLimits.isActive, true)
              )
            );
  
            if (limitRecord && limitRecord.maxLimit !== null) {
              if (finalTotalAmount > Number(limitRecord.maxLimit)) {
                // Limit exceeded for this role, must escalate
                requiresEscalation = true;
                const [roleInfo] = await db.select().from(businessRoles).where(eq(businessRoles.id, checkingRoleId));
                
                if (roleInfo && roleInfo.reportsToRoleId) {
                  checkingRoleId = roleInfo.reportsToRoleId;
                } else {
                  // Reached top of hierarchy but limit is still insufficient, escalate to System Owner
                  checkingRoleId = null;
                  finalRoleId = null;
                  break; // break out of while
                }
              } else {
                // Limit is sufficient for this role
                finalRoleId = checkingRoleId;
                break; // break out of while
              }
            } else {
              // No limit configured (meaning unlimited), sufficient
              finalRoleId = checkingRoleId;
              break; // break out of while
            }
          }
  
          if (requiresEscalation) {
            nextReviewRoleId = finalRoleId;
            nextStatus = 'pending_review';
          } else {
            nextStatus = 'approved';
          }
        } else {
          // If reviewRoleId is null, it's being approved by the System Owner (infinite limit)
          nextStatus = 'approved';
        }
      }
    }

    // Apply DB updates
    if (hasLineChanges) {
      await db.delete(purchaseOrderLines).where(eq(purchaseOrderLines.poId, resolvedParams.id));
      if (newLinesToInsert.length > 0) {
        await db.insert(purchaseOrderLines).values(newLinesToInsert);
        
        if (nextStatus === 'completed') {
          for (const line of newLinesToInsert) {
            if (Number(line.unitRate) > 0) {
              await db.update(vendorItems)
                .set({ lastRate: line.unitRate, updatedAt: new Date() })
                .where(and(eq(vendorItems.vendorId, currentPo.vendorId), eq(vendorItems.itemId, line.itemId)));
            }
          }
        }
      }
    }
    
    const [updatedPo] = await db
      .update(purchaseOrders)
      .set({ 
        status: nextStatus as any, 
        reviewRoleId: nextReviewRoleId,
        totalAmount: finalTotalAmount.toString(),
        cashierBillAmount: finalCashierBillAmount,
        approvedByUserId: user.id,
        updatedAt: new Date() 
      })
      .where(eq(purchaseOrders.id, resolvedParams.id))
      .returning();

    // Fetch vendor and organization whatsapp details for immediate client dispatch
    const [vendorRec] = await db
      .select({
        name: vendors.name,
        contactDetails: vendors.contactDetails,
        poDeliveryMethod: vendors.poDeliveryMethod,
        poWhatsappPreference: vendors.poWhatsappPreference,
      })
      .from(vendors)
      .where(eq(vendors.id, currentPo.vendorId));

    const [orgRec] = await db
      .select({ 
        whatsappPoTemplate: organizations.whatsappPoTemplate,
        whatsappDispatchMode: organizations.whatsappDispatchMode,
        whatsappContentFormat: organizations.whatsappContentFormat,
      })
      .from(organizations)
      .where(eq(organizations.id, currentPo.organizationId));

    const finalLines = await db
      .select({
        itemId: purchaseOrderLines.itemId,
        itemName: items.nameEn,
        orderedQuantity: purchaseOrderLines.orderedQuantity,
        unitOfMeasure: items.purchaseUnit,
        unitRate: purchaseOrderLines.unitRate,
      })
      .from(purchaseOrderLines)
      .leftJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .where(eq(purchaseOrderLines.poId, resolvedParams.id));
    
    return NextResponse.json({ 
      success: true, 
      po: updatedPo,
      vendor: vendorRec || null,
      whatsappPoTemplate: orgRec?.whatsappPoTemplate || null,
      whatsappDispatchMode: orgRec?.whatsappDispatchMode || "WEB_LINK_POPUP",
      whatsappContentFormat: orgRec?.whatsappContentFormat || "TEXT_AND_PDF_LINK",
      lines: finalLines || []
    });
  } catch (error) {
    console.error("Failed to approve PO:", error);
    return NextResponse.json({ error: "Failed to approve PO" }, { status: 500 });
  }
}
