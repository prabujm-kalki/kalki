import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  bankStatementLines,
  fiscalPeriods,
  purchaseOrders,
  salesInvoices,
} from "@/db/schema";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export async function assertPeriodOpen(organizationId: string, entryDate: string | Date) {
  const isoDate =
    typeof entryDate === "string"
      ? entryDate.slice(0, 10)
      : entryDate.toISOString().slice(0, 10);

  const [locked] = await db
    .select({
      id: fiscalPeriods.id,
      name: fiscalPeriods.name,
      status: fiscalPeriods.status,
    })
    .from(fiscalPeriods)
    .where(
      and(
        eq(fiscalPeriods.organizationId, organizationId),
        lte(fiscalPeriods.startDate, isoDate),
        gte(fiscalPeriods.endDate, isoDate),
        inArray(fiscalPeriods.status, ["CLOSED", "SOFT_LOCKED"]),
      ),
    )
    .limit(1);

  if (locked) {
    throw new PlatformServiceError(
      `Fiscal period "${locked.name}" is ${locked.status}; posting on ${isoDate} is blocked`,
      "FORBIDDEN",
    );
  }
}

async function requireFinancePermission(
  actor: { id: string } | null,
  organizationId: string,
  locationId: string | null,
  permissions: string[],
) {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const grants = await loadAuthorizationGrants(actor.id);
  const allowed = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions },
    grants,
  );
  if (!allowed) {
    throw new PlatformServiceError("Missing finance permission", "FORBIDDEN");
  }
}

export async function listFiscalPeriods(
  actor: { id: string } | null,
  input: { organizationId: string },
) {
  await requireFinancePermission(actor, input.organizationId, null, [
    "finance.invoices:read",
    "finance.invoices:write",
  ]);
  return db
    .select()
    .from(fiscalPeriods)
    .where(eq(fiscalPeriods.organizationId, input.organizationId))
    .orderBy(desc(fiscalPeriods.startDate));
}

export async function createFiscalPeriod(
  actor: { id: string } | null,
  input: { organizationId: string; name: string; startDate: string; endDate: string },
) {
  await requireFinancePermission(actor, input.organizationId, null, [
    "finance.invoices:write",
  ]);
  if (!input.name?.trim() || !input.startDate || !input.endDate) {
    throw new PlatformServiceError("name, startDate, and endDate are required", "VALIDATION_ERROR");
  }
  if (input.startDate > input.endDate) {
    throw new PlatformServiceError("startDate must be before endDate", "VALIDATION_ERROR");
  }

  const [created] = await db
    .insert(fiscalPeriods)
    .values({
      organizationId: input.organizationId,
      name: input.name.trim(),
      startDate: input.startDate,
      endDate: input.endDate,
      status: "OPEN",
    })
    .returning();
  return created;
}

export async function setFiscalPeriodStatus(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    periodId: string;
    status: "OPEN" | "SOFT_LOCKED" | "CLOSED";
  },
) {
  await requireFinancePermission(actor, input.organizationId, null, [
    "finance.invoices:write",
  ]);
  const updated = await db
    .update(fiscalPeriods)
    .set({
      status: input.status,
      closedByUserId: input.status === "OPEN" ? null : actor!.id,
      closedAt: input.status === "OPEN" ? null : new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(fiscalPeriods.id, input.periodId),
        eq(fiscalPeriods.organizationId, input.organizationId),
      ),
    )
    .returning();

  if (updated.length === 0) {
    throw new PlatformServiceError("Fiscal period not found", "NOT_FOUND");
  }
  return updated[0];
}

export async function importBankStatementLines(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    bankAccountId?: string;
    lines: Array<{
      txDate: string;
      description: string;
      referenceNo?: string;
      debit?: number | string;
      credit?: number | string;
    }>;
  },
) {
  await requireFinancePermission(actor, input.organizationId, input.locationId, [
    "finance.invoices:write",
  ]);
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new PlatformServiceError("At least one statement line is required", "VALIDATION_ERROR");
  }

  const values = input.lines.map((line, idx) => {
    const rawDate = String(line.txDate ?? "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || Number.isNaN(Date.parse(rawDate))) {
      throw new PlatformServiceError(
        `Row ${idx + 1}: Invalid date "${line.txDate}". Expected YYYY-MM-DD.`,
        "VALIDATION_ERROR",
      );
    }

    const parseAmount = (val: number | string | undefined, label: string) => {
      if (val === undefined || val === null || val === "") return 0;
      const cleaned = typeof val === "string" ? val.replace(/[₹,\s]/g, "") : val;
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num < 0) {
        throw new PlatformServiceError(
          `Row ${idx + 1}: Invalid ${label} amount "${val}".`,
          "VALIDATION_ERROR",
        );
      }
      return num;
    };

    const debitNum = parseAmount(line.debit, "debit");
    const creditNum = parseAmount(line.credit, "credit");

    return {
      organizationId: input.organizationId,
      locationId: input.locationId,
      bankAccountId: input.bankAccountId || null,
      txDate: rawDate,
      description: String(line.description ?? "").trim() || "Bank Transaction",
      referenceNo: line.referenceNo?.trim() || null,
      debit: debitNum.toFixed(2),
      credit: creditNum.toFixed(2),
      matchStatus: "UNMATCHED",
    };
  });

  const inserted = await db.insert(bankStatementLines).values(values).returning();
  return { importedCount: inserted.length, lines: inserted };
}

