export type ReportEntityType =
  | "SALES_INVOICES"
  | "PURCHASE_ORDERS"
  | "INVENTORY_ITEMS"
  | "EMPLOYEES";

export type ReportDateMode =
  | "FIXED"
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "MONTH_TO_DATE";

export interface ReportColumnMeta {
  key: string;
  label: string;
  numeric?: boolean;
  groupable?: boolean;
}

export const REPORT_ENTITY_CATALOG: Record<
  ReportEntityType,
  {
    label: string;
    requiredPermissions: string[];
    statusField?: string;
    columns: ReportColumnMeta[];
  }
> = {
  SALES_INVOICES: {
    label: "Sales Invoices",
    requiredPermissions: ["sales.orders:read", "finance.invoices:read"],
    statusField: "paymentStatus",
    columns: [
      { key: "invoiceNumber", label: "Invoice #" },
      { key: "customerName", label: "Customer", groupable: true },
      { key: "issueDate", label: "Date", groupable: true },
      { key: "grandTotal", label: "Grand Total", numeric: true },
      { key: "paymentStatus", label: "Payment Status", groupable: true },
      { key: "paymentMode", label: "Payment Mode", groupable: true },
    ],
  },
  PURCHASE_ORDERS: {
    label: "Purchase Orders",
    requiredPermissions: ["purchasing.orders:read"],
    statusField: "status",
    columns: [
      { key: "poNumber", label: "PO #" },
      { key: "vendorName", label: "Vendor", groupable: true },
      { key: "status", label: "Status", groupable: true },
      { key: "paymentMethod", label: "Payment Method", groupable: true },
      { key: "totalAmount", label: "Total Amount", numeric: true },
      { key: "createdAt", label: "Created At", groupable: true },
    ],
  },
  INVENTORY_ITEMS: {
    label: "Inventory Items",
    requiredPermissions: ["inventory.items:read"],
    statusField: "itemType",
    columns: [
      { key: "nameEn", label: "Item Name" },
      { key: "itemType", label: "Type", groupable: true },
      { key: "unit", label: "Unit", groupable: true },
      { key: "currentPrice", label: "Current Price", numeric: true },
      { key: "baseMinStock", label: "Min Stock", numeric: true },
      { key: "isActive", label: "Active", groupable: true },
    ],
  },
  EMPLOYEES: {
    label: "Employees",
    requiredPermissions: ["employee.directory:read"],
    statusField: "status",
    columns: [
      { key: "employeeCode", label: "Employee Code" },
      { key: "displayName", label: "Name" },
      { key: "jobTitle", label: "Job Title", groupable: true },
      { key: "status", label: "Status", groupable: true },
      { key: "employmentStartDate", label: "Start Date" },
      { key: "phone", label: "Phone" },
    ],
  },
};
