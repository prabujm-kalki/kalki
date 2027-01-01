"use server";

import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { 
  createAdvanceType, 
  getAdvanceTypes, 
  updateAdvanceType, 
  deleteAdvanceType, 
  AdvanceTypePayload 
} from "@/domains/payroll/advances/service";
import { getSessionContext } from "@/domains/session/service";
import { db } from "@/db";
import { roles, advanceTypeDefinitions } from "@/db/schema";
import { asc, eq } from "drizzle-orm";

const PAYROLL_CONFIG_MANAGE_PERMS = [
  "*",
  "payroll.configuration:create",
  "payroll.configuration:update",
  "payroll.advances:create",
  "payroll.advances:update",
  "payroll.advances:approve",
  "payroll.advances:write",
];

function hasManagementAccess(
  context: Awaited<ReturnType<typeof getSessionContext>>,
  organizationId: string,
): boolean {
  if (context.isOwner) return true;
  const matchingScopes = (context.scopes || []).filter(
    (s) => s.organizationId === organizationId,
  );
  return matchingScopes.some((scope) =>
    (scope.permissions || []).some((p) => PAYROLL_CONFIG_MANAGE_PERMS.includes(p)),
  );
}

export async function fetchApprovalRolesAction() {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) throw new Error("Unauthorized");

    const allRoles = await db
      .select({
        id: roles.id,
        code: roles.code,
        name: roles.name,
      })
      .from(roles)
      .orderBy(asc(roles.name));

    return { success: true, data: allRoles };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function fetchAdvanceTypesAction(clientOrgId?: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) throw new Error("Unauthorized");
    
    const context = await getSessionContext(session.user);
    const orgId = clientOrgId || context.scopes?.[0]?.organizationId;
    if (!orgId) throw new Error("No active organization found");

    const types = await getAdvanceTypes(orgId);
    return { success: true, data: types };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function createAdvanceTypeAction(payload: Omit<AdvanceTypePayload, "organizationId">, clientOrgId?: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) throw new Error("Unauthorized");
    
    const context = await getSessionContext(session.user);
    const orgId = clientOrgId || context.scopes?.[0]?.organizationId;
    const locId =
      context.scopes?.find((s) => s.organizationId === orgId)?.locationId ||
      context.scopes?.[0]?.locationId;
    if (!orgId) throw new Error("No active organization found");

    if (!hasManagementAccess(context, orgId)) {
      throw new Error("Unauthorized: Management access required.");
    }

    const created = await createAdvanceType({
      ...payload,
      organizationId: orgId,
      locationId: locId || undefined,
    });
    return { success: true, data: created };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateAdvanceTypeAction(id: string, payload: Partial<AdvanceTypePayload>) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) throw new Error("Unauthorized");

    const context = await getSessionContext(session.user);
    const [existing] = await db
      .select({ organizationId: advanceTypeDefinitions.organizationId })
      .from(advanceTypeDefinitions)
      .where(eq(advanceTypeDefinitions.id, id))
      .limit(1);
    if (!existing) throw new Error("Advance type not found");

    if (!hasManagementAccess(context, existing.organizationId)) {
      throw new Error("Unauthorized: Management access required.");
    }

    const updated = await updateAdvanceType(id, payload);
    return { success: true, data: updated };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteAdvanceTypeAction(id: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) throw new Error("Unauthorized");

    const context = await getSessionContext(session.user);
    const [existing] = await db
      .select({ organizationId: advanceTypeDefinitions.organizationId })
      .from(advanceTypeDefinitions)
      .where(eq(advanceTypeDefinitions.id, id))
      .limit(1);
    if (!existing) throw new Error("Advance type not found");

    if (!hasManagementAccess(context, existing.organizationId)) {
      throw new Error("Unauthorized: Management access required.");
    }

    await deleteAdvanceType(id);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
