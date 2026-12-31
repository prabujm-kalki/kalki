import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  time,
  decimal,
} from "drizzle-orm/pg-core";
import type { TemplateParamBinding } from "../domains/marketing/templateParams";
import { sql } from "drizzle-orm";

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    whatsappPoTemplate: text("whatsapp_po_template"),
    primarySalesSource: text("primary_sales_source").notNull().default("Hybrid"),
    enableMobilePushNotifications: boolean("enable_mobile_push_notifications").notNull().default(false),
    notificationTone: text("notification_tone").notNull().default("level-1"),
    customTones: jsonb("custom_tones").default({}),
    returnPolicies: jsonb("return_policies").default({
      maxReturnDays: 30,
      allowMultipleReturns: true,
      requireApproval: true,
      applyRestockingFee: "None"
    }),
    whatsappConfig: jsonb("whatsapp_config").default({}),
    whatsappDispatchMode: text("whatsapp_dispatch_mode").notNull().default("WEB_LINK_POPUP"), // 'NO_WHATSAPP' | 'API_AUTOMATED' | 'WEB_LINK_POPUP'
    whatsappContentFormat: text("whatsapp_content_format").notNull().default("TEXT_AND_PDF_LINK"), // 'TEXT_AND_PDF_LINK' | 'TEXT_ONLY' | 'PDF_LINK_ONLY'
    pricingTierSettings: jsonb("pricing_tier_settings").default({
      multiPricingEnabled: true,
      defaultPricingTier: "tier1",
      pricingTiers: {
        tier1: "Customer / Retail",
        tier2: "Wholesale Supplies",
        tier3: "Dealers",
        tier4: "Special / Institutional",
      },
    }),
    quotationSettings: jsonb("quotation_settings").default({
      defaultValidityDays: 15,
      defaultPaymentTerms: "Payment within 15 days of invoice",
      defaultNotes: "Thank you for your business inquiry!",
      defaultTermsAndConditions: "1. Goods once sold will be accepted under warranty policy.\n2. Rates quoted are valid until the validity date specified.\n3. Taxes as applicable at time of invoicing.",
    }),
    invoiceSettings: jsonb("invoice_settings").default({
      defaultTemplate: "CLASSIC_CORPORATE",
      primaryColor: "#0f172a",
      showLogo: true,
      showHsn: true,
      showUom: true,
      showDiscount: true,
      showTaxBreakup: true,
      bankName: "",
      accountNumber: "",
      ifscCode: "",
      accountHolder: "",
      upiId: "",
      authorizedSignatory: "Authorized Signatory",
      defaultTerms: "1. Payment is due within agreed credit terms.\n2. Interest @ 18% p.a. charged on overdue invoices.\n3. Goods once sold will not be accepted back unless authorized.",
    }),
    logoUrl: text("logo_url"),
  },
  (table) => [
    unique("organizations_code_unique").on(table.code),
    index("organizations_active_idx").on(table.isActive),
  ],
);

export const locations = pgTable(
  "locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    businessType: varchar("business_type", { length: 50 }).notNull().default("RESTAURANT"), // 'RESTAURANT', 'RETAIL_STORE', 'EVENT_HALL', 'CORPORATE_HQ'
    operatingProfile: varchar("operating_profile", { length: 50 }).notNull().default("STANDARD"), // 'RURAL', 'URBAN_HIGH_RENT', 'HIGHWAY_EXPRESS', 'RETAIL_SUPERMARKET'
    isComparisonEnabled: boolean("is_comparison_enabled").notNull().default(true),
    gstEnabled: boolean("gst_enabled").notNull().default(true),
    gstRate: numeric("gst_rate", { precision: 5, scale: 2 }).notNull().default("5.00"),
    gstExemptItems: jsonb("gst_exempt_items").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("locations_organization_code_unique").on(
      table.organizationId,
      table.code,
    ),
    unique("locations_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("locations_organization_idx").on(table.organizationId),
    index("locations_active_idx").on(table.isActive),
  ],
);

export const departments = pgTable(
  "departments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("departments_organization_code_unique").on(
      table.organizationId,
      table.code,
    ),
    index("departments_organization_idx").on(table.organizationId),
    index("departments_active_idx").on(table.isActive),
  ],
);

export const people = pgTable(
  "people",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    displayName: text("display_name").notNull(),
    phone: text("phone"),
    email: text("email"),
    dateOfBirth: date("date_of_birth"),
    isActive: boolean("is_active").notNull().default(true),
    photoUrl: text("photo_url"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("people_phone_idx").on(table.phone),
    index("people_email_idx").on(table.email),
    index("people_active_idx").on(table.isActive),
  ],
);

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    departmentId: uuid("department_id").references(() => departments.id),
    defaultShiftId: uuid("default_shift_id").references(
      () => shiftDefinitions.id,
    ),
    employeeCode: text("employee_code").notNull(),
    jobTitle: text("job_title"),
    employmentStartDate: date("employment_start_date").notNull(),
    employmentEndDate: date("employment_end_date"),
    status: text("status", {
      enum: ["DRAFT", "ACTIVE", "INACTIVE", "EXITED", "NOTICE_PERIOD"],
    })
      .notNull()
      .default("DRAFT"),
    category: text("category", {
      enum: ["Permanent", "Temporary", "Part-time"],
    }),
    reportingEmployeeId: uuid("reporting_employee_id"),
    secondaryMobile: text("secondary_mobile"),
    gender: text("gender", { enum: ["Male", "Female", "Other"] }),
    residentialAddress: text("residential_address"),
    bloodGroup: text("blood_group", {
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    }),
    maritalStatus: text("marital_status", {
      enum: ["Single", "Married", "Divorced", "Widowed"],
    }),
    aadhaarNumber: varchar("aadhaar_number", { length: 20 }),
    aadhaarDocumentUrl: text("aadhaar_document_url"),
    photoUrl: text("photo_url"),
    otherDocument1Url: text("other_document_1_url"),
    otherDocument2Url: text("other_document_2_url"),
    otherDocument3Url: text("other_document_3_url"),
    biometricId: text("biometric_id"),
    posId: text("pos_id"),
    uanNumber: varchar("uan_number", { length: 20 }),
    esiNumber: varchar("esi_number", { length: 20 }),
    panNumber: varchar("pan_number", { length: 20 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("employees_organization_code_unique").on(
      table.organizationId,
      table.employeeCode,
    ),
    unique("employees_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "employees_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.reportingEmployeeId],
      foreignColumns: [table.organizationId, table.id],
      name: "employees_organization_reporting_employee_fk",
    }),
    check(
      "employees_employment_dates_check",
      sql`employment_end_date IS NULL OR employment_end_date >= employment_start_date`,
    ),
    check(
      "employees_no_self_reporting_check",
      sql`id != reporting_employee_id`,
    ),
    index("employees_person_idx").on(table.personId),
    index("employees_organization_idx").on(table.organizationId),
    index("employees_location_idx").on(table.locationId),
    index("employees_active_idx").on(table.isActive),
  ],
);

export const employeeFamilyContacts = pgTable(
  "employee_family_contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    category: text("category", {
      enum: ["SPOUSE", "CHILD", "PARENT", "EMERGENCY_CONTACT"],
    }).notNull(),
    name: text("name"),
    mobile: text("mobile"),
    relationship: text("relationship"),
    fatherName: text("father_name"),
    motherName: text("mother_name"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "contact_spouse_check",
      sql`${table.category} != 'SPOUSE' OR (${table.name} IS NOT NULL AND ${table.mobile} IS NOT NULL)`,
    ),
    check(
      "contact_child_check",
      sql`${table.category} != 'CHILD' OR (${table.name} IS NOT NULL)`,
    ),
    check(
      "contact_parent_check",
      sql`${table.category} != 'PARENT' OR (${table.fatherName} IS NOT NULL AND ${table.motherName} IS NOT NULL)`,
    ),
    check(
      "contact_emergency_check",
      sql`${table.category} != 'EMERGENCY_CONTACT' OR (${table.name} IS NOT NULL AND ${table.relationship} IS NOT NULL AND ${table.mobile} IS NOT NULL)`,
    ),
    index("employee_family_contacts_employee_idx").on(table.employeeId),
  ],
);

export const employeeSalaryInfo = pgTable(
  "employee_salary_info",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    paymentMethod: text("payment_method", {
      enum: ["BANK_TRANSFER", "GPAY", "CASH"],
    }).notNull(),
    accountHolderName: text("account_holder_name"),
    accountNumber: text("account_number"),
    bankName: text("bank_name"),
    ifscCode: text("ifsc_code"),
    gpayNumber: text("gpay_number"),
    bankingName: text("banking_name"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "salary_payment_bank_check",
      sql`${table.paymentMethod} != 'BANK_TRANSFER' OR (${table.accountHolderName} IS NOT NULL AND ${table.accountNumber} IS NOT NULL AND ${table.bankName} IS NOT NULL AND ${table.ifscCode} IS NOT NULL)`,
    ),
    check(
      "salary_payment_gpay_check",
      sql`${table.paymentMethod} != 'GPAY' OR (${table.gpayNumber} IS NOT NULL AND ${table.bankingName} IS NOT NULL)`,
    ),
    index("employee_salary_info_employee_idx").on(table.employeeId),
  ],
);

export const employeeChangeRequests = pgTable(
  "employee_change_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    proposerUserId: text("proposer_user_id")
      .notNull()
      .references(() => authUsers.id),
    reviewerUserId: text("reviewer_user_id").references(() => authUsers.id),
    status: text("status", { enum: ["PENDING", "APPROVED", "REJECTED"] })
      .notNull()
      .default("PENDING"),
    proposedPayload: jsonb("proposed_payload").notNull(),
    reason: text("reason"),
    reviewComment: text("review_comment"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("employee_change_requests_employee_idx").on(table.employeeId),
    index("employee_change_requests_status_idx").on(table.status),
  ],
);

export const employeeHistoryRole = pgTable("employee_history_role", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  roleId: uuid("role_id")
    .notNull()
    .references(() => businessRoles.id),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  recordedBy: uuid("recorded_by").references(() => employees.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeHistoryBranch = pgTable("employee_history_branch", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  recordedBy: uuid("recorded_by").references(() => employees.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Decoupled compensation history - moved to Payroll Module

export const employeeHistoryReporting = pgTable("employee_history_reporting", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  reportingEmployeeId: uuid("reporting_employee_id").references(
    () => employees.id,
  ),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  recordedBy: uuid("recorded_by").references(() => employees.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeHistoryCategory = pgTable("employee_history_category", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  category: text("category", {
    enum: ["Permanent", "Temporary", "Part-time"],
  }).notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  recordedBy: uuid("recorded_by").references(() => employees.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeHistoryStatus = pgTable("employee_history_status", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["DRAFT", "ACTIVE", "INACTIVE", "EXITED"],
  }).notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  recordedBy: uuid("recorded_by").references(() => employees.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const authUsers = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const authSessions = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
});

export const authAccounts = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  issuer: text("issuer"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", {
    withTimezone: true,
  }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
    withTimezone: true,
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const authVerifications = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
});

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("organization_memberships_user_org_unique").on(
      table.userId,
      table.organizationId,
    ),
    index("organization_memberships_org_idx").on(table.organizationId),
  ],
);

export const locationMemberships = pgTable(
  "location_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").notNull(),
    locationId: uuid("location_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("location_memberships_user_location_unique").on(
      table.userId,
      table.locationId,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "location_memberships_organization_location_fk",
    }),
    index("location_memberships_org_idx").on(table.organizationId),
    index("location_memberships_location_idx").on(table.locationId),
  ],
);

export const roles = pgTable("roles", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  organizationId: uuid("organization_id"),
  locationId: uuid("location_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const systemModules = [
  "inventory",
  "purchase",
  "catering",
  "sales",
  "finance",
  "hr",
  "settings",
  "system",
] as const;

export const systemActions = [
  "read",
  "create",
  "update",
  "delete",
  "approve",
] as const;

export const permissions = pgTable("permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

export const organizationRoleAssignments = pgTable(
  "organization_role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (table) => [
    unique("organization_role_assignments_unique").on(
      table.userId,
      table.organizationId,
      table.roleId,
    ),
  ],
);

export const locationRoleAssignments = pgTable(
  "location_role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").notNull(),
    locationId: uuid("location_id").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (table) => [
    unique("location_role_assignments_unique").on(
      table.userId,
      table.locationId,
      table.roleId,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "location_role_assignments_organization_location_fk",
    }),
  ],
);

export const systemAuthorities = pgTable(
  "system_authorities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    authority: text("authority").notNull().default("OWNER").unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "system_authorities_owner_only_check",
      sql`${table.authority} = 'OWNER'`,
    ),
  ],
);

// Business roles describe expected work and remain separate from authorization
// roles, which grant application permissions.
export const businessRoles = pgTable(
  "business_roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    departmentId: uuid("department_id").references(() => departments.id),
    locationId: uuid("location_id").references(() => locations.id),
    // Self-referential reporting line
    // Use string type in drizzle if self-reference causes typescript issues, but any type works here for now.
    reportsToRoleId: uuid("reports_to_role_id"),
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    purpose: text("purpose").notNull(),
    authorityConfig: jsonb("authority_config").notNull().default({}),
    baselineConfig: jsonb("baseline_config").notNull().default({}),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("business_roles_organization_identifier_unique").on(
      table.organizationId,
      table.identifier,
    ),
    // Instead of unique across the whole org, we might want unique across org+location
    // But since locationId is nullable (global), we'll keep the index unique for name within a specific location. 
    // Drizzle currently has issues with conditional unique constraints, so let's just use an index for now, or include locationId in the constraint.
    unique("business_roles_org_loc_name_unique").on(
      table.organizationId,
      table.locationId,
      table.name,
    ),
    index("business_roles_organization_active_idx").on(
      table.organizationId,
      table.isActive,
    ),
  ],
);


export const approvalLimits = pgTable(
  "approval_limits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    roleId: uuid("role_id")
      .notNull()
      .references(() => businessRoles.id),
    module: text("module").notNull(),
    maxLimit: numeric("max_limit").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("approval_limits_org_role_module_unique").on(
      table.organizationId,
      table.roleId,
      table.module,
    ),
    index("approval_limits_org_module_idx").on(
      table.organizationId,
      table.module,
    ),
  ],
);

export const roleKpiDefinitions = pgTable(
  "role_kpi_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    roleId: uuid("role_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    configuration: jsonb("configuration").notNull().default({}),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.roleId],
      foreignColumns: [businessRoles.organizationId, businessRoles.id],
      name: "role_kpi_definitions_organization_role_fk",
    }),
    unique("role_kpi_definitions_role_name_unique").on(
      table.roleId,
      table.name,
    ),
    index("role_kpi_definitions_organization_role_idx").on(
      table.organizationId,
      table.roleId,
    ),
  ],
);

export const roleChecklists = pgTable(
  "role_checklists",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    roleId: uuid("role_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.roleId],
      foreignColumns: [businessRoles.organizationId, businessRoles.id],
      name: "role_checklists_organization_role_fk",
    }),
    unique("role_checklists_role_name_unique").on(table.roleId, table.name),
    unique("role_checklists_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("role_checklists_organization_role_idx").on(
      table.organizationId,
      table.roleId,
    ),
  ],
);

export const roleChecklistItems = pgTable(
  "role_checklist_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    checklistId: uuid("checklist_id").notNull(),
    definition: text("definition").notNull(),
    position: integer("position").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.checklistId],
      foreignColumns: [roleChecklists.organizationId, roleChecklists.id],
      name: "role_checklist_items_organization_checklist_fk",
    }),
    unique("role_checklist_items_checklist_position_unique").on(
      table.checklistId,
      table.position,
    ),
    index("role_checklist_items_organization_checklist_idx").on(
      table.organizationId,
      table.checklistId,
    ),
  ],
);

