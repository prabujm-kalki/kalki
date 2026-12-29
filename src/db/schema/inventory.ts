import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import {
  authUsers,
  employees,
  inventoryLedger,
  itemRecipes,
  items,
  locations,
  organizations,
  vendorItems,
} from "../schema";

export const posStockModes = ["UNMAPPED", "RECIPE", "DIRECT", "NONE"] as const;
export type PosStockMode = (typeof posStockModes)[number];

export const wastageReasonCodes = [
  "SPOILAGE",
  "DAMAGE",
  "EXPIRY",
  "KITCHEN_ERROR",
  "STAFF_MEAL",
  "PILFERAGE",
  "OTHER",
] as const;
export type WastageReasonCode = (typeof wastageReasonCodes)[number];

export const stockCountSessionTypes = ["EOD", "OPENING", "AUDIT"] as const;
export const stockCountStatuses = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"] as const;
export const stockCountLineStatuses = ["MATCHED", "SHORTAGE", "SURPLUS"] as const;
export const stockTransferStatuses = ["REQUESTED", "DISPATCHED", "RECEIVED", "CANCELLED"] as const;
export const wastageStatuses = ["PENDING_APPROVAL", "APPROVED", "REJECTED"] as const;

export const posItemMappings = pgTable(
  "pos_item_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id"),
    providerName: text("provider_name").notNull().default("TMBILL"),
    externalItemId: text("external_item_id"),
    externalTitle: text("external_title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    productGroupName: text("product_group_name"),
    internalItemId: uuid("internal_item_id").references(() => items.id, {
      onDelete: "set null",
    }),
    vendorItemId: uuid("vendor_item_id").references(() => vendorItems.id, {
      onDelete: "set null",
    }),
    stockMode: text("stock_mode", { enum: posStockModes })
      .notNull()
      .default("UNMAPPED"),
    isManual: boolean("is_manual").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    lastPrice: numeric("last_price"),
    soldQty30d: numeric("sold_qty_30d").notNull().default("0"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "pos_item_mappings_org_loc_fk",
    }),
    index("pos_item_mappings_org_mode_idx").on(
      table.organizationId,
      table.stockMode,
      table.isActive,
    ),
    index("pos_item_mappings_internal_item_idx").on(table.internalItemId),
    index("pos_item_mappings_norm_title_idx").on(
      table.organizationId,
      table.normalizedTitle,
    ),
  ],
);

export const inventorySettings = pgTable(
  "inventory_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id"),
    autoDeductOnSale: boolean("auto_deduct_on_sale").notNull().default(true),
    inventoryStartDate: date("inventory_start_date"),
    allowNegativeStock: boolean("allow_negative_stock").notNull().default(true),
    blindEodCount: boolean("blind_eod_count").notNull().default(false),
    varianceTolerancePct: numeric("variance_tolerance_pct").notNull().default("2"),
    varianceAlertAmount: numeric("variance_alert_amount").notNull().default("500"),
    autoPostEodAdjustment: boolean("auto_post_eod_adjustment").notNull().default(false),
    requireWasteApprovalAboveAmount: numeric("require_waste_approval_above_amount")
      .notNull()
      .default("500"),
    defaultWastageReason: text("default_wastage_reason", { enum: wastageReasonCodes })
      .notNull()
      .default("SPOILAGE"),
    businessDayStartTime: text("business_day_start_time").notNull().default("06:00"),
    barcodePrefix: text("barcode_prefix").notNull().default("ITM"),
    barcodeSeparator: text("barcode_separator").notNull().default("-"),
    barcodeDigits: integer("barcode_digits").notNull().default(5),
    barcodeNextNumber: integer("barcode_next_number").notNull().default(1),
    autoGenerateBarcode: boolean("auto_generate_barcode").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "inventory_settings_org_loc_fk",
    }),
  ],
);

