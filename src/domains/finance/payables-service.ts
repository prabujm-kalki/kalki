import { db } from "@/db";
import { vendors, purchaseBills, supplierInvoices, payments, purchasePayments, purchaseDebitNotes, journalEntries, journalLineItems, accounts, accountGroups, accountTypes, purchasePaymentAllocations } from "@/db/schema";
import { eq, sql, and } from "drizzle-orm";
import { v4 as uuidv4 } from 'uuid';

export async function getVendorBalances(organizationId: string, locationId?: string) {
  const invoiceJoinCondition = locationId
    ? and(eq(vendors.id, supplierInvoices.vendorId), eq(supplierInvoices.locationId, locationId))
    : eq(vendors.id, supplierInvoices.vendorId);

  const paymentWhere = locationId
    ? sql`vendor_id = ${vendors.id} AND location_id = ${locationId}`
    : sql`vendor_id = ${vendors.id}`;

  const debitNoteWhere = locationId
    ? sql`vendor_id = ${vendors.id} AND location_id = ${locationId}`
    : sql`vendor_id = ${vendors.id}`;

  const query = await db
    .select({
      vendorId: vendors.id,
      vendorName: vendors.name,
      totalBilled: sql<number>`COALESCE(SUM(${supplierInvoices.totalAmount}), 0)`.as('totalBilled'),
      totalPayments: sql<number>`
        (SELECT COALESCE(SUM(amount), 0) FROM ${payments} WHERE ${paymentWhere})
      `.as('totalPayments'),
      totalDebitNotes: sql<number>`
        (SELECT COALESCE(SUM(amount), 0) FROM ${purchaseDebitNotes} WHERE ${debitNoteWhere})
      `.as('totalDebitNotes'),
      currentBalance: sql<number>`
        COALESCE(SUM(${supplierInvoices.totalAmount}), 0) - 
        (SELECT COALESCE(SUM(amount), 0) FROM ${payments} WHERE ${paymentWhere}) - 
        (SELECT COALESCE(SUM(amount), 0) FROM ${purchaseDebitNotes} WHERE ${debitNoteWhere})
      `.as('currentBalance')
    })
    .from(vendors)
    .leftJoin(supplierInvoices, invoiceJoinCondition)
    .where(eq(vendors.organizationId, organizationId))
    .groupBy(vendors.id);

  if (locationId) {
    return query.filter(
      (row) => Number(row.totalBilled) !== 0 || Number(row.totalPayments) !== 0 || Number(row.totalDebitNotes) !== 0
    );
  }

  return query;
}

export async function createVendorPayment(input: {
  organizationId: string;
  locationId: string;
  vendorId: string;
  amount: number;
  paymentMethod: string;
  referenceNumber?: string;
  notes?: string;
  createdById: string;
  allocations: { billId: string; amountApplied: number }[];
}) {
  return await db.transaction(async (tx) => {
    const paymentNumber = "PAY-" + Date.now().toString().slice(-6);

    // 1. Create Payment Record
    const [payment] = await tx.insert(purchasePayments).values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      vendorId: input.vendorId,
      paymentNumber,
      paymentDate: new Date(),
      amount: input.amount.toString(),
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber,
      notes: input.notes
    }).returning();

    // 2. Create Allocations
    if (input.allocations && input.allocations.length > 0) {
      await tx.insert(purchasePaymentAllocations).values(
        input.allocations.map(a => ({
          paymentId: payment.id,
          billId: a.billId,
          amountApplied: a.amountApplied.toString()
        }))
      );
    }

    // 3. Find System Accounts
    const systemAccounts = await tx.select().from(accounts).where(and(
      eq(accounts.organizationId, input.organizationId),
      eq(accounts.isSystemAccount, true)
    ));

    const apAccount = systemAccounts.find(a => a.controlAccountType === 'ACCOUNTS_PAYABLE');
    const cashAccount = systemAccounts.find(a => a.controlAccountType === 'CASH_AND_BANK' || a.controlAccountType === 'CASH');

    if (!apAccount || !cashAccount) {
      throw new Error("Critical system accounts (AP or CASH) are not configured.");
    }

    // 4. Create Double-Entry Journal
    const entryNumber = "JE-PAY-" + Date.now().toString().slice(-6);
    
    const [journalEntry] = await tx.insert(journalEntries).values({
      organizationId: input.organizationId,
      entryNumber,
      entryDate: new Date().toISOString().split('T')[0],
      narration: `Vendor Payment ${paymentNumber}`,
      sourceModule: "PAYABLES",
      sourceReferenceId: payment.id,
      totalAmount: input.amount.toString(),
      status: "POSTED",
      createdById: input.createdById
    }).returning();

    await tx.insert(journalLineItems).values([
      { // DEBIT AP
        journalEntryId: journalEntry.id,
        accountId: apAccount.id,
        locationId: input.locationId,
        partyId: input.vendorId,
        partyType: "VENDOR",
        debit: input.amount.toString(),
        credit: "0",
        narration: "Vendor Payment Issued"
      },
      { // CREDIT CASH/BANK
        journalEntryId: journalEntry.id,
        accountId: cashAccount.id,
        locationId: input.locationId,
        partyId: input.vendorId,
        partyType: "VENDOR",
        debit: "0",
        credit: input.amount.toString(),
        narration: "Cash Outflow"
      }
    ]);

    return payment;
  });
}

