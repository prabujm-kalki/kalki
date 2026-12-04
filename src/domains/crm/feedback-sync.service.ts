import { db } from "@/db";
import { customers, feedbackCalls, feedbackConfig, salesInvoices } from "@/db/schema";
import { and, desc, eq, gte, isNull } from "drizzle-orm";

export function getSyncStartDate(syncDays: number = 2): string {
  const days = Math.max(1, Math.floor(syncDays || 2));
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

type DbExecutor = Pick<typeof db, "select" | "insert">;

export function normalizeFeedbackPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  let normalized: string | null = null;
  if (digits.length === 10) normalized = digits;
  else if (digits.length === 12 && digits.startsWith("91")) normalized = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) normalized = digits.slice(1);

  if (!normalized || /^0+$/.test(normalized)) {
    return null;
  }
  return normalized;
}

export interface EnqueueFeedbackInvoiceInput {
  organizationId: string;
  locationId: string;
  salesInvoiceId: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  invoiceDate: Date;
  invoiceNumber: string;
  orderCategory?: string | null;
  grandTotal?: string | number | null;
  syncDays?: number;
  cooldownDays?: number;
}

/**
 * Enqueues a single sales invoice into the Post-Dining Feedback Desk queue
 * if its invoiceDate is on or after FEEDBACK_START_DATE (2026-12-01),
 * it has a valid non-dummy phone number, and the phone is not marked DND.
 */
export async function enqueueInvoiceForFeedback(
  input: EnqueueFeedbackInvoiceInput,
  executor: DbExecutor = db
): Promise<boolean> {
  const syncDays = input.syncDays ?? 2;
  const cooldownDays = input.cooldownDays ?? 14;
  const startBoundary = new Date(`${getSyncStartDate(syncDays)}T00:00:00.000Z`);
  if (input.invoiceDate < startBoundary) {
    return false;
  }

  const phone = normalizeFeedbackPhone(input.customerPhone);
  if (!phone) {
    return false;
  }

  const [dndRecord] = await executor
    .select({ id: feedbackCalls.id })
    .from(feedbackCalls)
    .where(
      and(
        eq(feedbackCalls.organizationId, input.organizationId),
        eq(feedbackCalls.customerPhone, phone),
        eq(feedbackCalls.status, "DND")
      )
    )
    .limit(1);

  if (dndRecord) {
    return false;
  }

  const billDateStr = input.invoiceDate.toISOString().slice(0, 10);

  // Same-day deduplication: only one feedback call per customer per day
  const [sameDayRecord] = await executor
    .select({ id: feedbackCalls.id })
    .from(feedbackCalls)
    .where(
      and(
        eq(feedbackCalls.organizationId, input.organizationId),
        eq(feedbackCalls.customerPhone, phone),
        eq(feedbackCalls.billDate, billDateStr)
      )
    )
    .limit(1);

  if (sameDayRecord) {
    return false;
  }

  // Cooldown period: if customer already completed feedback within cooldownDays, skip
  if (cooldownDays > 0) {
    const cooldownStart = new Date(input.invoiceDate);
    cooldownStart.setDate(cooldownStart.getDate() - cooldownDays);
    const cooldownStartStr = cooldownStart.toISOString().slice(0, 10);

    const [recentCompleted] = await executor
      .select({ id: feedbackCalls.id })
      .from(feedbackCalls)
      .where(
        and(
          eq(feedbackCalls.organizationId, input.organizationId),
          eq(feedbackCalls.customerPhone, phone),
          eq(feedbackCalls.status, "COMPLETED"),
          gte(feedbackCalls.billDate, cooldownStartStr)
        )
      )
      .limit(1);

    if (recentCompleted) {
      return false;
    }
  }

  const inserted = await executor
    .insert(feedbackCalls)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      salesInvoiceId: input.salesInvoiceId,
      customerId: input.customerId ?? null,
      customerName: input.customerName || "Guest",
      customerPhone: phone,
      billDate: billDateStr,
      billNumber: input.invoiceNumber,
      orderCategory: (input.orderCategory || "DINE_IN").toUpperCase(),
      billAmount: String(input.grandTotal ?? "0.00"),
      status: "PENDING",
    })
    .onConflictDoNothing({ target: feedbackCalls.salesInvoiceId })
    .returning({ id: feedbackCalls.id });

  return inserted.length > 0;
}

/**
 * Syncs all un-queued sales invoices for a location from startDate (default 2026-12-01) onwards.
 */
export async function syncFeedbackBillsFromStartDate(
  organizationId: string,
  locationId: string,
  startDate?: string
): Promise<{ queued: number; syncDays: number }> {
  const [locCfg] = await db
    .select({ syncDays: feedbackConfig.syncDays, cooldownDays: feedbackConfig.cooldownDays })
    .from(feedbackConfig)
    .where(and(eq(feedbackConfig.organizationId, organizationId), eq(feedbackConfig.locationId, locationId)))
    .limit(1);

  const [orgCfg] = !locCfg
    ? await db
        .select({ syncDays: feedbackConfig.syncDays, cooldownDays: feedbackConfig.cooldownDays })
        .from(feedbackConfig)
        .where(and(eq(feedbackConfig.organizationId, organizationId), isNull(feedbackConfig.locationId)))
        .limit(1)
    : [null];

  const syncDays = locCfg?.syncDays ?? orgCfg?.syncDays ?? 2;
  const cooldownDays = locCfg?.cooldownDays ?? orgCfg?.cooldownDays ?? 14;
  const effectiveStartDate = startDate ?? getSyncStartDate(syncDays);
  const startBoundary = new Date(`${effectiveStartDate}T00:00:00.000Z`);

  const invoices = await db
    .select({
      id: salesInvoices.id,
      customerId: salesInvoices.customerId,
      customerName: salesInvoices.customerName,
      customerPhone: customers.phone,
      invoiceDate: salesInvoices.invoiceDate,
      invoiceNumber: salesInvoices.invoiceNumber,
      orderCategory: salesInvoices.orderCategory,
      grandTotal: salesInvoices.grandTotal,
    })
    .from(salesInvoices)
    .leftJoin(customers, eq(salesInvoices.customerId, customers.id))
    .where(
      and(
        eq(salesInvoices.organizationId, organizationId),
        eq(salesInvoices.locationId, locationId),
        gte(salesInvoices.invoiceDate, startBoundary)
      )
    )
    .orderBy(desc(salesInvoices.invoiceDate));

  let queued = 0;
  for (const inv of invoices) {
    const didInsert = await enqueueInvoiceForFeedback({
      organizationId,
      locationId,
      salesInvoiceId: inv.id,
      customerId: inv.customerId,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      invoiceDate: inv.invoiceDate,
      invoiceNumber: inv.invoiceNumber,
      orderCategory: inv.orderCategory,
      grandTotal: inv.grandTotal,
      syncDays,
      cooldownDays,
    });
    if (didInsert) queued++;
  }

  return { queued, syncDays };
}
