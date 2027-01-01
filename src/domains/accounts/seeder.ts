import { db } from "@/db";
import { accountTypes, accountGroups, accounts, accountingMappings } from "@/db/schema";
import { and, eq } from "drizzle-orm";

type DbExecutor = Pick<typeof db, "select" | "insert" | "update">;

export const STANDARD_ACCOUNTING_MAPPINGS: Array<{
  sourceModule: string;
  mappingType: string;
  sourceReferenceId: string;
  accountCode: string;
}> = [
  { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "GRNI_SUSPENSE", accountCode: "2105" },
  { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "VENDOR_PAYABLE", accountCode: "2110" },
  { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "BANK_CASH", accountCode: "1130" },
  { sourceModule: "INVENTORY", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INVENTORY_ASSET", accountCode: "1310" },
  { sourceModule: "INVENTORY", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INVENTORY_CONSUMABLE_EXPENSE", accountCode: "5100" },
  { sourceModule: "INVENTORY", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "GRNI_SUSPENSE", accountCode: "2105" },
  { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALES_REVENUE", accountCode: "4110" },
  { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "TAX_PAYABLE", accountCode: "2220" },
  { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "CASH_SHORTAGE_EXPENSE", accountCode: "6200" },
  { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "CASH_OVERAGE_REVENUE", accountCode: "4110" },
  { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "CASH", accountCode: "1110" },
  { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "UPI", accountCode: "1130" },
  { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "CARD", accountCode: "1130" },
  { sourceModule: "SYSTEM", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INTER_BRANCH_RECEIVABLE", accountCode: "1290" },
  { sourceModule: "SYSTEM", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INTER_BRANCH_PAYABLE", accountCode: "2190" },
  { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALARY_EXPENSE", accountCode: "6110" },
  { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALARY_PAYABLE", accountCode: "2310" },
  { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "STATUTORY_PAYABLE", accountCode: "2230" },
];

/**
 * Idempotently seeds the default Chart of Accounts and standard accounting mappings
 * for an organization. Safe to run on new or partially configured organizations.
 */
export async function seedDefaultChartOfAccounts(organizationId: string, executor: DbExecutor = db) {
  // 1. Account Types (idempotent by category)
  const existingTypes = await executor
    .select({ id: accountTypes.id, category: accountTypes.category })
    .from(accountTypes)
    .where(eq(accountTypes.organizationId, organizationId));

  const typeMap: Record<string, string> = {};
  for (const t of existingTypes) {
    typeMap[t.category] = t.id;
  }

  const types = [
    { name: "Assets", category: "ASSET" },
    { name: "Liabilities", category: "LIABILITY" },
    { name: "Equity", category: "EQUITY" },
    { name: "Income", category: "INCOME" },
    { name: "Expenses", category: "EXPENSE" },
  ];

  for (const t of types) {
    if (!typeMap[t.category]) {
      const [inserted] = await executor
        .insert(accountTypes)
        .values({
          organizationId,
          name: t.name,
          category: t.category,
        })
        .returning({ id: accountTypes.id });
      typeMap[t.category] = inserted.id;
    }
  }

  // 2. Account Groups (idempotent by code)
  const existingGroups = await executor
    .select({ id: accountGroups.id, code: accountGroups.code })
    .from(accountGroups)
    .where(eq(accountGroups.organizationId, organizationId));

  const groupMap: Record<string, string> = {};
  for (const g of existingGroups) {
    groupMap[g.code] = g.id;
  }

  const groups = [
    { name: "Cash & Cash Equivalents", code: "1100", typeCategory: "ASSET" },
    { name: "Receivables", code: "1200", typeCategory: "ASSET" },
    { name: "Inventory", code: "1300", typeCategory: "ASSET" },
    { name: "Fixed Assets", code: "1500", typeCategory: "ASSET" },
    { name: "Accounts Payable", code: "2100", typeCategory: "LIABILITY" },
    { name: "Taxes Payable", code: "2200", typeCategory: "LIABILITY" },
    { name: "Salary Payable", code: "2300", typeCategory: "LIABILITY" },
    { name: "Owner Capital", code: "3100", typeCategory: "EQUITY" },
    { name: "Retained Earnings", code: "3200", typeCategory: "EQUITY" },
    { name: "Operating Revenue", code: "4100", typeCategory: "INCOME" },
    { name: "Other Income", code: "4300", typeCategory: "INCOME" },
    { name: "Cost of Goods Sold", code: "5000", typeCategory: "EXPENSE" },
    { name: "Operating Expenses", code: "6000", typeCategory: "EXPENSE" },
  ];

  for (const g of groups) {
    if (!groupMap[g.code]) {
      const [inserted] = await executor
        .insert(accountGroups)
        .values({
          organizationId,
          accountTypeId: typeMap[g.typeCategory],
          name: g.name,
          code: g.code,
        })
        .returning({ id: accountGroups.id });
      groupMap[g.code] = inserted.id;
    }
  }

  // 3. Essential System & Default Accounts (idempotent by code)
  const existingAccounts = await executor
    .select({ id: accounts.id, code: accounts.code })
    .from(accounts)
    .where(eq(accounts.organizationId, organizationId));

  const accountMap: Record<string, string> = {};
  for (const a of existingAccounts) {
    accountMap[a.code] = a.id;
  }

  const defaultAccounts: Array<{
    name: string;
    code: string;
    groupCode: string;
    isSystem: boolean;
    controlAccountType?: string;
  }> = [
    { name: "Cash in Hand", code: "1110", groupCode: "1100", isSystem: false },
    { name: "Petty Cash", code: "1120", groupCode: "1100", isSystem: false },
    { name: "Default Bank Account", code: "1130", groupCode: "1100", isSystem: true },
    { name: "Accounts Receivable", code: "1210", groupCode: "1200", isSystem: true, controlAccountType: "ACCOUNTS_RECEIVABLE" },
    { name: "Inter-Branch Receivable", code: "1290", groupCode: "1200", isSystem: true },
    { name: "Raw Material Inventory", code: "1310", groupCode: "1300", isSystem: true },
    { name: "GRNI Suspense", code: "2105", groupCode: "2100", isSystem: true },
    { name: "Accounts Payable (Vendors)", code: "2110", groupCode: "2100", isSystem: true, controlAccountType: "ACCOUNTS_PAYABLE" },
    { name: "Inter-Branch Payable", code: "2190", groupCode: "2100", isSystem: true },
    { name: "GST Input", code: "2210", groupCode: "2200", isSystem: true },
    { name: "GST Output", code: "2220", groupCode: "2200", isSystem: true },
    { name: "Statutory Deductions Payable", code: "2230", groupCode: "2200", isSystem: true },
    { name: "Salary Payable", code: "2310", groupCode: "2300", isSystem: true },
    { name: "Sales Revenue", code: "4110", groupCode: "4100", isSystem: true },
    { name: "Cost of Goods Sold", code: "5100", groupCode: "5000", isSystem: false },
    { name: "Employee Cost", code: "6100", groupCode: "6000", isSystem: false },
    { name: "Salary & Wages Expense", code: "6110", groupCode: "6000", isSystem: false },
    { name: "Utilities", code: "6200", groupCode: "6000", isSystem: false },
  ];

  for (const a of defaultAccounts) {
    if (!accountMap[a.code]) {
      const [inserted] = await executor
        .insert(accounts)
        .values({
          organizationId,
          accountGroupId: groupMap[a.groupCode],
          name: a.name,
          code: a.code,
          controlAccountType: a.controlAccountType ?? null,
          isSystemAccount: a.isSystem,
        })
        .onConflictDoNothing()
        .returning({ id: accounts.id });

      if (inserted) {
        accountMap[a.code] = inserted.id;
      }
    }
  }

  // 4. Default Accounting Mappings (idempotent via unique constraint)
  const mappingRows = STANDARD_ACCOUNTING_MAPPINGS
    .filter((m) => Boolean(accountMap[m.accountCode]))
    .map((m) => ({
      organizationId,
      sourceModule: m.sourceModule,
      mappingType: m.mappingType,
      sourceReferenceId: m.sourceReferenceId,
      accountId: accountMap[m.accountCode],
    }));

  if (mappingRows.length > 0) {
    await executor.insert(accountingMappings).values(mappingRows).onConflictDoNothing();
  }
}

/**
 * Resets all SYSTEM_DEFAULT accounting mappings for an organization back to the
 * standard Chart of Accounts defaults, preserving custom PAYMENT_METHOD mappings.
 */
export async function resetSystemAccountingMappings(organizationId: string) {
  await seedDefaultChartOfAccounts(organizationId);

  const orgAccounts = await db
    .select({ id: accounts.id, code: accounts.code })
    .from(accounts)
    .where(and(eq(accounts.organizationId, organizationId), eq(accounts.isActive, true)));

  const codeToId = new Map(orgAccounts.map((a) => [a.code, a.id]));
  const systemDefaults = STANDARD_ACCOUNTING_MAPPINGS.filter((m) => m.mappingType === "SYSTEM_DEFAULT");

  for (const def of systemDefaults) {
    const accountId = codeToId.get(def.accountCode);
    if (!accountId) continue;

    const existing = await db
      .select({ id: accountingMappings.id })
      .from(accountingMappings)
      .where(
        and(
          eq(accountingMappings.organizationId, organizationId),
          eq(accountingMappings.sourceModule, def.sourceModule),
          eq(accountingMappings.mappingType, def.mappingType),
          eq(accountingMappings.sourceReferenceId, def.sourceReferenceId)
        )
      )
      .limit(1);

    if (existing[0]) {
      await db
        .update(accountingMappings)
        .set({ accountId, isActive: true, updatedAt: new Date() })
        .where(eq(accountingMappings.id, existing[0].id));
    } else {
      await db.insert(accountingMappings).values({
        organizationId,
        sourceModule: def.sourceModule,
        mappingType: def.mappingType,
        sourceReferenceId: def.sourceReferenceId,
        accountId,
      });
    }
  }
}
