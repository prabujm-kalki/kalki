import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import {
  customers,
  employees,
  items,
  people,
  purchaseOrders,
  salesInvoices,
  vendors,
} from "@/db/schema";
import { loadAuthorizationGrants } from "@/lib/authorization";
import { isAnyPermissionAuthorized } from "@/lib/authorization-policy";

export type GlobalSearchEntityType =
  | "ITEM"
  | "VENDOR"
  | "PURCHASE_ORDER"
  | "CUSTOMER"
  | "INVOICE"
  | "EMPLOYEE";

export interface GlobalSearchResult {
  id: string;
  entityType: GlobalSearchEntityType;
  title: string;
  subtitle: string;
  badge?: string;
  href: string;
}

export class PlatformServiceError extends Error {
  constructor(
    message: string,
    public readonly code: "VALIDATION_ERROR" | "FORBIDDEN" | "NOT_FOUND",
  ) {
    super(message);
    this.name = "PlatformServiceError";
  }
}

export async function executeGlobalSearch(
  actor: { id: string } | null,
  input: {
    organizationId: string;
    locationId: string;
    query: string;
    limit?: number;
  },
): Promise<{ results: GlobalSearchResult[] }> {
  if (!actor?.id) {
    throw new PlatformServiceError("Authentication required", "FORBIDDEN");
  }
  const organizationId = input.organizationId?.trim();
  const locationId = input.locationId?.trim();
  const rawQuery = input.query?.trim() ?? "";

  if (!organizationId || !locationId) {
    throw new PlatformServiceError(
      "organizationId and locationId are required",
      "VALIDATION_ERROR",
    );
  }
  if (rawQuery.length < 2) {
    return { results: [] };
  }

  const grants = await loadAuthorizationGrants(actor.id);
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

  const perCategoryLimit = Math.min(Math.max(input.limit ?? 5, 1), 10);
  const pattern = `%${rawQuery}%`;
  const scopeQs = `organizationId=${encodeURIComponent(organizationId)}&locationId=${encodeURIComponent(locationId)}`;

  const canReadItems = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["inventory.items:read", "purchasing.orders:read"] },
    grants,
  );
  const canReadPurchasing = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["purchasing.orders:read"] },
    grants,
  );
  const canReadCustomers = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["crm.customers:read", "sales.orders:read"] },
    grants,
  );
  const canReadSales = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["sales.orders:read", "finance.invoices:read"] },
    grants,
  );
  const canReadEmployees = isAnyPermissionAuthorized(
    actor,
    { organizationId, locationId, permissions: ["employee.directory:read"] },
    grants,
  );

  const [itemRows, vendorRows, poRows, customerRows, invoiceRows, employeeRows] =
    await Promise.all([
      canReadItems
        ? db
            .select({
              id: items.id,
              nameEn: items.nameEn,
              unit: items.unit,
              itemType: items.itemType,
            })
            .from(items)
            .where(
              and(
                eq(items.organizationId, organizationId),
                eq(items.locationId, locationId),
                eq(items.isActive, true),
                or(ilike(items.nameEn, pattern), ilike(items.nameTa, pattern)),
              ),
            )
            .limit(perCategoryLimit)
        : Promise.resolve([]),
      canReadPurchasing
        ? db
            .select({
              id: vendors.id,
              name: vendors.name,
              shortCode: vendors.shortCode,
            })
            .from(vendors)
            .where(
              and(
                eq(vendors.organizationId, organizationId),
                eq(vendors.locationId, locationId),
                eq(vendors.isActive, true),
                or(ilike(vendors.name, pattern), ilike(vendors.shortCode, pattern)),
              ),
            )
            .limit(perCategoryLimit)
        : Promise.resolve([]),
      canReadPurchasing
        ? db
            .select({
              id: purchaseOrders.id,
              poNumber: purchaseOrders.poNumber,
              status: purchaseOrders.status,
              totalAmount: purchaseOrders.totalAmount,
            })
            .from(purchaseOrders)
            .where(
              and(
                eq(purchaseOrders.organizationId, organizationId),
                eq(purchaseOrders.locationId, locationId),
                ilike(purchaseOrders.poNumber, pattern),
              ),
            )
            .orderBy(desc(purchaseOrders.createdAt))
            .limit(perCategoryLimit)
        : Promise.resolve([]),
      canReadCustomers
        ? db
            .select({
              id: customers.id,
              name: customers.name,
              phone: customers.phone,
              email: customers.email,
            })
            .from(customers)
            .where(
              and(
                eq(customers.organizationId, organizationId),
                or(
                  ilike(customers.name, pattern),
                  ilike(customers.phone, pattern),
                  ilike(customers.email, pattern),
                ),
              ),
            )
            .limit(perCategoryLimit)
        : Promise.resolve([]),
      canReadSales
        ? db
            .select({
              id: salesInvoices.id,
              invoiceNumber: salesInvoices.invoiceNumber,
              customerName: salesInvoices.customerName,
              grandTotal: salesInvoices.grandTotal,
              paymentStatus: salesInvoices.paymentStatus,
            })
            .from(salesInvoices)
            .where(
              and(
                eq(salesInvoices.organizationId, organizationId),
                eq(salesInvoices.locationId, locationId),
                or(
                  ilike(salesInvoices.invoiceNumber, pattern),
                  ilike(salesInvoices.customerName, pattern),
                ),
              ),
            )
            .orderBy(desc(salesInvoices.createdAt))
            .limit(perCategoryLimit)
        : Promise.resolve([]),
      canReadEmployees
        ? db
            .select({
              id: employees.id,
              employeeCode: employees.employeeCode,
              jobTitle: employees.jobTitle,
              displayName: people.displayName,
              phone: people.phone,
            })
            .from(employees)
            .innerJoin(people, eq(employees.personId, people.id))
            .where(
              and(
                eq(employees.organizationId, organizationId),
                eq(employees.locationId, locationId),
                or(
                  ilike(people.displayName, pattern),
                  ilike(employees.employeeCode, pattern),
                  ilike(people.phone, pattern),
                ),
              ),
            )
            .limit(perCategoryLimit)
        : Promise.resolve([]),
    ]);

  const results: GlobalSearchResult[] = [
    ...itemRows.map((row) => ({
      id: row.id,
      entityType: "ITEM" as const,
      title: row.nameEn,
      subtitle: `${row.itemType} • ${row.unit}`,
      badge: "Item",
      href: `/purchasing/items/${row.id}?${scopeQs}`,
    })),
    ...vendorRows.map((row) => ({
      id: row.id,
      entityType: "VENDOR" as const,
      title: row.name,
      subtitle: row.shortCode ? `Code: ${row.shortCode}` : "Vendor",
      badge: "Vendor",
      href: `/purchasing/vendors/${row.id}?${scopeQs}`,
    })),
    ...poRows.map((row) => ({
      id: row.id,
      entityType: "PURCHASE_ORDER" as const,
      title: row.poNumber || `PO ${row.id.slice(0, 8)}`,
      subtitle: `₹${Number(row.totalAmount || 0).toLocaleString("en-IN")} • ${row.status}`,
      badge: "PO",
      href: `/purchasing/purchase-orders/${row.id}?${scopeQs}`,
    })),
    ...customerRows.map((row) => ({
      id: row.id,
      entityType: "CUSTOMER" as const,
      title: row.name,
      subtitle: row.phone || row.email || "Customer",
      badge: "Customer",
      href: `/crm/customers?${scopeQs}`,
    })),
    ...invoiceRows.map((row) => ({
      id: row.id,
      entityType: "INVOICE" as const,
      title: row.invoiceNumber,
      subtitle: `${row.customerName} • ₹${Number(row.grandTotal || 0).toLocaleString("en-IN")}`,
      badge: row.paymentStatus,
      href: `/sales/invoices/all?${scopeQs}`,
    })),
    ...employeeRows.map((row) => ({
      id: row.id,
      entityType: "EMPLOYEE" as const,
      title: row.displayName,
      subtitle: `${row.employeeCode}${row.jobTitle ? ` • ${row.jobTitle}` : ""}`,
      badge: "Employee",
      href: `/people/${row.id}?${scopeQs}`,
    })),
  ];

  return { results };
}
