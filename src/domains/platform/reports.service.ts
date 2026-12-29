import { and, desc, eq, gte, lte } from "drizzle-orm";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { db } from "@/db";
import {
  employees,
  items,
  locations,
  people,
  purchaseOrders,
  reportRunLogs,
  reportSchedules,
  salesInvoices,
  savedReports,
  vendors,
} from "@/db/schema";
import { isGlobalUser, loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";
import { PlatformServiceError } from "./global-search.service";
import {
  REPORT_ENTITY_CATALOG,
  type ReportColumnMeta,
  type ReportDateMode,
  type ReportEntityType,
} from "./reports-catalog";

export {
  REPORT_ENTITY_CATALOG,
  type ReportColumnMeta,
  type ReportDateMode,
  type ReportEntityType,
};

export function resolveReportDateWindow(
  filters: Record<string, unknown> | null | undefined,
  now = new Date(),
): { dateFrom?: string; dateTo?: string; mode: ReportDateMode } {
  const mode = (String(filters?.dateMode || "FIXED").toUpperCase() as ReportDateMode) || "FIXED";
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  if (mode === "TODAY") {
    const today = fmt(now);
    return { dateFrom: today, dateTo: today, mode };
  }
  if (mode === "YESTERDAY") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yStr = fmt(y);
    return { dateFrom: yStr, dateTo: yStr, mode };
  }
  if (mode === "LAST_7_DAYS") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { dateFrom: fmt(start), dateTo: fmt(now), mode };
  }
  if (mode === "LAST_30_DAYS") {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { dateFrom: fmt(start), dateTo: fmt(now), mode };
  }
  if (mode === "MONTH_TO_DATE") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { dateFrom: fmt(start), dateTo: fmt(now), mode };
  }
  return {
    dateFrom: typeof filters?.dateFrom === "string" && filters.dateFrom ? filters.dateFrom : undefined,
    dateTo: typeof filters?.dateTo === "string" && filters.dateTo ? filters.dateTo : undefined,
    mode: "FIXED",
  };
}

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