export async function getPayments(organizationId: string) {
  const query = await db
    .select({
      id: purchasePayments.id,
      paymentNumber: purchasePayments.paymentNumber,
      paymentDate: purchasePayments.paymentDate,
      amount: purchasePayments.amount,
      paymentMethod: purchasePayments.paymentMethod,
      referenceNumber: purchasePayments.referenceNumber,
      vendorId: purchasePayments.vendorId,
      vendorName: vendors.name,
    })
    .from(purchasePayments)
    .leftJoin(vendors, eq(purchasePayments.vendorId, vendors.id))
    .where(eq(purchasePayments.organizationId, organizationId))
    .orderBy(sql`${purchasePayments.paymentDate} DESC`);
    
  return query;
}
export async function createPurchaseBill(input: {
  organizationId: string;
  locationId: string;
  vendorId: string;
  billNumber: string;
  vendorInvoiceNumber?: string;
  totalAmount: number;
  taxAmount: number;
  subtotal: number;
  dueDate: Date;
  createdById: string;
  expenseCategory?: 'COGS' | 'OPERATING_EXPENSE';
}) {
  return await db.transaction(async (tx) => {
    // 1. Create Bill Record
    const [bill] = await tx.insert(purchaseBills).values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      vendorId: input.vendorId,
      billNumber: input.billNumber,
      vendorInvoiceNumber: input.vendorInvoiceNumber,
      billDate: new Date(),
      dueDate: input.dueDate,
      subtotal: input.subtotal.toString(),
      taxAmount: input.taxAmount.toString(),
      totalAmount: input.totalAmount.toString(),
      status: 'open'
    }).returning();

    // 2. Find System & Expense/COGS Accounts
    const orgAccounts = await tx
      .select({
        id: accounts.id,
        code: accounts.code,
        name: accounts.name,
        isSystemAccount: accounts.isSystemAccount,
        controlAccountType: accounts.controlAccountType,
        systemCategory: accountGroups.systemCategory,
        groupName: accountGroups.name,
        typeCategory: accountTypes.category,
      })
      .from(accounts)
      .leftJoin(accountGroups, eq(accounts.accountGroupId, accountGroups.id))
      .leftJoin(accountTypes, eq(accountGroups.accountTypeId, accountTypes.id))
      .where(and(eq(accounts.organizationId, input.organizationId), eq(accounts.isActive, true)));

    const apAccount = orgAccounts.find(
      a => a.controlAccountType === 'ACCOUNTS_PAYABLE' || a.controlAccountType === 'VENDOR_PAYABLE' || a.code === '2110'
    );

    const targetCategory = input.expenseCategory || 'COGS';
    const expenseAccount =
      (targetCategory === 'OPERATING_EXPENSE'
        ? orgAccounts.find(
            a =>
              a.systemCategory === 'OPERATING_EXPENSE' ||
              a.groupName?.toLowerCase().includes('operating expense') ||
              a.code === '6200' ||
              a.code === '6000'
          )
        : orgAccounts.find(
            a =>
              a.controlAccountType === 'COGS' ||
              a.systemCategory === 'COGS' ||
              a.groupName?.toLowerCase().includes('cost of goods sold') ||
              a.code === '5100'
          )) ||
      orgAccounts.find(a => a.controlAccountType === 'COGS' || a.controlAccountType === 'EXPENSE') ||
      orgAccounts.find(a => a.typeCategory === 'EXPENSE');

    if (!apAccount || !expenseAccount) {
      throw new Error("Critical system accounts (AP or COGS/EXPENSE) are not configured.");
    }

    // 3. Create Double-Entry Journal
    const entryNumber = "JE-BILL-" + Date.now().toString().slice(-6);
    
    const [journalEntry] = await tx.insert(journalEntries).values({
      organizationId: input.organizationId,
      entryNumber,
      entryDate: new Date().toISOString().split('T')[0],
      narration: `Purchase Bill ${input.billNumber}`,
      sourceModule: "PAYABLES",
      sourceReferenceId: bill.id,
      totalAmount: input.totalAmount.toString(),
      status: "POSTED",
      createdById: input.createdById
    }).returning();

    await tx.insert(journalLineItems).values([
      { // DEBIT EXPENSE/COGS
        journalEntryId: journalEntry.id,
        accountId: expenseAccount.id,
        locationId: input.locationId,
        debit: input.totalAmount.toString(),
        credit: "0",
        narration: "Purchase Expense"
      },
      { // CREDIT AP
        journalEntryId: journalEntry.id,
        accountId: apAccount.id,
        locationId: input.locationId,
        partyId: input.vendorId,
        partyType: "VENDOR",
        debit: "0",
        credit: input.totalAmount.toString(),
        narration: "Bill Generated"
      }
    ]);

    return bill;
  });
}
