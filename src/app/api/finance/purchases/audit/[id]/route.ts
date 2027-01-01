import { NextResponse } from 'next/server';
import { db } from '@/db';
import { purchaseOrders, purchaseOrderLines, locationRoleAssignments, organizationRoleAssignments } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { requireAuthenticatedUser, loadAuthorizationGrants } from "@/lib/authorization";
import { calculateDiscount, type DiscountType } from "@/lib/discount";
import fs from 'fs/promises';
import path from 'path';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireAuthenticatedUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { id } = await params;

  const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  if (!po) return NextResponse.json({ error: "PO not found" }, { status: 404 });

  if (po.billReviewRoleId) {
    const grants = await loadAuthorizationGrants(user.id);
    if (!grants.isOwner) {
      const roleCheck = await db.select().from(locationRoleAssignments).where(
        and(
          eq(locationRoleAssignments.userId, user.id),
          eq(locationRoleAssignments.locationId, po.locationId),
          eq(locationRoleAssignments.roleId, po.billReviewRoleId)
        )
      ).limit(1);

      if (roleCheck.length === 0) {
        const orgRoleCheck = await db.select().from(organizationRoleAssignments).where(
          and(
            eq(organizationRoleAssignments.userId, user.id),
            eq(organizationRoleAssignments.organizationId, po.organizationId),
            eq(organizationRoleAssignments.roleId, po.billReviewRoleId)
          )
        ).limit(1);

        if (orgRoleCheck.length === 0) {
          return NextResponse.json({ error: "Unauthorized: You are not assigned as the Bill Reviewer for this job" }, { status: 403 });
        }
      }
    }
  }

  try {
    const formData = await request.formData();
    
    const verifiedBillAmount = formData.get('verifiedBillAmount') as string;
    const grossBillAmountStr = formData.get('grossBillAmount') as string | null;
    const discountTypeRaw = (formData.get('discountType') as string | null) || 'fixed';
    const discountValueStr = formData.get('discountValue') as string | null;
    const paymentMethod = formData.get('paymentMethod') as string;
    const notes = formData.get('notes') as string;
    const linesStr = formData.get('lines') as string;
    const billFile = formData.get('billFile') as File;

    if (!verifiedBillAmount || !linesStr) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const discountType: DiscountType = discountTypeRaw === 'percent' ? 'percent' : 'fixed';
    const hasDiscount = discountValueStr !== null && discountValueStr !== '' && Number(discountValueStr) > 0;
    const discountCalc = hasDiscount
      ? calculateDiscount(grossBillAmountStr || verifiedBillAmount, discountType, discountValueStr)
      : null;

    if (discountCalc && !discountCalc.isValid) {
      return NextResponse.json({ error: discountCalc.error || "Invalid discount" }, { status: 400 });
    }

    const effectiveBillAmount = discountCalc ? discountCalc.netAmount.toString() : verifiedBillAmount;
    
    if (po.status !== 'audited' && !billFile) {
      return NextResponse.json({ error: "Missing bill file" }, { status: 400 });
    }

    let fileUrl: string | undefined;
    if (billFile) {
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await fs.mkdir(uploadDir, { recursive: true });
      
      const buffer = Buffer.from(await billFile.arrayBuffer());
      const filename = `${Date.now()}-${billFile.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const filePath = path.join(uploadDir, filename);
      await fs.writeFile(filePath, buffer);
      fileUrl = `/uploads/${filename}`;
    }

    const lines = JSON.parse(linesStr);

    // Run updates in a transaction
    await db.transaction(async (tx) => {
      let nextStatus = 'accounts_pending';
      let nextBillReviewRoleId = po.billReviewRoleId;

      // Limit checking for escalation
      // Get the role of the user performing the action
      let currentRoleId = po.billReviewRoleId;
      
      const { approvalLimits, businessRoles, locationRoleAssignments, organizationRoleAssignments } = await import('@/db/schema');
      
      if (!currentRoleId) {
        // If not explicitly assigned, find the user's active role for this location/org
        const locRole = await tx.select().from(locationRoleAssignments).where(
          and(eq(locationRoleAssignments.userId, user.id), eq(locationRoleAssignments.locationId, po.locationId))
        ).limit(1);
        
        if (locRole.length > 0) {
          currentRoleId = locRole[0].roleId;
        } else {
          const orgRole = await tx.select().from(organizationRoleAssignments).where(
            and(eq(organizationRoleAssignments.userId, user.id), eq(organizationRoleAssignments.organizationId, po.organizationId))
          ).limit(1);
          if (orgRole.length > 0) currentRoleId = orgRole[0].roleId;
        }
      }

      if (currentRoleId) {
        let checkingRoleId: string | null = currentRoleId;
        let finalRoleId: string | null = null;
        let requiresEscalation = false;
        
        while (checkingRoleId) {
          const limitCheck = await tx.select().from(approvalLimits).where(
            and(
              eq(approvalLimits.organizationId, po.organizationId),
              eq(approvalLimits.roleId, checkingRoleId),
              eq(approvalLimits.module, 'purchase_orders'),
              eq(approvalLimits.isActive, true)
            )
          ).limit(1);

          if (limitCheck.length > 0 && limitCheck[0].maxLimit !== null) {
            if (parseFloat(effectiveBillAmount) > parseFloat(limitCheck[0].maxLimit)) {
              // Limit exceeded for this role, must escalate
              requiresEscalation = true;
              const roleInfo = await tx.select().from(businessRoles).where(eq(businessRoles.id, checkingRoleId)).limit(1);
              
              if (roleInfo.length > 0 && roleInfo[0].reportsToRoleId) {
                // Move up the hierarchy
                checkingRoleId = roleInfo[0].reportsToRoleId;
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
          nextBillReviewRoleId = finalRoleId;
          nextStatus = 'audited'; // Escalated bill approval
        } else {
          // Within cashier limit! Auto-process invoice or close if zero amount
          const billNum = parseFloat(effectiveBillAmount || '0');
          if (billNum <= 0) {
            nextStatus = 'cancelled';
          } else {
            nextStatus = 'completed';
          }
        }
      } else {
        const billNum = parseFloat(effectiveBillAmount || '0');
        if (billNum <= 0) {
          nextStatus = 'cancelled';
        } else {
          nextStatus = 'completed';
        }
      }

      const existingAttachments = (po.cashierAttachments && typeof po.cashierAttachments === 'object' && !Array.isArray(po.cashierAttachments))
        ? (po.cashierAttachments as Record<string, any>)
        : {};
      const nextAttachments: Record<string, any> = {
        ...existingAttachments,
        ...(notes ? { notes } : {}),
        ...(fileUrl ? { fileUrl } : {}),
        ...(discountCalc && discountCalc.discountAmount > 0
          ? {
              discount: {
                type: discountCalc.discountType,
                value: discountCalc.discountValue,
                amount: discountCalc.discountAmount,
                grossBillAmount: discountCalc.grossAmount,
                netBillAmount: discountCalc.netAmount,
              },
            }
          : {}),
      };

      // 1. Update purchase order status and cashier fields
      await tx.update(purchaseOrders)
        .set({
          status: nextStatus as any, 
          billReviewRoleId: nextBillReviewRoleId,
          cashierBillAmount: effectiveBillAmount,
          cashierPaymentMethod: paymentMethod || po.paymentMethod || 'cash',
          cashierAttachments: Object.keys(nextAttachments).length > 0 ? nextAttachments : po.cashierAttachments,
          updatedAt: new Date(),
        })
        .where(eq(purchaseOrders.id, id));

      // 2. Update lines and catalog tier prices if provided
      for (const line of lines) {
        if (line.id) {
          const lineUpdate: { receivedQuantity?: string | null; unitRate?: string } = {};

          if (line.receivedQuantity === null || line.receivedQuantity === "") {
            lineUpdate.receivedQuantity = null;
          } else if (line.receivedQuantity !== undefined) {
            const parsedQty = Number(line.receivedQuantity);
            if (!Number.isFinite(parsedQty)) {
              throw new Error(`Invalid receivedQuantity for line ${line.id}`);
            }
            lineUpdate.receivedQuantity = String(line.receivedQuantity);
          }

          if (line.unitRate !== undefined && line.unitRate !== null && line.unitRate !== "") {
            const parsedRate = Number(line.unitRate);
            if (!Number.isFinite(parsedRate)) {
              throw new Error(`Invalid unitRate for line ${line.id}`);
            }
            lineUpdate.unitRate = String(line.unitRate);
          }

          if (Object.keys(lineUpdate).length > 0) {
            await tx.update(purchaseOrderLines)
              .set(lineUpdate)
              .where(eq(purchaseOrderLines.id, line.id));
          }
        }

        // If auditor updated selling tiers for the item, persist to master catalog
        if (line.itemId && line.tierPrices && typeof line.tierPrices === 'object') {
          const { items } = await import('@/db/schema');
          const cleanTiers: any = {};
          if (line.tierPrices.tier1 !== undefined && line.tierPrices.tier1 !== "") cleanTiers.tier1 = Number(line.tierPrices.tier1);
          if (line.tierPrices.tier2 !== undefined && line.tierPrices.tier2 !== "") cleanTiers.tier2 = Number(line.tierPrices.tier2);
          if (line.tierPrices.tier3 !== undefined && line.tierPrices.tier3 !== "") cleanTiers.tier3 = Number(line.tierPrices.tier3);
          if (line.tierPrices.tier4 !== undefined && line.tierPrices.tier4 !== "") cleanTiers.tier4 = Number(line.tierPrices.tier4);

          if (Object.keys(cleanTiers).length > 0) {
            await tx.update(items)
              .set({
                tierPrices: cleanTiers,
                ...(cleanTiers.tier1 !== undefined ? { currentPrice: String(cleanTiers.tier1) } : {}),
                updatedAt: new Date(),
              })
              .where(eq(items.id, line.itemId));
          }
        }
      }

      // 3. If within limit and auto-completed, record the supplier invoice directly in finance ledger
      if (nextStatus === 'completed') {
        const billNum = parseFloat(effectiveBillAmount || '0');
        if (billNum > 0) {
          const { employees } = await import('@/db/schema');
          const { recordSupplierInvoice } = await import('@/domains/finance/service');
          
          const [employee] = await tx.select().from(employees).where(eq(employees.userId, user.id));
          if (employee) {
            const invoiceNumber = po.poNumber || `INV-${po.id.substring(0, 8).toUpperCase()}`;
            await recordSupplierInvoice({ id: user.id }, {
              organizationId: po.organizationId,
              locationId: po.locationId,
              vendorId: po.vendorId,
              invoiceNumber: invoiceNumber,
              invoiceDate: new Date().toISOString(),
              dueDate: null,
              totalAmount: billNum,
              recordedByEmployeeId: employee.id,
            });
          }
        }
      }
    });

    return NextResponse.json({ 
      success: true, 
      message: "Payment audit processed successfully" 
    });
  } catch (error) {
    console.error('Audit processing error:', error);
    const message = error instanceof Error ? error.message : 'Failed to process audit';
    const isClientOrDomainError =
      error instanceof Error &&
      (error.name === 'AccountingError' ||
        error.name === 'FinanceServiceError' ||
        message.startsWith('Invalid '));
    return NextResponse.json(
      { error: message },
      { status: isClientOrDomainError ? 422 : 500 }
    );
  }
}
