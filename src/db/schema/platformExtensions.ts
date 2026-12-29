import {
  boolean,
  date,
  decimal,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  authUsers,
  employees,
  items,
  locations,
  organizations,
  vendors,
} from "../schema";

// ==========================================
// PHASE 2: Custom Report Builder & Schedules
// ==========================================
export const savedReports = pgTable(
  "saved_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    entityType: varchar("entity_type", { length: 50 }).notNull(),
    columnsJson: jsonb("columns_json").$type<string[]>().notNull(),
    filtersJson: jsonb("filters_json").$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: text("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("saved_reports_org_loc_idx").on(table.organizationId, table.locationId),
  ],
);

export const reportSchedules = pgTable(
  "report_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    savedReportId: uuid("saved_report_id")
      .notNull()
      .references(() => savedReports.id, { onDelete: "cascade" }),
    frequency: varchar("frequency", { length: 20 }).notNull().default("DAILY"),
    channel: varchar("channel", { length: 20 }).notNull().default("WHATSAPP"),
    recipientsJson: jsonb("recipients_json").$type<string[]>().notNull().default([]),
    sendTime: varchar("send_time", { length: 5 }).notNull().default("09:00"),
    dayOfWeek: integer("day_of_week"),
    dayOfMonth: integer("day_of_month"),
    timezone: varchar("timezone", { length: 50 }).notNull().default("Asia/Kolkata"),
    attachmentFormat: varchar("attachment_format", { length: 10 }).notNull().default("PDF"),
    includeAllLocations: boolean("include_all_locations").notNull().default(false),
    lastStatus: varchar("last_status", { length: 20 }),
    lastError: text("last_error"),
    isActive: boolean("is_active").notNull().default(true),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("report_schedules_org_loc_idx").on(table.organizationId, table.locationId),
    index("report_schedules_due_idx").on(table.isActive, table.nextRunAt),
  ],
);

export const reportRunLogs = pgTable(
  "report_run_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id")
      .notNull()
      .references(() => reportSchedules.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 20 }).notNull(), // SENT | PARTIAL | FAILED
    rowCount: integer("row_count").notNull().default(0),
    recipientsCount: integer("recipients_count").notNull().default(0),
    errorMessage: text("error_message"),
    executedAt: timestamp("executed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("report_run_logs_sched_idx").on(table.scheduleId, table.executedAt),
  ],
);

// ==========================================
// PHASE 3: Period Locking & Bank Reconciliation
// ==========================================
export const fiscalPeriods = pgTable(
  "fiscal_periods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("OPEN"), // OPEN | SOFT_LOCKED | CLOSED
    closedByUserId: text("closed_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("fiscal_periods_org_dates_idx").on(
      table.organizationId,
      table.startDate,
      table.endDate,
    ),
  ],
);

export const bankStatementLines = pgTable(
  "bank_statement_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    bankAccountId: uuid("bank_account_id"),
    txDate: date("tx_date").notNull(),
    description: text("description").notNull(),
    referenceNo: varchar("reference_no", { length: 120 }),
    debit: decimal("debit", { precision: 14, scale: 2 }).notNull().default("0.00"),
    credit: decimal("credit", { precision: 14, scale: 2 }).notNull().default("0.00"),
    matchStatus: varchar("match_status", { length: 20 }).notNull().default("UNMATCHED"), // UNMATCHED | SUGGESTED | RECONCILED
    matchedSourceType: varchar("matched_source_type", { length: 40 }),
    matchedSourceId: uuid("matched_source_id"),
    reconciledByUserId: text("reconciled_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("bank_stmt_lines_org_loc_idx").on(
      table.organizationId,
      table.locationId,
      table.matchStatus,
    ),
  ],
);

// ==========================================
// PHASE 4: Barcodes & Automated Reorder Rules
// ==========================================
export const itemBarcodes = pgTable(
  "item_barcodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    barcode: varchar("barcode", { length: 120 }).notNull(),
    label: varchar("label", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("item_barcodes_org_loc_code_unique").on(
      table.organizationId,
      table.locationId,
      table.barcode,
    ),
    index("item_barcodes_item_idx").on(table.itemId),
  ],
);

export const itemReorderRules = pgTable(
  "item_reorder_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    preferredVendorId: uuid("preferred_vendor_id").references(() => vendors.id, {
      onDelete: "set null",
    }),
    minQty: numeric("min_qty").notNull(),
    reorderQty: numeric("reorder_qty").notNull(),
    maxQty: numeric("max_qty"),
    autoCreateDraftPo: boolean("auto_create_draft_po").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("item_reorder_rules_org_loc_item_unique").on(
      table.organizationId,
      table.locationId,
      table.itemId,
    ),
  ],
);

// ==========================================
// PHASE 5: CRM Pipeline, Expense Claims, Assets & Targets
// ==========================================
export const crmDeals = pgTable(
  "crm_deals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    customerName: text("customer_name").notNull(),
    contactPhone: varchar("contact_phone", { length: 40 }),
    stage: varchar("stage", { length: 30 }).notNull().default("NEW"), // NEW | QUALIFIED | PROPOSAL | NEGOTIATION | WON | LOST
    expectedValue: decimal("expected_value", { precision: 12, scale: 2 })
      .notNull()
      .default("0.00"),
    probability: integer("probability").notNull().default(20),
    expectedCloseDate: date("expected_close_date"),
    ownerEmployeeId: uuid("owner_employee_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("crm_deals_org_loc_stage_idx").on(
      table.organizationId,
      table.locationId,
      table.stage,
    ),
  ],
);

export const salesTargets = pgTable(
  "sales_targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    periodMonth: varchar("period_month", { length: 7 }).notNull(), // YYYY-MM
    targetAmount: decimal("target_amount", { precision: 12, scale: 2 }).notNull(),
    commissionPct: decimal("commission_pct", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("sales_targets_org_loc_emp_period_unique").on(
      table.organizationId,
      table.locationId,
      table.employeeId,
      table.periodMonth,
    ),
  ],
);

export const employeeExpenseClaims = pgTable(
  "employee_expense_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 60 }).notNull(),
    description: text("description").notNull(),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    expenseDate: date("expense_date").notNull(),
    receiptUrl: text("receipt_url"),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"), // PENDING | APPROVED | REJECTED | REIMBURSED
    reviewedByUserId: text("reviewed_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("emp_expense_claims_org_loc_status_idx").on(
      table.organizationId,
      table.locationId,
      table.status,
    ),
  ],
);

export const employeeAssets = pgTable(
  "employee_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    assetTag: varchar("asset_tag", { length: 60 }).notNull(),
    assetName: text("asset_name").notNull(),
    conditionOnIssue: varchar("condition_on_issue", { length: 40 })
      .notNull()
      .default("GOOD"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).defaultNow().notNull(),
    returnedAt: timestamp("returned_at", { withTimezone: true }),
    conditionOnReturn: varchar("condition_on_return", { length: 40 }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("emp_assets_org_loc_emp_idx").on(
      table.organizationId,
      table.locationId,
      table.employeeId,
    ),
  ],
);
