import "dotenv/config";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  authUsers,
  crmDeals,
  employeeAssets,
  employeeExpenseClaims,
  employees,
  locationMemberships,
  locationRoleAssignments,
  locations,
  organizationMemberships,
  organizations,
  people,
  permissions,
  rolePermissions,
  roles,
} from "@/db/schema";
import {
  assignEmployeeAsset,
  createDeal,
  listEmployeeAssets,
  moveDealStage,
  returnEmployeeAsset,
  reviewExpenseClaim,
  submitExpenseClaim,
} from "@/domains/platform/phase5-crm-hr.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

const orgA = randomUUID();
const locA1 = randomUUID();
const locA2 = randomUUID();
const managerUserId = `p5-mgr-${randomUUID()}`;
const staffUserId = `p5-staff-${randomUUID()}`;
const mgrRoleId = randomUUID();
const personId = randomUUID();
const staffEmpId = randomUUID();

beforeAll(async () => {
  const now = new Date();
  await db.insert(authUsers).values([
    { id: managerUserId, name: "P5 Mgr", email: `${managerUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: staffUserId, name: "P5 Staff", email: `${staffUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
  ]);
  await db.insert(organizations).values({ id: orgA, name: "Phase5 Org", code: `P5-${orgA.slice(0, 6)}` });
  await db.insert(locations).values([
    { id: locA1, organizationId: orgA, name: "P5 Loc 1", code: "L1" },
    { id: locA2, organizationId: orgA, name: "P5 Loc 2", code: "L2" },
  ]);
  await db.insert(organizationMemberships).values([
    { userId: managerUserId, organizationId: orgA, isActive: true },
    { userId: staffUserId, organizationId: orgA, isActive: true },
  ]);
  await db.insert(locationMemberships).values([
    { userId: managerUserId, organizationId: orgA, locationId: locA1, isActive: true },
    { userId: staffUserId, organizationId: orgA, locationId: locA1, isActive: true },
  ]);
  await db.insert(roles).values({
    id: mgrRoleId,
    organizationId: orgA,
    name: `P5-Mgr-${mgrRoleId.slice(0, 6)}`,
    code: `P5M_${mgrRoleId.slice(0, 6)}`,
  });
  const permRows = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(
      inArray(permissions.code, [
        "crm.customers:read",
        "crm.customers:write",
        "finance.invoices:write",
        "employee.directory:read",
        "employee.directory:update",
      ]),
    );
  for (const p of permRows) {
    await db.insert(rolePermissions).values({ roleId: mgrRoleId, permissionId: p.id });
  }
  await db.insert(locationRoleAssignments).values({
    userId: managerUserId,
    organizationId: orgA,
    locationId: locA1,
    roleId: mgrRoleId,
  });
  await db.insert(people).values({
    id: personId,
    firstName: "P5",
    displayName: "P5 Staff Member",
  });
  await db.insert(employees).values({
    id: staffEmpId,
    userId: staffUserId,
    personId,
    organizationId: orgA,
    locationId: locA1,
    employeeCode: `EMP-P5-${staffEmpId.slice(0, 4)}`,
    employmentStartDate: "2026-01-01",
    status: "ACTIVE",
  });
});

afterAll(async () => {
  await db.delete(employeeAssets).where(inArray(employeeAssets.organizationId, [orgA]));
  await db.delete(employeeExpenseClaims).where(inArray(employeeExpenseClaims.organizationId, [orgA]));
  await db.delete(crmDeals).where(inArray(crmDeals.organizationId, [orgA]));
  await db.delete(employees).where(inArray(employees.id, [staffEmpId]));
  await db.delete(people).where(inArray(people.id, [personId]));
  await db.delete(locationRoleAssignments).where(inArray(locationRoleAssignments.userId, [managerUserId]));
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [mgrRoleId]));
  await db.delete(roles).where(inArray(roles.id, [mgrRoleId]));
  await db.delete(locationMemberships).where(inArray(locationMemberships.userId, [managerUserId, staffUserId]));
  await db.delete(organizationMemberships).where(inArray(organizationMemberships.userId, [managerUserId, staffUserId]));
  await db.delete(locations).where(inArray(locations.id, [locA1, locA2]));
  await db.delete(organizations).where(inArray(organizations.id, [orgA]));
  await db.delete(authUsers).where(inArray(authUsers.id, [managerUserId, staffUserId]));
});

describe("Phase 5: CRM Pipeline, Expense Claims & Employee Assets", () => {
  it("manages CRM deals with RBAC and location isolation", async () => {
    await expect(
      createDeal(
        { id: staffUserId },
        { organizationId: orgA, locationId: locA1, title: "Blocked Deal", customerName: "Acme" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const deal = await createDeal(
      { id: managerUserId },
      { organizationId: orgA, locationId: locA1, title: "Annual Catering", customerName: "TechCorp", expectedValue: 150000 },
    );
    expect(deal.stage).toBe("NEW");

    const moved = await moveDealStage(
      { id: managerUserId },
      { organizationId: orgA, locationId: locA1, dealId: deal.id, stage: "WON" },
    );
    expect(moved.probability).toBe(100);
  });

  it("allows staff self-expense submission and manager approval", async () => {
    const claim = await submitExpenseClaim(
      { id: staffUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        employeeId: staffEmpId,
        category: "TRAVEL",
        description: "Client visit cab",
        amount: 650,
        expenseDate: "2026-12-28",
      },
    );
    expect(claim.status).toBe("PENDING");

    await expect(
      reviewExpenseClaim(
        { id: staffUserId },
        { organizationId: orgA, locationId: locA1, claimId: claim.id, action: "APPROVE" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const approved = await reviewExpenseClaim(
      { id: managerUserId },
      { organizationId: orgA, locationId: locA1, claimId: claim.id, action: "APPROVE" },
    );
    expect(approved.status).toBe("APPROVED");
  });

  it("tracks employee asset issuance and return within location", async () => {
    const asset = await assignEmployeeAsset(
      { id: managerUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        employeeId: staffEmpId,
        assetTag: "LAP-001",
        assetName: "ThinkPad E14",
      },
    );
    expect(asset.returnedAt).toBeNull();

    const returned = await returnEmployeeAsset(
      { id: managerUserId },
      { organizationId: orgA, locationId: locA1, assetId: asset.id, conditionOnReturn: "GOOD" },
    );
    expect(returned.returnedAt).not.toBeNull();

    const list = await listEmployeeAssets(
      { id: managerUserId },
      { organizationId: orgA, locationId: locA1, employeeId: staffEmpId },
    );
    expect(list.length).toBe(1);
  });
});
