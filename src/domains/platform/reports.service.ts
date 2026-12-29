import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  employees,
  items,
  people,
  purchaseOrders,
  reportSchedules,
  salesInvoices,
  savedReports,
  vendors,
} from "@/db/schema";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";
import { PlatformServiceError } from "./global-search.service";

export type ReportEntityType =
  | "SALES_INVOICES"
  | "PURCHASE_ORDERS"
  | "INVENTORY_ITEMS"
  | "EMPLOYEES";

export interface ReportColumnMeta {
  key: string;
  label: string;
}

export const REPORT_ENTITY_CATALOG: Record<
  ReportEntityType,
  {
    label: string;
    requiredPermissions: string[];
    columns: ReportColumnMeta[];
  }
> = {
  SALES_INVOICES: {
    label: "Sales Invoices",
    requiredPermissions: ["sales.orders:read", "finance.invoices:read"],
    columns: [
      { key: "invoiceNumber", label: "Invoice #" },
      { key: "customerName", label: "Customer" },
      { key: "issueDate", label: "Date" },
      { key: "grandTotal", label: "Grand Total" },
      { key: "paymentStatus", label: "Payment Status" },
      { key: "paymentMode", label: "Payment Mode" },
    ],
  },
  PURCHASE_ORDERS: {
    label: "Purchase Orders",
    requiredPermissions: ["purchasing.orders:read"],
    columns: [
      { key: "poNumber", label: "PO #" },
      { key: "vendorName", label: "Vendor" },
      { key: "status", label: "Status" },
      { key: "paymentMethod", label: "Payment Method" },
      { key: "totalAmount", label: "Total Amount" },
      { key: "createdAt", label: "Created At" },
    ],
  },
  INVENTORY_ITEMS: {
    label: "Inventory Items",
    requiredPermissions: ["inventory.items:read"],
    columns: [
      { key: "nameEn", label: "Item Name" },
      { key: "itemType", label: "Type" },
      { key: "unit", label: "Unit" },
      { key: "currentPrice", label: "Current Price" },
      { key: "baseMinStock", label: "Min Stock" },
      { key: "isActive", label: "Active" },
    ],
  },
  EMPLOYEES: {
    label: "Employees",
    requiredPermissions: ["employee.directory:read"],
    columns: [
      { key: "employeeCode", label: "Employee Code" },
      { key: "displayName", label: "Name" },
      { key: "jobTitle", label: "Job Title" },
      { key: "status", label: "Status" },
      { key: "employmentStartDate", label: "Start Date" },
      { key: "phone", label: "Phone" },
    ],
  },
};

function assertScopeAccess(
  actor: { id: string } | null,
  organizationId: string,
  locationId: string,
  grants: Awaited<ReturnType<typeof loadAuthorizationGrants>>,
) {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const hasLocationAccess =
    grants.isOwner ||
    grants.organizationMemberships.includes(organizationId) ||
    grants.locationMemberships.some(
      (m) => m.organizationId === organizationId && m.locationId === locationId,
    );
  if (!hasLocationAccess) {
    throw new PlatformServiceError(
      "You do not have access to this organization or location",
      "FORBIDDEN",
    );
  }
}

