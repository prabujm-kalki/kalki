import { and, desc, eq, sum, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  supplierInvoices,
  payments,
  purchaseDebitNotes,
  paymentAllocations,
  vendorLedger,
  vendors,
  employees,
  accounts,
  accountGroups,
  journalEntries,
  journalLineItems,
} from "@/db/schema";
import { authorizeEmployeeOperation } from "@/lib/authorization";
import { employeePermissions, type EmployeePermission } from "@/lib/authorization-policy";
import { processAccountingEvent } from "./event-engine";

type Actor = { id: string } | null;

export class FinanceServiceError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "AUTHENTICATION_REQUIRED"
      | "ACCESS_DENIED"
      | "INVALID_INPUT"
      | "NOT_FOUND"
      | "DUPLICATE_RECORD"
      | "INSUFFICIENT_FUNDS"
  ) {
    super(message);
    this.name = "FinanceServiceError";
  }
}

function requireActor(actor: Actor): asserts actor is { id: string } {
  if (!actor) throw new FinanceServiceError("Authentication required", "AUTHENTICATION_REQUIRED");
}

async function requireScopeAccess(
  actor: { id: string },
  scope: { organizationId: string; locationId: string },
  permission?: string,
) {
  const allowed = await authorizeEmployeeOperation({ userId: actor.id, ...scope, permission });
  if (!allowed) throw new FinanceServiceError("Access denied", "ACCESS_DENIED");
}

const scopeSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
});

const recordInvoiceSchema = scopeSchema.extend({
  vendorId: z.string().uuid(),
  invoiceNumber: z.string().trim().min(1).max(200),
  invoiceDate: z.string().datetime(),
  dueDate: z.string().datetime().nullable().optional(),
  totalAmount: z.number().positive(),
  recordedByEmployeeId: z.string().uuid(),
}).strict();

export type RecordInvoiceInput = z.infer<typeof recordInvoiceSchema>;

export async function recordSupplierInvoice(actor: Actor, input: RecordInvoiceInput) {
  requireActor(actor);
  const parsed = recordInvoiceSchema.safeParse(input);
  if (!parsed.success) {
    console.error("Zod Validation Error:", JSON.stringify(parsed.error.issues, null, 2));
    throw new FinanceServiceError(`Invalid invoice input: ${parsed.error.issues.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ')}`, "INVALID_INPUT");
  }
  
  await requireScopeAccess(actor, parsed.data);

  return await db.transaction(async (tx) => {
    // 1. Check for duplicate invoice
    const existing = await tx.select().from(supplierInvoices).where(
      and(
        eq(supplierInvoices.vendorId, parsed.data.vendorId),
        eq(supplierInvoices.invoiceNumber, parsed.data.invoiceNumber)
      )
    );
    
    if (existing.length > 0) {
      throw new FinanceServiceError("An invoice with this number already exists for this vendor.", "DUPLICATE_RECORD");
    }

    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.userId, actor.id), eq(employees.organizationId, parsed.data.organizationId)));
      
    if (!employee) {
      throw new FinanceServiceError("Employee profile not found for the user in this organization.", "NOT_FOUND");
    }

    // 2. Get the vendor's latest ledger balance securely
    const [latestLedger] = await tx
      .select({ balanceAfter: vendorLedger.balanceAfter })
      .from(vendorLedger)
      .where(and(
        eq(vendorLedger.organizationId, parsed.data.organizationId),
        eq(vendorLedger.vendorId, parsed.data.vendorId)
      ))
      .orderBy(desc(vendorLedger.recordedAt))
      .for("update")
      .limit(1);

    const currentBalance = latestLedger ? parseFloat(latestLedger.balanceAfter) : 0;
    const newBalance = currentBalance + parsed.data.totalAmount;

    // 3. Create the Invoice
    const [invoice] = await tx
      .insert(supplierInvoices)
      .values({
        organizationId: parsed.data.organizationId,
        locationId: parsed.data.locationId,
        vendorId: parsed.data.vendorId,
        invoiceNumber: parsed.data.invoiceNumber,
        invoiceDate: parsed.data.invoiceDate,
        dueDate: parsed.data.dueDate ?? null,
        totalAmount: parsed.data.totalAmount.toString(),
        status: "APPROVED",
        recordedBy: employee.id,
      })
      .returning();

    // 4. Append to Ledger
    await tx.insert(vendorLedger).values({
      organizationId: parsed.data.organizationId,
      locationId: parsed.data.locationId,
      vendorId: parsed.data.vendorId,
      eventType: "INVOICE",
      amountChange: parsed.data.totalAmount.toString(),
      balanceAfter: newBalance.toFixed(4),
      referenceId: invoice.id,
      notes: `Invoice ${parsed.data.invoiceNumber}`,
      recordedBy: employee.id,
    });

    // 5. Fire Accounting Event (Double Entry Engine)
    await processAccountingEvent({
      organizationId: parsed.data.organizationId,
      locationId: parsed.data.locationId,
      triggeredByUserId: actor.id,
      sourceModule: "PURCHASE",
      sourceReferenceId: invoice.id,
      entryDate: new Date(parsed.data.invoiceDate),
      narration: `Vendor Invoice ${parsed.data.invoiceNumber}`,
      lines: [
        {
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "GRNI_SUSPENSE",
          amount: parsed.data.totalAmount,
          isDebit: true,
          narration: "Clear Goods Received Not Invoiced"
        },
        {
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "VENDOR_PAYABLE",
          amount: parsed.data.totalAmount,
          isDebit: false,
          narration: "Vendor liability"
        }
      ]
    });

    return invoice;
  });
}

