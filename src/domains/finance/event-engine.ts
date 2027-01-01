import { db } from "@/db";
import { 
  accountingMappings, 
  journalEntries, 
  journalLineItems 
} from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { AccountingEventPayload, ManualJournalPayload, AccountingError } from "./types";
import { randomUUID } from "crypto";
import { invalidateFinanceDashboardCache } from "./dashboard";

/**
 * Core Accounting Event Engine
 * Processes operational events and converts them into immutable double-entry ledger records.
 */
export async function processAccountingEvent(payload: AccountingEventPayload) {
  // 1. Validate Double Entry Principle
  const totalDebit = payload.lines
    .filter(l => l.isDebit)
    .reduce((sum, l) => sum + l.amount, 0);
    
  const totalCredit = payload.lines
    .filter(l => !l.isDebit)
    .reduce((sum, l) => sum + l.amount, 0);

  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new AccountingError(`Double entry mismatch: Debits (${totalDebit}) do not equal Credits (${totalCredit})`);
  }

  if (totalDebit <= 0) {
    throw new AccountingError("Transaction amount must be greater than zero");
  }

  // 2. Wrap everything in a transaction to guarantee atomicity
  const entryId = await db.transaction(async (tx) => {
    
    const entryId = randomUUID();
    
    // 3. Create the Journal Entry Header
    // TODO: In a production scenario, entryNumber should be generated using a sequence table
    const entryNumber = `JE-${Date.now().toString().slice(-6)}`;
    
    await tx.insert(journalEntries).values({
      id: entryId,
      organizationId: payload.organizationId,
      entryNumber,
      entryDate: payload.entryDate.toISOString().split('T')[0],
      narration: payload.narration,
      sourceModule: payload.sourceModule,
      sourceReferenceId: payload.sourceReferenceId,
      totalAmount: totalDebit.toString(),
      status: "POSTED", // Auto-posted since it comes from an operational source
      createdById: payload.triggeredByUserId,
    });

    // 4. Resolve Mappings and Insert Line Items
    const branchImbalances: Record<string, number> = {};

    for (const line of payload.lines) {
      if (line.accountId) {
        const lineLocationId = line.locationId || payload.locationId;
        if (!branchImbalances[lineLocationId]) branchImbalances[lineLocationId] = 0;
        if (line.isDebit) {
          branchImbalances[lineLocationId] -= line.amount;
        } else {
          branchImbalances[lineLocationId] += line.amount;
        }

        await tx.insert(journalLineItems).values({
          id: randomUUID(),
          journalEntryId: entryId,
          accountId: line.accountId,
          locationId: lineLocationId,
          debit: line.isDebit ? line.amount.toString() : "0",
          credit: !line.isDebit ? line.amount.toString() : "0",
          narration: line.narration || null,
        });
        continue;
      }

      // Find the mapped account for this operational item
      let mappings = await tx.select().from(accountingMappings).where(
        and(
          eq(accountingMappings.organizationId, payload.organizationId),
          eq(accountingMappings.sourceModule, payload.sourceModule),
          eq(accountingMappings.mappingType, line.mappingType),
          eq(accountingMappings.sourceReferenceId, line.sourceReferenceId)
        )
      ).limit(1);
      let mapping = mappings[0];

      // Fallback 1: Check other source modules (e.g. PURCHASE, SYSTEM, POS) if not configured under SALES
      if (!mapping && line.mappingType === "SYSTEM_DEFAULT") {
        const crossMappings = await tx.select().from(accountingMappings).where(
          and(
            eq(accountingMappings.organizationId, payload.organizationId),
            eq(accountingMappings.mappingType, "SYSTEM_DEFAULT"),
            eq(accountingMappings.sourceReferenceId, line.sourceReferenceId)
          )
        ).limit(1);
        if (crossMappings.length > 0) {
          mapping = crossMappings[0];
        }
      }

      // Fallback 2: Intelligent Chart of Accounts Auto-Resolution
      if (!mapping) {
        const { accounts, accountGroups, accountTypes } = await import("@/db/schema");
        const queryOrgAccounts = () =>
          tx
            .select({
              id: accounts.id,
              code: accounts.code,
              name: accounts.name,
              category: accountTypes.category,
            })
            .from(accounts)
            .leftJoin(accountGroups, eq(accounts.accountGroupId, accountGroups.id))
            .leftJoin(accountTypes, eq(accountGroups.accountTypeId, accountTypes.id))
            .where(and(eq(accounts.organizationId, payload.organizationId), eq(accounts.isActive, true)));

        let orgAccounts = await queryOrgAccounts();

        // Auto-heal organizations that were created without a full Chart of Accounts
        // (e.g., 0 accounts or only partial system accounts like 1290/2190)
        const hasCoreCoa = orgAccounts.some((a) => a.code === "2110" || a.code === "1110");
        if (orgAccounts.length === 0 || !hasCoreCoa) {
          const { seedDefaultChartOfAccounts } = await import("@/domains/accounts/seeder");
          await seedDefaultChartOfAccounts(payload.organizationId, tx);

          const seededMappings = await tx.select().from(accountingMappings).where(
            and(
              eq(accountingMappings.organizationId, payload.organizationId),
              eq(accountingMappings.sourceModule, payload.sourceModule),
              eq(accountingMappings.mappingType, line.mappingType),
              eq(accountingMappings.sourceReferenceId, line.sourceReferenceId)
            )
          ).limit(1);

          if (seededMappings[0]) {
            mapping = seededMappings[0];
          } else {
            orgAccounts = await queryOrgAccounts();
          }
        }

        if (!mapping) {
          let autoAccount: { id: string } | undefined;

          if (line.mappingType === "PAYMENT_METHOD") {
            const methodUpper = (line.sourceReferenceId || "").toUpperCase();
            if (methodUpper === "UPI" || methodUpper === "BANK" || methodUpper === "ONLINE") {
              autoAccount = orgAccounts.find(a => a.code === "1130" || a.code === "BANK-001" || a.name.toLowerCase().includes("bank") || a.name.toLowerCase().includes("upi"))
                || orgAccounts.find(a => a.category === "ASSET");
            } else {
              // Default CASH and other physical counter tenders to Cash in Hand
              autoAccount = orgAccounts.find(a => a.code === "1110" || a.name.toLowerCase().includes("cash in hand"))
                || orgAccounts.find(a => a.code === "1120" || a.code === "CASH-001" || a.name.toLowerCase().includes("petty cash"))
                || orgAccounts.find(a => a.category === "ASSET");
            }
          } else if (line.sourceReferenceId === "BANK_CASH") {
            autoAccount = orgAccounts.find(a => a.code === "1110" || a.name.toLowerCase().includes("cash in hand"))
              || orgAccounts.find(a => a.code === "1120" || a.code === "CASH-001" || a.name.toLowerCase().includes("petty cash"))
              || orgAccounts.find(a => a.code === "1130" || a.code === "BANK-001" || a.name.toLowerCase().includes("bank"))
              || orgAccounts.find(a => a.category === "ASSET");
          } else if (line.sourceReferenceId === "GRNI_SUSPENSE") {
            autoAccount = orgAccounts.find(a => a.code === "2105" || a.code === "GRNI-001" || a.name.toLowerCase().includes("grni"))
              || orgAccounts.find(a => a.category === "LIABILITY");
          } else if (line.sourceReferenceId === "VENDOR_PAYABLE") {
            autoAccount = orgAccounts.find(a => a.code === "2110" || a.code === "AP-CTRL" || (a.name.toLowerCase().includes("payable") && a.category === "LIABILITY"))
              || orgAccounts.find(a => a.category === "LIABILITY");
          } else if (line.sourceReferenceId === "INVENTORY_ASSET") {
            autoAccount = orgAccounts.find(a => a.code === "1310" || a.code === "INV-RM" || (a.name.toLowerCase().includes("inventory") && a.category === "ASSET"))
              || orgAccounts.find(a => a.category === "ASSET");
          } else if (line.sourceReferenceId === "INVENTORY_CONSUMABLE_EXPENSE") {
            autoAccount = orgAccounts.find(a => a.code === "5100" || (a.name.toLowerCase().includes("cost") && a.category === "EXPENSE"))
              || orgAccounts.find(a => a.category === "EXPENSE");
          } else if (line.sourceReferenceId === "INTER_BRANCH_RECEIVABLE") {
            autoAccount = orgAccounts.find(a => a.code === "1290" || a.code === "INTER-BRANCH" || a.name.toLowerCase().includes("inter-branch receivable"))
              || orgAccounts.find(a => a.category === "ASSET");
          } else if (line.sourceReferenceId === "INTER_BRANCH_PAYABLE") {
            autoAccount = orgAccounts.find(a => a.code === "2190" || a.code === "INTER-BRANCH" || a.name.toLowerCase().includes("inter-branch payable"))
              || orgAccounts.find(a => a.category === "LIABILITY");
          } else if (line.sourceReferenceId === "CASH_SHORTAGE_EXPENSE") {
            autoAccount = orgAccounts.find(a => a.code === "6200" || a.name.toLowerCase().includes("variance") || a.name.toLowerCase().includes("shortage"))
              || orgAccounts.find(a => a.category === "EXPENSE");
          } else if (line.sourceReferenceId === "CASH_OVERAGE_REVENUE" || line.sourceReferenceId === "SALES_REVENUE") {
            autoAccount = orgAccounts.find(a => a.code === "1001" || a.code === "4110" || a.name.toLowerCase().includes("sales") || a.name.toLowerCase().includes("revenue"))
              || orgAccounts.find(a => a.category === "INCOME");
          } else if (line.sourceReferenceId === "TAX_PAYABLE") {
            autoAccount = orgAccounts.find(a => a.code === "2220" || a.name.toLowerCase().includes("gst output") || a.name.toLowerCase().includes("tax"))
              || orgAccounts.find(a => a.category === "LIABILITY");
          } else if (line.sourceReferenceId === "ACCOUNTS_RECEIVABLE") {
            autoAccount = orgAccounts.find(a => a.code === "1210" || a.code === "AR-CTRL" || a.name.toLowerCase().includes("receivable"))
              || orgAccounts.find(a => a.category === "ASSET");
          } else if (line.sourceReferenceId === "SALARY_EXPENSE") {
            autoAccount = orgAccounts.find(a => {
              const n = a.name.toLowerCase();
              return (n.includes("salary") || n.includes("wages") || n.includes("payroll")) && a.category === "EXPENSE";
            }) || orgAccounts.find(a => a.category === "EXPENSE");
          } else if (line.sourceReferenceId === "SALARY_PAYABLE") {
            autoAccount = orgAccounts.find(a => {
              const n = a.name.toLowerCase();
              return (n.includes("salary") || n.includes("wages") || n.includes("payroll")) && a.category === "LIABILITY";
            }) || orgAccounts.find(a => a.category === "LIABILITY");
          } else if (line.sourceReferenceId === "STATUTORY_PAYABLE") {
            autoAccount = orgAccounts.find(a => {
              const n = a.name.toLowerCase();
              return (n.includes("statutory") || n.includes("pf") || n.includes("esi") || n.includes("tds")) && a.category === "LIABILITY";
            }) || orgAccounts.find(a => a.category === "LIABILITY");
          }

          if (autoAccount) {
            // Auto-persist mapping so future events hit the cache directly
            const [saved] = await tx.insert(accountingMappings).values({
              organizationId: payload.organizationId,
              sourceModule: payload.sourceModule,
              mappingType: line.mappingType,
              sourceReferenceId: line.sourceReferenceId,
              accountId: autoAccount.id,
            }).onConflictDoNothing().returning();
            if (saved) {
              mapping = saved;
            } else {
              const [existingSaved] = await tx.select().from(accountingMappings).where(
                and(
                  eq(accountingMappings.organizationId, payload.organizationId),
                  eq(accountingMappings.sourceModule, payload.sourceModule),
                  eq(accountingMappings.mappingType, line.mappingType),
                  eq(accountingMappings.sourceReferenceId, line.sourceReferenceId)
                )
              ).limit(1);
              mapping = existingSaved;
            }
          }
        }
      }

      if (!mapping) {
        throw new AccountingError(
          `Missing accounting mapping for Module: ${payload.sourceModule}, Type: ${line.mappingType}, Ref: ${line.sourceReferenceId}`
        );
      }

      const lineLocationId = line.locationId || payload.locationId;
      
      if (!branchImbalances[lineLocationId]) branchImbalances[lineLocationId] = 0;
      if (line.isDebit) {
        branchImbalances[lineLocationId] -= line.amount;
      } else {
        branchImbalances[lineLocationId] += line.amount;
      }

      await tx.insert(journalLineItems).values({
        id: randomUUID(),
        journalEntryId: entryId,
        accountId: mapping.accountId,
        locationId: lineLocationId, // Branch Tagging Enforcement
        debit: line.isDebit ? line.amount.toString() : "0",
        credit: !line.isDebit ? line.amount.toString() : "0",
        narration: line.narration || null,
      });
    }

    // 5. Automated Inter-Branch Clearing
    // If a branch has a net imbalance (Debits != Credits), it means funds/value was transferred.
    for (const [locId, imbalance] of Object.entries(branchImbalances)) {
      if (Math.abs(imbalance) > 0.01) {
        const isDebit = imbalance > 0; // If Credits > Debits, we need a Debit to balance it
        const refId = isDebit ? "INTER_BRANCH_RECEIVABLE" : "INTER_BRANCH_PAYABLE";
        
        let clearingMappings = await tx.select().from(accountingMappings).where(
          and(
            eq(accountingMappings.organizationId, payload.organizationId),
            eq(accountingMappings.sourceModule, payload.sourceModule),
            eq(accountingMappings.mappingType, "SYSTEM_DEFAULT"),
            eq(accountingMappings.sourceReferenceId, refId)
          )
        ).limit(1);
        let clearingMapping = clearingMappings[0];

        // Fallback to global SYSTEM module mapping if not defined for this specific module
        if (!clearingMapping) {
          clearingMappings = await tx.select().from(accountingMappings).where(
            and(
              eq(accountingMappings.organizationId, payload.organizationId),
              eq(accountingMappings.sourceModule, "SYSTEM"),
              eq(accountingMappings.mappingType, "SYSTEM_DEFAULT"),
              eq(accountingMappings.sourceReferenceId, refId)
            )
          ).limit(1);
          clearingMapping = clearingMappings[0];
        }

        if (!clearingMapping) {
          throw new AccountingError(
            `Missing inter-branch clearing mapping. Please configure SYSTEM_DEFAULT for ${refId} under SYSTEM module.`
          );
        }

        await tx.insert(journalLineItems).values({
          id: randomUUID(),
          journalEntryId: entryId,
          accountId: clearingMapping.accountId,
          locationId: locId,
          debit: isDebit ? Math.abs(imbalance).toString() : "0",
          credit: !isDebit ? Math.abs(imbalance).toString() : "0",
          narration: "Automated Inter-Branch Clearing",
        });
      }
    }

    return entryId;
  });

  invalidateFinanceDashboardCache(payload.organizationId);
  return entryId;
}

