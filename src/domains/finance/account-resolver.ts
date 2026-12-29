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