const recordPaymentSchema = scopeSchema.extend({
  vendorId: z.string().uuid(),
  amount: z.number().positive(),
  paymentDate: z.string().datetime(),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER", "CHEQUE", "UPI"]),
  sourceAccountId: z.string().uuid().optional(),
  referenceDetails: z.string().nullable().optional(),
  attachmentUrl: z.string().optional(),
  recordedByEmployeeId: z.string(),
  allocations: z.array(z.object({
    invoiceId: z.string().uuid(),
    amount: z.number().positive(),
  })),
}).strict();

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export async function recordPaymentAndAllocate(actor: Actor, input: RecordPaymentInput) {
  requireActor(actor);
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) {
    console.error("Payment Input Validation Error:", parsed.error);
    throw new FinanceServiceError("Invalid payment input", "INVALID_INPUT");
  }
  
  await requireScopeAccess(actor, parsed.data, employeePermissions.create);

  return await db.transaction(async (tx) => {
    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.userId, actor.id), eq(employees.organizationId, parsed.data.organizationId)));
      
    if (!employee) {
      throw new FinanceServiceError("Employee profile not found for the user in this organization.", "NOT_FOUND");
    }

    // 1. Validate allocations total
    const totalAllocated = parsed.data.allocations.reduce((sum, a) => sum + a.amount, 0);
    if (totalAllocated > parsed.data.amount) {
      throw new FinanceServiceError("Total allocated amount exceeds the payment amount.", "INVALID_INPUT");
    }

    // 2. Validate individual invoices
    for (const alloc of parsed.data.allocations) {
      if (alloc.amount <= 0) continue;
      
      const [invoice] = await tx
        .select()
        .from(supplierInvoices)
        .where(
          and(
            eq(supplierInvoices.id, alloc.invoiceId),
            eq(supplierInvoices.vendorId, parsed.data.vendorId)
          )
        )
        .for("update");
        
      if (!invoice) throw new FinanceServiceError(`Invoice not found: ${alloc.invoiceId}`, "NOT_FOUND");
      
      const allocationsForInvoice = await tx
        .select({ total: sum(paymentAllocations.amountAllocated) })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.invoiceId, invoice.id));
        
      const previouslyPaid = allocationsForInvoice[0]?.total ? parseFloat(allocationsForInvoice[0].total) : 0;
      const invoiceTotal = parseFloat(invoice.totalAmount);
      
      if (previouslyPaid + alloc.amount > invoiceTotal) {
        throw new FinanceServiceError(`Allocation of ${alloc.amount} to Invoice ${invoice.invoiceNumber} exceeds its remaining balance.`, "INVALID_INPUT");
      }
    }

    // 3. Resolve and Verify Source Account (Strict Cash Blocking)
    let sourceAccount: { id: string; name: string; code: string } | undefined;

    if (parsed.data.sourceAccountId) {
      const [acc] = await tx
        .select({ id: accounts.id, name: accounts.name, code: accounts.code })
        .from(accounts)
        .where(
          and(
            eq(accounts.id, parsed.data.sourceAccountId),
            eq(accounts.organizationId, parsed.data.organizationId),
            eq(accounts.isActive, true)
          )
        );
      if (!acc) throw new FinanceServiceError("Specified payment source account not found or inactive.", "NOT_FOUND");
      sourceAccount = acc;
    } else {
      // Default auto-resolve for CASH: Prioritize Cash in Hand / Drawer (1110)
      const orgAccounts = await tx
        .select({ id: accounts.id, name: accounts.name, code: accounts.code })
        .from(accounts)
        .where(
          and(
            eq(accounts.organizationId, parsed.data.organizationId),
            eq(accounts.isActive, true)
          )
        );
      if (parsed.data.paymentMode === "CASH") {
        sourceAccount = orgAccounts.find(a => a.code === "1110" || a.name.toLowerCase().includes("cash in hand") || a.name.toLowerCase().includes("drawer"))
          || orgAccounts.find(a => a.code === "1120" || a.name.toLowerCase().includes("petty cash"));
      } else {
        sourceAccount = orgAccounts.find(a => a.code === "1130" || a.name.toLowerCase().includes("bank"))
          || orgAccounts.find(a => a.code === "1110");
      }
    }

    if (!sourceAccount) {
      throw new FinanceServiceError("Could not resolve an active Bank/Cash account for disbursement.", "NOT_FOUND");
    }

    // 4. Strict Balance Enforcement (Zero-Trust Overdraft Block)
    // If Cash or specific account selected, calculate available balance for this location
    const balanceResult = await tx
      .select({
        totalDebit: sum(journalLineItems.debit),
        totalCredit: sum(journalLineItems.credit),
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(
        and(
          eq(journalEntries.organizationId, parsed.data.organizationId),
          eq(journalEntries.status, "POSTED"),
          eq(journalLineItems.accountId, sourceAccount.id),
          eq(journalLineItems.locationId, parsed.data.locationId)
        )
      );

    const availableDebit = parseFloat((balanceResult[0]?.totalDebit as string) || "0");
    const availableCredit = parseFloat((balanceResult[0]?.totalCredit as string) || "0");
    const currentAccountBalance = availableDebit - availableCredit;

    // Strict block for CASH transactions if insufficient funds in drawer/account
    if (parsed.data.paymentMode === "CASH" || parsed.data.sourceAccountId) {
      if (currentAccountBalance < parsed.data.amount) {
        throw new FinanceServiceError(
          `Strict Payment Block: Insufficient funds in ${sourceAccount.name} (${sourceAccount.code}). Available balance is ₹${currentAccountBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}, but payment amount is ₹${parsed.data.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`,
          "INSUFFICIENT_FUNDS"
        );
      }
    }

    // 5. Create Payment
    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: parsed.data.organizationId,
        locationId: parsed.data.locationId,
        vendorId: parsed.data.vendorId,
        amount: parsed.data.amount.toString(),
        paymentDate: parsed.data.paymentDate,
        paymentMode: parsed.data.paymentMode,
        referenceDetails: parsed.data.referenceDetails,
        attachmentUrl: parsed.data.attachmentUrl,
        recordedBy: employee.id,
      })
      .returning();

    // 4. Create Allocations & Update Invoice Statuses
    for (const alloc of parsed.data.allocations) {
      if (alloc.amount <= 0) continue;
      
      await tx.insert(paymentAllocations).values({
        organizationId: parsed.data.organizationId,
        paymentId: payment.id,
        invoiceId: alloc.invoiceId,
        amountAllocated: alloc.amount.toString(),
      });
      
      const [invoice] = await tx
        .select()
        .from(supplierInvoices)
        .where(eq(supplierInvoices.id, alloc.invoiceId));
        
      const allocationsForInvoice = await tx
        .select({ total: sum(paymentAllocations.amountAllocated) })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.invoiceId, invoice.id));
        
      const totalPaid = allocationsForInvoice[0]?.total ? parseFloat(allocationsForInvoice[0].total) : 0;
      const invoiceTotal = parseFloat(invoice.totalAmount);
      
      const newStatus = totalPaid >= invoiceTotal ? "PAID" : "PARTIAL";
      await tx
        .update(supplierInvoices)
        .set({ status: newStatus })
        .where(eq(supplierInvoices.id, invoice.id));
    }

    // 5. Append to Ledger (Payment decreases balance)
    const [latestLedger] = await tx
      .select({ balanceAfter: vendorLedger.balanceAfter })
      .from(vendorLedger)
      .where(and(
        eq(vendorLedger.organizationId, parsed.data.organizationId),
        eq(vendorLedger.vendorId, parsed.data.vendorId)
      ))
      .orderBy(desc(vendorLedger.recordedAt))
      .for("update")
      .limit(1);

    const currentBalance = latestLedger ? parseFloat(latestLedger.balanceAfter) : 0;
    const newBalance = currentBalance - parsed.data.amount;

    await tx.insert(vendorLedger).values({
      organizationId: parsed.data.organizationId,
      locationId: parsed.data.locationId,
      vendorId: parsed.data.vendorId,
      eventType: "PAYMENT",
      amountChange: (-parsed.data.amount).toString(),
      balanceAfter: newBalance.toFixed(4),
      referenceId: payment.id,
      notes: `Payment via ${parsed.data.paymentMode}`,
      recordedBy: employee.id,
    });

    // 6. Fire Accounting Event (Double Entry Engine)
    await processAccountingEvent({
      organizationId: parsed.data.organizationId,
      locationId: parsed.data.locationId,
      triggeredByUserId: actor.id,
      sourceModule: "PURCHASE",
      sourceReferenceId: payment.id,
      entryDate: new Date(parsed.data.paymentDate),
      narration: `Vendor Payment via ${sourceAccount.name} (${parsed.data.paymentMode})`,
      lines: [
        {
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "VENDOR_PAYABLE",
          amount: parsed.data.amount,
          isDebit: true,
          narration: "Vendor payment"
        },
        {
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "BANK_CASH",
          accountId: sourceAccount.id, // Explicitly credit the exact verified cash/bank account
          amount: parsed.data.amount,
          isDebit: false,
          narration: `Payment out (${sourceAccount.name})`
        }
      ]
    });

    return payment;
  });
}

