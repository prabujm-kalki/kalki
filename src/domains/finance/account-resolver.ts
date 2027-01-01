export interface ResolvableAccount {
  id: string;
  code: string;
  name: string;
  category?: string | null;
  typeCategory?: string | null;
  groupName?: string | null;
  systemCategory?: string | null;
  controlAccountType?: string | null;
}

export type ExpenseTargetCategory = "COGS" | "OPERATING_EXPENSE";

function isEquityOrDrawingsAccount(account: ResolvableAccount): boolean {
  const code = (account.code || "").trim();
  const name = (account.name || "").toLowerCase();
  const category = (account.category ?? account.typeCategory ?? "").toUpperCase();
  return (
    category === "EQUITY" ||
    code === "3050" ||
    code.startsWith("3") ||
    name.includes("drawing")
  );
}

/**
 * Deterministically resolves an Expense or COGS debit account from an organization's
 * Chart of Accounts, prioritizing explicit system/control categories and standard codes
 * while excluding equity/drawings accounts (e.g. 3050 Owner's Drawings) even if grouped
 * under Operating Expenses.
 */
export function resolveExpenseAccount<T extends ResolvableAccount>(
  orgAccounts: T[],
  targetCategory: ExpenseTargetCategory
): T | undefined {
  const sorted = [...orgAccounts].sort((a, b) => (a.code || "").localeCompare(b.code || ""));
  const eligible = sorted.filter((a) => !isEquityOrDrawingsAccount(a));
  const pool = eligible.length > 0 ? eligible : sorted;

  const getCategory = (a: ResolvableAccount) => (a.category ?? a.typeCategory ?? "").toUpperCase();

  if (targetCategory === "OPERATING_EXPENSE") {
    return (
      pool.find(
        (a) =>
          a.controlAccountType === "OPERATING_EXPENSE" ||
          a.systemCategory === "OPERATING_EXPENSE"
      ) ||
      pool.find((a) => a.code === "6200" || a.code === "6000") ||
      pool.find(
        (a) =>
          a.groupName?.toLowerCase().includes("operating expense") &&
          getCategory(a) === "EXPENSE"
      ) ||
      pool.find((a) => a.groupName?.toLowerCase().includes("operating expense")) ||
      pool.find((a) => a.controlAccountType === "EXPENSE" || getCategory(a) === "EXPENSE")
    );
  }

  return (
    pool.find(
      (a) => a.controlAccountType === "COGS" || a.systemCategory === "COGS"
    ) ||
    pool.find((a) => a.code === "5100") ||
    pool.find(
      (a) =>
        a.groupName?.toLowerCase().includes("cost of goods sold") ||
        a.name.toLowerCase().includes("food cost") ||
        a.name.toLowerCase().includes("consumables")
    ) ||
    pool.find(
      (a) =>
        a.controlAccountType === "COGS" ||
        a.controlAccountType === "EXPENSE" ||
        getCategory(a) === "EXPENSE"
    )
  );
}

/**
 * Resolves the Accounts Receivable control account from an organization's COA.
 */
export function resolveReceivableAccount<T extends ResolvableAccount>(orgAccounts: T[]): T | undefined {
  return orgAccounts.find(
    (a) =>
      a.controlAccountType === "ACCOUNTS_RECEIVABLE" ||
      a.controlAccountType === "CUSTOMER_RECEIVABLE" ||
      a.code === "1210" ||
      a.code === "AR-CTRL" ||
      a.name.toLowerCase().includes("accounts receivable")
  );
}

/**
 * Resolves the Accounts Payable control account from an organization's COA.
 */
export function resolvePayableAccount<T extends ResolvableAccount>(orgAccounts: T[]): T | undefined {
  return orgAccounts.find(
    (a) =>
      a.controlAccountType === "ACCOUNTS_PAYABLE" ||
      a.controlAccountType === "VENDOR_PAYABLE" ||
      a.code === "2110" ||
      a.code === "AP-CTRL" ||
      a.name.toLowerCase().includes("accounts payable")
  );
}

/**
 * Resolves a Cash or Bank account from an organization's COA based on payment method.
 */
export function resolveCashOrBankAccount<T extends ResolvableAccount>(
  orgAccounts: T[],
  paymentMethod?: string | null
): T | undefined {
  const isCashPayment = String(paymentMethod || "CASH").trim().toUpperCase() === "CASH";

  const cashInHand = orgAccounts.find(
    (a) =>
      a.code === "1110" ||
      a.code === "CASH-001" ||
      a.controlAccountType === "CASH" ||
      a.name.toLowerCase().includes("cash in hand")
  );

  const mainBank =
    orgAccounts.find(
      (a) =>
        a.code === "BANK-001" ||
        a.name.toLowerCase().includes("main bank") ||
        a.name.toLowerCase().includes("main account")
    ) ||
    orgAccounts.find(
      (a) =>
        a.code === "1130" ||
        a.name.toLowerCase().includes("bank") ||
        a.name.toLowerCase().includes("upi")
    );

  const fallback = orgAccounts.find(
    (a) =>
      a.controlAccountType === "CASH_AND_BANK" ||
      a.controlAccountType === "CASH" ||
      a.code === "1110" ||
      a.code === "1130" ||
      a.code === "CASH-001" ||
      a.code === "BANK-001" ||
      a.name.toLowerCase().includes("cash in hand") ||
      a.name.toLowerCase().includes("bank")
  );

  return isCashPayment ? cashInHand || fallback : mainBank || fallback;
}

/**
 * Resolves the primary Sales Revenue account from an organization's COA.
 */
export function resolveRevenueAccount<T extends ResolvableAccount>(orgAccounts: T[]): T | undefined {
  return orgAccounts.find(
    (a) =>
      a.controlAccountType === "REVENUE_SALES" ||
      a.controlAccountType === "REVENUE" ||
      a.code === "4110" ||
      a.code === "1001" ||
      a.code === "4100" ||
      a.name.toLowerCase().includes("sales") ||
      a.name.toLowerCase().includes("revenue")
  );
}
