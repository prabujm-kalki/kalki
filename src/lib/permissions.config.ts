export type PermissionConfig = {
  module: string;
  submodule: string;
  actions: string[];
};

export const SYSTEM_PERMISSIONS: PermissionConfig[] = [
  // Dashboard / Command Center
  { module: "command-center", submodule: "overview", actions: ["read"] },
  { module: "command-center", submodule: "executive_cockpit", actions: ["read"] },
  
  // People
  { module: "employee", submodule: "my_profile", actions: ["read"] },
  { module: "employee", submodule: "my_advances", actions: ["read"] },
  { module: "employee", submodule: "directory", actions: ["read", "create", "update", "delete"] },
  { module: "employee", submodule: "compensation", actions: ["read", "update"] },
  
  // Attendance
  { module: "attendance", submodule: "overview", actions: ["read"] },
  { module: "attendance", submodule: "my_time", actions: ["read", "create", "update"] },
  { module: "attendance", submodule: "approvals", actions: ["read", "approve"] },
  { module: "attendance", submodule: "reports", actions: ["read"] },
  { module: "attendance", submodule: "configuration", actions: ["read", "update"] },
  { module: "attendance", submodule: "selfie_punch", actions: ["create"] },
  
  // Payroll
  { module: "payroll", submodule: "processing", actions: ["read", "create", "update", "approve"] },
  { module: "payroll", submodule: "advances", actions: ["read", "create", "update", "approve"] },
  { module: "payroll", submodule: "configuration", actions: ["read", "create", "update"] },
  { module: "payroll", submodule: "payslips", actions: ["read"] },
  { module: "payroll", submodule: "settlements", actions: ["read", "create", "update", "approve"] },
  
  // Purchasing
  { module: "purchasing", submodule: "dashboard", actions: ["read"] },
  { module: "purchasing", submodule: "create_po", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "purchasing", submodule: "items", actions: ["read", "create", "update", "delete"] },
  { module: "purchasing", submodule: "vendors", actions: ["read", "create", "update", "delete"] },
  { module: "purchasing", submodule: "schedules", actions: ["read", "create", "update", "delete"] },
  { module: "purchasing", submodule: "receive_grn", actions: ["read", "create", "update"] },
  { module: "purchasing", submodule: "stock_assessment", actions: ["read", "create", "update"] },
  { module: "purchasing", submodule: "eod_stock_close", actions: ["read", "create", "update"] },
  { module: "purchasing", submodule: "reports", actions: ["read"] },
  { module: "purchasing", submodule: "configuration", actions: ["read", "create", "update"] },
  { module: "purchasing", submodule: "manual", actions: ["read"] },
  
  // Inventory
  { module: "inventory", submodule: "stock", actions: ["read", "create", "update", "delete"] },
  { module: "inventory", submodule: "mapping", actions: ["read", "create", "update", "delete"] },
  { module: "inventory", submodule: "recipes", actions: ["read", "create", "update", "delete"] },
  { module: "inventory", submodule: "eod_count", actions: ["read", "create", "update", "approve"] },
  { module: "inventory", submodule: "wastage", actions: ["read", "create", "update", "approve"] },
  { module: "inventory", submodule: "transfers", actions: ["read", "create", "update", "approve"] },
  { module: "inventory", submodule: "production", actions: ["read", "create", "update"] },
  { module: "inventory", submodule: "reports", actions: ["read"] },
  { module: "inventory", submodule: "settings", actions: ["read", "update"] },
  
  // Sales
  { module: "sales", submodule: "overview", actions: ["read"] },
  { module: "sales", submodule: "orders", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "sales", submodule: "invoices", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "sales", submodule: "quotations", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "sales", submodule: "day_close", actions: ["read", "create", "update", "approve"] },
  { module: "sales", submodule: "import_data", actions: ["read", "create"] },
  { module: "sales", submodule: "returns_&_credit_notes", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "sales", submodule: "reports", actions: ["read"] },
  { module: "sales", submodule: "settings", actions: ["read", "update"] },
  
  // Marketing
  { module: "marketing", submodule: "dashboard", actions: ["read"] },
  { module: "marketing", submodule: "campaigns", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "marketing", submodule: "audiences", actions: ["read", "create", "update", "delete"] },
  { module: "marketing", submodule: "automations", actions: ["read", "create", "update", "delete"] },
  { module: "marketing", submodule: "analytics", actions: ["read"] },
  { module: "marketing", submodule: "inbox", actions: ["read", "create", "update"] },
  { module: "marketing", submodule: "templates", actions: ["read", "create", "update", "delete"] },
  
  // CRM
  { module: "crm", submodule: "customers", actions: ["read", "create", "update", "delete"] },
  { module: "crm", submodule: "leads", actions: ["read", "create", "update", "delete"] },
  { module: "crm", submodule: "intelligence_&_scoring", actions: ["read", "create", "update"] },
  { module: "crm", submodule: "service_&_tickets", actions: ["read", "create", "update", "delete"] },
  { module: "crm", submodule: "compliance", actions: ["read", "update"] },
  { module: "crm", submodule: "templates", actions: ["read", "create", "update", "delete"] },

  // Events & Catering
  { module: "events", submodule: "bookings", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "events", submodule: "settings", actions: ["read", "update"] },
  
  // Finance
  { module: "finance", submodule: "dashboard", actions: ["read"] },
  { module: "finance", submodule: "sales_&_receivables", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "finance", submodule: "purchases_&_payables", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "finance", submodule: "banking_&_cash", actions: ["read", "create", "update", "delete", "approve"] },
  { module: "finance", submodule: "accounting", actions: ["read", "create", "update", "delete"] },
  { module: "finance", submodule: "branch_analytics", actions: ["read"] },
  { module: "finance", submodule: "tax", actions: ["read", "create", "update"] },
  { module: "finance", submodule: "reports", actions: ["read"] },
  { module: "finance", submodule: "settings", actions: ["read", "create", "update"] },
  
  // Task Engine
  { module: "tasks", submodule: "routines_&_queue", actions: ["read", "create", "update", "delete"] },
  { module: "tasks", submodule: "supervisor_audit", actions: ["read", "update", "approve"] },
  { module: "tasks", submodule: "history_&_compliance", actions: ["read"] },
  { module: "tasks", submodule: "configuration", actions: ["read", "create", "update", "delete"] },
  
  // Settings
  { module: "settings", submodule: "organization_chart", actions: ["read", "update"] },
  { module: "settings", submodule: "data_master", actions: ["read", "create", "update", "delete"] },
  { module: "settings", submodule: "approval_limits", actions: ["read", "create", "update"] },
  { module: "settings", submodule: "roles", actions: ["read", "create", "update", "delete"] },
  { module: "settings", submodule: "users", actions: ["read", "create", "update", "delete"] },
  { module: "settings", submodule: "general_settings", actions: ["read", "update"] },
  { module: "settings", submodule: "statutory_settings", actions: ["read", "update"] }
];