export const employeeRoleAssignments = pgTable(
  "employee_role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    roleId: uuid("role_id").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.employeeId],
      foreignColumns: [employees.organizationId, employees.id],
      name: "employee_role_assignments_organization_employee_fk",
    }),
    foreignKey({
      columns: [table.roleId],
      foreignColumns: [roles.id],
      name: "employee_role_assignments_role_fk",
    }),
    unique("employee_role_assignments_employee_role_unique").on(
      table.employeeId,
      table.roleId,
    ),
    index("employee_role_assignments_organization_employee_active_idx").on(
      table.organizationId,
      table.employeeId,
      table.isActive,
    ),
  ],
);

export const employeeResponsibilityAdditions = pgTable(
  "employee_responsibility_additions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    responsibility: text("responsibility").notNull(),
    actualWork: text("actual_work").notNull(),
    position: integer("position").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.employeeId],
      foreignColumns: [employees.organizationId, employees.id],
      name: "employee_responsibility_additions_organization_employee_fk",
    }),
    unique("employee_responsibility_additions_employee_position_unique").on(
      table.employeeId,
      table.position,
    ),
    index("employee_responsibility_additions_organization_employee_idx").on(
      table.organizationId,
      table.employeeId,
    ),
  ],
);

export const workSituationTriggerCategories = [
  "routine",
  "event-based",
  "item/order-triggered",
] as const;

export const workSituationReminderEscalationStageIdentifiers = [
  "due_notification",
  "reminder",
  "strong_reminder",
  "final_reminder",
  "escalation",
  "verification",
  "exception_escalation",
] as const;

export const workSituationDefinitions = pgTable(
  "work_situation_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    triggerCategory: text("trigger_category").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    severity: text("severity"),
    verificationConfig: jsonb("verification_config").notNull().default({}),
    evidenceConfig: jsonb("evidence_config").notNull().default({}),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("work_situation_definitions_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("work_situation_definitions_organization_active_idx").on(
      table.organizationId,
      table.isActive,
    ),
    index("work_situation_definitions_organization_trigger_idx").on(
      table.organizationId,
      table.triggerCategory,
    ),
    check(
      "work_situation_definitions_trigger_category_check",
      sql`${table.triggerCategory} IN ('routine', 'event-based', 'item/order-triggered')`,
    ),
  ],
);

export const roleResponsibilities = pgTable(
  "role_responsibilities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    roleId: uuid("role_id").notNull(),
    responsibility: text("responsibility").notNull(),
    actualWork: text("actual_work").notNull(),
    position: integer("position").notNull(),
    workSituationDefinitionId: uuid("work_situation_definition_id"),
    metadata: jsonb("metadata").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.roleId],
      foreignColumns: [businessRoles.organizationId, businessRoles.id],
      name: "role_responsibilities_organization_role_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.workSituationDefinitionId],
      foreignColumns: [
        workSituationDefinitions.organizationId,
        workSituationDefinitions.id,
      ],
      name: "role_responsibilities_organization_work_definition_fk",
    }),
    unique("role_responsibilities_role_position_unique").on(
      table.roleId,
      table.position,
    ),
    index("role_responsibilities_organization_role_idx").on(
      table.organizationId,
      table.roleId,
    ),
    index("role_responsibilities_organization_work_definition_idx").on(
      table.organizationId,
      table.workSituationDefinitionId,
    ),
  ],
);

export const workSituationEvidenceRequirements = pgTable(
  "work_situation_evidence_requirements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    workSituationDefinitionId: uuid("work_situation_definition_id").notNull(),
    isRequired: boolean("is_required").notNull().default(false),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.workSituationDefinitionId],
      foreignColumns: [
        workSituationDefinitions.organizationId,
        workSituationDefinitions.id,
      ],
      name: "work_situation_evidence_requirements_organization_definition_fk",
    }),
    unique("work_situation_evidence_requirements_definition_unique").on(
      table.workSituationDefinitionId,
    ),
  ],
);

export const workSituationReminderEscalationStages = pgTable(
  "work_situation_reminder_escalation_stages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    workSituationDefinitionId: uuid("work_situation_definition_id").notNull(),
    stage: text("stage").notNull(),
    position: integer("position").notNull(),
    configuration: jsonb("configuration").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.workSituationDefinitionId],
      foreignColumns: [
        workSituationDefinitions.organizationId,
        workSituationDefinitions.id,
      ],
      name: "work_situation_reminder_escalation_stages_organization_definition_fk",
    }),
    unique(
      "work_situation_reminder_escalation_stages_definition_position_unique",
    ).on(table.workSituationDefinitionId, table.position),
    unique(
      "work_situation_reminder_escalation_stages_definition_stage_unique",
    ).on(table.workSituationDefinitionId, table.stage),
    index(
      "work_situation_reminder_escalation_stages_organization_definition_idx",
    ).on(table.organizationId, table.workSituationDefinitionId),
    check(
      "work_situation_reminder_escalation_stages_stage_check",
      sql`${table.stage} IN ('due_notification', 'reminder', 'strong_reminder', 'final_reminder', 'escalation', 'verification', 'exception_escalation')`,
    ),
  ],
);

export const workInstances = pgTable(
  "work_instances",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    workSituationDefinitionId: uuid("work_situation_definition_id").notNull(),
    locationId: uuid("location_id"),
    assignedEmployeeId: uuid("assigned_employee_id"),
    sourceReference: text("source_reference"),
    sourceMetadata: jsonb("source_metadata").notNull().default({}),
    definitionSnapshot: jsonb("definition_snapshot").notNull().default({}),
    state: text("state").notNull().default("SEEN"),
    verificationConfig: jsonb("verification_config").notNull().default({}),
    metadata: jsonb("metadata").notNull().default({}),
    dueAt: timestamp("due_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("work_instances_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    unique("work_instances_organization_definition_source_unique").on(
      table.organizationId,
      table.workSituationDefinitionId,
      table.sourceReference,
    ),
    foreignKey({
      columns: [table.organizationId, table.workSituationDefinitionId],
      foreignColumns: [
        workSituationDefinitions.organizationId,
        workSituationDefinitions.id,
      ],
      name: "work_instances_organization_definition_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "work_instances_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.assignedEmployeeId],
      foreignColumns: [employees.organizationId, employees.id],
      name: "work_instances_organization_assigned_employee_fk",
    }),
    check(
      "work_instances_state_check",
      sql`${table.state} IN ('SEEN', 'ACKNOWLEDGED', 'COMPLETED', 'VERIFIED')`,
    ),
    index("work_instances_organization_state_idx").on(
      table.organizationId,
      table.state,
    ),
    index("work_instances_assigned_employee_state_idx").on(
      table.assignedEmployeeId,
      table.state,
    ),
    index("work_instances_definition_idx").on(table.workSituationDefinitionId),
    index("work_instances_organization_due_idx").on(
      table.organizationId,
      table.dueAt,
    ),
  ],
);

export const workInstanceEvidencePresences = pgTable(
  "work_instance_evidence_presences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    workInstanceId: uuid("work_instance_id").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.workInstanceId],
      foreignColumns: [workInstances.organizationId, workInstances.id],
      name: "work_instance_evidence_presences_organization_instance_fk",
    }),
    unique("work_instance_evidence_presences_instance_unique").on(
      table.workInstanceId,
    ),
    unique("work_instance_evidence_presences_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("work_instance_evidence_presences_organization_instance_idx").on(
      table.organizationId,
      table.workInstanceId,
    ),
  ],
);

export const workInstanceVerificationPresences = pgTable(
  "work_instance_verification_presences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    workInstanceId: uuid("work_instance_id").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.workInstanceId],
      foreignColumns: [workInstances.organizationId, workInstances.id],
      name: "work_instance_verification_presences_organization_instance_fk",
    }),
    unique("work_instance_verification_presences_instance_unique").on(
      table.workInstanceId,
    ),
    unique("work_instance_verification_presences_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("work_instance_verification_presences_organization_instance_idx").on(
      table.organizationId,
      table.workInstanceId,
    ),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id"),
    actorUserId: text("actor_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    eventType: text("event_type").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "audit_events_organization_location_fk",
    }),
    index("audit_events_organization_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("audit_events_organization_entity_idx").on(
      table.organizationId,
      table.entityType,
      table.entityId,
    ),
    index("audit_events_organization_actor_idx").on(
      table.organizationId,
      table.actorUserId,
    ),
    index("audit_events_organization_event_type_idx").on(
      table.organizationId,
      table.eventType,
    ),
  ],
);

export const itemTypes = pgTable("item_types", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  categoryType: text("category_type").notNull().default("PROCUREMENT"),
  isSystem: boolean("is_system").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const itemCategories = pgTable("item_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: text("name").notNull(),
  code: text("code"),
  categoryType: text("category_type").notNull().default("PROCUREMENT"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const itemSubcategories = pgTable("item_subcategories", {
  id: uuid("id").defaultRandom().primaryKey(),
  categoryId: uuid("category_id")
    .notNull()
    .references(() => itemCategories.id),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

export const items = pgTable(
  "items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    nameEn: text("name_en").notNull(),
    nameTa: text("name_ta").notNull(),
    nameHi: text("name_hi").notNull(),
    currentPrice: numeric("current_price").notNull(),
    maxPrice: numeric("max_price").notNull(),
    unit: text("unit").notNull(),
    purchaseUnit: text("purchase_unit"),
    purchaseUnitConversion: numeric("purchase_unit_conversion"),
    prepUnit: text("prep_unit"),
    prepUnitConversion: numeric("prep_unit_conversion"),
    roundToWhole: boolean("round_to_whole").notNull().default(false),
    baseMinStock: numeric("base_min_stock").notNull(),
    targetStock: numeric("target_stock"),
    replenishmentStrategy: text("replenishment_strategy").notNull().default("top_up"),
    reorderQuantity: numeric("reorder_quantity"),
    orderFrequency: jsonb("order_frequency").notNull().default({}),
    fridaySurge: numeric("friday_surge").default("0"),
    saturdaySurge: numeric("saturday_surge").default("0"),
    moq: numeric("moq"),
    imageUrl: text("image_url"),
    isTrackable: boolean("is_trackable").notNull().default(true),
    allowSpotPurchase: boolean("allow_spot_purchase").notNull().default(false),
    spotPurchasePriceLimit: numeric("spot_purchase_price_limit"),
    isInventoryTracked: boolean("is_inventory_tracked").notNull().default(true),
    itemType: text("item_type").notNull().default("RAW_MATERIAL"),
    isActive: boolean("is_active").notNull().default(true),
    tierPrices: jsonb("tier_prices").default({}),
    categoryId: uuid("category_id").references(() => itemCategories.id),
    subcategoryId: uuid("subcategory_id").references(() => itemSubcategories.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "items_organization_location_fk",
    }),
    index("items_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
  ],
);

export const vendors = pgTable(
  "vendors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    name: text("name").notNull(),
    shortCode: text("short_code"),
    contactDetails: jsonb("contact_details").notNull().default({}),
    paymentTerms: text("payment_terms"),
    creditDays: integer("credit_days"),
    creditLimitAmount: numeric("credit_limit_amount"),
    isActive: boolean("is_active").notNull().default(true),
    poDeliveryMethod: text("po_delivery_method").notNull().default("WHATSAPP"),
    poWhatsappPreference: text("po_whatsapp_preference")
      .notNull()
      .default("TEXT_AND_PDF_LINK"),
    preferredLanguage: text("preferred_language")
      .notNull()
      .default("en"),
    expectedDeliveryDays: integer("expected_delivery_days").default(2),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "vendors_organization_location_fk",
    }),
    index("vendors_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
  ],
);

export const vendorItems = pgTable(
  "vendor_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    itemId: uuid("item_id").references(() => items.id),
    itemName: text("item_name").notNull(),
    itemCode: text("item_code"),
    unitOfMeasure: text("unit_of_measure").notNull(),
    normalQuantity: numeric("normal_quantity"),
    minimumStock: numeric("minimum_stock"),
    lastRate: numeric("last_rate"),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "vendor_items_organization_location_fk",
    }),
    index("vendor_items_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
    index("vendor_items_vendor_idx").on(table.vendorId),
    index("vendor_items_item_idx").on(table.itemId),
  ],
);

export const purchaseRoutingConfigs = pgTable(
  "purchase_routing_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    targetRoleId: uuid("target_role_id").notNull().references(() => businessRoles.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    poNumber: text("po_number"),
    status: text("status").notNull().default("draft"),
    paymentMethod: text("payment_method").notNull().default("credit"),
    totalAmount: numeric("total_amount").notNull(),
    publicToken: text("public_token"),
    cashierBillAmount: numeric("cashier_bill_amount"),
    cashierPaymentMethod: text("cashier_payment_method"),
    cashierAttachments: jsonb("cashier_attachments"),
    processOwnerAttachments: jsonb("process_owner_attachments"),
    calculatedTotal: numeric("calculated_total"),
    routingConfigurationId: uuid("routing_configuration_id"),
    processOwnerRoleId: uuid("process_owner_role_id").references(() => businessRoles.id),
    reviewRoleId: uuid("review_role_id").references(() => businessRoles.id),
    billReviewRoleId: uuid("bill_review_role_id").references(() => businessRoles.id),
    createdByUserId: text("created_by_user_id").references(() => authUsers.id),
    approvedByUserId: text("approved_by_user_id").references(() => authUsers.id),
    receivedByUserId: text("received_by_user_id").references(() => authUsers.id),
    whatsappMessageId: text("whatsapp_message_id"),
    whatsappDeliveryStatus: text("whatsapp_delivery_status"), // SENT, DELIVERED, READ, FAILED
    whatsappSentAt: timestamp("whatsapp_sent_at", { withTimezone: true }),
    whatsappReadAt: timestamp("whatsapp_read_at", { withTimezone: true }),
    vendorAckStatus: text("vendor_ack_status"), // PENDING, CONFIRMED, CHANGES_REQUESTED, REPLIED
    vendorAckAt: timestamp("vendor_ack_at", { withTimezone: true }),
    vendorAckNote: text("vendor_ack_note"),
    vendorAckSource: text("vendor_ack_source"), // WHATSAPP_BUTTON, WHATSAPP_TEXT, PUBLIC_LINK
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "purchase_orders_organization_location_fk",
    }),
    index("purchase_orders_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
    index("purchase_orders_whatsapp_message_id_idx").on(
      table.whatsappMessageId,
    ),
  ],
);

export const purchaseOrderLines = pgTable("purchase_order_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  poId: uuid("po_id")
    .notNull()
    .references(() => purchaseOrders.id),
  itemId: uuid("item_id")
    .notNull()
    .references(() => items.id),
  orderedQuantity: numeric("ordered_quantity").notNull(),
  unitRate: numeric("unit_rate").notNull(),
  receivedQuantity: numeric("received_quantity"),
  verifiedUnitRate: numeric("verified_unit_rate"),
  receivingStatus: text("receiving_status"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const purchaseSchedules = pgTable(
  "purchase_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    responsibleRoleId: uuid("responsible_role_id")
      .notNull()
      .references(() => businessRoles.id),
    reviewRoleId: uuid("review_role_id").references(() => businessRoles.id),
    billReviewRoleId: uuid("bill_review_role_id").references(() => businessRoles.id),
    frequencyRule: text("frequency_rule").notNull(),
    reminderTime: text("reminder_time").notNull(),
    displayLabel: text("display_label"),
    priority: text("priority").notNull().default("medium"),
    taskDefinitionId: uuid("task_definition_id").references(() => taskDefinitions.id),
    skipPo: boolean("skip_po").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "purchase_schedules_organization_location_fk",
    }),
    index("purchase_schedules_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
  ],
);

export const inventoryEventTypes = [
  "OPENING",
  "OPENING_STOCK",
  "RECEIPT",
  "CONSUMPTION",
  "WASTE",
  "SHRINKAGE",
  "DAMAGE",
  "EXPIRY",
  "STAFF_MEAL",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "PRODUCTION_IN",
  "PRODUCTION_OUT",
  "ADJUSTMENT",
  "SALE_DEDUCTION",
  "SALE_REVERSAL",
] as const;