async function queryReportData(input: {
  organizationId: string;
  locationId: string;
  entityType: ReportEntityType;
  columns?: string[];
  dateFrom?: string;
  dateTo?: string;
  groupBy?: string;
  statusFilter?: string;
  includeAllLocations?: boolean;
  limit?: number;
}): Promise<{
  columns: ReportColumnMeta[];
  rows: Array<Record<string, unknown>>;
  summary: { rowCount: number; totals: Record<string, number> };
}> {
  const entityMeta = REPORT_ENTITY_CATALOG[input.entityType];
  const rowLimit = Math.min(Math.max(input.limit ?? 500, 1), 2000);
  const allLocs = Boolean(input.includeAllLocations);

  let rawRows: Array<Record<string, unknown>> = [];

  if (input.entityType === "SALES_INVOICES") {
    const conds = [eq(salesInvoices.organizationId, input.organizationId)];
    if (!allLocs) conds.push(eq(salesInvoices.locationId, input.locationId));
    if (input.dateFrom) conds.push(gte(salesInvoices.issueDate, new Date(input.dateFrom)));
    if (input.dateTo) conds.push(lte(salesInvoices.issueDate, new Date(`${input.dateTo}T23:59:59.999Z`)));
    if (input.statusFilter?.trim()) conds.push(eq(salesInvoices.paymentStatus, input.statusFilter.trim()));

    const data = await db
      .select({
        locationName: locations.name,
        invoiceNumber: salesInvoices.invoiceNumber,
        customerName: salesInvoices.customerName,
        issueDate: salesInvoices.issueDate,
        grandTotal: salesInvoices.grandTotal,
        paymentStatus: salesInvoices.paymentStatus,
        paymentMode: salesInvoices.paymentMode,
      })
      .from(salesInvoices)
      .leftJoin(locations, eq(salesInvoices.locationId, locations.id))
      .where(and(...conds))
      .orderBy(desc(salesInvoices.issueDate))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      locationName: r.locationName || "-",
      issueDate: r.issueDate.toISOString().slice(0, 10),
    }));
  } else if (input.entityType === "PURCHASE_ORDERS") {
    const conds = [eq(purchaseOrders.organizationId, input.organizationId)];
    if (!allLocs) conds.push(eq(purchaseOrders.locationId, input.locationId));
    if (input.dateFrom) conds.push(gte(purchaseOrders.createdAt, new Date(input.dateFrom)));
    if (input.dateTo) conds.push(lte(purchaseOrders.createdAt, new Date(`${input.dateTo}T23:59:59.999Z`)));
    if (input.statusFilter?.trim()) conds.push(eq(purchaseOrders.status, input.statusFilter.trim()));

    const data = await db
      .select({
        locationName: locations.name,
        poNumber: purchaseOrders.poNumber,
        vendorName: vendors.name,
        status: purchaseOrders.status,
        paymentMethod: purchaseOrders.paymentMethod,
        totalAmount: purchaseOrders.totalAmount,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .leftJoin(locations, eq(purchaseOrders.locationId, locations.id))
      .where(and(...conds))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      locationName: r.locationName || "-",
      poNumber: r.poNumber || "-",
      vendorName: r.vendorName || "-",
      createdAt: r.createdAt.toISOString().slice(0, 10),
    }));
  } else if (input.entityType === "INVENTORY_ITEMS") {
    const conds = [eq(items.organizationId, input.organizationId)];
    if (!allLocs) conds.push(eq(items.locationId, input.locationId));
    if (input.statusFilter?.trim()) conds.push(eq(items.itemType, input.statusFilter.trim()));

    const data = await db
      .select({
        locationName: locations.name,
        nameEn: items.nameEn,
        itemType: items.itemType,
        unit: items.unit,
        currentPrice: items.currentPrice,
        baseMinStock: items.baseMinStock,
        isActive: items.isActive,
      })
      .from(items)
      .leftJoin(locations, eq(items.locationId, locations.id))
      .where(and(...conds))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      locationName: r.locationName || "-",
      isActive: r.isActive ? "Yes" : "No",
    }));
  } else if (input.entityType === "EMPLOYEES") {
    const conds = [eq(employees.organizationId, input.organizationId)];
    if (!allLocs) conds.push(eq(employees.locationId, input.locationId));
    if (input.statusFilter?.trim()) {
      conds.push(eq(employees.status, input.statusFilter.trim() as "ACTIVE" | "DRAFT" | "INACTIVE" | "EXITED" | "NOTICE_PERIOD"));
    }

    const data = await db
      .select({
        locationName: locations.name,
        employeeCode: employees.employeeCode,
        displayName: people.displayName,
        jobTitle: employees.jobTitle,
        status: employees.status,
        employmentStartDate: employees.employmentStartDate,
        phone: people.phone,
      })
      .from(employees)
      .innerJoin(people, eq(employees.personId, people.id))
      .leftJoin(locations, eq(employees.locationId, locations.id))
      .where(and(...conds))
      .limit(rowLimit);

    rawRows = data.map((r) => ({
      ...r,
      locationName: r.locationName || "-",
      jobTitle: r.jobTitle || "-",
      phone: r.phone || "-",
    }));
  }

  // Group By aggregation if requested
  const groupKey = input.groupBy?.trim();
  const numericCols = entityMeta.columns.filter((c) => c.numeric);

  if (groupKey && (groupKey === "locationName" || entityMeta.columns.some((c) => c.key === groupKey && c.groupable))) {
    const groupLabel =
      groupKey === "locationName"
        ? "Branch"
        : entityMeta.columns.find((c) => c.key === groupKey)?.label || groupKey;

    const groups = new Map<string, { count: number; sums: Record<string, number> }>();
    for (const row of rawRows) {
      const k = String(row[groupKey] ?? "Unspecified") || "Unspecified";
      const entry = groups.get(k) ?? { count: 0, sums: {} };
      entry.count += 1;
      for (const nc of numericCols) {
        entry.sums[nc.key] = (entry.sums[nc.key] ?? 0) + Number(row[nc.key] || 0);
      }
      groups.set(k, entry);
    }

    const groupedCols: ReportColumnMeta[] = [
      { key: groupKey, label: groupLabel, groupable: true },
      { key: "_count", label: "Count", numeric: true },
      ...numericCols,
    ];
    const groupedRows = Array.from(groups.entries()).map(([k, val]) => {
      const row: Record<string, unknown> = {
        [groupKey]: k,
        _count: val.count,
      };
      for (const nc of numericCols) {
        row[nc.key] = Number((val.sums[nc.key] ?? 0).toFixed(2));
      }
      return row;
    });

    const totals: Record<string, number> = { _count: rawRows.length };
    for (const nc of numericCols) {
      totals[nc.key] = Number(
        groupedRows.reduce((s, r) => s + Number(r[nc.key] || 0), 0).toFixed(2),
      );
    }

    return {
      columns: groupedCols,
      rows: groupedRows,
      summary: { rowCount: rawRows.length, totals },
    };
  }

  // Standard ungrouped projection
  const baseCols: ReportColumnMeta[] = allLocs
    ? [{ key: "locationName", label: "Branch", groupable: true }, ...entityMeta.columns]
    : entityMeta.columns;
  const validKeys = new Set(baseCols.map((c) => c.key));
  const selectedCols =
    input.columns && input.columns.length > 0
      ? baseCols.filter(
          (c) => (allLocs && c.key === "locationName") || (input.columns!.includes(c.key) && validKeys.has(c.key)),
        )
      : baseCols;

  if (selectedCols.length === 0) {
    throw new PlatformServiceError("At least one valid column must be selected", "VALIDATION_ERROR");
  }

  const projectedRows = rawRows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const col of selectedCols) {
      out[col.key] = row[col.key] ?? "";
    }
    return out;
  });

  const totals: Record<string, number> = {};
  for (const col of selectedCols) {
    if (col.numeric) {
      totals[col.key] = Number(
        projectedRows.reduce((s, r) => s + Number(r[col.key] || 0), 0).toFixed(2),
      );
    }
  }

  return {
    columns: selectedCols,
    rows: projectedRows,
    summary: { rowCount: projectedRows.length, totals },
  };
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
    groupBy?: string;
    statusFilter?: string;
    includeAllLocations?: boolean;
    limit?: number;
  },
) {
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

  if (input.includeAllLocations) {
    const global = await isGlobalUser(actor!.id, organizationId);
    if (!global) {
      throw new PlatformServiceError(
        "All-locations rollup is restricted to Organization Owners / Global roles",
        "FORBIDDEN",
      );
    }
  }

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

  return queryReportData({
    organizationId,
    locationId,
    entityType: input.entityType,
    columns: input.columns,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    groupBy: input.groupBy,
    statusFilter: input.statusFilter,
    includeAllLocations: input.includeAllLocations,
    limit: input.limit,
  });
}