export async function runCustomReport(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    entityType: ReportEntityType;
    columns?: string[];
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
  },
): Promise<{
  columns: ReportColumnMeta[];
  rows: Array<Record<string, unknown>>;
}> {
  const organizationId = input.organizationId?.trim();
  const locationId = input.locationId?.trim();
  const entityMeta = REPORT_ENTITY_CATALOG[input.entityType];

  if (!organizationId || !locationId || !entityMeta) {
    throw new PlatformServiceError(
      "Valid organizationId, locationId, and entityType are required",
      "VALIDATION_ERROR",
    );
  }

  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, organizationId, locationId, grants);

  const authorized = isAnyPermissionAuthorized(
    actor!,
    {
      organizationId,
      locationId,
      permissions: entityMeta.requiredPermissions,
    },
    grants,
  );
  if (!authorized) {
    throw new PlatformServiceError(
      `Missing permission to report on ${entityMeta.label}`,
      "FORBIDDEN",
    );
  }

  const validKeys = new Set(entityMeta.columns.map((c) => c.key));
  const selectedCols =
    input.columns && input.columns.length > 0
      ? entityMeta.columns.filter((c) => input.columns!.includes(c.key) && validKeys.has(c.key))
      : entityMeta.columns;

  if (selectedCols.length === 0) {
    throw new PlatformServiceError("At least one valid column must be selected", "VALIDATION_ERROR");
  }

  const rowLimit = Math.min(Math.max(input.limit ?? 200, 1), 1000);
  let rawRows: Array<Record<string, unknown>> = [];

  if (input.entityType === "SALES_INVOICES") {
    const conds = [
      eq(salesInvoices.organizationId, organizationId),
      eq(salesInvoices.locationId, locationId),
    ];
    if (input.dateFrom) conds.push(gte(salesInvoices.issueDate, new Date(input.dateFrom)));
    if (input.dateTo) conds.push(lte(salesInvoices.issueDate, new Date(`${input.dateTo}T23:59:59.999Z`)));

    const data = await db
      .select({
        invoiceNumber: salesInvoices.invoiceNumber,
        customerName: salesInvoices.customerName,
        issueDate: salesInvoices.issueDate,
        grandTotal: salesInvoices.grandTotal,
        paymentStatus: salesInvoices.paymentStatus,
        paymentMode: salesInvoices.paymentMode,
      })
      .from(salesInvoices)
      .where(and(...conds))
      .orderBy(desc(salesInvoices.issueDate))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      issueDate: r.issueDate.toISOString().slice(0, 10),
    }));
  } else if (input.entityType === "PURCHASE_ORDERS") {
    const conds = [
      eq(purchaseOrders.organizationId, organizationId),
      eq(purchaseOrders.locationId, locationId),
    ];
    if (input.dateFrom) conds.push(gte(purchaseOrders.createdAt, new Date(input.dateFrom)));
    if (input.dateTo) conds.push(lte(purchaseOrders.createdAt, new Date(`${input.dateTo}T23:59:59.999Z`)));

    const data = await db
      .select({
        poNumber: purchaseOrders.poNumber,
        vendorName: vendors.name,
        status: purchaseOrders.status,
        paymentMethod: purchaseOrders.paymentMethod,
        totalAmount: purchaseOrders.totalAmount,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .where(and(...conds))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      poNumber: r.poNumber || "-",
      vendorName: r.vendorName || "-",
      createdAt: r.createdAt.toISOString().slice(0, 10),
    }));
  } else if (input.entityType === "INVENTORY_ITEMS") {
    const data = await db
      .select({
        nameEn: items.nameEn,
        itemType: items.itemType,
        unit: items.unit,
        currentPrice: items.currentPrice,
        baseMinStock: items.baseMinStock,
        isActive: items.isActive,
      })
      .from(items)
      .where(
        and(
          eq(items.organizationId, organizationId),
          eq(items.locationId, locationId),
        ),
      )
      .limit(rowLimit);

    rawRows = data.map((r) => ({ ...r, isActive: r.isActive ? "Yes" : "No" }));
  } else if (input.entityType === "EMPLOYEES") {
    const data = await db
      .select({
        employeeCode: employees.employeeCode,
        displayName: people.displayName,
        jobTitle: employees.jobTitle,
        status: employees.status,
        employmentStartDate: employees.employmentStartDate,
        phone: people.phone,
      })
      .from(employees)
      .innerJoin(people, eq(employees.personId, people.id))
      .where(
        and(
          eq(employees.organizationId, organizationId),
          eq(employees.locationId, locationId),
        ),
      )
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      jobTitle: r.jobTitle || "-",
      phone: r.phone || "-",
    }));
  }

  const projectedRows = rawRows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const col of selectedCols) {
      out[col.key] = row[col.key] ?? "";
    }
    return out;
  });

  return { columns: selectedCols, rows: projectedRows };
}

