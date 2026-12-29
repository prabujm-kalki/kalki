import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/db";
import {
  salesInvoices,
  customers,
  salesChannels,
  salesInvoiceLines,
  eventFinancials,
  events,
  locations,
} from "@/db/schema";
import { eq, sql, desc, and, inArray } from "drizzle-orm";
import InvoicesClient from "./InvoicesClient";

export default async function FinanceInvoicesPage({
  searchParams
}: {
  searchParams: Promise<{ organizationId?: string; locationId?: string; filter?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const organizationId = params.organizationId;
  const isOverdueOnly = params.filter === "overdue";

  if (!organizationId) {
    return <div style={{ padding: "40px", textAlign: "center" }}>Please select an organization.</div>;
  }

  // Fetch open invoices for this organization
  const whereConditions = [
    eq(salesInvoices.organizationId, organizationId),
    sql`(${salesInvoices.paymentStatus} != 'PAID' AND ${salesInvoices.status} != 'CANCELLED')`
  ];

  if (params.locationId) {
    whereConditions.push(eq(salesInvoices.locationId, params.locationId));
  }

  if (isOverdueOnly) {
    whereConditions.push(sql`${salesInvoices.dueDate} IS NOT NULL AND ${salesInvoices.dueDate} < NOW()`);
  }

  const rawInvoices = await db
    .select({
      id: salesInvoices.id,
      invoiceNumber: salesInvoices.invoiceNumber,
      invoiceDate: salesInvoices.invoiceDate,
      dueDate: salesInvoices.dueDate,
      totalAmount: salesInvoices.totalAmount,
      advancePaid: salesInvoices.advancePaid,
      storedBalanceDue: salesInvoices.balanceDue,
      status: salesInvoices.status,
      orderCategory: salesInvoices.orderCategory,
      paymentMode: salesInvoices.paymentMode,
      customerId: salesInvoices.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      locationId: salesInvoices.locationId,
      locationName: locations.name,
      channelName: salesChannels.name,
      channelType: salesChannels.type,
      eventId: events.id,
      eventTitle: events.title,
      eventDate: events.eventDate,
      eventFunctionType: events.functionType,
      eventTimeSlot: events.timeSlot,
      eventPax: events.guaranteedPax,
      paidAmount: sql<number>`COALESCE((SELECT SUM(CAST(amount_applied AS NUMERIC)) FROM sales_receipt_allocations WHERE invoice_id = ${salesInvoices.id}), 0)`,
      creditApplied: sql<number>`COALESCE((SELECT SUM(CAST(applied_amount AS NUMERIC)) FROM credit_note_applications WHERE applied_to_invoice_id = ${salesInvoices.id}), 0)`
    })
    .from(salesInvoices)
    .leftJoin(customers, eq(salesInvoices.customerId, customers.id))
    .leftJoin(locations, eq(salesInvoices.locationId, locations.id))
    .leftJoin(salesChannels, eq(salesInvoices.channelId, salesChannels.id))
    .leftJoin(eventFinancials, eq(eventFinancials.invoiceId, salesInvoices.id))
    .leftJoin(events, eq(eventFinancials.eventId, events.id))
    .where(and(...whereConditions))
    .orderBy(desc(salesInvoices.invoiceDate));

  const invoiceIds = rawInvoices.map((inv) => inv.id);
  const linesByInvoiceId = new Map<
    string,
    {
      id: string;
      description: string;
      quantity: number;
      uom: string;
      unitRate: number;
      lineTotal: number;
    }[]
  >();

  if (invoiceIds.length > 0) {
    const rawLines = await db
      .select({
        id: salesInvoiceLines.id,
        invoiceId: salesInvoiceLines.invoiceId,
        description: salesInvoiceLines.description,
        itemDescription: salesInvoiceLines.itemDescription,
        quantity: salesInvoiceLines.quantity,
        uom: salesInvoiceLines.uom,
        unitRate: salesInvoiceLines.unitRate,
        lineTotal: salesInvoiceLines.lineTotal,
      })
      .from(salesInvoiceLines)
      .where(inArray(salesInvoiceLines.invoiceId, invoiceIds));

    for (const line of rawLines) {
      const list = linesByInvoiceId.get(line.invoiceId) || [];
      list.push({
        id: line.id,
        description: line.description || line.itemDescription,
        quantity: Number(line.quantity || 0),
        uom: line.uom || "NOS",
        unitRate: Number(line.unitRate || 0),
        lineTotal: Number(line.lineTotal || 0),
      });
      linesByInvoiceId.set(line.invoiceId, list);
    }
  }

  const invoices = rawInvoices.map((inv) => {
    const total = Number(inv.totalAmount || 0);
    const allocated = Number(inv.paidAmount || 0);
    const advance = Number(inv.advancePaid || 0);
    const effectivePaid = allocated > 0 ? allocated : advance;
    const credited = Number(inv.creditApplied || 0);
    const computedDue = Math.max(0, total - effectivePaid - credited);
    const balanceDue = inv.storedBalanceDue != null
      ? Math.max(0, Math.min(computedDue, Number(inv.storedBalanceDue)))
      : computedDue;
    const paid = Math.max(effectivePaid, total - balanceDue - credited);
    const lines = linesByInvoiceId.get(inv.id) || [];

    const isEventInvoice =
      Boolean(inv.eventId) ||
      inv.orderCategory === "CATERING_AND_EVENTS" ||
      inv.invoiceNumber.startsWith("INV-EVT-");

    let sourceLabel = "Sales Invoice";
    let sourceType: "EVENT" | "POS" | "CHANNEL" | "SALES" = "SALES";
    if (isEventInvoice) {
      sourceLabel = "Events & Catering";
      sourceType = "EVENT";
    } else if (inv.invoiceNumber.startsWith("TM-") || inv.channelType === "POS" || inv.channelType === "AGGREGATOR") {
      sourceLabel = inv.channelName || "POS / TMBill";
      sourceType = "POS";
    } else if (inv.channelName) {
      sourceLabel = inv.channelName;
      sourceType = "CHANNEL";
    }

    return {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      totalAmount: total,
      paidAmount: paid,
      creditApplied: credited,
      balanceDue,
      customerId: inv.customerId,
      customerName: inv.customerName || "Unknown Customer",
      customerPhone: inv.customerPhone || null,
      locationId: inv.locationId,
      locationName: inv.locationName || null,
      sourceLabel,
      sourceType,
      channelName: inv.channelName || null,
      orderCategory: inv.orderCategory || null,
      paymentMode: inv.paymentMode || null,
      eventId: inv.eventId || null,
      eventTitle: inv.eventTitle || null,
      eventDate: inv.eventDate || null,
      eventFunctionType: inv.eventFunctionType || null,
      eventTimeSlot: inv.eventTimeSlot || null,
      eventPax: inv.eventPax ?? null,
      lines,
    };
  });

  return (
    <InvoicesClient
      invoices={invoices}
      organizationId={organizationId}
      isOverdueOnly={isOverdueOnly}
    />
  );
}
