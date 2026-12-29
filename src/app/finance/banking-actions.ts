"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/db";
import { accounts, accountGroups, accountingMappings, journalLineItems, journalEntries } from "@/db/schema";
import { eq, and, sql, sum, inArray, asc, like } from "drizzle-orm";
import { postManualJournal } from "./actions";

async function getAuthSession() {
  const reqHeaders = await headers();
  return await auth.api.getSession({ headers: reqHeaders });
}

export async function fetchBankAccounts(organizationId: string, locationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    // 1. Find Bank & Cash groups: code 1100 ("Cash & Cash Equivalents") or systemCategory / code "BANK_CASH"
    const groups = await db.select().from(accountGroups).where(
      and(
        eq(accountGroups.organizationId, organizationId),
        sql`(${accountGroups.code} = '1100' OR ${accountGroups.code} = 'BANK_CASH' OR ${accountGroups.systemCategory} = 'BANK_CASH')`
      )
    );

    let bankAccounts: any[] = [];

    if (groups.length > 0) {
      const groupIds = groups.map(g => g.id);
      bankAccounts = await db.select().from(accounts).where(
        and(
          eq(accounts.organizationId, organizationId),
          inArray(accounts.accountGroupId, groupIds)
        )
      );
    } else {
      // Fallback: If no group matched specific code, look for accounts with code starting with 11 or BANK/CASH
      bankAccounts = await db.select().from(accounts).where(
        and(
          eq(accounts.organizationId, organizationId),
          sql`(${accounts.code} LIKE '11%' OR ${accounts.code} LIKE 'BANK%' OR ${accounts.code} LIKE 'CASH%')`
        )
      );
    }

    // 2. Load per-branch UI visibility overrides from accounting_mappings
    const visibilityRows = await db
      .select()
      .from(accountingMappings)
      .where(
        and(
          eq(accountingMappings.organizationId, organizationId),
          eq(accountingMappings.sourceModule, "BANKING_UI"),
          eq(accountingMappings.mappingType, "ACCOUNT_VISIBILITY"),
          like(accountingMappings.sourceReferenceId, `${locationId}:%`)
        )
      );

    const hiddenIds = new Set<string>();
    const extraVisibleIds = new Set<string>();
    const bankAccountIdSet = new Set(bankAccounts.map((a) => a.id));

    for (const row of visibilityRows) {
      if (!row.isActive) {
        hiddenIds.add(row.accountId);
      } else if (!bankAccountIdSet.has(row.accountId)) {
        extraVisibleIds.add(row.accountId);
      }
    }

    if (extraVisibleIds.size > 0) {
      const extraAccounts = await db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.organizationId, organizationId),
            eq(accounts.isActive, true),
            inArray(accounts.id, Array.from(extraVisibleIds))
          )
        );
      bankAccounts = [...bankAccounts, ...extraAccounts];
    }

    const visibleAccounts = bankAccounts.filter((a) => !hiddenIds.has(a.id));
    if (visibleAccounts.length === 0) return { success: true, data: [] };

    // 3. Get balances for these accounts at the specified location
    const balances = await Promise.all(visibleAccounts.map(async (acc) => {
      const result = await db.select({
        totalDebit: sum(journalLineItems.debit),
        totalCredit: sum(journalLineItems.credit)
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(
        and(
          eq(journalEntries.organizationId, organizationId),
          eq(journalEntries.status, "POSTED"),
          eq(journalLineItems.accountId, acc.id),
          eq(journalLineItems.locationId, locationId)
        )
      );
      
      const debit = parseFloat((result[0]?.totalDebit as string) || "0");
      const credit = parseFloat((result[0]?.totalCredit as string) || "0");
      return {
        ...acc,
        balance: debit - credit // Asset account: Debit increases, Credit decreases
      };
    }));

    return { success: true, data: balances };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchBankingAccountConfig(organizationId: string, locationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const [allGroups, allAccounts, visibilityRows] = await Promise.all([
      db.select().from(accountGroups).where(eq(accountGroups.organizationId, organizationId)),
      db.select().from(accounts).where(and(eq(accounts.organizationId, organizationId), eq(accounts.isActive, true))).orderBy(asc(accounts.code)),
      db
        .select()
        .from(accountingMappings)
        .where(
          and(
            eq(accountingMappings.organizationId, organizationId),
            eq(accountingMappings.sourceModule, "BANKING_UI"),
            eq(accountingMappings.mappingType, "ACCOUNT_VISIBILITY"),
            like(accountingMappings.sourceReferenceId, `${locationId}:%`)
          )
        ),
    ]);

    const groupMap = new Map(allGroups.map((g) => [g.id, g]));
    const bankGroupIds = new Set(
      allGroups
        .filter((g) => g.code === "1100" || g.code === "BANK_CASH" || g.systemCategory === "BANK_CASH")
        .map((g) => g.id)
    );
    const overrideMap = new Map(visibilityRows.map((r) => [r.accountId, r.isActive]));

    const items = allAccounts.map((acc) => {
      const grp = groupMap.get(acc.accountGroupId);
      const isDefaultBankCash =
        bankGroupIds.size > 0
          ? bankGroupIds.has(acc.accountGroupId)
          : acc.code.startsWith("11") || acc.code.startsWith("BANK") || acc.code.startsWith("CASH");
      const isVisible = overrideMap.has(acc.id) ? Boolean(overrideMap.get(acc.id)) : isDefaultBankCash;
      return {
        id: acc.id,
        code: acc.code,
        name: acc.name,
        groupName: grp?.name || "",
        accountType: grp?.systemCategory || "",
        isDefaultBankCash,
        isVisible,
      };
    });

    return { success: true, data: items };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function saveBankingAccountVisibility(
  organizationId: string,
  locationId: string,
  updates: { accountId: string; visible: boolean }[]
) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const existingRows = await db
      .select({
        id: accountingMappings.id,
        sourceReferenceId: accountingMappings.sourceReferenceId,
      })
      .from(accountingMappings)
      .where(
        and(
          eq(accountingMappings.organizationId, organizationId),
          eq(accountingMappings.sourceModule, "BANKING_UI"),
          eq(accountingMappings.mappingType, "ACCOUNT_VISIBILITY"),
          like(accountingMappings.sourceReferenceId, `${locationId}:%`)
        )
      );

    const existingByRef = new Map(existingRows.map((r) => [r.sourceReferenceId, r.id]));
    const toInsert: {
      organizationId: string;
      sourceModule: string;
      mappingType: string;
      sourceReferenceId: string;
      accountId: string;
      isActive: boolean;
    }[] = [];

    for (const u of updates) {
      const refId = `${locationId}:${u.accountId}`;
      const existingId = existingByRef.get(refId);
      if (existingId) {
        await db
          .update(accountingMappings)
          .set({
            isActive: u.visible,
            updatedAt: new Date(),
          })
          .where(eq(accountingMappings.id, existingId));
      } else {
        toInsert.push({
          organizationId,
          sourceModule: "BANKING_UI",
          mappingType: "ACCOUNT_VISIBILITY",
          sourceReferenceId: refId,
          accountId: u.accountId,
          isActive: u.visible,
        });
      }
    }

    if (toInsert.length > 0) {
      await db.insert(accountingMappings).values(toInsert);
    }

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function processContraTransfer(input: {
  organizationId: string;
  locationId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  narration: string;
}) {
  return await postManualJournal({
    organizationId: input.organizationId,
    locationId: input.locationId,
    category: "CONTRA",
    entryDate: new Date(),
    narration: input.narration || "Contra Transfer",
    lines: [
      {
        accountId: input.toAccountId,
        isDebit: true,
        amount: input.amount,
        locationId: input.locationId,
        narration: "Transfer In"
      },
      {
        accountId: input.fromAccountId,
        isDebit: false,
        amount: input.amount,
        locationId: input.locationId,
        narration: "Transfer Out"
      }
    ]
  });
}

/**
 * Fetches the posted journal statement (debit/credit ledger) for a specific bank/cash account.
 */
export async function fetchAccountStatement(
  organizationId: string,
  locationId: string,
  accountId: string
) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const conditions = [
      eq(journalEntries.organizationId, organizationId),
      eq(journalEntries.status, "POSTED"),
      eq(journalLineItems.accountId, accountId),
    ];

    if (locationId) {
      conditions.push(eq(journalLineItems.locationId, locationId));
    }

    const rows = await db
      .select({
        lineId: journalLineItems.id,
        entryId: journalEntries.id,
        entryDate: journalEntries.entryDate,
        createdAt: journalEntries.createdAt,
        sourceModule: journalEntries.sourceModule,
        entryNarration: journalEntries.narration,
        lineNarration: journalLineItems.narration,
        debit: journalLineItems.debit,
        credit: journalLineItems.credit,
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(and(...conditions))
      .orderBy(asc(journalEntries.entryDate), asc(journalEntries.createdAt));

    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    const statement = rows.map((r) => {
      const debit = parseFloat((r.debit as string) || "0");
      const credit = parseFloat((r.credit as string) || "0");
      totalDebit += debit;
      totalCredit += credit;
      runningBalance += debit - credit;

      const isSpotPurchase = r.sourceModule === "SPOT_PURCHASE" || r.sourceModule === "SPOT_PURCHASE_VOID";
      const narration = isSpotPurchase
        ? (r.entryNarration || r.lineNarration || "—")
        : (r.lineNarration || r.entryNarration || "—");

      return {
        id: r.lineId,
        entryId: r.entryId,
        entryDate: r.entryDate,
        sourceModule: r.sourceModule,
        narration,
        debit,
        credit,
        runningBalance,
      };
    });

    return {
      success: true,
      data: {
        rows: statement.reverse(), // Newest first
        totalDebit,
        totalCredit,
        closingBalance: runningBalance,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
