import { describe, it, expect } from "vitest";
import { resolveExpenseAccount, type ResolvableAccount } from "../account-resolver";

describe("resolveExpenseAccount", () => {
  const prodLikeAccounts: ResolvableAccount[] = [
    {
      id: "acc-drawings",
      code: "3050",
      name: "Owner's Drawings",
      category: "EXPENSE",
      groupName: "Operating Expenses",
      systemCategory: null,
    },
    {
      id: "acc-cogs",
      code: "5100",
      name: "Food Cost",
      category: "EXPENSE",
      groupName: "Cost of Goods Sold",
      systemCategory: null,
    },
    {
      id: "acc-emp",
      code: "6100",
      name: "Employee Cost",
      category: "EXPENSE",
      groupName: "Operating Expenses",
      systemCategory: null,
    },
    {
      id: "acc-util",
      code: "6200",
      name: "Utilities",
      category: "EXPENSE",
      groupName: "Operating Expenses",
      systemCategory: null,
    },
  ];

  it("never picks 3050 Owner's Drawings for OPERATING_EXPENSE even when grouped under Operating Expenses", () => {
    const resolved = resolveExpenseAccount(prodLikeAccounts, "OPERATING_EXPENSE");
    expect(resolved?.code).toBe("6200");
    expect(resolved?.name).toBe("Utilities");
  });

  it("prefers explicit OPERATING_EXPENSE systemCategory over code fallback", () => {
    const withSysCat: ResolvableAccount[] = [
      ...prodLikeAccounts,
      {
        id: "acc-opex-sys",
        code: "6300",
        name: "General Operating Expense",
        category: "EXPENSE",
        groupName: "Operating Expenses",
        systemCategory: "OPERATING_EXPENSE",
      },
    ];
    const resolved = resolveExpenseAccount(withSysCat, "OPERATING_EXPENSE");
    expect(resolved?.code).toBe("6300");
  });

  it("resolves COGS to 5100 Food Cost", () => {
    const resolved = resolveExpenseAccount(prodLikeAccounts, "COGS");
    expect(resolved?.code).toBe("5100");
  });
});