export async function getVendorInvoices(actor: Actor, scope: z.infer<typeof scopeSchema>, vendorId: string) {
  requireActor(actor);
  if (!scopeSchema.safeParse(scope).success || !z.string().uuid().safeParse(vendorId).success) {
    throw new FinanceServiceError("Invalid input", "INVALID_INPUT");
  }
  await requireScopeAccess(actor, scope, employeePermissions.read);

  return await db
    .select()
    .from(supplierInvoices)
    .where(
      and(
        eq(supplierInvoices.organizationId, scope.organizationId),
        eq(supplierInvoices.locationId, scope.locationId),
        eq(supplierInvoices.vendorId, vendorId)
      )
    )
    .orderBy(desc(supplierInvoices.invoiceDate));
}

export async function getVendorLedger(actor: Actor, scope: z.infer<typeof scopeSchema>, vendorId: string) {
  requireActor(actor);
  if (!scopeSchema.safeParse(scope).success || !z.string().uuid().safeParse(vendorId).success) {
    throw new FinanceServiceError("Invalid input", "INVALID_INPUT");
  }
  await requireScopeAccess(actor, scope, employeePermissions.read);

  const ledgerRows = await db
    .select()
    .from(vendorLedger)
    .where(
      and(
        eq(vendorLedger.organizationId, scope.organizationId),
        eq(vendorLedger.locationId, scope.locationId),
        eq(vendorLedger.vendorId, vendorId)
      )
    )
    .orderBy(desc(vendorLedger.recordedAt));

  if (ledgerRows.length > 0) {
    return ledgerRows;
  }

  // Fallback: synthesize statement of account from supplierInvoices, payments, and purchaseDebitNotes
  const [invoiceRows, paymentRows, debitNoteRows] = await Promise.all([
    db
      .select({
        id: supplierInvoices.id,
        recordedAt: supplierInvoices.invoiceDate,
        totalAmount: supplierInvoices.totalAmount,
      })
      .from(supplierInvoices)
      .where(
        and(
          eq(supplierInvoices.organizationId, scope.organizationId),
          eq(supplierInvoices.locationId, scope.locationId),
          eq(supplierInvoices.vendorId, vendorId)
        )
      ),
    db
      .select({
        id: payments.id,
        recordedAt: payments.paymentDate,
        amount: payments.amount,
      })
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, scope.organizationId),
          eq(payments.locationId, scope.locationId),
          eq(payments.vendorId, vendorId)
        )
      ),
    db
      .select({
        id: purchaseDebitNotes.id,
        recordedAt: purchaseDebitNotes.createdAt,
        amount: purchaseDebitNotes.amount,
      })
      .from(purchaseDebitNotes)
      .where(
        and(
          eq(purchaseDebitNotes.organizationId, scope.organizationId),
          eq(purchaseDebitNotes.locationId, scope.locationId),
          eq(purchaseDebitNotes.vendorId, vendorId)
        )
      ),
  ]);

  const events = [
    ...invoiceRows.map((inv) => ({
      id: inv.id,
      recordedAt: inv.recordedAt,
      eventType: "INVOICE",
      delta: Number(inv.totalAmount || 0),
    })),
    ...paymentRows.map((pmt) => ({
      id: pmt.id,
      recordedAt: pmt.recordedAt,
      eventType: "PAYMENT",
      delta: -Number(pmt.amount || 0),
    })),
    ...debitNoteRows.map((dn) => ({
      id: dn.id,
      recordedAt: dn.recordedAt,
      eventType: "DEBIT_NOTE",
      delta: -Number(dn.amount || 0),
    })),
  ].sort((a, b) => new Date(a.recordedAt ?? 0).getTime() - new Date(b.recordedAt ?? 0).getTime());

  let runningBalance = 0;
  const synthesized = events.map((ev) => {
    runningBalance += ev.delta;
    return {
      id: ev.id,
      organizationId: scope.organizationId,
      locationId: scope.locationId,
      vendorId,
      eventType: ev.eventType,
      referenceId: ev.id,
      amountChange: ev.delta >= 0 ? `+${ev.delta.toFixed(2)}` : ev.delta.toFixed(2),
      balanceAfter: runningBalance.toFixed(2),
      recordedAt: ev.recordedAt,
    };
  });

  return synthesized.reverse();
}