export function buildReportBuffer(
  format: "xlsx" | "pdf",
  title: string,
  columns: ReportColumnMeta[],
  rows: Array<Record<string, unknown>>,
  totals: Record<string, number>,
): Buffer {
  if (format === "xlsx") {
    const sheetRows = rows.map((r) => {
      const mapped: Record<string, unknown> = {};
      for (const col of columns) {
        mapped[col.label] = r[col.key] ?? "";
      }
      return mapped;
    });
    if (Object.keys(totals).length > 0) {
      const totalRow: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        totalRow[col.label] = i === 0 ? "TOTAL" : totals[col.key] ?? "";
      });
      sheetRows.push(totalRow);
    }
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    XLSX.utils.book_append_sheet(wb, ws, "Report");
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  }

  const doc = new jsPDF({ orientation: "landscape" });
  doc.setFontSize(14);
  doc.text(title, 14, 16);
  const body = rows.map((r) => columns.map((c) => String(r[c.key] ?? "")));
  if (Object.keys(totals).length > 0) {
    body.push(columns.map((c, i) => (i === 0 ? "TOTAL" : totals[c.key] != null ? String(totals[c.key]) : "")));
  }
  autoTable(doc, {
    startY: 22,
    head: [columns.map((c) => c.label)],
    body,
  });
  return Buffer.from(doc.output("arraybuffer"));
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