export const inventoryLedger = pgTable(
  "inventory_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorItemId: uuid("vendor_item_id")
      .notNull()
      .references(() => vendorItems.id),
    eventType: text("event_type", { enum: inventoryEventTypes }).notNull(),
    quantityChange: numeric("quantity_change").notNull(),
    balanceAfter: numeric("balance_after").notNull(),
    businessDate: date("business_date"),
    unitCost: numeric("unit_cost"),
    sourceType: text("source_type"),
    reasonCode: text("reason_code"),
    referenceId: uuid("reference_id"),
    notes: text("notes"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => employees.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "inventory_ledger_organization_location_fk",
    }),
    index("inventory_ledger_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
    index("inventory_ledger_item_idx").on(table.vendorItemId),
  ],
);

export const itemRecipes = pgTable(
  "item_recipes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id"),
    sellableItemId: uuid("sellable_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    outputItemId: uuid("output_item_id").references(() => items.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull().default("Standard Recipe"),
    yieldQuantity: numeric("yield_quantity").notNull().default("1"),
    isSubRecipe: boolean("is_sub_recipe").notNull().default(false),
    version: integer("version").notNull().default(1),
    notes: text("notes"),
    createdBy: text("created_by"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "item_recipes_organization_location_fk",
    }),
    index("item_recipes_sellable_item_idx").on(table.sellableItemId),
  ],
);

export const itemRecipeLines = pgTable(
  "item_recipe_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => itemRecipes.id, { onDelete: "cascade" }),
    ingredientItemId: uuid("ingredient_item_id")
      .notNull()
      .references(() => items.id),
    vendorItemId: uuid("vendor_item_id").references(() => vendorItems.id),
    quantity: numeric("quantity").notNull(),
    unit: text("unit").notNull(),
    wastagePercent: numeric("wastage_percent").notNull().default("0"),
    notes: text("notes"),
  },
  (table) => [
    index("item_recipe_lines_recipe_idx").on(table.recipeId),
    index("item_recipe_lines_ingredient_idx").on(table.ingredientItemId),
  ],
);

export const supplierInvoices = pgTable(
  "supplier_invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    invoiceNumber: text("invoice_number").notNull(),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date"),
    totalAmount: numeric("total_amount").notNull(),
    status: text("status", { enum: ["DRAFT", "APPROVED", "PARTIAL", "PAID"] })
      .notNull()
      .default("DRAFT"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => employees.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "supplier_invoices_organization_location_fk",
    }),
    unique("supplier_invoices_vendor_invoice_unique").on(
      table.vendorId,
      table.invoiceNumber,
    ),
    index("supplier_invoices_vendor_idx").on(table.vendorId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    amount: numeric("amount").notNull(),
    paymentDate: date("payment_date").notNull(),
    paymentMode: text("payment_mode", {
      enum: ["CASH", "BANK_TRANSFER", "CHEQUE", "UPI"],
    }).notNull(),
    referenceDetails: text("reference_details"),
    attachmentUrl: text("attachment_url"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => employees.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "payments_organization_location_fk",
    }),
    index("payments_vendor_idx").on(table.vendorId),
  ],
);

export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => supplierInvoices.id),
    amountAllocated: numeric("amount_allocated").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("payment_allocations_payment_invoice_unique").on(
      table.paymentId,
      table.invoiceId,
    ),
    index("payment_allocations_invoice_idx").on(table.invoiceId),
  ],
);

export const vendorLedgerEventTypes = [
  "INVOICE",
  "PAYMENT",
  "REVERSAL",
  "ADJUSTMENT",
] as const;

export const vendorLedger = pgTable(
  "vendor_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id),
    eventType: text("event_type", { enum: vendorLedgerEventTypes }).notNull(),
    amountChange: numeric("amount_change").notNull(),
    balanceAfter: numeric("balance_after").notNull(),
    referenceId: uuid("reference_id"),
    notes: text("notes"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => employees.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "vendor_ledger_organization_location_fk",
    }),
    index("vendor_ledger_vendor_idx").on(table.vendorId),
  ],
);

export const salesImportBatches = pgTable(
  "sales_import_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    sourceSystem: text("source_system").notNull(),
    importTimestamp: timestamp("import_timestamp", { withTimezone: true })
      .notNull()
      .defaultNow(),
    operatingDate: date("operating_date"),
    status: text("status", {
      enum: ["PENDING", "VALIDATED", "RECONCILED", "FAILED"],
    })
      .notNull()
      .default("PENDING"),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => employees.id),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "sales_import_batches_organization_location_fk",
    }),
    index("sales_import_batches_location_idx").on(table.locationId),
  ],
);

export const salesTransactions = pgTable(
  "sales_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => salesImportBatches.id),
    sourceSystem: text("source_system").notNull(),
    sourceBillId: text("source_bill_id").notNull(),
    billTimestamp: timestamp("bill_timestamp", { withTimezone: true }),
    customerName: text("customer_name"),
    customerContact: text("customer_contact"),
    captainName: text("captain_name"),
    orderType: text("order_type"),
    grossAmount: numeric("gross_amount").notNull().default("0"),
    discountAmount: numeric("discount_amount").notNull().default("0"),
    taxAmount: numeric("tax_amount").notNull().default("0"),
    otherCharges: numeric("other_charges").notNull().default("0"),
    netAmount: numeric("net_amount").notNull().default("0"),
    paymentMethod: text("payment_method"),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "sales_transactions_organization_location_fk",
    }),
    unique("sales_transactions_source_bill_unique").on(
      table.locationId,
      table.sourceSystem,
      table.sourceBillId,
    ),
    index("sales_transactions_batch_idx").on(table.batchId),
    index("sales_transactions_location_idx").on(table.locationId),
  ],
);

export const salesTransactionLines = pgTable(
  "sales_transaction_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").notNull(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => salesTransactions.id, { onDelete: "cascade" }),
    itemName: text("item_name").notNull(),
    category: text("category"),
    quantity: numeric("quantity").notNull(),
    unitPrice: numeric("unit_price").notNull(),
    lineTotal: numeric("line_total").notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "sales_transaction_lines_organization_location_fk",
    }),
    index("sales_transaction_lines_transaction_idx").on(table.transactionId),
  ],
);

export const importFieldDefinitions = pgTable(
  "import_field_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    importType: text("import_type").notNull(),
    internalKey: text("internal_key").notNull(),
    displayName: text("display_name").notNull(),
    isMandatory: boolean("is_mandatory").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    displayOrder: integer("display_order").notNull().default(0),
    aliases: jsonb("aliases").notNull().default([]).$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("import_field_definitions_org_type_key_unique").on(
      table.organizationId,
      table.importType,
      table.internalKey,
    ),
    index("import_field_definitions_org_type_idx").on(
      table.organizationId,
      table.importType,
    ),
  ],
);

export const taskTriggerTypes = ["time", "event", "ad_hoc"] as const;
export const taskActionTypes = ["reminder", "task"] as const;
export const taskStatuses = [
  "pending",
  "in_progress",
  "completed",
  "skipped",
  "overdue",
  "cancelled",
  "audit_pending",
] as const;

export const taskDefinitions = pgTable(
  "task_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    module: text("module", { enum: systemModules }).notNull(),
    title: text("title").notNull(),
    description: text("description"),
    triggerType: text("trigger_type", { enum: taskTriggerTypes }).notNull(),
    priority: text("priority").notNull().default("medium"),
    evidenceRequirementType: text("evidence_requirement_type"),
    triggerConfig: jsonb("trigger_config").notNull().default({}),
    targetDepartmentId: uuid("target_department_id").references(
      () => departments.id,
    ),
    targetRoleId: uuid("target_role_id").references(() => businessRoles.id),
    targetUserId: text("target_user_id").references(() => authUsers.id),
    escalationRoleId: uuid("escalation_role_id").references(
      () => businessRoles.id,
    ),
    escalationPolicyId: uuid("escalation_policy_id"), // Added for compatibility
    completionTimeMins: integer("completion_time_mins"),
    escalationDelayMins: integer("escalation_delay_mins"),
    warningThresholdMins: integer("warning_threshold_mins"),
    allowTimeExtension: boolean("allow_time_extension").notNull().default(false),
    maxExtensionMins: integer("max_extension_mins"),
    requiresApproval: boolean("requires_approval").notNull().default(false),
    checklistConfig: jsonb("checklist_config").notNull().default([]),
    actionType: text("action_type", { enum: taskActionTypes })
      .notNull()
      .default("task"),
    contextTemplate: jsonb("context_template").notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("task_definitions_org_module_idx").on(
      table.organizationId,
      table.module,
    ),
  ],
);

export const taskEscalationMatrices = pgTable(
  "task_escalation_matrices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => taskDefinitions.id),
    level: integer("level").notNull(), // 1, 2, 3
    roleId: uuid("role_id").references(() => businessRoles.id),
    userId: text("user_id").references(() => authUsers.id),
    escalateToReportingManager: boolean("escalate_to_reporting_manager")
      .notNull()
      .default(false),
    timeoutMinutes: integer("timeout_minutes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

export const taskInstances = pgTable(
  "task_instances",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    definitionId: uuid("definition_id")
      .notNull()
      .references(() => taskDefinitions.id),
    parentId: uuid("parent_id"), // self-reference for sub-tasks or checkpoints
    escalationLevel: integer("escalation_level").notNull().default(0),
    status: text("status", { enum: taskStatuses }).notNull().default("pending"),
    priority: text("priority").notNull().default("medium"),
    contextData: jsonb("context_data").notNull().default({}),
    assignedRoleId: uuid("assigned_role_id").references(() => businessRoles.id),
    assignedUserId: text("assigned_user_id").references(() => authUsers.id),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    extensionRequestedMins: integer("extension_requested_mins").notNull().default(0),
    checklistResponses: jsonb("checklist_responses"),
    scoreSnapshot: jsonb("score_snapshot"),
    completionProofUrl: text("completion_proof_url"),
    completionData: jsonb("completion_data"),
    skippedReason: text("skipped_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("task_instances_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    index("task_instances_assigned_user_idx").on(table.assignedUserId),
    index("task_instances_assigned_role_idx").on(table.assignedRoleId),
  ],
);

export const taskAuditLogs = pgTable(
  "task_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    taskInstanceId: uuid("task_instance_id")
      .notNull()
      .references(() => taskInstances.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("task_audit_logs_task_instance_idx").on(table.taskInstanceId),
  ],
);

export const workEscalationHistory = pgTable(
  "work_escalation_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    workInstanceId: uuid("work_instance_id").notNull(),
    stagePosition: integer("stage_position").notNull(),
    occurrenceIndex: integer("occurrence_index").notNull().default(0),
    triggerCondition: text("trigger_condition").notNull(),
    notificationEventId: uuid("notification_event_id"),
    recipientInfo: jsonb("recipient_info").notNull().default({}),
    status: text("status").notNull().default("EXECUTED"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.workInstanceId],
      foreignColumns: [workInstances.organizationId, workInstances.id],
      name: "work_escalation_history_org_instance_fk",
    }),
    unique("work_escalation_history_instance_stage_occurrence_unique").on(
      table.workInstanceId,
      table.stagePosition,
      table.occurrenceIndex,
    ),
    index("work_escalation_history_org_instance_idx").on(
      table.organizationId,
      table.workInstanceId,
    ),
  ],
);

export const notificationEvents = pgTable(
  "notification_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    workInstanceId: uuid("work_instance_id"),
    sourceEvent: text("source_event").notNull(),
    notificationType: text("notification_type").notNull(),
    criticality: text("criticality").notNull().default("NORMAL"),
    recipientUserId: text("recipient_user_id")
      .notNull()
      .references(() => authUsers.id),
    payloadReference: jsonb("payload_reference").notNull().default({}),
    processingState: text("processing_state").notNull().default("PENDING"),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("notification_events_idempotency_unique").on(table.idempotencyKey),
    index("notification_events_org_state_idx").on(
      table.organizationId,
      table.processingState,
    ),
    foreignKey({
      columns: [table.organizationId, table.workInstanceId],
      foreignColumns: [workInstances.organizationId, workInstances.id],
      name: "notification_events_org_instance_fk",
    }),
  ],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationEventId: uuid("notification_event_id")
      .notNull()
      .references(() => notificationEvents.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    recipientUserId: text("recipient_user_id")
      .notNull()
      .references(() => authUsers.id),
    status: text("status").notNull().default("PENDING"),
    attemptCount: integer("attempt_count").notNull().default(0),
    providerReference: text("provider_reference"),
    failureInformation: jsonb("failure_information"),
    retryAt: timestamp("retry_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("notification_deliveries_idempotency_unique").on(
      table.idempotencyKey,
    ),
    index("notification_deliveries_event_channel_idx").on(
      table.notificationEventId,
      table.channel,
    ),
    index("notification_deliveries_status_retry_idx").on(
      table.status,
      table.retryAt,
    ),
    check(
      "notification_deliveries_attempt_count_check",
      sql`${table.attemptCount} >= 0`,
    ),
  ],
);

export const schedulerRuns = pgTable("scheduler_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workerIdentity: text("worker_identity").notNull(),
  status: text("status").notNull().default("RUNNING"),
  itemsScanned: integer("items_scanned").notNull().default(0),
  itemsProcessed: integer("items_processed").notNull().default(0),
  failureInformation: jsonb("failure_information"),
  startedAt: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const notificationProviderEvents = pgTable(
  "notification_provider_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    notificationDeliveryId: uuid("notification_delivery_id").references(
      () => notificationDeliveries.id,
    ),
    eventType: text("event_type").notNull(),
    rawData: jsonb("raw_data").notNull().default({}),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("notification_provider_events_unique").on(
      table.provider,
      table.providerEventId,
    ),
  ],
);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    isEnabled: boolean("is_enabled").notNull().default(true),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("notification_preferences_user_channel_unique").on(
      table.userId,
      table.channel,
    ),
  ],
);

export const userDeviceTokens = pgTable(
  "user_device_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    deviceToken: text("device_token").notNull().unique(),
    deviceType: text("device_type").notNull(), // e.g. 'android', 'ios', 'web'
    deviceName: text("device_name"),
    isActive: boolean("is_active").notNull().default(true),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("user_device_tokens_user_id_idx").on(table.userId),
  ]
);

