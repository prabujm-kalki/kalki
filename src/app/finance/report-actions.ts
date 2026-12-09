"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/db";
import { accounts, accountGroups, journalLineItems, journalEntries, locations } from "@/db/schema";
import { eq, and, sql, sum, gte, lte } from "drizzle-orm";

async function getAuthSession() {
  const reqHeaders = await headers();
  return await auth.api.getSession({ headers: reqHeaders });
}

export async function fetchFinancialStatements(organizationId: string, locationId: string, startDate?: string, endDate?: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    // Build base conditions (up to endDate for point-in-time Balance Sheet)
    const bsConditions = [
      eq(journalEntries.organizationId, organizationId),
      eq(journalEntries.status, "POSTED")
    ];

    if (locationId && locationId !== "ALL") {
      bsConditions.push(eq(journalLineItems.locationId, locationId));
    }
    if (endDate) {
      bsConditions.push(lte(journalEntries.entryDate, endDate));
    }

    // Period conditions (startDate to endDate for Profit & Loss and Trial Balance)
    const periodConditions = [...bsConditions];
    if (startDate) {
      periodConditions.push(gte(journalEntries.entryDate, startDate));
    }

    // 1. Fetch all accounts and groups to build the taxonomy
    const allGroups = await db.select().from(accountGroups).where(eq(accountGroups.organizationId, organizationId));
    const allAccounts = await db.select().from(accounts).where(eq(accounts.organizationId, organizationId));

    // 2. Fetch aggregated journal lines for the period (P&L / TB) and cumulative (Balance Sheet)
    const [periodLines, cumulativeLines] = await Promise.all([
      db.select({
        accountId: journalLineItems.accountId,
        totalDebit: sum(journalLineItems.debit),
        totalCredit: sum(journalLineItems.credit)
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(and(...periodConditions))
      .groupBy(journalLineItems.accountId),

      db.select({
        accountId: journalLineItems.accountId,
        totalDebit: sum(journalLineItems.debit),
        totalCredit: sum(journalLineItems.credit)
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(and(...bsConditions))
      .groupBy(journalLineItems.accountId)
    ]);

    const mapBalances = (lines: typeof periodLines) => allAccounts.map(acc => {
      const agg = lines.find(l => l.accountId === acc.id);
      const debit = parseFloat((agg?.totalDebit as string) || "0");
      const credit = parseFloat((agg?.totalCredit as string) || "0");
      
      let balance = 0;
      let isDebitBalance = true;
      
      const accountType = allGroups.find(g => g.id === acc.accountGroupId)?.systemCategory || "";
      if (accountType === "ASSET" || accountType === "EXPENSE") {
        balance = debit - credit;
        isDebitBalance = true;
      } else {
        balance = credit - debit;
        isDebitBalance = false;
      }

      return {
        ...acc,
        accountType,
        debitAmount: debit,
        creditAmount: credit,
        balance,
        isDebitBalance
      };
    }).filter(acc => acc.debitAmount > 0 || acc.creditAmount > 0 || acc.balance !== 0);

    // 3. Map balances
    const periodBalances = mapBalances(periodLines);
    const cumulativeBalances = mapBalances(cumulativeLines);

    // 4. Structure Trial Balance (period)
    const trialBalance = periodBalances;

    // 5. Structure Profit & Loss (period)
    const revenueAccounts = periodBalances.filter(a => a.accountType === "REVENUE");
    const expenseAccounts = periodBalances.filter(a => a.accountType === "EXPENSE");
    const totalRevenue = revenueAccounts.reduce((sum, a) => sum + a.balance, 0);
    const totalExpense = expenseAccounts.reduce((sum, a) => sum + a.balance, 0);
    const netProfit = totalRevenue - totalExpense;

    // 6. Structure Balance Sheet (point-in-time as of endDate)
    const assetAccounts = cumulativeBalances.filter(a => a.accountType === "ASSET");
    const liabilityAccounts = cumulativeBalances.filter(a => a.accountType === "LIABILITY");
    const equityAccounts = cumulativeBalances.filter(a => a.accountType === "EQUITY");
    const cumulativeRevenue = cumulativeBalances.filter(a => a.accountType === "REVENUE").reduce((s, a) => s + a.balance, 0);
    const cumulativeExpense = cumulativeBalances.filter(a => a.accountType === "EXPENSE").reduce((s, a) => s + a.balance, 0);
    const retainedEarnings = cumulativeRevenue - cumulativeExpense;

    const totalAssets = assetAccounts.reduce((s, a) => s + a.balance, 0);
    const totalLiabilities = liabilityAccounts.reduce((s, a) => s + a.balance, 0);
    const totalEquity = equityAccounts.reduce((s, a) => s + a.balance, 0) + retainedEarnings;
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

    return { 
      success: true, 
      data: {
        trialBalance,
        pl: {
          revenue: revenueAccounts,
          expense: expenseAccounts,
          totalRevenue,
          totalExpense,
          netProfit
        },
        bs: {
          assets: assetAccounts,
          liabilities: liabilityAccounts,
          equity: equityAccounts,
          retainedEarnings,
          totalAssets,
          totalLiabilities,
          totalEquity,
          totalLiabilitiesAndEquity
        },
        groups: allGroups
      } 
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