/**
 * Computes the next UTC Date for a schedule given IST (+05:30) wall-clock sendTime ("HH:MM"),
 * optional dayOfWeek (0=Sun..6=Sat), and dayOfMonth (1..28).
 */
export function computeNextRunAt(
  frequency: string,
  fromDate = new Date(),
  opts?: { sendTime?: string; dayOfWeek?: number | null; dayOfMonth?: number | null },
): Date {
  const [hhStr, mmStr] = (opts?.sendTime || "09:00").split(":");
  const hh = Math.min(Math.max(Number(hhStr) || 9, 0), 23);
  const mm = Math.min(Math.max(Number(mmStr) || 0, 0), 59);

  // Shift to IST (+05:30) wall clock in UTC fields
  const istOffsetMs = 330 * 60 * 1000;
  const istNow = new Date(fromDate.getTime() + istOffsetMs);
  const candidate = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), hh, mm, 0, 0),
  );

  if (frequency === "WEEKLY") {
    const targetDow = opts?.dayOfWeek ?? 1; // Default Monday
    const currentDow = candidate.getUTCDay();
    let daysAhead = (targetDow - currentDow + 7) % 7;
    if (daysAhead === 0 && candidate.getTime() <= istNow.getTime()) {
      daysAhead = 7;
    }
    candidate.setUTCDate(candidate.getUTCDate() + daysAhead);
  } else if (frequency === "MONTHLY") {
    const targetDom = Math.min(Math.max(opts?.dayOfMonth ?? 1, 1), 28);
    candidate.setUTCDate(targetDom);
    if (candidate.getTime() <= istNow.getTime()) {
      candidate.setUTCMonth(candidate.getUTCMonth() + 1);
      candidate.setUTCDate(targetDom);
    }
  } else {
    if (candidate.getTime() <= istNow.getTime()) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
  }

  return new Date(candidate.getTime() - istOffsetMs);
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
    sendTime?: string;
    dayOfWeek?: number | null;
    dayOfMonth?: number | null;
    attachmentFormat?: "PDF" | "XLSX" | "NONE";
    includeAllLocations?: boolean;
  },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  if (input.includeAllLocations) {
    const global = await isGlobalUser(actor!.id, input.organizationId);
    if (!global) {
      throw new PlatformServiceError(
        "All-locations scheduled rollup requires Organization Owner / Global role",
        "FORBIDDEN",
      );
    }
  }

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

  const sendTime = input.sendTime || "09:00";
  const nextRunAt = computeNextRunAt(input.frequency, new Date(), {
    sendTime,
    dayOfWeek: input.dayOfWeek,
    dayOfMonth: input.dayOfMonth,
  });

  const [schedule] = await db
    .insert(reportSchedules)
    .values({
      organizationId: input.organizationId,
      locationId: input.locationId,
      savedReportId: input.savedReportId,
      frequency: input.frequency,
      channel: input.channel,
      recipientsJson: input.recipients,
      sendTime,
      dayOfWeek: input.dayOfWeek ?? null,
      dayOfMonth: input.dayOfMonth ?? null,
      attachmentFormat: input.attachmentFormat || "PDF",
      includeAllLocations: Boolean(input.includeAllLocations),
      nextRunAt,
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
      sendTime: reportSchedules.sendTime,
      dayOfWeek: reportSchedules.dayOfWeek,
      dayOfMonth: reportSchedules.dayOfMonth,
      attachmentFormat: reportSchedules.attachmentFormat,
      includeAllLocations: reportSchedules.includeAllLocations,
      lastStatus: reportSchedules.lastStatus,
      lastError: reportSchedules.lastError,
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

export async function toggleReportSchedule(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; scheduleId: string; isActive: boolean },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const updated = await db
    .update(reportSchedules)
    .set({ isActive: input.isActive })
    .where(
      and(
        eq(reportSchedules.id, input.scheduleId),
        eq(reportSchedules.organizationId, input.organizationId),
        eq(reportSchedules.locationId, input.locationId),
      ),
    )
    .returning();

  if (updated.length === 0) {
    throw new PlatformServiceError("Schedule not found", "NOT_FOUND");
  }
  return updated[0];
}

export async function deleteReportSchedule(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; scheduleId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const deleted = await db
    .delete(reportSchedules)
    .where(
      and(
        eq(reportSchedules.id, input.scheduleId),
        eq(reportSchedules.organizationId, input.organizationId),
        eq(reportSchedules.locationId, input.locationId),
      ),
    )
    .returning({ id: reportSchedules.id });

  if (deleted.length === 0) {
    throw new PlatformServiceError("Schedule not found", "NOT_FOUND");
  }
  return { ok: true };
}

export async function listReportRunLogs(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  return db
    .select({
      id: reportRunLogs.id,
      scheduleId: reportRunLogs.scheduleId,
      reportName: savedReports.name,
      status: reportRunLogs.status,
      rowCount: reportRunLogs.rowCount,
      recipientsCount: reportRunLogs.recipientsCount,
      errorMessage: reportRunLogs.errorMessage,
      executedAt: reportRunLogs.executedAt,
    })
    .from(reportRunLogs)
    .innerJoin(reportSchedules, eq(reportRunLogs.scheduleId, reportSchedules.id))
    .innerJoin(savedReports, eq(reportSchedules.savedReportId, savedReports.id))
    .where(
      and(
        eq(reportSchedules.organizationId, input.organizationId),
        eq(reportSchedules.locationId, input.locationId),
      ),
    )
    .orderBy(desc(reportRunLogs.executedAt))
    .limit(30);
}

export async function listOrgRecipients(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const rows = await db
    .select({
      employeeId: employees.id,
      name: people.displayName,
      jobTitle: employees.jobTitle,
      phone: people.phone,
    })
    .from(employees)
    .innerJoin(people, eq(employees.personId, people.id))
    .where(
      and(
        eq(employees.organizationId, input.organizationId),
        eq(employees.status, "ACTIVE"),
      ),
    )
    .limit(200);

  return rows.filter((r) => Boolean(r.phone?.trim()));
}

async function dispatchScheduleOnce(
  schedule: typeof reportSchedules.$inferSelect,
  report: typeof savedReports.$inferSelect,
  now = new Date(),
): Promise<{ status: "SENT" | "PARTIAL" | "FAILED"; rowCount: number; errorMessage: string | null }> {
  const filters = (report.filtersJson || {}) as Record<string, unknown>;
  const window = resolveReportDateWindow(filters, now);
  const result = await queryReportData({
    organizationId: report.organizationId,
    locationId: report.locationId,
    entityType: report.entityType as ReportEntityType,
    columns: report.columnsJson,
    dateFrom: window.dateFrom,
    dateTo: window.dateTo,
    groupBy: typeof filters.groupBy === "string" ? filters.groupBy : undefined,
    statusFilter: typeof filters.statusFilter === "string" ? filters.statusFilter : undefined,
    includeAllLocations: schedule.includeAllLocations,
  });

  const recipients = Array.isArray(schedule.recipientsJson)
    ? schedule.recipientsJson.filter((p) => Boolean(p?.trim()))
    : [];

  let sentCount = 0;
  let lastErr: string | null = null;

  if (schedule.channel === "WHATSAPP" && recipients.length > 0) {
    const { sendWhatsAppDocument, sendWhatsAppTextMessage } = await import("@/lib/whatsapp");
    const rangeText = window.dateFrom && window.dateTo ? `${window.dateFrom} to ${window.dateTo}` : "All Dates";
    const totalLines = Object.entries(result.summary.totals)
      .filter(([k]) => k !== "_count")
      .map(([k, v]) => `• ${k}: ₹${Number(v).toLocaleString("en-IN")}`)
      .join("\n");

    const caption =
      `📊 *Kalki BOS Report: ${report.name}*\n` +
      `Period (${window.mode}): ${rangeText}\n` +
      `Records: ${result.summary.rowCount}` +
      (totalLines ? `\n${totalLines}` : "");

    const fmt = (schedule.attachmentFormat || "PDF").toUpperCase();
    let fileBuf: Buffer | null = null;
    let filename = `${report.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.${fmt === "XLSX" ? "xlsx" : "pdf"}`;
    let mimeType =
      fmt === "XLSX"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf";

    if (fmt === "PDF" || fmt === "XLSX") {
      fileBuf = buildReportBuffer(
        fmt === "XLSX" ? "xlsx" : "pdf",
        `Kalki BOS — ${report.name} (${rangeText})`,
        result.columns,
        result.rows,
        result.summary.totals,
      );
    }

    for (const phone of recipients) {
      const resp = fileBuf
        ? await sendWhatsAppDocument(phone.trim(), fileBuf, filename, caption, report.organizationId, mimeType)
        : await sendWhatsAppTextMessage(phone.trim(), caption, report.organizationId);
      if (resp.success) {
        sentCount++;
      } else {
        lastErr = resp.error || "WhatsApp send failed";
      }
    }
  } else if (recipients.length === 0) {
    lastErr = "No recipients configured";
  }

  const status: "SENT" | "PARTIAL" | "FAILED" =
    recipients.length === 0 || sentCount === 0
      ? "FAILED"
      : sentCount < recipients.length
        ? "PARTIAL"
        : "SENT";

  await db.insert(reportRunLogs).values({
    organizationId: report.organizationId,
    scheduleId: schedule.id,
    status,
    rowCount: result.summary.rowCount,
    recipientsCount: recipients.length,
    errorMessage: lastErr,
    executedAt: now,
  });

  await db
    .update(reportSchedules)
    .set({
      lastRunAt: now,
      lastStatus: status,
      lastError: lastErr,
    })
    .where(eq(reportSchedules.id, schedule.id));

  return { status, rowCount: result.summary.rowCount, errorMessage: lastErr };
}

export async function runScheduleNow(
  actor: { id: string } | null,
  input: { organizationId: string; locationId: string; scheduleId: string },
) {
  const grants = await loadAuthorizationGrants(actor?.id ?? "");
  assertScopeAccess(actor, input.organizationId, input.locationId, grants);

  const [row] = await db
    .select({ schedule: reportSchedules, report: savedReports })
    .from(reportSchedules)
    .innerJoin(savedReports, eq(reportSchedules.savedReportId, savedReports.id))
    .where(
      and(
        eq(reportSchedules.id, input.scheduleId),
        eq(reportSchedules.organizationId, input.organizationId),
        eq(reportSchedules.locationId, input.locationId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new PlatformServiceError("Schedule not found", "NOT_FOUND");
  }

  return dispatchScheduleOnce(row.schedule, row.report, new Date());
}

export async function processDueReportSchedules(now = new Date()): Promise<{ processed: number }> {
  const due = await db
    .select({
      schedule: reportSchedules,
      report: savedReports,
    })
    .from(reportSchedules)
    .innerJoin(savedReports, eq(reportSchedules.savedReportId, savedReports.id))
    .where(and(eq(reportSchedules.isActive, true), lte(reportSchedules.nextRunAt, now)))
    .limit(50);

  let processed = 0;
  for (const { schedule, report } of due) {
    try {
      await dispatchScheduleOnce(schedule, report, now);
    } catch (err) {
      console.error("[ReportSchedule] Failed to dispatch schedule", schedule.id, err);
    }

    await db
      .update(reportSchedules)
      .set({
        nextRunAt: computeNextRunAt(schedule.frequency, now, {
          sendTime: schedule.sendTime,
          dayOfWeek: schedule.dayOfWeek,
          dayOfMonth: schedule.dayOfMonth,
        }),
      })
      .where(eq(reportSchedules.id, schedule.id));
    processed++;
  }
  return { processed };
}