export const stockCountSessions = pgTable(
  "stock_count_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    businessDate: date("business_date").notNull(),
    sessionType: text("session_type", { enum: stockCountSessionTypes })
      .notNull()
      .default("EOD"),
    status: text("status", { enum: stockCountStatuses })
      .notNull()
      .default("SUBMITTED"),
    submittedByUserId: text("submitted_by_user_id").references(() => authUsers.id),
    submittedByEmployeeId: uuid("submitted_by_employee_id").references(() => employees.id),
    approvedByUserId: text("approved_by_user_id").references(() => authUsers.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    taskInstanceId: uuid("task_instance_id"),
    totalItems: integer("total_items").notNull().default(0),
    matchedItems: integer("matched_items").notNull().default(0),
    shortageCount: integer("shortage_count").notNull().default(0),
    surplusCount: integer("surplus_count").notNull().default(0),
    totalShortageValue: numeric("total_shortage_value").notNull().default("0"),
    totalSurplusValue: numeric("total_surplus_value").notNull().default("0"),
    unmappedSalesCount: integer("unmapped_sales_count").notNull().default(0),
    blindCount: boolean("blind_count").notNull().default(false),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "stock_count_sessions_org_loc_fk",
    }),
    index("stock_count_sessions_org_loc_date_idx").on(
      table.organizationId,
      table.locationId,
      table.businessDate,
    ),
  ],
);

export const stockCountLines = pgTable(
  "stock_count_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => stockCountSessions.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => items.id),
    vendorItemId: uuid("vendor_item_id")
      .notNull()
      .references(() => vendorItems.id),
    itemName: text("item_name").notNull(),
    stockMode: text("stock_mode").notNull().default("RAW_MATERIAL"),
    unitOfMeasure: text("unit_of_measure").notNull(),
    prepUnit: text("prep_unit"),
    prepUnitConversion: numeric("prep_unit_conversion"),
    openingQty: numeric("opening_qty").notNull().default("0"),
    receiptQty: numeric("receipt_qty").notNull().default("0"),
    transferInQty: numeric("transfer_in_qty").notNull().default("0"),
    transferOutQty: numeric("transfer_out_qty").notNull().default("0"),
    wasteQty: numeric("waste_qty").notNull().default("0"),
    saleDeductionQty: numeric("sale_deduction_qty").notNull().default("0"),
    expectedQty: numeric("expected_qty").notNull().default("0"),
    physicalRawQty: numeric("physical_raw_qty").notNull().default("0"),
    physicalPrepQty: numeric("physical_prep_qty").notNull().default("0"),
    physicalQty: numeric("physical_qty").notNull().default("0"),
    varianceQty: numeric("variance_qty").notNull().default("0"),
    variancePct: numeric("variance_pct").notNull().default("0"),
    unitCost: numeric("unit_cost").notNull().default("0"),
    varianceValue: numeric("variance_value").notNull().default("0"),
    status: text("status", { enum: stockCountLineStatuses })
      .notNull()
      .default("MATCHED"),
    reasonCode: text("reason_code"),
    notes: text("notes"),
    ledgerEntryId: uuid("ledger_entry_id").references(() => inventoryLedger.id),
  },
  (table) => [
    index("stock_count_lines_session_idx").on(table.sessionId),
    index("stock_count_lines_vendor_item_idx").on(table.vendorItemId),
  ],
);

export const wastageLogs = pgTable(
  "wastage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    businessDate: date("business_date").notNull(),
    itemId: uuid("item_id").references(() => items.id),
    vendorItemId: uuid("vendor_item_id")
      .notNull()
      .references(() => vendorItems.id),
    itemName: text("item_name").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    quantity: numeric("quantity").notNull(),
    unitCost: numeric("unit_cost").notNull().default("0"),
    totalValue: numeric("total_value").notNull().default("0"),
    reasonCode: text("reason_code", { enum: wastageReasonCodes })
      .notNull()
      .default("SPOILAGE"),
    notes: text("notes"),
    evidenceUrl: text("evidence_url"),
    status: text("status", { enum: wastageStatuses })
      .notNull()
      .default("PENDING_APPROVAL"),
    recordedByEmployeeId: uuid("recorded_by_employee_id")
      .notNull()
      .references(() => employees.id),
    recordedByUserId: text("recorded_by_user_id").references(() => authUsers.id),
    approvedByUserId: text("approved_by_user_id").references(() => authUsers.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    ledgerEntryId: uuid("ledger_entry_id").references(() => inventoryLedger.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "wastage_logs_org_loc_fk",
    }),
    index("wastage_logs_org_loc_date_idx").on(
      table.organizationId,
      table.locationId,
      table.businessDate,
    ),
  ],
);