export const biometricImportBatches = pgTable("biometric_import_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  uploadedBy: text("uploaded_by")
    .notNull()
    .references(() => authUsers.id),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  totalRows: integer("total_rows").notNull(),
  successfulRows: integer("successful_rows").notNull(),
  failedRows: integer("failed_rows").notNull(),
  errors: jsonb("errors"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const attendanceRegularizationRequests = pgTable(
  "attendance_regularization_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    date: date("date").notNull(),
    requestedPunchType: varchar("requested_punch_type", {
      length: 20,
    }).notNull(), // IN, OUT, BREAK_IN, BREAK_OUT
    requestedTime: timestamp("requested_time", {
      withTimezone: true,
    }).notNull(),
    reason: text("reason").notNull(),
    status: varchar("status", { length: 20 }).default("PENDING").notNull(), // PENDING, APPROVED, REJECTED
    approvedBy: uuid("approved_by").references(() => employees.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

export const rawBiometricPunches = pgTable("raw_biometric_punches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  biometricId: varchar("biometric_id", { length: 100 }).notNull(),
  employeeId: uuid("employee_id").references(() => employees.id),
  punchTimestamp: timestamp("punch_timestamp", {
    withTimezone: true,
  }).notNull(),
  punchType: varchar("punch_type", { length: 20 }).default("UNKNOWN").notNull(),
  machineId: varchar("machine_id", { length: 100 }).notNull(),
  sourceType: varchar("source_type", { length: 50 })
    .default("EXCEL_IMPORT")
    .notNull(),
  importBatchId: uuid("import_batch_id").references(
    () => biometricImportBatches.id,
  ),
  snapshotUrl: text("snapshot_url"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const attendanceSummaries = pgTable("attendance_summaries", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id),
  attendanceDate: date("attendance_date").notNull(),
  shiftDefinitionId: uuid("shift_definition_id").references(
    () => shiftDefinitions.id,
  ),
  firstPunchIn: timestamp("first_punch_in", { withTimezone: true }),
  lastPunchOut: timestamp("last_punch_out", { withTimezone: true }),
  grossHours: decimal("gross_hours", { precision: 5, scale: 2 })
    .default("0.00")
    .notNull(),
  breakMinutes: integer("break_minutes").default(0).notNull(),
  netHours: decimal("net_hours", { precision: 5, scale: 2 })
    .default("0.00")
    .notNull(),
  overtimeHours: decimal("overtime_hours", { precision: 5, scale: 2 })
    .default("0.00")
    .notNull(),
  status: varchar("status", { length: 30 }).notNull(),
  isRegularized: boolean("is_regularized").default(false).notNull(),
  regularizationReason: text("regularization_reason"),
  regularizedBy: text("regularized_by").references(() => authUsers.id),
  regularizedAt: timestamp("regularized_at", { withTimezone: true }),
  spreadOverExceeded: boolean("spread_over_exceeded").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const leaveTypes = pgTable("leave_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  code: varchar("code", { length: 20 }).notNull(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  isPaid: boolean("is_paid").default(true).notNull(),
  allowZeroBalance: boolean("allow_zero_balance").default(false).notNull(),
  allowHalfDay: boolean("allow_half_day").default(true).notNull(),
  requiresEvidence: boolean("requires_evidence").default(false).notNull(),
  minNoticeDays: integer("min_notice_days").default(0).notNull(),
  maxConsecutiveDays: integer("max_consecutive_days"),
  sandwichRuleEnabled: boolean("sandwich_rule_enabled")
    .default(false)
    .notNull(),
  annualAllocation: decimal("annual_allocation", { precision: 7, scale: 2 })
    .default("0.00")
    .notNull(),
  accrualFrequency: varchar("accrual_frequency", { length: 20 }).default(
    "YEARLY",
  ),
  accrualRate: decimal("accrual_rate", { precision: 7, scale: 2 }),
  maxCarryForwardDays: decimal("max_carry_forward_days", {
    precision: 7,
    scale: 2,
  })
    .default("0.00")
    .notNull(),
  carryForwardExpiryMonths: integer("carry_forward_expiry_months"),
  isEncashable: boolean("is_encashable").default(false).notNull(),
  encashmentMinTenureDays: integer("encashment_min_tenure_days")
    .default(365)
    .notNull(),
  encashmentMinBalanceRetained: decimal("encashment_min_balance_retained", {
    precision: 7,
    scale: 2,
  })
    .default("3.00")
    .notNull(),
  encashmentOnlyAtYearEnd: boolean("encashment_only_at_year_end")
    .default(true)
    .notNull(),
  minTenureDays: integer("min_tenure_days").default(0).notNull(),
  restrictedUsageDays: jsonb("restricted_usage_days").default([]).notNull(),
  allowedApplicationWindow: jsonb("allowed_application_window")
    .default([])
    .notNull(),
  policyEffectiveDate: date("policy_effective_date"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const leaveEncashmentRequests = pgTable("leave_encashment_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id),
  leaveTypeId: uuid("leave_type_id")
    .notNull()
    .references(() => leaveTypes.id),
  encashmentDays: decimal("encashment_days", {
    precision: 4,
    scale: 2,
  }).notNull(),
  status: varchar("status", { length: 30 }).default("PENDING").notNull(),
  payrollProcessed: boolean("payroll_processed").default(false).notNull(),
  reason: text("reason").notNull(),
  approverId: uuid("approver_id").references(() => employees.id),
  actionedBy: text("actioned_by").references(() => authUsers.id),
  actionedAt: timestamp("actioned_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const leaveRolePolicies = pgTable("leave_role_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  leaveTypeId: uuid("leave_type_id")
    .notNull()
    .references(() => leaveTypes.id, { onDelete: "cascade" }),
  businessRoleId: uuid("business_role_id")
    .notNull()
    .references(() => businessRoles.id, { onDelete: "cascade" }),
  customAccrualRate: decimal("custom_accrual_rate", { precision: 5, scale: 2 }),
  maxConcurrentLeaves: integer("max_concurrent_leaves"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const leaveDepartmentPolicies = pgTable("leave_department_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  leaveTypeId: uuid("leave_type_id")
    .notNull()
    .references(() => leaveTypes.id, { onDelete: "cascade" }),
  departmentId: uuid("department_id")
    .notNull()
    .references(() => departments.id, { onDelete: "cascade" }),
  maxConcurrentLeaves: integer("max_concurrent_leaves"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const leaveRequests = pgTable("leave_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id),
  leaveTypeId: uuid("leave_type_id")
    .notNull()
    .references(() => leaveTypes.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  totalDays: decimal("total_days", { precision: 4, scale: 2 }).notNull(),
  isHalfDay: boolean("is_half_day").default(false).notNull(),
  halfDaySession: varchar("half_day_session", { length: 20 }),
  reason: text("reason").notNull(),
  evidenceUrl: text("evidence_url"),
  status: varchar("status", { length: 30 }).default("PENDING").notNull(),
  approverId: uuid("approver_id").references(() => employees.id),
  actionedBy: text("actioned_by").references(() => authUsers.id),
  actionedAt: timestamp("actioned_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const employeeLeaveBalances = pgTable(
  "employee_leave_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    leaveTypeId: uuid("leave_type_id")
      .notNull()
      .references(() => leaveTypes.id, { onDelete: "cascade" }),
    accrued: decimal("accrued", { precision: 7, scale: 2 })
      .default("0.00")
      .notNull(),
    taken: decimal("taken", { precision: 7, scale: 2 })
      .default("0.00")
      .notNull(),
    carriedForward: decimal("carried_forward", { precision: 7, scale: 2 })
      .default("0.00")
      .notNull(),
    closingBalance: decimal("closing_balance", { precision: 7, scale: 2 })
      .default("0.00")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("employee_leave_balances_unique").on(
      table.employeeId,
      table.leaveTypeId,
    ),
    index("employee_leave_balances_emp_idx").on(table.employeeId),
  ],
);

export const leaveAccrualExecutionLogs = pgTable(
  "leave_accrual_execution_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    executionDate: date("execution_date").notNull(),
    frequencyType: varchar("frequency_type", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull(),
    executedAt: timestamp("executed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("leave_accrual_execution_logs_date_freq_unique").on(
      table.executionDate,
      table.frequencyType,
    ),
  ],
);

export const shiftDefinitions = pgTable("shift_definitions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  code: varchar("shift_code", { length: 20 }).notNull(),
  name: varchar("shift_name", { length: 100 }).notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
  gracePeriodMinutes: integer("grace_period_minutes").default(15).notNull(),
  maxMonthlyLateOccurrences: integer("max_monthly_late_occurrences").default(3).notNull(),
  latePenaltyType: varchar("late_penalty_type", { length: 50 }).default("HALF_DAY_DEDUCTION").notNull(),
  extremeLateThresholdMinutes: integer("extreme_late_threshold_minutes").default(120).notNull(),
  isFlexible: boolean("is_flexible").default(false).notNull(),
  minHoursHalfDay: decimal("min_hours_half_day", { precision: 4, scale: 2 })
    .default("4.00")
    .notNull(),
  minHoursFullDay: decimal("min_hours_full_day", { precision: 4, scale: 2 })
    .default("8.00")
    .notNull(),
  restBreakMinutes: integer("rest_break_minutes").default(60).notNull(),
  isCrossMidnight: boolean("is_cross_midnight").default(false).notNull(),
  autoPunchOutEnabled: boolean("auto_punch_out_enabled").default(false).notNull(),
  autoPunchOutTime: time("auto_punch_out_time"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const attendanceSettings = pgTable(
  "attendance_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .references(() => locations.id),
    requireWallMarker: boolean("require_wall_marker").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("attendance_settings_org_loc_unique").on(
      table.organizationId,
      table.locationId,
    ),
    index("attendance_settings_org_loc_idx").on(
      table.organizationId,
      table.locationId,
    ),
  ],
);

// ==========================================
// PAYROLL MODULE
// ==========================================

export const salaryComponents = pgTable("salary_components", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: text("name").notNull(),
  type: text("type", { enum: ["EARNING", "DEDUCTION"] }).notNull(),
  isTaxable: boolean("is_taxable").notNull().default(true),
  ledgerAccountMapping: varchar("ledger_account_mapping", { length: 255 }), // Bridge to Finance Ledger
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeSalaryStructures = pgTable("employee_salary_structures", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),

  payBasis: varchar("pay_basis", { length: 50 }).notNull().default("MONTHLY"),
  isEpfApplicable: boolean("is_epf_applicable").notNull().default(false),
  isEsiApplicable: boolean("is_esi_applicable").notNull().default(false),
  isPtApplicable: boolean("is_pt_applicable").notNull().default(false),

  effectiveFrom: date("effective_from").notNull(),
  effectiveTo: date("effective_to"),
  isActive: boolean("is_active").notNull().default(true),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeSalaryStructureComponents = pgTable(
  "employee_salary_structure_components",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    structureId: uuid("structure_id")
      .notNull()
      .references(() => employeeSalaryStructures.id, { onDelete: "cascade" }),
    componentId: uuid("component_id")
      .notNull()
      .references(() => salaryComponents.id),
    amount: numeric("amount").notNull(),
  },
);

// ============================================================================
// PAYROLL RUNS & PAYSLIPS
// ============================================================================

export const salaryAdvances = pgTable("salary_advances", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id),
  amount: numeric("amount").notNull(),
  reason: text("reason"),
  status: varchar("status", { length: 50 }).notNull().default("PENDING"),
  dateGiven: timestamp("date_given", { withTimezone: true }),
  repaymentMethod: varchar("repayment_method", { length: 50 }).default(
    "DEDUCT_FROM_PAYROLL",
  ),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const payrollRuns = pgTable("payroll_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  runDate: timestamp("run_date", { withTimezone: true }).notNull().defaultNow(),
  status: varchar("status", { length: 50 }).notNull().default("DRAFT"),
  paymentMode: text("payment_mode"),
  paymentReference: text("payment_reference"),
  paymentAttachments: jsonb("payment_attachments"),
  totalGrossAmount: numeric("total_gross_amount").notNull().default("0"),
  totalDeductions: numeric("total_deductions").notNull().default("0"),
  totalNetAmount: numeric("total_net_amount").notNull().default("0"),
  processedByUserId: text("processed_by_user_id")
    .notNull()
    .references(() => authUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const payslips = pgTable("payslips", {
  id: uuid("id").defaultRandom().primaryKey(),
  payrollRunId: uuid("payroll_run_id")
    .notNull()
    .references(() => payrollRuns.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id),
  totalPresentDays: numeric("total_present_days").notNull().default("0"),
  totalAbsentDays: numeric("total_absent_days").notNull().default("0"),
  grossAmount: numeric("gross_amount").notNull().default("0"),
  deductionsAmount: numeric("deductions_amount").notNull().default("0"),
  netAmount: numeric("net_amount").notNull().default("0"),
  status: varchar("status", { length: 50 }).notNull().default("DRAFT"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const salaryAdvanceRepayments = pgTable("salary_advance_repayments", {
  id: uuid("id").defaultRandom().primaryKey(),
  advanceId: uuid("advance_id")
    .notNull()
    .references(() => salaryAdvances.id, { onDelete: "cascade" }),
  amount: numeric("amount").notNull(),
  payslipId: uuid("payslip_id").references(() => payslips.id),
  repaymentDate: timestamp("repayment_date", { withTimezone: true })
    .notNull()
    .defaultNow(),
  method: varchar("method", { length: 50 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const payslipComponents = pgTable("payslip_components", {
  id: uuid("id").defaultRandom().primaryKey(),
  payslipId: uuid("payslip_id")
    .notNull()
    .references(() => payslips.id, { onDelete: "cascade" }),
  componentId: uuid("component_id").references(() => salaryComponents.id),
  componentName: varchar("component_name", { length: 255 }).notNull(),
  type: varchar("type", { length: 50 }).notNull(), // EARNING, DEDUCTION
  amount: numeric("amount").notNull(),
});

// ==========================================
// STATUTORY SETTINGS
// ==========================================

export const organizationStatutorySettings = pgTable(
  "organization_statutory_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),

    // EPF Settings
    epfEmployeeContributionRate: numeric("epf_employee_contribution_rate")
      .notNull()
      .default("12.00"),
    epfEmployerContributionRate: numeric("epf_employer_contribution_rate")
      .notNull()
      .default("12.00"),
    epfWageCeiling: numeric("epf_wage_ceiling").notNull().default("15000.00"),
    epfIncludeEmployerContributionInCTC: boolean("epf_include_employer_in_ctc")
      .notNull()
      .default(true),

    // ESI Settings
    esiEmployeeContributionRate: numeric("esi_employee_contribution_rate")
      .notNull()
      .default("0.75"),
    esiEmployerContributionRate: numeric("esi_employer_contribution_rate")
      .notNull()
      .default("3.25"),
    esiWageCeiling: numeric("esi_wage_ceiling").notNull().default("21000.00"),
    esiIncludeEmployerContributionInCTC: boolean("esi_include_employer_in_ctc")
      .notNull()
      .default(true),

    // PT Settings
    ptState: varchar("pt_state", { length: 255 }),

    // Payroll Cycle Settings
    payrollWeekStartDay: varchar("payroll_week_start_day", { length: 20 }).default("MONDAY"),
    payrollWeekEndDay: varchar("payroll_week_end_day", { length: 20 }).default("SUNDAY"),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

// ==========================================
// ADVANCES MODULE (Phase 1)
// ==========================================

export const advanceTypeDefinitions = pgTable("advance_type_definitions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  code: varchar("code", { length: 50 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  calculationBasis: varchar("calculation_basis", { length: 50 }),
  maxCapPercentage: integer("max_cap_percentage"),
  maxCeilingAmount: numeric("max_ceiling_amount"),
  maxCountMonthly: integer("max_count_monthly"),
  maxCountWeekly: integer("max_count_weekly"),
  minTenureDays: integer("min_tenure_days"),
  minNoticeDays: integer("min_notice_days"),
  minCycleDaysWorked: integer("min_cycle_days_worked"),
  holdbackDays: integer("holdback_days"),
  maxRepaymentMonths: integer("max_repayment_months"),
  repaymentUnit: varchar("repayment_unit", { length: 20 }).default("MONTHS"), // "MONTHS" | "WEEKS" | "PAY_CYCLES"
  frequencyLimitPeriod: varchar("frequency_limit_period", { length: 50 }).default("MONTHLY"), // "MONTHLY" | "QUARTERLY" | "HALF_YEARLY" | "YEARLY" | "WEEKLY"
  maxRequestsPerPeriod: integer("max_requests_per_period").default(1),
  allowedPaymentModes: varchar("allowed_payment_modes", { length: 255 }),
  approvedBy: varchar("approved_by", { length: 100 }).default("REPORTING_PERSON"),
  allowConcurrentAdvances: boolean("allow_concurrent_advances")
    .notNull()
    .default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const employeeAdvanceRequests = pgTable("employee_advance_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  advanceTypeId: uuid("advance_type_id")
    .notNull()
    .references(() => advanceTypeDefinitions.id),
  requestedAmount: numeric("requested_amount").notNull(),
  approvedAmount: numeric("approved_amount"),
  repaymentMonths: integer("repayment_months"),
  paymentMode: varchar("payment_mode", { length: 50 }),
  status: varchar("status", { length: 50 }).notNull().default("PENDING"),
  repaidAmount: numeric("repaid_amount").default("0"),
  remainingBalance: numeric("remaining_balance").default("0"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const advanceRepaymentSchedules = pgTable(
  "advance_repayment_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    advanceRequestId: uuid("advance_request_id")
      .notNull()
      .references(() => employeeAdvanceRequests.id, { onDelete: "cascade" }),
    cycleStartDate: date("cycle_start_date"),
    cycleEndDate: date("cycle_end_date"),
    installmentNumber: integer("installment_number").notNull(),
    deductionAmount: numeric("deduction_amount").notNull(),
    status: varchar("status", { length: 50 }).notNull().default("PENDING"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

// ==========================================
// EXITS MODULE
// ==========================================

export const employeeExits = pgTable("employee_exits", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // RESIGNATION, TERMINATION
  reason: text("reason").notNull(),
  requestedLastWorkingDay: timestamp("requested_last_working_day", {
    withTimezone: true,
  }).notNull(),
  actualLastWorkingDay: timestamp("actual_last_working_day", {
    withTimezone: true,
  }),
  status: varchar("status", { length: 50 }).notNull().default("PENDING"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ==========================================
// TASK & ESCALATION ENGINE (Phase 1)
// ==========================================

export const taskCheckpoints = pgTable("task_checkpoints", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskInstanceId: uuid("task_instance_id")
    .notNull()
    .references(() => taskInstances.id, { onDelete: "cascade" }),
  percentage: integer("percentage").notNull(),
  triggerTime: timestamp("trigger_time", { withTimezone: true }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("PENDING"),
  employeeResponse: text("employee_response"),
  isExtensionApproved: boolean("is_extension_approved"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const escalationPolicies = pgTable("escalation_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  priority: varchar("priority", { length: 50 }).notNull(),
  gracePeriodMinutes: integer("grace_period_minutes").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ==========================================
// KALKI UNIVERSAL AUTOMATION BUS (KUAB)
// ==========================================

export const kuabEvents = pgTable(
  "kuab_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    eventType: varchar("event_type", { length: 255 }).notNull(), // e.g., 'ATTENDANCE_MISSING_PUNCH'
    sourceModule: varchar("source_module", { length: 255 }).notNull(), // e.g., 'ATTENDANCE'
    payload: jsonb("payload").notNull().default({}),
    status: varchar("status", { length: 50 }).notNull().default("PROCESSED"), // PENDING, PROCESSED, FAILED
    errorMessage: text("error_message"),
    emittedAt: timestamp("emitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    index("kuab_events_org_idx").on(table.organizationId),
    index("kuab_events_type_idx").on(table.eventType),
    index("kuab_events_status_idx").on(table.status),
  ]
);

export const kuabTasks = pgTable(
  "kuab_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    eventId: uuid("event_id").references(() => kuabEvents.id), // The event that triggered this task
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    assignedToEmployeeId: uuid("assigned_to_employee_id")
      .references(() => employees.id),
    assignedToRoleId: uuid("assigned_to_role_id")
      .references(() => businessRoles.id),
    status: varchar("status", { length: 50 }).notNull().default("PENDING"), // PENDING, COMPLETED, ESCALATED, CANCELLED
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    escalationLevel: integer("escalation_level").notNull().default(0),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("kuab_tasks_org_idx").on(table.organizationId),
    index("kuab_tasks_assignee_idx").on(table.assignedToEmployeeId),
    index("kuab_tasks_status_idx").on(table.status),
  ]
);

export const kuabEscalationRules = pgTable(
  "kuab_escalation_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    module: varchar("module", { length: 255 }).notNull(),
    eventType: varchar("event_type", { length: 255 }).notNull(),
    escalationLevel: integer("escalation_level").notNull(),
    delayMinutes: integer("delay_minutes").notNull(), // How long after task due date to escalate
    actionType: varchar("action_type", { length: 100 }).notNull(), // NOTIFY_MANAGER, REASSIGN, NOTIFY_HR
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("kuab_escalation_rules_unique").on(
      table.organizationId,
      table.eventType,
      table.escalationLevel
    ),
  ]
);

// ==========================================
// FINANCE & ACCOUNTS MODULE (KALKI-SPEC-ACCOUNTS-001)
// ==========================================

export const accountTypes = pgTable("account_types", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  name: varchar("name", { length: 255 }).notNull(),
  category: varchar("category", { length: 50 }).notNull(), // ASSET, LIABILITY, EQUITY, INCOME, EXPENSE
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("account_types_org_idx").on(table.organizationId),
]);

export const accountGroups = pgTable("account_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  accountTypeId: uuid("account_type_id").notNull().references(() => accountTypes.id),
  parentGroupId: uuid("parent_group_id"),
  name: varchar("name", { length: 255 }).notNull(),
  code: varchar("code", { length: 50 }).notNull(),
  systemCategory: varchar("system_category", { length: 50 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("account_groups_org_idx").on(table.organizationId),
]);

export const accounts = pgTable("accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  accountGroupId: uuid("account_group_id").notNull().references(() => accountGroups.id),
  name: varchar("name", { length: 255 }).notNull(),
  code: varchar("code", { length: 50 }).notNull(),
  description: text("description"),
  controlAccountType: varchar("control_account_type", { length: 50 }),
  isSystemAccount: boolean("is_system_account").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("accounts_org_idx").on(table.organizationId),
  unique("accounts_org_code_unique").on(table.organizationId, table.code),
]);

export const accountingMappings = pgTable("accounting_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  sourceModule: varchar("source_module", { length: 100 }).notNull(), // PURCHASE, PAYROLL, UTILITIES
  mappingType: varchar("mapping_type", { length: 100 }).notNull(), // ITEM_CATEGORY, PAYROLL_COMPONENT
  sourceReferenceId: text("source_reference_id").notNull(),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("accounting_mappings_org_idx").on(table.organizationId),
  unique("accounting_mappings_unique").on(table.organizationId, table.sourceModule, table.mappingType, table.sourceReferenceId),
]);

export const journalEntries = pgTable("journal_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  entryNumber: varchar("entry_number", { length: 50 }).notNull(),
  entryDate: date("entry_date").notNull(),
  narration: text("narration").notNull(),
  sourceModule: varchar("source_module", { length: 100 }).notNull(), // PURCHASE, PAYROLL, MANUAL
  sourceReferenceId: text("source_reference_id"),
  totalAmount: decimal("total_amount", { precision: 15, scale: 2 }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("DRAFT"), // DRAFT, PENDING_APPROVAL, POSTED, CANCELLED
  createdById: text("created_by_id").notNull().references(() => authUsers.id),
  approvedById: text("approved_by_id").references(() => authUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("journal_entries_org_idx").on(table.organizationId),
  index("journal_entries_date_idx").on(table.entryDate),
  index("journal_entries_org_status_date_idx").on(table.organizationId, table.status, table.entryDate),
  unique("journal_entries_org_number_unique").on(table.organizationId, table.entryNumber),
]);

export const journalLineItems = pgTable("journal_line_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  journalEntryId: uuid("journal_entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  partyId: uuid("party_id"), // Connects the line to a specific Customer, Vendor, or Employee
  partyType: varchar("party_type", { length: 50 }), // 'CUSTOMER', 'VENDOR', 'EMPLOYEE'
  debit: decimal("debit", { precision: 15, scale: 2 }).notNull().default("0"),
  credit: decimal("credit", { precision: 15, scale: 2 }).notNull().default("0"),
  narration: text("narration"),
}, (table) => [
  index("journal_line_items_journal_idx").on(table.journalEntryId),
  index("journal_line_items_account_idx").on(table.accountId),
  index("journal_line_items_location_idx").on(table.locationId),
  index("journal_line_items_party_idx").on(table.partyId),
  index("journal_line_items_entry_acc_loc_idx").on(table.journalEntryId, table.accountId, table.locationId),
]);

// -----------------------------------------------------------------------------
// END-OF-DAY (EOD) RECONCILIATION ENGINE
// -----------------------------------------------------------------------------

export const dayCloseRecords = pgTable("day_close_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  date: date("date").notNull(),
  status: text("status", { enum: ["CLOSED"] }).notNull().default("CLOSED"),
  closedByUserId: text("closed_by_user_id").notNull().references(() => authUsers.id),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
  openingCashBalance: numeric("opening_cash_balance").default("0"),
  closingCashInHand: numeric("closing_cash_in_hand").default("0"),
  declaredUpiAmount: numeric("declared_upi_amount").default("0"),
  cashExpenses: numeric("cash_expenses").default("0"),
  upiExpenses: numeric("upi_expenses").default("0"),
  netCalculatedSales: numeric("net_calculated_sales").default("0"),
  systemSales: numeric("system_sales").default("0"),
  overallVariance: numeric("overall_variance").default("0"),
}, (table) => [
  unique("day_close_org_loc_date_unique").on(table.organizationId, table.locationId, table.date)
]);

export const dayCloseCashDenominations = pgTable("day_close_cash_denominations", {
  id: uuid("id").defaultRandom().primaryKey(),
  dayCloseId: uuid("day_close_id").notNull().references(() => dayCloseRecords.id, { onDelete: "cascade" }),
  denomination: integer("denomination").notNull(), // e.g. 500, 200, 100
  count: integer("count").notNull(),
  totalAmount: numeric("total_amount").notNull(),
});

export const dayCloseFinancialSummaries = pgTable("day_close_financial_summaries", {
  id: uuid("id").defaultRandom().primaryKey(),
  dayCloseId: uuid("day_close_id").notNull().references(() => dayCloseRecords.id, { onDelete: "cascade" }),
  paymentMethod: text("payment_method").notNull(), // CASH, SWIGGY, ZOMATO, CARD
  systemExpectedAmount: numeric("system_expected_amount").notNull().default("0"),
  actualDeclaredAmount: numeric("actual_declared_amount").notNull().default("0"),
  varianceAmount: numeric("variance_amount").notNull().default("0"),
});

// -----------------------------------------------------------------------------
// FIXED ASSETS MODULE
// -----------------------------------------------------------------------------
export const fixedAssets = pgTable("fixed_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  name: varchar("name", { length: 255 }).notNull(),
  assetCode: varchar("asset_code", { length: 100 }).notNull(),
  purchaseDate: date("purchase_date").notNull(),
  purchasePrice: numeric("purchase_price").notNull(),
  currentValue: numeric("current_value").notNull(),
  depreciationRate: numeric("depreciation_rate").notNull(), // Annual percentage
  depreciationMethod: varchar("depreciation_method", { length: 50 }).notNull().default("STRAIGHT_LINE"),
  assetAccountId: uuid("asset_account_id").notNull().references(() => accounts.id),
  depreciationAccountId: uuid("depreciation_account_id").notNull().references(() => accounts.id),
  depreciationExpenseAccountId: uuid("depreciation_expense_account_id").notNull().references(() => accounts.id),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- SALES & RECEIVABLES (FINANCE) ---

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  taxId: text("tax_id"),
  creditLimit: numeric("credit_limit"),
  creditTermsDays: integer("credit_terms_days"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const billingSessions = pgTable("billing_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  sessionNumber: varchar("session_number", { length: 50 }).notNull().unique(), 
  openedByUserId: text("opened_by_user_id").notNull(),
  closedByUserId: text("closed_by_user_id"),
  openedAt: timestamp("opened_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
  openingFloat: decimal("opening_float", { precision: 12, scale: 2 }).default("0.00").notNull(),
  closingExpectedCash: decimal("closing_expected_cash", { precision: 12, scale: 2 }),
  closingActualCash: decimal("closing_actual_cash", { precision: 12, scale: 2 }),
  cashVariance: decimal("cash_variance", { precision: 12, scale: 2 }),
  status: varchar("status", { length: 20 }).default("OPEN").notNull(), 
  notes: text("notes"),
});

export const salesInvoices = pgTable("b2b_sales_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  sessionId: uuid("session_id").references(() => billingSessions.id),
  
  // Old columns to prevent rename prompt
  issueDate: timestamp("issue_date").notNull(),
  totalAmount: numeric("total_amount").notNull(),
  taxAmount: numeric("tax_amount").notNull().default("0"),

  invoiceNumber: text("invoice_number").notNull().unique(),
  invoiceDate: timestamp("invoice_date").defaultNow().notNull(),
  dueDate: timestamp("due_date"),
  
  customerId: uuid("customer_id").notNull().references(() => customers.id), 
  customerName: text("customer_name").notNull(),
  customerGstin: text("customer_gstin"),
  billingAddress: text("billing_address"),
  
  subtotalAmount: decimal("subtotal_amount", { precision: 12, scale: 2 }).notNull(),
  discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  taxableAmount: decimal("taxable_amount", { precision: 12, scale: 2 }).notNull(),
  cgstAmount: decimal("cgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  sgstAmount: decimal("sgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  igstAmount: decimal("igst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  roundOffAmount: decimal("round_off_amount", { precision: 6, scale: 2 }).default("0.00").notNull(),
  grandTotal: decimal("grand_total", { precision: 12, scale: 2 }).notNull(),
  advancePaid: decimal("advance_paid", { precision: 12, scale: 2 }).default("0.00").notNull(),
  balanceDue: decimal("balance_due", { precision: 12, scale: 2 }),
  
  paymentStatus: text("payment_status").notNull(), 
  paymentMode: text("payment_mode").notNull(),
  orderCategory: varchar("order_category", { length: 50 }),
  channelId: uuid("channel_id").references(() => salesChannels.id),
  tmbillRawData: jsonb("tmbill_raw_data"),     
  
  status: text("status").default("ISSUED").notNull(), 
  createdUserId: text("created_user_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
},
  (table) => [
    index("b2b_sales_invoices_org_loc_issue_idx").on(table.organizationId, table.locationId, table.issueDate),
  ]
);

export const salesInvoiceLines = pgTable("b2b_sales_invoice_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").references(() => salesInvoices.id).notNull(),
  
  // Old columns to prevent rename prompt
  description: text("description").notNull(),
  unitPrice: numeric("unit_price").notNull(),
  totalAmount: numeric("total_amount").notNull(),

  itemId: uuid("item_id").notNull(),
  itemDescription: text("item_description").notNull(),
  hsnCode: text("hsn_code"),
  uom: text("uom").notNull(), 
  quantity: decimal("quantity", { precision: 12, scale: 3 }).notNull(),
  unitRate: decimal("unit_rate", { precision: 12, scale: 2 }).notNull(),
  discountPercent: decimal("discount_percent", { precision: 5, scale: 2 }).default("0.00").notNull(),
  discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  taxableAmount: decimal("taxable_amount", { precision: 12, scale: 2 }).notNull(),
  gstRate: decimal("gst_rate", { precision: 5, scale: 2 }).notNull(), 
  cgstAmount: decimal("cgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  sgstAmount: decimal("sgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  igstAmount: decimal("igst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  lineTotal: decimal("line_total", { precision: 12, scale: 2 }).notNull(),
});

export const salesInvoicePayments = pgTable("sales_invoice_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id").references(() => salesInvoices.id).notNull(),
  paymentMode: varchar("payment_mode", { length: 30 }).notNull(), 
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  referenceNumber: varchar("reference_number", { length: 100 }), 
  processedAt: timestamp("processed_at").defaultNow().notNull(),
});

export const salesQuotations = pgTable(
  "sales_quotations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    locationId: uuid("location_id").notNull().references(() => locations.id),
    quotationNumber: varchar("quotation_number", { length: 64 }).notNull().unique(),
    docType: varchar("doc_type", { length: 30 }).default("QUOTATION").notNull(), // 'QUOTATION' | 'PROFORMA' | 'DUMMY'
    version: integer("version").default(1).notNull(),
    customerId: uuid("customer_id").notNull().references(() => customers.id),
    customerName: text("customer_name").notNull(),
    customerPhone: varchar("customer_phone", { length: 50 }),
    customerGstin: text("customer_gstin"),
    billingAddress: text("billing_address"),
    status: varchar("status", { length: 30 }).default("DRAFT").notNull(), // 'DRAFT', 'SENT', 'ACCEPTED', 'CONVERTED', 'DECLINED', 'EXPIRED'
    issueDate: timestamp("issue_date", { withTimezone: true }).defaultNow().notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    paymentTerms: text("payment_terms"),
    notes: text("notes"),
    termsAndConditions: text("terms_and_conditions"),
    subtotalAmount: decimal("subtotal_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    taxableAmount: decimal("taxable_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    cgstAmount: decimal("cgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    sgstAmount: decimal("sgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    igstAmount: decimal("igst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    roundOffAmount: decimal("round_off_amount", { precision: 6, scale: 2 }).default("0.00").notNull(),
    grandTotal: decimal("grand_total", { precision: 12, scale: 2 }).default("0.00").notNull(),
    publicToken: text("public_token").unique(),
    isSentToCustomer: boolean("is_sent_to_customer").default(false).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    convertedInvoiceId: uuid("converted_invoice_id").references(() => salesInvoices.id),
    convertedAt: timestamp("converted_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sales_quotations_org_loc_idx").on(table.organizationId, table.locationId),
    index("sales_quotations_customer_idx").on(table.customerId),
    index("sales_quotations_public_token_idx").on(table.publicToken),
  ]
);

export const salesQuotationLines = pgTable(
  "sales_quotation_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quotationId: uuid("quotation_id").references(() => salesQuotations.id, { onDelete: "cascade" }).notNull(),
    itemId: uuid("item_id").references(() => items.id).notNull(),
    itemName: text("item_name").notNull(),
    hsnCode: text("hsn_code"),
    uom: text("uom").notNull(),
    quantity: decimal("quantity", { precision: 12, scale: 3 }).notNull(),
    unitRate: decimal("unit_rate", { precision: 12, scale: 2 }).notNull(),
    discountPercent: decimal("discount_percent", { precision: 5, scale: 2 }).default("0.00").notNull(),
    discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    taxableAmount: decimal("taxable_amount", { precision: 12, scale: 2 }).notNull(),
    gstRate: decimal("gst_rate", { precision: 5, scale: 2 }).default("0.00").notNull(),
    cgstAmount: decimal("cgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    sgstAmount: decimal("sgst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    igstAmount: decimal("igst_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
    lineTotal: decimal("line_total", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sales_quotation_lines_quotation_idx").on(table.quotationId),
  ]
);

export const salesReceipts = pgTable("sales_receipts", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  receiptNumber: text("receipt_number").notNull().unique(),
  receiptDate: timestamp("receipt_date").notNull(),
  amount: numeric("amount").notNull(),
  paymentMethod: text("payment_method").notNull(), // cash, bank_transfer, card, etc.
  referenceNumber: text("reference_number"), // bank tx id etc.
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const salesReceiptAllocations = pgTable("sales_receipt_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  receiptId: uuid("receipt_id").notNull().references(() => salesReceipts.id),
  invoiceId: uuid("invoice_id").notNull().references(() => salesInvoices.id),
  amountApplied: numeric("amount_applied").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const salesCreditNotes = pgTable("sales_credit_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  invoiceId: uuid("invoice_id").references(() => salesInvoices.id),
  creditNoteNumber: text("credit_note_number").notNull().unique(),
  issueDate: timestamp("issue_date").notNull(),
  amount: numeric("amount").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("issued"), // issued, applied, void
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ==========================================
// FINANCE: PURCHASES & PAYABLES (Phase 5)
// ==========================================



export const purchaseBills = pgTable('purchase_bills', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  locationId: uuid('location_id').notNull().references(() => locations.id),
  vendorId: uuid('vendor_id').notNull().references(() => vendors.id),
  billNumber: varchar('bill_number', { length: 100 }).notNull(),
  vendorInvoiceNumber: varchar('vendor_invoice_number', { length: 100 }),
  billDate: timestamp('bill_date').notNull(),
  dueDate: timestamp('due_date').notNull(),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  status: varchar('status', { length: 50 }).notNull().default('draft'), // draft, open, partially_paid, paid, void
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});

export const purchasePayments = pgTable('purchase_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  locationId: uuid('location_id').notNull().references(() => locations.id),
  vendorId: uuid('vendor_id').notNull().references(() => vendors.id),
  paymentNumber: varchar('payment_number', { length: 100 }).notNull(),
  paymentDate: timestamp('payment_date').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: varchar('payment_method', { length: 50 }).notNull(), // BANK, CASH
  referenceNumber: varchar('reference_number', { length: 100 }), // Cheque #, UTR
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});

export const purchasePaymentAllocations = pgTable('purchase_payment_allocations', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id').notNull().references(() => purchasePayments.id),
  billId: uuid('bill_id').notNull().references(() => purchaseBills.id),
  amountApplied: numeric('amount_applied', { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp('created_at').defaultNow()
});

export const purchaseDebitNotes = pgTable('purchase_debit_notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  locationId: uuid('location_id').notNull().references(() => locations.id),
  vendorId: uuid('vendor_id').notNull().references(() => vendors.id),
  noteNumber: varchar('note_number', { length: 100 }).notNull(),
  noteDate: timestamp('note_date').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  reason: text('reason'),
  status: varchar('status', { length: 50 }).notNull().default('draft'), // draft, pending_approval, approved, rejected, applied
  createdByUserId: text('created_by_user_id').references(() => authUsers.id),
  approvedByUserId: text('approved_by_user_id').references(() => authUsers.id),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});



export const tmbillSyncLogs = pgTable("tmbill_sync_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  locationId: uuid("location_id"),
  syncType: text("sync_type").notNull(), 
  status: text("status").notNull(),
  recordsProcessed: integer("records_processed").notNull().default(0),
  recordsFailed: integer("records_failed").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  errorDetails: text("error_details"),
  metadata: jsonb("metadata").default({}),
});

export const tmbillOrders = pgTable("tmbill_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  locationId: uuid("location_id"),
  tmbillOrderId: text("tmbill_order_id").notNull(),
  tmbillOrderDisplayId: text("tmbill_order_display_id"),
  tableName: text("table_name"),
  customerName: text("customer_name"),
  customerPhone: text("customer_phone"),
  orderState: text("order_state"),
  orderSubtotal: numeric("order_subtotal", { precision: 12, scale: 2 }),
  orderTotal: numeric("order_total", { precision: 12, scale: 2 }),
  orderDateTime: timestamp("order_date_time", { withTimezone: true }),
  paymentMode: text("payment_mode"),
  isSyncedToFinance: boolean("is_synced_to_finance").notNull().default(false),
  financeJournalEntryId: uuid("finance_journal_entry_id"), 
  financeSalesInvoiceId: uuid("finance_sales_invoice_id"),
  rawData: jsonb("raw_data").notNull(), 
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tmbillOrderItems = pgTable("tmbill_order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  orderId: uuid("order_id").notNull().references(() => tmbillOrders.id, { onDelete: "cascade" }),
  tmbillItemId: text("tmbill_item_id").notNull(),
  title: text("title").notNull(),
  quantity: numeric("quantity", { precision: 10, scale: 3 }).notNull(),
  price: numeric("price", { precision: 12, scale: 2 }).notNull(),
  totalWithTax: numeric("total_with_tax", { precision: 12, scale: 2 }).notNull(),
  totalTax: numeric("total_tax", { precision: 12, scale: 2 }).notNull(),
  productGroupName: text("product_group_name"),
  rawData: jsonb("raw_data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tmbillConfigs = pgTable("tmbill_configs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  locationId: uuid("location_id"), // Optional if they want to sync per-location
  apiUrl: text("api_url").notNull().default("https://api.tmbill.com/tp/v1"),
  username: text("username"),
  password: text("password"),
  storeId: text("store_id"),
  tmposId: text("tmpos_id"),
  businessDayStartTime: text("business_day_start_time").notNull().default("06:00"),
  autoSyncEnabled: boolean("auto_sync_enabled").notNull().default(false),
  autoSyncIntervalMinutes: integer("auto_sync_interval_minutes").notNull().default(60),
  providerName: text("provider_name").default("TMBILL"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ==========================================
// 1. SALES CHANNELS
// ==========================================
export const salesChannels = pgTable("sales_channels", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  
  name: text("name").notNull(),
  type: text("type").notNull(),
  
  fulfillmentType: text("fulfillment_type").notNull().default("IMMEDIATE"),
  requiresDispatch: boolean("requires_dispatch").default(false),
  
  defaultTaxSlabId: uuid("default_tax_slab_id"), 
  platformFeePercentage: decimal("platform_fee_percentage", { precision: 5, scale: 2 }),
  
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
// 2. PRICING & DISCOUNT ENGINE RULES
// ==========================================
export const pricingRules = pgTable("pricing_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id),
  
  name: text("name").notNull(),
  description: text("description"),
  
  ruleType: text("rule_type").notNull(),
  priority: integer("priority").notNull().default(0),
  
  conditions: jsonb("conditions").notNull(), 
  actions: jsonb("actions").notNull(),

  requiresApproval: boolean("requires_approval").default(false),
  approvalRoleLevel: text("approval_role_level"),

  isActive: boolean("is_active").default(true).notNull(),
  validFrom: timestamp("valid_from", { withTimezone: true }),
  validUntil: timestamp("valid_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
// 3. SALES ORDERS (The Active Transaction)
// ==========================================
export const salesOrders = pgTable("sales_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  
  channelId: uuid("channel_id").notNull().references(() => salesChannels.id),
  
  orderNumber: text("order_number").notNull(),
  status: text("status").notNull().default("DRAFT"),
  
  customerId: uuid("customer_id"),
  customerName: text("customer_name"),
  customerContact: text("customer_contact"),
  
  grossAmount: decimal("gross_amount", { precision: 12, scale: 2 }).notNull(),
  discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  netAmount: decimal("net_amount", { precision: 12, scale: 2 }).notNull(),
  
  appliedPricingRules: jsonb("applied_pricing_rules").default([]), 
  taxBreakdown: jsonb("tax_breakdown").default({}),
  
  orderTimestamp: timestamp("order_timestamp", { withTimezone: true }).notNull().defaultNow(),
  fulfillmentTimestamp: timestamp("fulfillment_timestamp", { withTimezone: true }),
  
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
// 4. SALES ORDER LINES (The Items)
// ==========================================
export const salesOrderLines = pgTable("sales_order_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => salesOrders.id, { onDelete: "cascade" }),
  
  itemId: text("item_id").notNull(),
  itemName: text("item_name").notNull(),
  
  quantity: decimal("quantity", { precision: 10, scale: 3 }).notNull(),
  unitPrice: decimal("unit_price", { precision: 12, scale: 2 }).notNull(),
  
  grossAmount: decimal("gross_amount", { precision: 12, scale: 2 }).notNull(),
  discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  netAmount: decimal("net_amount", { precision: 12, scale: 2 }).notNull(),
  
  notes: text("notes"),
});



// --- BILLING MODULE SCHEMA ---

export const salesReturns = pgTable("sales_returns", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  returnNumber: varchar("return_number", { length: 50 }).notNull(),
  invoiceId: uuid("invoice_id").references(() => salesInvoices.id),
  returnDate: timestamp("return_date", { withTimezone: true }).notNull().defaultNow(),
  status: text("status", { enum: ["DRAFT", "APPROVED", "REJECTED"] }).notNull().default("DRAFT"),
  totalAmount: numeric("total_amount").notNull(),
  reason: text("reason"),
  createdUserId: text("created_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const salesReturnLines = pgTable("sales_return_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  returnId: uuid("return_id").notNull().references(() => salesReturns.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => items.id),
  description: text("description"),
  returnQty: numeric("return_qty").notNull(),
  unitPrice: numeric("unit_price").notNull(),
  addToInventory: boolean("add_to_inventory").notNull().default(true),
});

export const creditNotes = pgTable("credit_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  creditNoteNumber: varchar("credit_note_number", { length: 255 }).notNull().unique(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  sourceReturnId: uuid("source_return_id").references(() => salesReturns.id),
  totalAmount: numeric("total_amount").notNull(),
  remainingBalance: numeric("remaining_balance").notNull(),
  status: text("status", { enum: ['OPEN', 'PARTIALLY_APPLIED', 'CLOSED', 'REFUNDED', 'VOID'] }).notNull().default('OPEN'),
  issueDate: timestamp("issue_date", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const creditNoteApplications = pgTable("credit_note_applications", {
  id: uuid("id").primaryKey().defaultRandom(),
  creditNoteId: uuid("credit_note_id").notNull().references(() => creditNotes.id),
  appliedToInvoiceId: uuid("applied_to_invoice_id").notNull().references(() => salesInvoices.id),
  appliedAmount: numeric("applied_amount").notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  creditNoteId: uuid("credit_note_id").notNull().references(() => creditNotes.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  amount: numeric("amount").notNull(),
  paymentMethod: varchar("payment_method", { length: 50 }).notNull(),
  referenceNumber: varchar("reference_number", { length: 255 }),
  notes: text("notes"),
  refundDate: timestamp("refund_date", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});


export const posChannelMappings = pgTable('pos_channel_mappings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  providerName: varchar('provider_name', { length: 50 }).notNull(), // e.g., 'TMBILL', 'SWIGGY'
  externalString: varchar('external_string', { length: 100 }).notNull(), // e.g., 'DineIn'
  internalChannelId: uuid('internal_channel_id').references(() => salesChannels.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const marketingTemplates = pgTable('marketing_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  targetEntityType: varchar('target_entity_type', { length: 50 }).notNull(), // e.g., 'CUSTOMER', 'ITEM', 'VENDOR'
  name: varchar('name', { length: 255 }).notNull(), // e.g., "D Mart VIP_Oct26"
  cycleDurationWeeks: integer('cycle_duration_weeks').default(1).notNull(),
  status: varchar('status', { length: 20 }).default('ACTIVE').notNull(), // ACTIVE, COMPLETED
  isAutomated: boolean('is_automated').default(false).notNull(),
  triggerRule: varchar('trigger_rule', { length: 100 }), // DORMANT_VIPS, AOV_DROPS, CRITICAL_DEBTORS, NEW_VIPS, SPEND_ANOMALIES
  scheduleCron: varchar('schedule_cron', { length: 100 }), // e.g. "0 9 * * 1" (Every Monday 9 AM)
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketingTemplateAudiences = pgTable('marketing_template_audiences', {
  id: uuid('id').defaultRandom().primaryKey(),
  templateId: uuid('template_id').references(() => marketingTemplates.id).notNull(),
  targetEntityType: varchar('target_entity_type', { length: 50 }).notNull(),
  targetEntityId: uuid('target_entity_id').notNull(),
  enrollmentStatus: varchar('enrollment_status', { length: 20 }).default('ACTIVE').notNull(),
  enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
}, (t) => ({
  polymorphicTargetIdx: index('idx_polymorphic_target').on(t.targetEntityType, t.targetEntityId)
}));

export interface MarketingSegmentRules {
  minSpend?: number | null;
  maxSpend?: number | null;
  minOrders?: number | null;
  maxOrders?: number | null;
  recencyDaysMax?: number | null;
  recencyDaysMin?: number | null;
  rfmSegments?: string[];
  customerTypes?: string[];
}

export const marketingSegments = pgTable("marketing_segments", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
  name: varchar("name", { length: 120 }).notNull(),
  description: text("description"),
  rules: jsonb("rules").$type<MarketingSegmentRules>().default({}).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 1. Marketing Campaigns Master Ledger
export const marketingCampaigns = pgTable("marketing_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id").references(() => locations.id), // Nullable for org-wide blasts
  name: varchar("name", { length: 255 }).notNull(), // e.g. "Diwali Mega Sale 2026"
  channel: varchar("channel", { length: 50 }).default("WHATSAPP").notNull(), // WHATSAPP, SMS, EMAIL
  templateName: varchar("template_name", { length: 150 }).notNull(), // Pre-approved Meta template name
  templateLanguage: varchar("template_language", { length: 20 }).default("en_US").notNull(),
  headerMediaType: varchar("header_media_type", { length: 20 }), // IMAGE, VIDEO, DOCUMENT, or null
  headerMediaId: text("header_media_id"), // Meta Graph API Media ID (uploaded once per campaign)
  headerMediaUrl: text("header_media_url"), // Optional public URL fallback or preview path
  templateParams: jsonb("template_params").$type<string[]>().default([]), // Legacy body variable values for queued dispatch
  paramMappings: jsonb("param_mappings").$type<TemplateParamBinding[]>().default([]), // Structured CRM/static parameter bindings
  status: varchar("status", { length: 30 }).default("DRAFT").notNull(), // DRAFT, RUNNING, COMPLETED, PAUSED, CANCELLED
  
  // Funnel Pipeline Counts
  totalRecipients: integer("total_recipients").default(0).notNull(),
  sentCount: integer("sent_count").default(0).notNull(),
  deliveredCount: integer("delivered_count").default(0).notNull(),
  readCount: integer("read_count").default(0).notNull(),
  failedCount: integer("failed_count").default(0).notNull(),
  
  // Closed-Loop POS Sales Attribution Counters
  conversions72hCount: integer("conversions_72h_count").default(0).notNull(),
  conversions72hRevenue: decimal("conversions_72h_revenue", { precision: 12, scale: 2 }).default("0.00").notNull(),
  
  conversions7dCount: integer("conversions_7d_count").default(0).notNull(),
  conversions7dRevenue: decimal("conversions_7d_revenue", { precision: 12, scale: 2 }).default("0.00").notNull(),
  
  conversions30dCount: integer("conversions_30d_count").default(0).notNull(),
  conversions30dRevenue: decimal("conversions_30d_revenue", { precision: 12, scale: 2 }).default("0.00").notNull(),

  // Financial ROI Modeling
  estimatedApiCost: decimal("estimated_api_cost", { precision: 10, scale: 2 }).default("0.00").notNull(), // Meta template fees
  totalAttributedRevenue: decimal("total_attributed_revenue", { precision: 12, scale: 2 }).default("0.00").notNull(),
  roiPercentage: decimal("roi_percentage", { precision: 8, scale: 2 }).default("0.00").notNull(),

  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  launchedAt: timestamp("launched_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 2. Granular Campaign Target & Conversion Attribution Ledger
export const campaignAudiences = pgTable("campaign_audiences", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => marketingCampaigns.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id),
  recipientPhone: varchar("recipient_phone", { length: 50 }).notNull(),
  metaMessageId: varchar("meta_message_id", { length: 255 }).unique(), // Maps to WhatsApp webhook
  
  // Message Funnel State
  deliveryStatus: varchar("delivery_status", { length: 30 }).default("PENDING").notNull(), // PENDING, SENT, DELIVERED, READ, FAILED
  errorMessage: text("error_message"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  readAt: timestamp("read_at", { withTimezone: true }),

  // POS Sales Attribution Bridge
  isConverted: boolean("is_converted").default(false).notNull(),
  convertedInvoiceId: uuid("converted_invoice_id").references(() => salesInvoices.id),
  conversionWindow: varchar("conversion_window", { length: 20 }), // '72_HOURS', '7_DAYS', '30_DAYS'
  conversionAmount: decimal("conversion_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  convertedAt: timestamp("converted_at", { withTimezone: true }),
  
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const salesAlertConfigurations = pgTable('sales_alert_configurations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id), // Nullable for org-wide defaults
  debtorDaysOverdue: integer('debtor_days_overdue').default(30).notNull(),
  newVipMinSpend: integer('new_vip_min_spend').default(10000).notNull(),
  anomalyAovMultiplier: decimal('anomaly_aov_multiplier', { precision: 4, scale: 2 }).default("3.00").notNull(),
  dormantVipDays: integer('dormant_vip_days').default(90).notNull(),
  upsellDeficitDropPercentage: decimal('upsell_deficit_drop_percentage', { precision: 4, scale: 2 }).default("5.00").notNull(),
  concentrationTopCustomersCount: integer('concentration_top_customers_count').default(5).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const whatsappCommunications = pgTable('whatsapp_communications', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  customerId: uuid('customer_id').references(() => customers.id),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  metaMessageId: varchar('meta_message_id', { length: 255 }).notNull().unique(),
  direction: varchar('direction', { length: 20 }).notNull(), // 'INBOUND' or 'OUTBOUND'
  status: varchar('status', { length: 30 }).default('RECEIVED').notNull(), // SENT, DELIVERED, READ, RECEIVED, FAILED
  messageType: varchar('message_type', { length: 50 }).notNull(), // text, template, image, document, location, audio, interactive
  content: text('content'), // The actual message text or caption
  mediaUrl: text('media_url'), // Media URL or download identifier
  metadata: jsonb('metadata').default({}), // Rich metadata (e.g. interactive button IDs, quick reply, error codes)
  senderNumber: varchar('sender_number', { length: 50 }).notNull(),
  recipientNumber: varchar('recipient_number', { length: 50 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('whatsapp_comm_org_created_idx').on(table.organizationId, table.createdAt),
]);

// 3. WhatsApp Cloud API Message Templates Master Ledger
export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(), // Meta slug e.g. "deepavali_offer_2026"
  displayName: varchar('display_name', { length: 255 }), // User friendly name e.g. "Diwali Grand Feast Offer"
  category: varchar('category', { length: 50 }).default('MARKETING').notNull(), // MARKETING, UTILITY, AUTHENTICATION
  language: varchar('language', { length: 20 }).default('en').notNull(), // en, en_US, ta, hi, etc.
  status: varchar('status', { length: 50 }).default('APPROVED').notNull(), // APPROVED, PENDING, REJECTED, PAUSED
  bodyText: text('body_text').notNull(), // Template text with {{1}}, {{2}} placeholders
  headerType: varchar('header_type', { length: 20 }).default('NONE'), // NONE, TEXT, IMAGE, VIDEO, DOCUMENT
  headerText: text('header_text'),
  footerText: text('footer_text'),
  variableCount: integer('variable_count').default(0).notNull(),
  components: jsonb('components').$type<any[]>().default([]), // Full Meta Cloud API template components schema (HEADER, BODY, FOOTER, BUTTONS, CAROUSEL)
  defaultParamMapping: jsonb('default_param_mapping').$type<TemplateParamBinding[]>().default([]), // Saved default CRM/static parameter bindings
  metaTemplateId: varchar('meta_template_id', { length: 255 }), // Meta assigned ID
  rejectionReason: text('rejection_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 4. CRM Customer Intelligence & Behavioral Profiles
export const crmCustomerProfiles = pgTable('crm_customer_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull().unique(),
  customerType: varchar('customer_type', { length: 50 }).default('RETAIL').notNull(), // RETAIL, B2B, VIP, CATERING
  preferredLocationId: uuid('preferred_location_id').references(() => locations.id),
  
  // RFM Analysis
  recencyDays: integer('recency_days').default(0).notNull(),
  frequencyOrders: integer('frequency_orders').default(0).notNull(),
  monetarySpend: decimal('monetary_spend', { precision: 12, scale: 2 }).default('0.00').notNull(),
  rfmSegment: varchar('rfm_segment', { length: 50 }).default('NEW').notNull(), // CHAMPIONS, LOYAL, AT_RISK, DORMANT, LOST, NEW
  
  // Predictive Scoring & Lifecycle Stage
  priorityScore: integer('priority_score').default(50).notNull(), // 0 - 100
  lifecycleStage: varchar('lifecycle_stage', { length: 50 }).default('NEW').notNull(), // NEW, ACTIVE, AT_RISK, DORMANT, CHURNED
  churnRiskPercentage: decimal('churn_risk_percentage', { precision: 5, scale: 2 }).default('10.00').notNull(),
  predictedNextVisitDays: integer('predicted_next_visit_days'),
  tags: jsonb('tags').default([]), // ['VIP', 'Diwali Shopper', 'Catering Enquiry']
  
  // Consent flags
  whatsappConsent: boolean('whatsapp_consent').default(true).notNull(),
  smsConsent: boolean('sms_consent').default(true).notNull(),
  consentUpdatedAt: timestamp('consent_updated_at').defaultNow().notNull(),
  
  lastCalculatedAt: timestamp('last_calculated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. CRM Leads & B2B / Catering Pipeline
export const crmLeads = pgTable('crm_leads', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  customerId: uuid('customer_id').references(() => customers.id),
  title: varchar('title', { length: 255 }).notNull(), // e.g. "Kalyana Mandapam Catering 500 Pax"
  leadType: varchar('lead_type', { length: 50 }).default('CATERING').notNull(), // CATERING, B2B_BULK, CORPORATE_EVENT, FRANCHISE
  contactName: varchar('contact_name', { length: 255 }).notNull(),
  contactPhone: varchar('contact_phone', { length: 50 }).notNull(),
  contactEmail: varchar('contact_email', { length: 255 }),
  stage: varchar('stage', { length: 50 }).default('NEW_ENQUIRY').notNull(), // NEW_ENQUIRY, CONTACTED, QUOTE_SENT, WON, LOST
  estimatedValue: decimal('estimated_value', { precision: 12, scale: 2 }).default('0.00').notNull(),
  eventDate: timestamp('event_date', { withTimezone: true }),
  notes: text('notes'),
  assignedUserId: text('assigned_user_id').references(() => authUsers.id),
  kuabFollowUpTaskId: uuid('kuab_follow_up_task_id').references(() => kuabTasks.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 6. CRM Consent Audit Center
export const crmConsentLogs = pgTable('crm_consent_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }).notNull(),
  channel: varchar('channel', { length: 30 }).notNull(), // WHATSAPP, SMS, EMAIL
  consentGranted: boolean('consent_granted').notNull(),
  source: varchar('source', { length: 100 }).notNull(), // POS_BILLING, OPT_IN_FORM, WHATSAPP_INBOUND, MANUAL_ADMIN, STOP_KEYWORD
  ipAddress: varchar('ip_address', { length: 100 }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 7. CRM Customer Service & SLA Tickets
export const crmTickets = pgTable('crm_tickets', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  customerId: uuid('customer_id').references(() => customers.id),
  ticketNumber: varchar('ticket_number', { length: 50 }).notNull(), // e.g. "TCK-2026-1001"
  subject: varchar('subject', { length: 255 }).notNull(),
  description: text('description').notNull(),
  status: varchar('status', { length: 30 }).default('OPEN').notNull(), // OPEN, IN_PROGRESS, RESOLVED, CLOSED
  urgency: varchar('urgency', { length: 30 }).default('MEDIUM').notNull(), // LOW, MEDIUM, HIGH, URGENT
  category: varchar('category', { length: 50 }).default('BILLING').notNull(), // FOOD_QUALITY, DELIVERY_DELAY, BILLING, FEEDBACK
  assignedUserId: text('assigned_user_id').references(() => authUsers.id),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolutionNotes: text('resolution_notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 8. Marketing Automated Journeys & Drip Configs (Synced to KUAB)
export const marketingAutomations = pgTable('marketing_automations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  name: varchar('name', { length: 255 }).notNull(),
  triggerType: varchar('trigger_type', { length: 100 }).notNull(), // POS_BILL_CREATED, INVOICE_OVERDUE, DORMANT_30_DAYS, BIRTHDAY, INBOUND_MESSAGE
  channel: varchar('channel', { length: 50 }).default('WHATSAPP').notNull(),
  templateName: varchar('template_name', { length: 255 }),
  templateLanguage: varchar('template_language', { length: 20 }).default('en'),
  dripDelayMinutes: integer('drip_delay_minutes').default(0).notNull(),
  status: varchar('status', { length: 20 }).default('ACTIVE').notNull(), // ACTIVE, PAUSED, DRAFT
  exclusionRules: jsonb('exclusion_rules').default({ excludeIfMessagedInDays: 7 }),
  targetSegment: varchar('target_segment', { length: 50 }).default('ALL').notNull(),
  executionCount: integer('execution_count').default(0).notNull(),
  lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 9. CRM Intelligence Configurations (Threshold Rules for Dynamic Lists & Anomaly Detection)
export const crmIntelligenceConfigurations = pgTable('crm_intelligence_configurations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  locationId: uuid('location_id').references(() => locations.id),
  dormantVipDays: integer('dormant_vip_days').default(90).notNull(),
  dormantVipMinSpend: decimal('dormant_vip_min_spend', { precision: 12, scale: 2 }).default('10000.00').notNull(),
  aovDropPercentage: decimal('aov_drop_percentage', { precision: 5, scale: 2 }).default('5.00').notNull(),
  criticalDebtorDays: integer('critical_debtor_days').default(30).notNull(),
  newVipMinSpend: decimal('new_vip_min_spend', { precision: 12, scale: 2 }).default('10000.00').notNull(),
  anomalyAovMultiplier: decimal('anomaly_aov_multiplier', { precision: 5, scale: 2 }).default('3.00').notNull(),
  concentrationTopCount: integer('concentration_top_count').default(5).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
// 10. EVENTS & CATERING MODULE
// ==========================================

export const eventConfigurations = pgTable("event_configurations", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  hallName: varchar("hall_name", { length: 255 }).notNull(),
  capacity: integer("capacity").notNull().default(100),
  timeSlots: jsonb("time_slots").default(["MORNING", "EVENING", "FULL_DAY"]).notNull(),
  functionTypes: jsonb("function_types").default(["WEDDING", "RECEPTION", "BIRTHDAY", "CORPORATE", "ANNIVERSARY", "GET_TOGETHER"]).notNull(),
  baseRent: decimal("base_rent", { precision: 12, scale: 2 }).default("0.00").notNull(),
  cleaningFee: decimal("cleaning_fee", { precision: 12, scale: 2 }).default("0.00").notNull(),
  acRatePerHour: decimal("ac_rate_per_hour", { precision: 12, scale: 2 }).default("1500.00").notNull(),
  cautionDeposit: decimal("caution_deposit", { precision: 12, scale: 2 }).default("0.00").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cateringCombos = pgTable("catering_combos", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  mealType: varchar("meal_type", { length: 50 }).notNull(), // BREAKFAST, LUNCH, DINNER, HIGH_TEA, SNACKS
  description: text("description"),
  menuItems: jsonb("menu_items").default([]).notNull(), // ["Idli", "Vada", "Poori", "Sambar", "Chutney (3 types)", "Coffee"]
  basePricePerPax: decimal("base_price_per_pax", { precision: 12, scale: 2 }).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const comboPricingTiers = pgTable("combo_pricing_tiers", {
  id: uuid("id").defaultRandom().primaryKey(),
  comboId: uuid("combo_id").references(() => cateringCombos.id, { onDelete: "cascade" }).notNull(),
  minPax: integer("min_pax").notNull(),
  maxPax: integer("max_pax"), // null means 'and above' (e.g. 300+)
  pricePerPax: decimal("price_per_pax", { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const events = pgTable("events", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  customerId: uuid("customer_id").references(() => customers.id),
  leadId: uuid("lead_id").references(() => crmLeads.id),
  hallId: uuid("hall_id").references(() => eventConfigurations.id),
  comboId: uuid("combo_id").references(() => cateringCombos.id),
  title: varchar("title", { length: 255 }).notNull(),
  functionType: varchar("function_type", { length: 100 }).notNull(), // WEDDING, RECEPTION, BIRTHDAY, etc.
  eventDate: timestamp("event_date", { withTimezone: true }).notNull(),
  timeSlot: varchar("time_slot", { length: 50 }).notNull(), // MORNING, EVENING, FULL_DAY, CUSTOM
  guaranteedPax: integer("guaranteed_pax").notNull().default(50),
  expectedPax: integer("expected_pax").notNull().default(50),
  actualPax: integer("actual_pax"),
  pricePerPax: decimal("price_per_pax", { precision: 12, scale: 2 }).default("0.00").notNull(),
  hallRent: decimal("hall_rent", { precision: 12, scale: 2 }).default("0.00").notNull(),
  cleaningFee: decimal("cleaning_fee", { precision: 12, scale: 2 }).default("0.00").notNull(),
  acRatePerHour: decimal("ac_rate_per_hour", { precision: 12, scale: 2 }).default("0.00").notNull(),
  acHours: decimal("ac_hours", { precision: 6, scale: 2 }).default("0.00").notNull(),
  acCharge: decimal("ac_charge", { precision: 12, scale: 2 }).default("0.00").notNull(),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  status: varchar("status", { length: 50 }).notNull().default("ENQUIRY"), 
  // ENQUIRY (Yellow), LIKELY (Orange), CONFIRMED_NO_ADVANCE (Blue), BOOKED_PAID (Green), AT_RISK (Gray), CANCELLED (Red), COMPLETED_PENDING (Pink)
  contactName: varchar("contact_name", { length: 255 }).notNull(),
  contactPhone: varchar("contact_phone", { length: 50 }).notNull(),
  contactEmail: varchar("contact_email", { length: 255 }),
  specialInstructions: text("special_instructions"),
  dietaryRestrictions: text("dietary_restrictions"),
  notes: text("notes"),
  kuabKitchenTaskId: uuid("kuab_kitchen_task_id").references(() => kuabTasks.id),
  kuabPurchasingTaskId: uuid("kuab_purchasing_task_id").references(() => kuabTasks.id),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const eventFinancials = pgTable("event_financials", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id).notNull(),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }).notNull().unique(),
  invoiceId: uuid("invoice_id").references(() => salesInvoices.id),
  advanceReceiptId: uuid("advance_receipt_id").references(() => salesReceipts.id),
  channelId: uuid("channel_id").references(() => salesChannels.id),
  totalFoodCost: decimal("total_food_cost", { precision: 12, scale: 2 }).default("0.00").notNull(),
  hallRentAmount: decimal("hall_rent_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  cleaningCharge: decimal("cleaning_charge", { precision: 12, scale: 2 }).default("0.00").notNull(),
  acCharge: decimal("ac_charge", { precision: 12, scale: 2 }).default("0.00").notNull(),
  additionalCharges: decimal("additional_charges", { precision: 12, scale: 2 }).default("0.00").notNull(),
  discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  taxAmount: decimal("tax_amount", { precision: 12, scale: 2 }).default("0.00").notNull(),
  grandTotal: decimal("grand_total", { precision: 12, scale: 2 }).default("0.00").notNull(),
  advancePaid: decimal("advance_paid", { precision: 12, scale: 2 }).default("0.00").notNull(),
  balanceDue: decimal("balance_due", { precision: 12, scale: 2 }).default("0.00").notNull(),
  paymentStatus: varchar("payment_status", { length: 50 }).default("UNPAID").notNull(), // UNPAID, PARTIAL, PAID
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});



// ==========================================
// 11. QUICK PURCHASE / MICRO-PROCUREMENT (KALKI-SPEC-PURCHASE-004)
// ==========================================

export const branchPurchasePolicies = pgTable(
  "branch_purchase_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    maxSpotPurchaseTransactionLimit: decimal("max_spot_purchase_transaction_limit", { precision: 12, scale: 2 })
      .notNull()
      .default("2000.00"),
    maxDailySpotPurchaseTotal: decimal("max_daily_spot_purchase_total", { precision: 12, scale: 2 })
      .notNull()
      .default("5000.00"),
    maxItemDailyFrequency: integer("max_item_daily_frequency").notNull().default(3),
    requirePhotoEvidence: boolean("require_photo_evidence").notNull().default(true),
    slaHours: integer("sla_hours").notNull().default(4),
    reviewRoleId: uuid("review_role_id").references(() => businessRoles.id),
    escalationRoleId: uuid("escalation_role_id").references(() => businessRoles.id),
    autoEscalateToOwner: boolean("auto_escalate_to_owner").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("branch_purchase_policies_org_loc_idx").on(table.organizationId, table.locationId),
    unique("branch_purchase_policies_unique").on(table.organizationId, table.locationId),
  ]
);

export const spotPurchaseAuditStatuses = ["PENDING_AUDIT", "AUDITED_CLEARED", "FLAGGED_DISCREPANCY", "VOIDED"] as const;

export const spotPurchases = pgTable(
  "spot_purchases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    voucherNumber: varchar("voucher_number", { length: 50 }).notNull(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    vendorName: varchar("vendor_name", { length: 255 }).notNull(),
    quantity: decimal("quantity", { precision: 12, scale: 4 }).notNull(),
    uom: varchar("uom", { length: 50 }).notNull(),
    unitPrice: decimal("unit_price", { precision: 12, scale: 2 }).notNull(),
    totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).notNull(),
    paymentSource: varchar("payment_source", { length: 50 }).notNull().default("PETTY_CASH"), // PETTY_CASH, UPI, CASHIER_DRAWER
    receiptPhotoUrl: text("receipt_photo_url"),
    submittedByUserId: text("submitted_by_user_id")
      .notNull()
      .references(() => authUsers.id),
    auditStatus: text("audit_status", { enum: spotPurchaseAuditStatuses })
      .notNull()
      .default("PENDING_AUDIT"),
    auditedByUserId: text("audited_by_user_id").references(() => authUsers.id),
    auditNotes: text("audit_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("spot_purchases_org_loc_idx").on(table.organizationId, table.locationId),
    index("spot_purchases_audit_status_idx").on(table.auditStatus),
    unique("spot_purchases_voucher_unique").on(table.organizationId, table.voucherNumber),
  ]
);


// ==========================================


export const userManualSections = pgTable(
  "user_manual_sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id),
    module: varchar("module", { length: 100 }).notNull(),
    submodule: varchar("submodule", { length: 100 }).notNull(),
    slug: varchar("slug", { length: 150 }).notNull(),
    titleEn: varchar("title_en", { length: 255 }).notNull(),
    titleTa: varchar("title_ta", { length: 255 }).notNull(),
    titleHi: varchar("title_hi", { length: 255 }).notNull(),
    summaryEn: text("summary_en").notNull(),
    summaryTa: text("summary_ta").notNull(),
    summaryHi: text("summary_hi").notNull(),
    contentEn: text("content_en").notNull(),
    contentTa: text("content_ta").notNull(),
    contentHi: text("content_hi").notNull(),
    examplesEn: text("examples_en"),
    examplesTa: text("examples_ta"),
    examplesHi: text("examples_hi"),
    faqJson: jsonb("faq_json"),
    targetRoles: jsonb("target_roles"),
    isKpiLinked: boolean("is_kpi_linked").notNull().default(true),
    orderIndex: integer("order_index").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("user_manual_sections_module_idx").on(table.module, table.submodule),
    unique("user_manual_sections_slug_unique").on(table.module, table.slug),
  ]
);

export const employeeManualProgress = pgTable(
  "employee_manual_progress",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => userManualSections.id, { onDelete: "cascade" }),
    completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
    timeSpentSeconds: integer("time_spent_seconds").notNull().default(0),
    rating: integer("rating"),
    feedback: text("feedback"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("employee_manual_progress_emp_idx").on(table.employeeId),
    unique("employee_manual_progress_unique").on(table.employeeId, table.sectionId),
  ]
);

export const manualQuestions = pgTable(
  "manual_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    module: varchar("module", { length: 100 }).notNull(),
    sectionId: uuid("section_id").references(() => userManualSections.id, { onDelete: "cascade" }),
    questionType: varchar("question_type", { length: 50 }).notNull(), // 'IN_PAGE_CHECK' or 'FINAL_EXAM_POOL'
    questionEn: text("question_en").notNull(),
    questionTa: text("question_ta").notNull(),
    questionHi: text("question_hi").notNull(),
    optionsJson: jsonb("options_json").notNull(),
    correctOptionId: varchar("correct_option_id", { length: 10 }).notNull(),
    explanationEn: text("explanation_en"),
    explanationTa: text("explanation_ta"),
    explanationHi: text("explanation_hi"),
    orderIndex: integer("order_index").default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("manual_questions_mod_type_idx").on(table.module, table.questionType),
    index("manual_questions_sec_idx").on(table.sectionId),
  ]
);

export const employeeAssessmentAttempts = pgTable(
  "employee_assessment_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    module: varchar("module", { length: 100 }).notNull(),
    assessmentType: varchar("assessment_type", { length: 50 }).notNull(), // 'PAGE_CHECK' or 'FINAL_CERTIFICATION'
    sectionId: uuid("section_id").references(() => userManualSections.id, { onDelete: "cascade" }),
    totalQuestions: integer("total_questions").notNull(),
    correctCount: integer("correct_count").notNull(),
    scorePercent: decimal("score_percent", { precision: 5, scale: 2 }).notNull(),
    passed: boolean("passed").notNull(),
    submittedAnswers: jsonb("submitted_answers"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("employee_assessment_attempts_emp_idx").on(table.employeeId, table.module),
  ]
);

// -------------------------------------------------------------
// BRANCH COMPARISON INTELLIGENCE & INDUSTRY BENCHMARK ENGINE
// -------------------------------------------------------------

export const branchBenchmarkConfigs = pgTable(
  "branch_benchmark_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    branchProfile: varchar("branch_profile", { length: 50 }).notNull().default("STANDARD"), // 'RURAL', 'URBAN_HIGH_RENT', 'HIGHWAY_EXPRESS', 'STANDARD'
    targetFoodCostPct: decimal("target_food_cost_pct", { precision: 5, scale: 2 }).notNull().default("30.00"),
    targetLaborCostPct: decimal("target_labor_cost_pct", { precision: 5, scale: 2 }).notNull().default("18.00"),
    targetOpexCostPct: decimal("target_opex_cost_pct", { precision: 5, scale: 2 }).notNull().default("12.00"),
    maxPrimeCostPct: decimal("max_prime_cost_pct", { precision: 5, scale: 2 }).notNull().default("55.00"),
    varianceAlertThresholdPct: decimal("variance_alert_threshold_pct", { precision: 5, scale: 2 }).notNull().default("2.50"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("branch_benchmark_org_idx").on(table.organizationId, table.branchProfile),
  ]
);

export const branchIntelligenceSnapshots = pgTable(
  "branch_intelligence_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(), // ISO Date YYYY-MM-DD
    periodType: varchar("period_type", { length: 20 }).notNull().default("DAILY"), // 'DAILY', 'WEEKLY', 'MONTHLY'
    totalRevenue: decimal("total_revenue", { precision: 14, scale: 2 }).notNull().default("0.00"),
    foodCostCogs: decimal("food_cost_cogs", { precision: 14, scale: 2 }).notNull().default("0.00"),
    foodCostPct: decimal("food_cost_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    laborCost: decimal("labor_cost", { precision: 14, scale: 2 }).notNull().default("0.00"),
    laborCostPct: decimal("labor_cost_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    opexCost: decimal("opex_cost", { precision: 14, scale: 2 }).notNull().default("0.00"),
    opexCostPct: decimal("opex_cost_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    primeCostPct: decimal("prime_cost_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    benchmarkFoodCostPct: decimal("benchmark_food_cost_pct", { precision: 5, scale: 2 }).default("30.00"),
    foodCostVariancePct: decimal("food_cost_variance_pct", { precision: 6, scale: 2 }).default("0.00"),
    statusHealth: varchar("status_health", { length: 30 }).notNull().default("OPTIMAL"), // 'OPTIMAL', 'WARNING', 'CRITICAL'
    rootCauseDecomposition: jsonb("root_cause_decomposition").notNull().default({}),
    topItemsVariance: jsonb("top_items_variance").notNull().default([]),
    recommendedActions: jsonb("recommended_actions").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("branch_intel_org_loc_date_idx").on(table.organizationId, table.locationId, table.snapshotDate),
  ]
);

// ==========================================
// CRM Post-Dining Feedback Module
// ==========================================

export const feedbackConfig = pgTable(
  "feedback_config",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id").references(() => locations.id),
    cooldownDays: integer("cooldown_days").notNull().default(14),
    syncDays: integer("sync_days").notNull().default(2),
    maxAttempts: integer("max_attempts").notNull().default(2),
    retryMode: varchar("retry_mode", { length: 30 }).notNull().default("FIXED_SLOTS"),
    retryDelayMinutes: integer("retry_delay_minutes").notNull().default(180),
    fixedRoutineSlots: jsonb("fixed_routine_slots").notNull().default(["10:30", "15:30"]),
    autoExpireAtMidnight: boolean("auto_expire_at_midnight").notNull().default(true),
    escalationThreshold: integer("escalation_threshold").notNull().default(2),
    positiveTags: jsonb("positive_tags")
      .notNull()
      .default(["Great Taste", "Polite Staff", "Fast Service", "Value for Money"]),
    negativeTags: jsonb("negative_tags")
      .notNull()
      .default(["Too Spicy", "Served Cold", "Long Wait", "Portion Size", "Cleanliness", "Billing Delay"]),
    googleReviewTemplateName: varchar("google_review_template_name", { length: 150 }),
    fallbackFeedbackTemplateName: varchar("fallback_feedback_template_name", { length: 150 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("feedback_config_org_loc_unique").on(table.organizationId, table.locationId),
  ]
);

export const feedbackCalls = pgTable(
  "feedback_calls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id),
    salesInvoiceId: uuid("sales_invoice_id")
      .notNull()
      .unique()
      .references(() => salesInvoices.id),
    customerId: uuid("customer_id").references(() => customers.id),
    customerName: varchar("customer_name", { length: 200 }).notNull(),
    customerPhone: varchar("customer_phone", { length: 30 }).notNull(),
    billDate: date("bill_date").notNull(),
    billNumber: varchar("bill_number", { length: 100 }).notNull(),
    orderCategory: varchar("order_category", { length: 30 }).notNull(),
    billAmount: numeric("bill_amount", { precision: 14, scale: 2 }).notNull(),
    status: varchar("status", { length: 30 }).notNull().default("PENDING"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastDisposition: varchar("last_disposition", { length: 40 }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lockedByUserId: text("locked_by_user_id").references(() => authUsers.id),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    foodRating: integer("food_rating"),
    serviceRating: integer("service_rating"),
    ambienceRating: integer("ambience_rating"),
    tags: jsonb("tags").notNull().default([]),
    categoryTags: jsonb("category_tags").default({}),
    itemRatings: jsonb("item_ratings").default([]),
    remarks: text("remarks"),
    completedByUserId: text("completed_by_user_id").references(() => authUsers.id),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("feedback_calls_queue_idx").on(
      table.organizationId,
      table.locationId,
      table.status,
      table.nextAttemptAt
    ),
    index("feedback_calls_phone_date_idx").on(
      table.organizationId,
      table.customerPhone,
      table.billDate
    ),
  ]
);

export const feedbackCallAttempts = pgTable(
  "feedback_call_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    feedbackCallId: uuid("feedback_call_id")
      .notNull()
      .references(() => feedbackCalls.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    calledByUserId: text("called_by_user_id")
      .notNull()
      .references(() => authUsers.id),
    disposition: varchar("disposition", { length: 40 }).notNull(),
    notes: text("notes"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("feedback_call_attempts_call_idx").on(table.feedbackCallId),
    index("feedback_call_attempts_caller_idx").on(
      table.organizationId,
      table.calledByUserId,
      table.attemptedAt
    ),
  ]
);

export const purchaseBenchmarkBasisEnum = ["PCT_OF_SALES", "PCT_OF_PURCHASE"] as const;
export type PurchaseBenchmarkBasis = (typeof purchaseBenchmarkBasisEnum)[number];

export const purchaseCategoryBenchmarks = pgTable(
  "purchase_category_benchmarks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => itemCategories.id, { onDelete: "set null" }),
    categoryName: text("category_name").notNull(),
    basis: varchar("basis", { length: 30 }).notNull().default("PCT_OF_SALES"),
    minPct: decimal("min_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    maxPct: decimal("max_pct", { precision: 6, scale: 2 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("purchase_cat_bench_org_loc_idx").on(table.organizationId, table.locationId, table.basis),
  ]
);

export * from "./schema/tamilCalendar";
export * from "./schema/inventory";
export * from "./schema/platformExtensions";