export async function autoMatchBankLines(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  await requireFinancePermission(actor, input.organizationId, input.locationId, [
    "finance.invoices:write",
  ]);

  const [unmatched, invoices, pos] = await Promise.all([
    db
      .select()
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.organizationId, input.organizationId),
          eq(bankStatementLines.locationId, input.locationId),
          eq(bankStatementLines.matchStatus, "UNMATCHED"),
        ),
      )
      .limit(200),
    db
      .select({
        id: salesInvoices.id,
        grandTotal: salesInvoices.grandTotal,
        issueDate: salesInvoices.issueDate,
      })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, input.organizationId),
          eq(salesInvoices.locationId, input.locationId),
        ),
      )
      .orderBy(desc(salesInvoices.issueDate))
      .limit(200),
    db
      .select({
        id: purchaseOrders.id,
        totalAmount: purchaseOrders.totalAmount,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, input.organizationId),
          eq(purchaseOrders.locationId, input.locationId),
        ),
      )
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(200),
  ]);

  let suggestedCount = 0;
  for (const line of unmatched) {
    const creditAmt = Number(line.credit || 0);
    const debitAmt = Number(line.debit || 0);
    const txTime = new Date(line.txDate).getTime();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    let match: { type: string; id: string } | null = null;
    if (creditAmt > 0) {
      const inv = invoices.find(
        (i) =>
          Math.abs(Number(i.grandTotal) - creditAmt) < 0.01 &&
          Math.abs(i.issueDate.getTime() - txTime) <= sevenDaysMs,
      );
      if (inv) match = { type: "SALES_INVOICE", id: inv.id };
    } else if (debitAmt > 0) {
      const po = pos.find(
        (p) =>
          Math.abs(Number(p.totalAmount) - debitAmt) < 0.01 &&
          Math.abs(p.createdAt.getTime() - txTime) <= sevenDaysMs,
      );
      if (po) match = { type: "PURCHASE_ORDER", id: po.id };
    }

    if (match) {
      await db
        .update(bankStatementLines)
        .set({
          matchStatus: "SUGGESTED",
          matchedSourceType: match.type,
          matchedSourceId: match.id,
        })
        .where(eq(bankStatementLines.id, line.id));
      suggestedCount++;
    }
  }

  return { suggestedCount };
}

export async function reconcileBankLine(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    lineId: string;
    matchedSourceType?: string;
    matchedSourceId?: string;
  },
) {
  await requireFinancePermission(actor, input.organizationId, input.locationId, [
    "finance.invoices:write",
  ]);

  const [line] = await db
    .select()
    .from(bankStatementLines)
    .where(
      and(
        eq(bankStatementLines.id, input.lineId),
        eq(bankStatementLines.organizationId, input.organizationId),
        eq(bankStatementLines.locationId, input.locationId),
      ),
    );
  if (!line) {
    throw new PlatformServiceError("Bank statement line not found", "NOT_FOUND");
  }

  await assertPeriodOpen(input.organizationId, line.txDate);

  const [updated] = await db
    .update(bankStatementLines)
    .set({
      matchStatus: "RECONCILED",
      matchedSourceType: input.matchedSourceType ?? line.matchedSourceType ?? "MANUAL",
      matchedSourceId: input.matchedSourceId ?? line.matchedSourceId ?? null,
      reconciledByUserId: actor!.id,
      reconciledAt: new Date(),
    })
    .where(eq(bankStatementLines.id, line.id))
    .returning();

  return updated;
}

export async function listBankStatementLines(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  await requireFinancePermission(actor, input.organizationId, input.locationId, [
    "finance.invoices:read",
    "finance.invoices:write",
  ]);
  return db
    .select()
    .from(bankStatementLines)
    .where(
      and(
        eq(bankStatementLines.organizationId, input.organizationId),
        eq(bankStatementLines.locationId, input.locationId),
      ),
    )
    .orderBy(desc(bankStatementLines.txDate))
    .limit(200);
}