/**
 * Manual Journal Entry Processor
 * Bypasses operational mappings and posts directly to Ledger Accounts,
 * while strictly enforcing Double Entry and Branch Clearing rules.
 */
export async function processManualJournalEntry(payload: ManualJournalPayload) {
  // 1. Validate Double Entry Principle
  const totalDebit = payload.lines
    .filter(l => l.isDebit)
    .reduce((sum, l) => sum + l.amount, 0);
    
  const totalCredit = payload.lines
    .filter(l => !l.isDebit)
    .reduce((sum, l) => sum + l.amount, 0);

  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new AccountingError(`Double entry mismatch: Debits (${totalDebit}) do not equal Credits (${totalCredit})`);
  }

  if (totalDebit <= 0) {
    throw new AccountingError("Transaction amount must be greater than zero");
  }

  // Enforce Maker-Checker Flow: Entries > 1,000,000 require approval
  const status = totalDebit > 1000000 ? "PENDING_APPROVAL" : "POSTED";

  const entryId = await db.transaction(async (tx) => {
    const entryId = randomUUID();
    const entryNumber = `MJ-${Date.now().toString().slice(-6)}`;
    
    await tx.insert(journalEntries).values({
      id: entryId,
      organizationId: payload.organizationId,
      entryNumber,
      entryDate: payload.entryDate.toISOString().split('T')[0],
      narration: `[${payload.category}] ${payload.narration}`,
      sourceModule: "MANUAL",
      sourceReferenceId: payload.category, // Use category as reference
      totalAmount: totalDebit.toString(),
      status, 
      createdById: payload.triggeredByUserId,
    });

    const branchImbalances: Record<string, number> = {};

    for (const line of payload.lines) {
      const lineLocationId = line.locationId || payload.locationId;
      
      if (!branchImbalances[lineLocationId]) branchImbalances[lineLocationId] = 0;
      if (line.isDebit) {
        branchImbalances[lineLocationId] -= line.amount;
      } else {
        branchImbalances[lineLocationId] += line.amount;
      }

      await tx.insert(journalLineItems).values({
        id: randomUUID(),
        journalEntryId: entryId,
        accountId: line.accountId, // Directly use the provided Account UUID
        locationId: lineLocationId,
        debit: line.isDebit ? line.amount.toString() : "0",
        credit: !line.isDebit ? line.amount.toString() : "0",
        narration: line.narration || null,
      });
    }

    // Automated Inter-Branch Clearing
    for (const [locId, imbalance] of Object.entries(branchImbalances)) {
      if (Math.abs(imbalance) > 0.01) {
        const isDebit = imbalance > 0; 
        const refId = isDebit ? "INTER_BRANCH_RECEIVABLE" : "INTER_BRANCH_PAYABLE";
        
        const clearingMappings = await tx.select().from(accountingMappings).where(
          and(
            eq(accountingMappings.organizationId, payload.organizationId),
            eq(accountingMappings.sourceModule, "SYSTEM"),
            eq(accountingMappings.mappingType, "SYSTEM_DEFAULT"),
            eq(accountingMappings.sourceReferenceId, refId)
          )
        ).limit(1);
        const clearingMapping = clearingMappings[0];

        if (!clearingMapping) {
          throw new AccountingError(
            `Missing inter-branch clearing mapping for Manual Journal. Please configure SYSTEM_DEFAULT for ${refId} under SYSTEM module.`
          );
        }

        await tx.insert(journalLineItems).values({
          id: randomUUID(),
          journalEntryId: entryId,
          accountId: clearingMapping.accountId,
          locationId: locId,
          debit: isDebit ? Math.abs(imbalance).toString() : "0",
          credit: !isDebit ? Math.abs(imbalance).toString() : "0",
          narration: "Automated Inter-Branch Clearing (Manual Journal)",
        });
      }
    }

    return entryId;
  });

  invalidateFinanceDashboardCache(payload.organizationId);
  return entryId;
}
