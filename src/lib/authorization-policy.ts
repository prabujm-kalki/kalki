export const employeePermissions = {
  read: "employee.directory:read",
  create: "employee.directory:create",
  update: "employee.directory:update",
} as const;

export const financePermissions = {
  purchasesPayablesRead: "finance.purchases_&_payables:read",
  purchasesPayablesCreate: "finance.purchases_&_payables:create",
  purchasesPayablesUpdate: "finance.purchases_&_payables:update",
  purchasesPayablesApprove: "finance.purchases_&_payables:approve",
} as const;

export const inventoryPermissions = {
  view: "inventory.stock:read",
  read: "inventory.stock:read",
  create: "inventory.stock:create",
  update: "inventory.stock:update",
  delete: "inventory.stock:delete",
  approve: "inventory.eod_count:approve",
  mappingRead: "inventory.mapping:read",
  mappingWrite: "inventory.mapping:update",
  recipesRead: "inventory.recipes:read",
  recipesCreate: "inventory.recipes:create",
  recipesUpdate: "inventory.recipes:update",
  recipesDelete: "inventory.recipes:delete",
  eodRead: "inventory.eod_count:read",
  eodCreate: "inventory.eod_count:create",
  eodApprove: "inventory.eod_count:approve",
  wastageRead: "inventory.wastage:read",
  wastageCreate: "inventory.wastage:create",
  wastageApprove: "inventory.wastage:approve",
  transfersRead: "inventory.transfers:read",
  transfersCreate: "inventory.transfers:create",
  transfersUpdate: "inventory.transfers:update",
  transfersApprove: "inventory.transfers:approve",
  productionRead: "inventory.production:read",
  productionCreate: "inventory.production:create",
  reportsRead: "inventory.reports:read",
  settingsRead: "inventory.settings:read",
  settingsUpdate: "inventory.settings:update",
} as const;

export const LEGACY_INVENTORY_PERMISSION_FALLBACKS: Record<string, string[]> = {
  "inventory.stock:read": ["inventory.items:read", "purchasing.dashboard:read", "purchasing.items:read"],
  "inventory.stock:create": ["inventory.items:write", "purchasing.items:create", "purchasing.receive_grn:create"],
  "inventory.stock:update": ["inventory.items:write", "purchasing.items:update"],
  "inventory.stock:delete": ["inventory.items:write", "purchasing.items:delete"],
  "inventory.mapping:read": ["inventory.stock:read", "inventory.items:read", "purchasing.items:read"],
  "inventory.mapping:create": ["inventory.stock:create", "inventory.items:write", "purchasing.items:create"],
  "inventory.mapping:update": ["inventory.stock:update", "inventory.items:write", "purchasing.items:update"],
  "inventory.mapping:delete": ["inventory.stock:delete", "inventory.items:write"],
  "inventory.recipes:read": ["inventory.stock:read", "inventory.items:read", "purchasing.items:read"],
  "inventory.recipes:create": ["inventory.stock:create", "inventory.items:write", "purchasing.items:create"],
  "inventory.recipes:update": ["inventory.stock:update", "inventory.items:write", "purchasing.items:update"],
  "inventory.recipes:delete": ["inventory.stock:delete", "inventory.items:write"],
  "inventory.eod_count:read": ["inventory.stock:read", "purchasing.eod_stock_close:read", "purchasing.dashboard:read"],
  "inventory.eod_count:create": ["inventory.stock:create", "purchasing.eod_stock_close:create"],
  "inventory.eod_count:update": ["inventory.stock:update", "purchasing.eod_stock_close:update"],
  "inventory.eod_count:approve": ["inventory.stock:update", "purchasing.create_po:approve"],
  "inventory.wastage:read": ["inventory.stock:read", "inventory.items:read"],
  "inventory.wastage:create": ["inventory.stock:create", "inventory.items:write"],
  "inventory.wastage:update": ["inventory.stock:update", "inventory.items:write"],
  "inventory.wastage:approve": ["inventory.stock:update", "purchasing.create_po:approve"],
  "inventory.transfers:read": ["inventory.stock:read"],
  "inventory.transfers:create": ["inventory.stock:create"],
  "inventory.transfers:update": ["inventory.stock:update"],
  "inventory.transfers:approve": ["inventory.stock:update", "purchasing.create_po:approve"],
  "inventory.production:read": ["inventory.stock:read", "inventory.recipes:read"],
  "inventory.production:create": ["inventory.stock:create", "inventory.recipes:update"],
  "inventory.reports:read": ["inventory.stock:read", "purchasing.reports:read"],
  "inventory.settings:read": ["inventory.stock:read", "settings.general_settings:read"],
  "inventory.settings:update": ["inventory.stock:update", "settings.general_settings:update"],
};

export type EmployeePermission =
  | (typeof employeePermissions)[keyof typeof employeePermissions]
  | (typeof inventoryPermissions)[keyof typeof inventoryPermissions];

export function isAnyPermissionAuthorized(
  user: { id: string } | null,
  input: { organizationId: string; locationId?: string | null; permissions: string[] },
  grants: AuthorizationGrants,
): boolean {
  if (!user) return false;
  if (grants.isOwner) return true;
  if (!input.permissions || input.permissions.length === 0) return false;

  const orgMember = grants.organizationMemberships.includes(input.organizationId);
  if (!orgMember) return false;

  if (input.locationId) {
    const locMember = grants.locationMemberships.some(
      (m) => m.organizationId === input.organizationId && m.locationId === input.locationId,
    );
    if (!locMember) return false;
  }

  return input.permissions.some(
    (perm) =>
      grants.organizationPermissions.some(
        (g) =>
          g.organizationId === input.organizationId &&
          (g.permission === perm || g.permission === "*"),
      ) ||
      (input.locationId
        ? grants.locationPermissions.some(
            (g) =>
              g.organizationId === input.organizationId &&
              g.locationId === input.locationId &&
              (g.permission === perm || g.permission === "*"),
          )
        : grants.locationPermissions.some(
            (g) =>
              g.organizationId === input.organizationId &&
              (g.permission === perm || g.permission === "*"),
          )),
  );
}

export type AuthorizationInput = {
  organizationId: string;
  locationId: string;
  permission?: string;
};

export type AuthorizationGrants = {
  isOwner: boolean;
  organizationMemberships: string[];
  locationMemberships: Array<{ organizationId: string; locationId: string }>;
  organizationPermissions: Array<{
    organizationId: string;
    permission: string;
  }>;
  locationPermissions: Array<{
    organizationId: string;
    locationId: string;
    permission: string;
  }>;
};

export function isEmployeeOperationAuthorized(
  user: { id: string } | null,
  input: AuthorizationInput,
  grants: AuthorizationGrants,
) {
  if (!user) return false;
  if (grants.isOwner) return true;

  const organizationMember = grants.organizationMemberships.includes(
    input.organizationId,
  );
  const locationMember = grants.locationMemberships.some(
    (membership) =>
      membership.organizationId === input.organizationId &&
      membership.locationId === input.locationId,
  );
  if (!organizationMember || !locationMember) return false;

  if (!input.permission) return true;

  return (
    grants.organizationPermissions.some(
      (grant) =>
        grant.organizationId === input.organizationId &&
        grant.permission === input.permission,
    ) ||
    grants.locationPermissions.some(
      (grant) =>
        grant.organizationId === input.organizationId &&
        grant.locationId === input.locationId &&
        grant.permission === input.permission,
    )
  );
}
