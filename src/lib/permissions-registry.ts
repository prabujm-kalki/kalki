export type PermissionDefinition = {
  code: string;
  name: string;
};

export const PERMISSIONS_REGISTRY: PermissionDefinition[] = [
  // Settings Module
  { code: "settings.roles:read", name: "View Roles" },
  { code: "settings.roles:create", name: "Create Roles" },
  { code: "settings.roles:update", name: "Update Roles" },
  { code: "settings.roles:delete", name: "Delete Roles" },

  // Attendance Module
  { code: "attendance.my_time:read", name: "View My Time" },
  { code: "attendance.my_time:create", name: "Submit Leave Requests" },
  { code: "attendance.approvals:read", name: "View Leave Approvals" },
  { code: "attendance.approvals:approve", name: "Approve Leave Requests" },
  { code: "attendance.configuration:read", name: "View Leave Configuration" },
  { code: "attendance.configuration:create", name: "Create Leave Configuration" },
  { code: "attendance.configuration:update", name: "Update Leave Configuration" },
  { code: "attendance.records:read", name: "View Attendance Records" },
  { code: "attendance.selfie_punch:execute", name: "Selfie Punch Kiosk" },

  // People Module
  { code: "employee.directory:read", name: "View Employees" },
  { code: "employee.directory:create", name: "Create Employees" },
  { code: "employee.directory:update", name: "Update Employees" },
  { code: "employee.directory:delete", name: "Delete Employees" },
  { code: "employee.my_advances:read", name: "View My Advances" },
  { code: "payroll.advances:read", name: "View Advances & Loans" },
  { code: "payroll.advances:write", name: "Manage Advances & Loans" },

  // Command Center
  { code: "command_center:read", name: "View Command Center" },

  // CRM Module
  { code: "crm.customers:read", name: "View Customers" },
  { code: "crm.customers:write", name: "Manage Customers" },
  { code: "crm.feedback.execute", name: "Execute Post-Dining Feedback Calls" },
  { code: "crm.feedback.manage", name: "Manage Feedback Settings & Reports" },

  // Inventory Module
  { code: "inventory.items:read", name: "View Inventory Items" },
  { code: "inventory.items:write", name: "Manage Inventory Items" },
  { code: "inventory.stock:read", name: "View Stock Ledger & Alerts" },
  { code: "inventory.stock:create", name: "Record Stock Movements" },
  { code: "inventory.stock:update", name: "Update Stock Records" },
  { code: "inventory.stock:delete", name: "Delete Stock Records" },
  { code: "inventory.mapping:read", name: "View TM Bill Dish Mappings" },
  { code: "inventory.mapping:create", name: "Create TM Bill Dish Mappings" },
  { code: "inventory.mapping:update", name: "Update TM Bill Dish Mappings" },
  { code: "inventory.mapping:delete", name: "Delete TM Bill Dish Mappings" },
  { code: "inventory.recipes:read", name: "View Recipes & BOM" },
  { code: "inventory.recipes:create", name: "Create Recipes & BOM" },
  { code: "inventory.recipes:update", name: "Update Recipes & BOM" },
  { code: "inventory.recipes:delete", name: "Delete Recipes & BOM" },
  { code: "inventory.eod_count:read", name: "View EOD Stock Counts" },
  { code: "inventory.eod_count:create", name: "Submit EOD Stock Counts" },
  { code: "inventory.eod_count:update", name: "Edit EOD Stock Counts" },
  { code: "inventory.eod_count:approve", name: "Approve EOD Reconciliation" },
  { code: "inventory.wastage:read", name: "View Wastage Logs" },
  { code: "inventory.wastage:create", name: "Record Wastage & Staff Meals" },
  { code: "inventory.wastage:update", name: "Update Wastage Logs" },
  { code: "inventory.wastage:approve", name: "Approve Wastage Write-offs" },
  { code: "inventory.transfers:read", name: "View Stock Transfers" },
  { code: "inventory.transfers:create", name: "Request Stock Transfers" },
  { code: "inventory.transfers:update", name: "Dispatch/Receive Transfers" },
  { code: "inventory.transfers:approve", name: "Approve Stock Transfers" },
  { code: "inventory.production:read", name: "View Batch Prep Runs" },
  { code: "inventory.production:create", name: "Record Batch Prep Runs" },
  { code: "inventory.production:update", name: "Update Batch Prep Runs" },
  { code: "inventory.reports:read", name: "View Inventory Reports & COGS" },
  { code: "inventory.settings:read", name: "View Inventory Settings" },
  { code: "inventory.settings:update", name: "Update Inventory Settings" },

  // Tasks Module
  { code: "tasks.routines_&_queue:read", name: "View Routines & Queue" },
  { code: "tasks.routines_&_queue:create", name: "Create Ad-Hoc Tasks" },
  { code: "tasks.routines_&_queue:update", name: "Update & Complete Tasks" },
  { code: "tasks.routines_&_queue:delete", name: "Delete Tasks" },
  { code: "tasks.supervisor_audit:read", name: "View Supervisor Audit Queue" },
  { code: "tasks.supervisor_audit:update", name: "Update Audit Notes" },
  { code: "tasks.supervisor_audit:approve", name: "Approve & Reject Audits" },
  { code: "tasks.history_&_compliance:read", name: "View Tasks History & Compliance" },
  { code: "tasks.configuration:read", name: "View Task Configurations" },
  { code: "tasks.configuration:create", name: "Create Task Configurations" },
  { code: "tasks.configuration:update", name: "Update Task Configurations" },
  { code: "tasks.configuration:delete", name: "Delete Task Configurations" },

  // Purchasing Module
  { code: "purchasing.orders:read", name: "View Purchase Orders" },
  { code: "purchasing.orders:write", name: "Manage Purchase Orders" },

  // Sales Module
  { code: "sales.orders:read", name: "View Sales Orders" },
  { code: "sales.orders:write", name: "Manage Sales Orders" },

  // Finance Module
  { code: "finance.invoices:read", name: "View Invoices" },
  { code: "finance.invoices:write", name: "Manage Invoices" },

  // Payroll Module
  { code: "payroll.runs:read", name: "View Payroll Runs" },
  { code: "payroll.runs:write", name: "Manage Payroll Runs" },

  // Hall Booking Module
  { code: "hall_booking.bookings:read", name: "View Hall Bookings" },
  { code: "hall_booking.bookings:write", name: "Manage Hall Bookings" },
];