export async function validateVendorCreditLimit(actor: Actor, vendorId: string, newPoAmount: number) {
  requireActor(actor);
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, vendorId));
  if (!vendor) throw new FinanceServiceError("Vendor not found", "NOT_FOUND");

  // Check for overdue invoices
  const overdueInvoices = await db.select().from(supplierInvoices).where(
    and(
      eq(supplierInvoices.vendorId, vendorId),
      eq(supplierInvoices.status, "APPROVED"),
      sql`${supplierInvoices.dueDate} < CURRENT_DATE`
    )
  );

  if (overdueInvoices.length > 0) {
    throw new FinanceServiceError(
      `Vendor has ${overdueInvoices.length} overdue unpaid invoices. Cannot proceed with new PO.`, 
      "ACCESS_DENIED"
    );
  }

  // Check credit limit
  if (vendor.creditLimitAmount !== null) {
    const [latestLedger] = await db.select({ balanceAfter: vendorLedger.balanceAfter })
      .from(vendorLedger)
      .where(eq(vendorLedger.vendorId, vendorId))
      .orderBy(desc(vendorLedger.recordedAt))
      .limit(1);

    const currentBalance = latestLedger ? parseFloat(latestLedger.balanceAfter) : 0;
    const creditLimit = parseFloat(vendor.creditLimitAmount);

    if (currentBalance + newPoAmount > creditLimit) {
      throw new FinanceServiceError(
        `Credit limit exceeded. Current Balance: ${currentBalance}, New PO: ${newPoAmount}, Limit: ${creditLimit}`,
        "ACCESS_DENIED"
      );
    }
  }

  return true;
}