export const stockTransfers = pgTable(
  "stock_transfers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    transferNumber: text("transfer_number").notNull(),
    fromLocationId: uuid("from_location_id").notNull(),
    toLocationId: uuid("to_location_id").notNull(),
    status: text("status", { enum: stockTransferStatuses })
      .notNull()
      .default("REQUESTED"),
    requestedByUserId: text("requested_by_user_id").references(() => authUsers.id),
    dispatchedByUserId: text("dispatched_by_user_id").references(() => authUsers.id),
    receivedByUserId: text("received_by_user_id").references(() => authUsers.id),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.fromLocationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "stock_transfers_from_loc_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.toLocationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "stock_transfers_to_loc_fk",
    }),
  ],
);

export const stockTransferLines = pgTable(
  "stock_transfer_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => stockTransfers.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => items.id),
    fromVendorItemId: uuid("from_vendor_item_id")
      .notNull()
      .references(() => vendorItems.id),
    toVendorItemId: uuid("to_vendor_item_id").references(() => vendorItems.id),
    itemName: text("item_name").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    requestedQty: numeric("requested_qty").notNull(),
    dispatchedQty: numeric("dispatched_qty"),
    receivedQty: numeric("received_qty"),
    unitCost: numeric("unit_cost").notNull().default("0"),
    notes: text("notes"),
  },
  (table) => [index("stock_transfer_lines_transfer_idx").on(table.transferId)],
);

export const productionBatches = pgTable(
  "production_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    batchNumber: text("batch_number").notNull(),
    businessDate: date("business_date").notNull(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => itemRecipes.id),
    outputItemId: uuid("output_item_id")
      .notNull()
      .references(() => items.id),
    outputVendorItemId: uuid("output_vendor_item_id").references(() => vendorItems.id),
    outputItemName: text("output_item_name").notNull(),
    plannedYield: numeric("planned_yield").notNull(),
    actualYield: numeric("actual_yield").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    totalInputCost: numeric("total_input_cost").notNull().default("0"),
    unitOutputCost: numeric("unit_output_cost").notNull().default("0"),
    recordedByEmployeeId: uuid("recorded_by_employee_id")
      .notNull()
      .references(() => employees.id),
    recordedByUserId: text("recorded_by_user_id").references(() => authUsers.id),
    outputLedgerEntryId: uuid("output_ledger_entry_id").references(() => inventoryLedger.id),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "production_batches_org_loc_fk",
    }),
    index("production_batches_org_loc_date_idx").on(
      table.organizationId,
      table.locationId,
      table.businessDate,
    ),
  ],
);

export const productionBatchLines = pgTable(
  "production_batch_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id, { onDelete: "cascade" }),
    ingredientItemId: uuid("ingredient_item_id")
      .notNull()
      .references(() => items.id),
    vendorItemId: uuid("vendor_item_id").references(() => vendorItems.id),
    itemName: text("item_name").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull(),
    quantityUsed: numeric("quantity_used").notNull(),
    unitCost: numeric("unit_cost").notNull().default("0"),
    totalCost: numeric("total_cost").notNull().default("0"),
    ledgerEntryId: uuid("ledger_entry_id").references(() => inventoryLedger.id),
  },
  (table) => [index("production_batch_lines_batch_idx").on(table.batchId)],
);
