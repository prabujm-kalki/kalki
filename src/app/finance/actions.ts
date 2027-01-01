"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getChartOfAccounts, createAccount, getAccountingMappings, createAccountingMapping } from "@/domains/accounts/service";
import { resetSystemAccountingMappings } from "@/domains/accounts/seeder";
import { processManualJournalEntry } from "@/domains/finance/event-engine";
import { ManualJournalPayload } from "@/domains/finance/types";
import { db } from "@/db";
import { locations, salesTransactions, items as itemsTable, tmbillOrderItems, journalLineItems, journalEntries } from "@/db/schema";
import { eq, and, sql, sum } from "drizzle-orm";

async function getAuthSession() {
  const reqHeaders = await headers();
  return await auth.api.getSession({ headers: reqHeaders });
}

export async function fetchLocations(organizationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  try {
    const data = await db.select().from(locations).where(eq(locations.organizationId, organizationId));
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchChartOfAccounts(organizationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const data = await getChartOfAccounts(organizationId);
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchAccountBalances(organizationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const rows = await db
      .select({
        accountId: journalLineItems.accountId,
        locationId: journalLineItems.locationId,
        totalDebit: sum(journalLineItems.debit),
        totalCredit: sum(journalLineItems.credit),
      })
      .from(journalLineItems)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLineItems.journalEntryId))
      .where(
        and(
          eq(journalEntries.organizationId, organizationId),
          eq(journalEntries.status, "POSTED")
        )
      )
      .groupBy(journalLineItems.accountId, journalLineItems.locationId);

    const byAccountLocation: Record<string, { debit: number; credit: number }> = {};
    const byAccount: Record<string, { debit: number; credit: number }> = {};

    for (const r of rows) {
      const d = parseFloat((r.totalDebit as string) || "0");
      const c = parseFloat((r.totalCredit as string) || "0");
      if (r.locationId) {
        byAccountLocation[`${r.accountId}:${r.locationId}`] = { debit: d, credit: c };
      }
      if (!byAccount[r.accountId]) {
        byAccount[r.accountId] = { debit: 0, credit: 0 };
      }
      byAccount[r.accountId].debit += d;
      byAccount[r.accountId].credit += c;
    }

    return { success: true, data: { byAccountLocation, byAccount } };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createNewAccount(input: {
  organizationId: string;
  accountGroupId: string;
  name: string;
  code: string;
  description?: string;
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const account = await createAccount({ ...input, isSystemAccount: false });
    return { success: true, data: account };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchAccountingMappings(organizationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const data = await getAccountingMappings(organizationId);
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function saveAccountingMapping(input: {
  organizationId: string;
  sourceModule: string;
  mappingType: string;
  sourceReferenceId: string;
  accountId: string;
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const mapping = await createAccountingMapping(input);
    return { success: true, data: mapping };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function resetStandardSystemMappings(organizationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    await resetSystemAccountingMappings(organizationId);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchLocationGstSettings(locationId: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const [loc] = await db
      .select({
        id: locations.id,
        name: locations.name,
        gstEnabled: locations.gstEnabled,
        gstRate: locations.gstRate,
        gstExemptItems: locations.gstExemptItems,
      })
      .from(locations)
      .where(eq(locations.id, locationId));

    if (!loc) return { success: false, error: "Location not found" };
    return {
      success: true,
      data: {
        id: loc.id,
        name: loc.name,
        gstEnabled: loc.gstEnabled,
        gstRate: parseFloat(loc.gstRate || "5"),
        gstExemptItems: Array.isArray(loc.gstExemptItems) ? loc.gstExemptItems : [],
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function saveLocationGstSettings(input: {
  locationId: string;
  gstEnabled: boolean;
  gstRate: number;
  gstExemptItems: string[];
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const cleanedItems = input.gstExemptItems
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const [updated] = await db
      .update(locations)
      .set({
        gstEnabled: input.gstEnabled,
        gstRate: input.gstRate.toFixed(2),
        gstExemptItems: cleanedItems,
        updatedAt: new Date(),
      })
      .where(eq(locations.id, input.locationId))
      .returning({
        id: locations.id,
        gstEnabled: locations.gstEnabled,
        gstRate: locations.gstRate,
        gstExemptItems: locations.gstExemptItems,
      });

    return { success: true, data: updated };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function fetchAvailableSalesItems(organizationId: string, locationId?: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    const conditions = [eq(salesTransactions.organizationId, organizationId)];
    if (locationId) {
      conditions.push(eq(salesTransactions.locationId, locationId));
    }

    const [txnRes, masterRes, tmbillRes] = await Promise.allSettled([
      db
        .selectDistinct({ itemName: salesTransactions.itemName })
        .from(salesTransactions)
        .where(and(...conditions))
        .limit(500),
      db
        .selectDistinct({ name: itemsTable.name })
        .from(itemsTable)
        .where(eq(itemsTable.organizationId, organizationId))
        .limit(500),
      db
        .selectDistinct({ title: tmbillOrderItems.title })
        .from(tmbillOrderItems)
        .where(eq(tmbillOrderItems.organizationId, organizationId))
        .limit(500),
    ]);

    const itemSet = new Set<string>();
    if (txnRes.status === "fulfilled") {
      for (const r of txnRes.value) {
        const n = (r.itemName || "").trim();
        if (n) itemSet.add(n);
      }
    }
    if (masterRes.status === "fulfilled") {
      for (const r of masterRes.value) {
        const n = (r.name || "").trim();
        if (n) itemSet.add(n);
      }
    }
    if (tmbillRes.status === "fulfilled") {
      for (const r of tmbillRes.value) {
        const n = (r.title || "").trim();
        if (n) itemSet.add(n);
      }
    }

    const items = Array.from(itemSet).sort((a, b) => a.localeCompare(b));
    return { success: true, data: items };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function postManualJournal(input: Omit<ManualJournalPayload, "triggeredByUserId">) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const payload: ManualJournalPayload = {
      ...input,
      triggeredByUserId: session.user.id,
    };
    const entryId = await processManualJournalEntry(payload);
    return { success: true, data: entryId };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}



export async function createNewAccountGroup(input: {
  organizationId: string;
  accountTypeId: string;
  name: string;
  code: string;
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const { createAccountGroup } = await import("@/domains/accounts/service");
    const group = await createAccountGroup(input);
    return { success: true, data: group };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function editAccount(input: {
  id: string;
  organizationId: string;
  accountGroupId: string;
  name: string;
  code: string;
  description?: string;
  isActive: boolean;
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const { updateAccount } = await import("@/domains/accounts/service");
    const account = await updateAccount(input);
    return { success: true, data: account };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function editAccountGroup(input: {
  id: string;
  organizationId: string;
  name: string;
  code: string;
}) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");
  
  try {
    const { updateAccountGroup } = await import("@/domains/accounts/service");
    const group = await updateAccountGroup(input);
    return { success: true, data: group };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getDashboardData(organizationId: string, locationId?: string) {
  const session = await getAuthSession();
  if (!session?.user) throw new Error("Unauthorized");

  try {
    return {
      success: true,
      data: {
        pendingApprovals: 0,
        cashBalance: 0,
        payableBalance: 0,
        revenueBalance: 0,
        recentEntries: [],
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