export async function saveReportDefinition(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    name: string;
    entityType: ReportEntityType;
    columns: string[];
    filters?: Record<string, unknown>;
  },
) {
  const organizationId = input.organizationId?.trim();
  const locationId = input.locationId?.trim();
  const name = input.name?.trim();
  if (!organizationId || !locationId || !name || !REPORT_ENTITY_CATALOG[input.entityType]) {
    throw new PlatformServiceError("Invalid saved report payload", "VALIDATION_ERROR");
  }

  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, organizationId, locationId, grants);

  const [created] = await db
    .insert(savedReports)
    .values({
      organizationId,
      locationId,
      name,
      entityType: input.entityType,
      columnsJson: input.columns,
      filtersJson: input.filters ?? {},
      createdByUserId: actor!.id,
    })
    .returning();

  return created;
}

export async function listSavedReports(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  return db
    .select()
    .from(savedReports)
    .where(
      and(
        eq(savedReports.organizationId, input.organizationId),
        eq(savedReports.locationId, input.locationId),
      ),
    )
    .orderBy(desc(savedReports.createdAt));
}

export async function deleteSavedReport(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; reportId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const deleted = await db
    .delete(savedReports)
    .where(
      and(
        eq(savedReports.id, input.reportId),
        eq(savedReports.organizationId, input.organizationId),
        eq(savedReports.locationId, input.locationId),
      ),
    )
    .returning({ id: savedReports.id });

  if (deleted.length === 0) {
    throw new PlatformServiceError("Saved report not found", "NOT_FOUND");
  }
  return { ok: true };
}

export function computeNextRunAt(frequency: string, fromDate = new Date()): Date {
  const next = new Date(fromDate);
  if (frequency === "WEEKLY") {
    next.setDate(next.getDate() + 7);
  } else if (frequency === "MONTHLY") {
    next.setMonth(next.getMonth() + 1);
  } else {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

export async function createReportSchedule(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    savedReportId: string;
    frequency: "DAILY" | "WEEKLY" | "MONTHLY";
    channel: "WHATSAPP" | "IN_APP";
    recipients: string[];
  },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const [report] = await db
    .select({ id: savedReports.id })
    .from(savedReports)
    .where(
      and(
        eq(savedReports.id, input.savedReportId),
        eq(savedReports.organizationId, input.organizationId),
        eq(savedReports.locationId, input.locationId),
      ),
    );
  if (!report) {
    throw new PlatformServiceError("Saved report not found in this location", "NOT_FOUND");
  }

  const [schedule] = await db
    .insert(reportSchedules)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      savedReportId: input.savedReportId,
      frequency: input.frequency,
      channel: input.channel,
      recipientsJson: input.recipients,
      nextRunAt: computeNextRunAt(input.frequency),
    })
    .returning();

  return schedule;
}

export async function listReportSchedules(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  return db
    .select({
      id: reportSchedules.id,
      savedReportId: reportSchedules.savedReportId,
      reportName: savedReports.name,
      entityType: savedReports.entityType,
      frequency: reportSchedules.frequency,
      channel: reportSchedules.channel,
      recipientsJson: reportSchedules.recipientsJson,
      isActive: reportSchedules.isActive,
      lastRunAt: reportSchedules.lastRunAt,
      nextRunAt: reportSchedules.nextRunAt,
    })
    .from(reportSchedules)
    .innerJoin(savedReports, eq(reportSchedules.savedReportId, savedReports.id))
    .where(
      and(
        eq(reportSchedules.organizationId, input.organizationId),
        eq(reportSchedules.locationId, input.locationId),
      ),
    )
    .orderBy(desc(reportSchedules.createdAt));
}

export async function processDueReportSchedules(now = new Date()): Promise<{ processed: number }> {
  const due = await db
    .select()
    .from(reportSchedules)
    .where(and(eq(reportSchedules.isActive, true), lte(reportSchedules.nextRunAt, now)))
    .limit(50);

  let processed = 0;
  for (const sched of due) {
    await db
      .update(reportSchedules)
      .set({
        lastRunAt: now,
        nextRunAt: computeNextRunAt(sched.frequency, now),
      })
      .where(eq(reportSchedules.id, sched.id));
    processed++;
  }
  return { processed };
}
