export interface AppModule {
  label: string;
  path: string;
  module: string;
  group?: "CORE" | "OPERATIONS" | "GROWTH" | "TEAM & FINANCE" | "SYSTEM";
}

export const APP_MODULES: AppModule[] = [
  { label: "Dashboard", path: "/", module: "command-center", group: "CORE" },
  { label: "Tasks", path: "/tasks", module: "tasks", group: "CORE" },
  { label: "Purchasing", path: "/purchasing/dashboard", module: "purchasing", group: "OPERATIONS" },
  { label: "Inventory", path: "/inventory", module: "inventory", group: "OPERATIONS" },
  { label: "Sales", path: "/sales", module: "sales", group: "OPERATIONS" },
  { label: "Events & Catering", path: "/events", module: "events", group: "OPERATIONS" },
  { label: "CRM", path: "/crm", module: "crm", group: "GROWTH" },
  { label: "Marketing", path: "/marketing", module: "marketing", group: "GROWTH" },
  { label: "People", path: "/people", module: "employee", group: "TEAM & FINANCE" },
  { label: "Attendance", path: "/attendance", module: "attendance", group: "TEAM & FINANCE" },
  { label: "Payroll", path: "/payroll", module: "payroll", group: "TEAM & FINANCE" },
  { label: "Finance", path: "/finance", module: "finance", group: "TEAM & FINANCE" },
  { label: "Settings", path: "/settings", module: "settings", group: "SYSTEM" },
];

export const SIDEBAR_GROUPS: Array<{
  key: "CORE" | "OPERATIONS" | "GROWTH" | "TEAM & FINANCE";
  label: string;
}> = [
  { key: "CORE", label: "CORE" },
  { key: "OPERATIONS", label: "OPERATIONS" },
  { key: "GROWTH", label: "GROWTH" },
  { key: "TEAM & FINANCE", label: "TEAM & FINANCE" },
];
