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
