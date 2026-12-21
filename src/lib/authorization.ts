import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  businessRoles,
  employeeRoleAssignments,
  employees,
  locationMemberships,
  locationRoleAssignments,
  organizationMemberships,
  organizationRoleAssignments,
  permissions,
  rolePermissions,
  systemAuthorities,
} from "@/db/schema";
import {
  isAnyPermissionAuthorized,
  isEmployeeOperationAuthorized,
  LEGACY_INVENTORY_PERMISSION_FALLBACKS,
  type AuthorizationGrants,
  type EmployeePermission,
} from "@/lib/authorization-policy";

export type AuthorizationInput = {
  userId: string;
  organizationId: string;
  locationId: string;
  permission?: string;
};

export async function loadAuthorizationGrants(userId: string) {
  const [ownerRows, organizationMembershipRows, locationMembershipRows, organizationPermissionRows, locationPermissionRows] =
    await Promise.all([
      db
        .select({ authority: systemAuthorities.authority })
        .from(systemAuthorities)
        .where(
          and(
            eq(systemAuthorities.userId, userId),
            eq(systemAuthorities.authority, "OWNER"),
          ),
        ),
      db
        .select({ organizationId: organizationMemberships.organizationId })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.userId, userId),
            eq(organizationMemberships.isActive, true),
          ),
        ),
      db
        .select({
          organizationId: locationMemberships.organizationId,
          locationId: locationMemberships.locationId,
        })
        .from(locationMemberships)
        .where(
          and(
            eq(locationMemberships.userId, userId),
            eq(locationMemberships.isActive, true),
          ),
        ),
      db
        .select({
          organizationId: organizationRoleAssignments.organizationId,
          permission: permissions.code,
        })
        .from(organizationRoleAssignments)
        .innerJoin(
          rolePermissions,
          eq(rolePermissions.roleId, organizationRoleAssignments.roleId),
        )
        .innerJoin(
          permissions,
          eq(permissions.id, rolePermissions.permissionId),
        )
        .where(eq(organizationRoleAssignments.userId, userId)),
      db
        .select({
          organizationId: locationRoleAssignments.organizationId,
          locationId: locationRoleAssignments.locationId,
          permission: permissions.code,
        })
        .from(locationRoleAssignments)
        .innerJoin(
          rolePermissions,
          eq(rolePermissions.roleId, locationRoleAssignments.roleId),
        )
        .innerJoin(
          permissions,
          eq(permissions.id, rolePermissions.permissionId),
        )
        .where(eq(locationRoleAssignments.userId, userId)),
    ]);

  return {
    isOwner: ownerRows.length === 1,
    organizationMemberships: organizationMembershipRows.map(
      (membership) => membership.organizationId,
    ),
    locationMemberships: locationMembershipRows,
    organizationPermissions: organizationPermissionRows,
    locationPermissions: locationPermissionRows,
  } satisfies AuthorizationGrants;
}

/**
 * Returns true if the user is an Owner or holds an organization-wide (global) role
 * without a branch/location restriction.
 */
export async function isGlobalUser(userId: string, organizationId?: string): Promise<boolean> {
  const [ownerRow] = await db
    .select({ authority: systemAuthorities.authority })
    .from(systemAuthorities)
    .where(and(eq(systemAuthorities.userId, userId), eq(systemAuthorities.authority, "OWNER")))
    .limit(1);
  if (ownerRow) return true;

  const orgRoleConds = [eq(organizationRoleAssignments.userId, userId)];
  if (organizationId) {
    orgRoleConds.push(eq(organizationRoleAssignments.organizationId, organizationId));
  }
  const [orgRoleRow] = await db
    .select({ id: organizationRoleAssignments.id })
    .from(organizationRoleAssignments)
    .where(and(...orgRoleConds))
    .limit(1);
  if (orgRoleRow) return true;

  const globalBizConds = [
    eq(employees.userId, userId),
    eq(employeeRoleAssignments.isActive, true),
    isNull(businessRoles.locationId),
  ];
  if (organizationId) {
    globalBizConds.push(eq(businessRoles.organizationId, organizationId));
  }
  const [globalBizRow] = await db
    .select({ id: employeeRoleAssignments.id })
    .from(employeeRoleAssignments)
    .innerJoin(employees, eq(employeeRoleAssignments.employeeId, employees.id))
    .innerJoin(businessRoles, eq(employeeRoleAssignments.roleId, businessRoles.id))
    .where(and(...globalBizConds))
    .limit(1);

  return Boolean(globalBizRow);
}

export async function authorizeEmployeeOperation(input: AuthorizationInput) {
  const grants = await loadAuthorizationGrants(input.userId);
  return isEmployeeOperationAuthorized({ id: input.userId }, input, grants);
}

/**
 * Strict, backwards-compatible RBAC check for Inventory operations.
 * Rejects missing/undefined permissions (never allows bypass) and checks both
 * the canonical `inventory.*` permission and any configured legacy fallbacks.
 */
export async function authorizeInventoryOperation(input: {
  userId: string;
  organizationId: string;
  locationId?: string | null;
  permission: string;
  allowOrgLevel?: boolean;
}) {
  if (!input.permission) return false;
  if (!input.organizationId) return false;
  if (!input.allowOrgLevel && (!input.locationId || input.locationId === "all" || input.locationId === "ALL")) {
    return false;
  }
  const normalizedLocationId =
    input.locationId && input.locationId !== "all" && input.locationId !== "ALL"
      ? input.locationId
      : null;

  const grants = await loadAuthorizationGrants(input.userId);
  const candidatePermissions = Array.from(
    new Set([input.permission, ...(LEGACY_INVENTORY_PERMISSION_FALLBACKS[input.permission] ?? [])]),
  );

  return isAnyPermissionAuthorized(
    { id: input.userId },
    {
      organizationId: input.organizationId,
      locationId: normalizedLocationId,
      permissions: candidatePermissions,
    },
    grants,
  );
}

export async function requireAuthenticatedUser(requestOrHeaders: Request | Headers | any) {
  const { auth } = await import("@/lib/auth");
  const headersObj = requestOrHeaders?.headers instanceof Headers ? requestOrHeaders.headers : (requestOrHeaders.headers || requestOrHeaders);
  const session = await auth.api.getSession({ headers: headersObj });
  if (!session?.user) return null;

  const employeeRows = await db
    .select({ status: employees.status })
    .from(employees)
    .where(eq(employees.userId, session.user.id))
    .limit(1);

  if (employeeRows.length > 0) {
    if (employeeRows[0].status === "DRAFT" || employeeRows[0].status === "EXITED") {
      return null;
    }
  }

  return session.user;
}
