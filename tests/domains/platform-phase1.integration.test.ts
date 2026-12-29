import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  authUsers,
  items,
  locationMemberships,
  locationRoleAssignments,
  locations,
  organizationMemberships,
  organizations,
  permissions,
  purchaseOrders,
  rolePermissions,
  roles,
  vendors,
} from "@/db/schema";
import {
  executeGlobalSearch,
  PlatformServiceError,
} from "@/domains/platform/global-search.service";
import {
  executeApprovalAction,
  getPendingApprovals,
} from "@/domains/platform/approvals.service";

const orgA = randomUUID();
const orgB = randomUUID();
const locA1 = randomUUID();
const locA2 = randomUUID();
const locB1 = randomUUID();

const readerUserId = `p1-reader-${randomUUID()}`;
const approverUserId = `p1-approver-${randomUUID()}`;
const outsiderUserId = `p1-outsider-${randomUUID()}`;

const readerRoleId = randomUUID();
const approverRoleId = randomUUID();

const vendorA1Id = randomUUID();
const vendorA2Id = randomUUID();
const itemA1Id = randomUUID();
const poA1Id = randomUUID();
const poA2Id = randomUUID();

beforeAll(async () => {
  const now = new Date();
  await db.insert(authUsers).values([
    { id: readerUserId, name: "P1 Reader", email: `${readerUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: approverUserId, name: "P1 Approver", email: `${approverUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: outsiderUserId, name: "P1 Outsider", email: `${outsiderUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
  ]);

  await db.insert(organizations).values([
    { id: orgA, name: "Phase1 Org A", code: `P1A-${orgA.slice(0, 6)}` },
    { id: orgB, name: "Phase1 Org B", code: `P1B-${orgB.slice(0, 6)}` },
  ]);

  await db.insert(locations).values([
    { id: locA1, organizationId: orgA, name: "Loc A1", code: "A1" },
    { id: locA2, organizationId: orgA, name: "Loc A2", code: "A2" },
    { id: locB1, organizationId: orgB, name: "Loc B1", code: "B1" },
  ]);

  await db.insert(organizationMemberships).values([
    { userId: readerUserId, organizationId: orgA, isActive: true },
    { userId: approverUserId, organizationId: orgA, isActive: true },
    { userId: outsiderUserId, organizationId: orgB, isActive: true },
  ]);

  await db.insert(locationMemberships).values([
    { userId: readerUserId, organizationId: orgA, locationId: locA1, isActive: true },
    { userId: approverUserId, organizationId: orgA, locationId: locA1, isActive: true },
    { userId: outsiderUserId, organizationId: orgB, locationId: locB1, isActive: true },
  ]);

  await db.insert(roles).values([
    { id: readerRoleId, organizationId: orgA, name: `P1-Reader-${readerRoleId.slice(0, 6)}`, code: `P1R_${readerRoleId.slice(0, 6)}` },
    { id: approverRoleId, organizationId: orgA, name: `P1-Approver-${approverRoleId.slice(0, 6)}`, code: `P1A_${approverRoleId.slice(0, 6)}` },
  ]);

  const permRows = await db
    .select({ id: permissions.id, code: permissions.code })
    .from(permissions)
    .where(inArray(permissions.code, ["purchasing.orders:read", "purchasing.orders:write", "inventory.items:read"]));

  const permByCode = new Map(permRows.map((p) => [p.code, p.id]));
  const readPermId = permByCode.get("purchasing.orders:read");
  const writePermId = permByCode.get("purchasing.orders:write");
  const itemReadPermId = permByCode.get("inventory.items:read");

  if (readPermId && itemReadPermId) {
    await db.insert(rolePermissions).values([
      { roleId: readerRoleId, permissionId: readPermId },
      { roleId: readerRoleId, permissionId: itemReadPermId },
      { roleId: approverRoleId, permissionId: readPermId },
      { roleId: approverRoleId, permissionId: itemReadPermId },
    ]);
  }
  if (writePermId) {
    await db.insert(rolePermissions).values([
      { roleId: approverRoleId, permissionId: writePermId },
    ]);
  }

  await db.insert(locationRoleAssignments).values([
    { userId: readerUserId, organizationId: orgA, locationId: locA1, roleId: readerRoleId },
    { userId: approverUserId, organizationId: orgA, locationId: locA1, roleId: approverRoleId },
  ]);

  await db.insert(vendors).values([
    { id: vendorA1Id, organizationId: orgA, locationId: locA1, name: "P1 Unique Spice Vendor" },
    { id: vendorA2Id, organizationId: orgA, locationId: locA2, name: "P1 Other Branch Vendor" },
  ]);

  await db.insert(items).values([
    {
      id: itemA1Id,
      organizationId: orgA,
      locationId: locA1,
      nameEn: "P1 Saffron Spice",
      nameTa: "குங்குமப்பூ",
      nameHi: "केसर",
      currentPrice: "100",
      maxPrice: "120",
      unit: "kg",
      baseMinStock: "5",
    },
  ]);

  await db.insert(purchaseOrders).values([
    {
      id: poA1Id,
      organizationId: orgA,
      locationId: locA1,
      vendorId: vendorA1Id,
      poNumber: "PO-P1-A1-001",
      status: "pending_approval",
      totalAmount: "1500",
    },
    {
      id: poA2Id,
      organizationId: orgA,
      locationId: locA2,
      vendorId: vendorA2Id,
      poNumber: "PO-P1-A2-002",
      status: "pending_approval",
      totalAmount: "2500",
    },
  ]);
});

afterAll(async () => {
  await db.delete(purchaseOrders).where(inArray(purchaseOrders.id, [poA1Id, poA2Id]));
  await db.delete(items).where(eq(items.id, itemA1Id));
  await db.delete(vendors).where(inArray(vendors.id, [vendorA1Id, vendorA2Id]));
  await db.delete(locationRoleAssignments).where(inArray(locationRoleAssignments.userId, [readerUserId, approverUserId]));
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [readerRoleId, approverRoleId]));
  await db.delete(roles).where(inArray(roles.id, [readerRoleId, approverRoleId]));
  await db.delete(locationMemberships).where(inArray(locationMemberships.userId, [readerUserId, approverUserId, outsiderUserId]));
  await db.delete(organizationMemberships).where(inArray(organizationMemberships.userId, [readerUserId, approverUserId, outsiderUserId]));
  await db.delete(locations).where(inArray(locations.id, [locA1, locA2, locB1]));
  await db.delete(organizations).where(inArray(organizations.id, [orgA, orgB]));
  await db.delete(authUsers).where(inArray(authUsers.id, [readerUserId, approverUserId, outsiderUserId]));
});

describe("Phase 1: Global Search & Unified Approval Inbox", () => {
  it("rejects unauthenticated and cross-organization callers", async () => {
    await expect(
      executeGlobalSearch(null, { organizationId: orgA, locationId: locA1, query: "Saffron" }),
    ).rejects.toThrow(PlatformServiceError);

    await expect(
      executeGlobalSearch(
        { id: outsiderUserId },
        { organizationId: orgA, locationId: locA1, query: "Saffron" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    await expect(
      getPendingApprovals(
        { id: outsiderUserId },
        { organizationId: orgA, locationId: locA1 },
      ),
    ).rejects.toThrow(PlatformServiceError);
  });

  it("scopes Global Search strictly to authorized location and permissions", async () => {
    const res = await executeGlobalSearch(
      { id: readerUserId },
      { organizationId: orgA, locationId: locA1, query: "P1" },
    );

    const titles = res.results.map((r) => r.title);
    expect(titles).toContain("P1 Saffron Spice");
    expect(titles).toContain("P1 Unique Spice Vendor");
    expect(titles).toContain("PO-P1-A1-001");
    expect(titles).not.toContain("P1 Other Branch Vendor");
    expect(titles).not.toContain("PO-P1-A2-002");
  });

  it("shows read-only approvals to reader and blocks mutation without write permission", async () => {
    const inbox = await getPendingApprovals(
      { id: readerUserId },
      { organizationId: orgA, locationId: locA1 },
    );
    const poItem = inbox.items.find((i) => i.id === poA1Id);
    expect(poItem).toBeDefined();
    expect(poItem?.canAction).toBe(false);
    expect(inbox.items.find((i) => i.id === poA2Id)).toBeUndefined();

    await expect(
      executeApprovalAction(
        { id: readerUserId },
        {
          organizationId: orgA,
          locationId: locA1,
          itemType: "PURCHASE_ORDER",
          itemId: poA1Id,
          action: "APPROVE",
        },
      ),
    ).rejects.toThrow(PlatformServiceError);
  });

  it("allows approver to approve PO in authorized location only", async () => {
    await expect(
      executeApprovalAction(
        { id: approverUserId },
        {
          organizationId: orgA,
          locationId: locA2,
          itemType: "PURCHASE_ORDER",
          itemId: poA2Id,
          action: "APPROVE",
        },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const result = await executeApprovalAction(
      { id: approverUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        itemType: "PURCHASE_ORDER",
        itemId: poA1Id,
        action: "APPROVE",
      },
    );
    expect(result).toEqual({ ok: true, status: "approved" });

    const [updated] = await db
      .select({ status: purchaseOrders.status })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, poA1Id));
    expect(updated?.status).toBe("approved");
  });
});
