import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  authUsers,
  itemBarcodes,
  itemReorderRules,
  items,
  locationMemberships,
  locationRoleAssignments,
  locations,
  organizationMemberships,
  organizations,
  permissions,
  purchaseOrderLines,
  purchaseOrders,
  rolePermissions,
  roles,
  vendors,
} from "@/db/schema";
import {
  assignItemBarcode,
  evaluateAndGenerateAutoPOs,
  lookupItemByBarcode,
  upsertReorderRule,
} from "@/domains/inventory/barcode-reorder.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

const orgA = randomUUID();
const locA1 = randomUUID();
const locA2 = randomUUID();
const invUserId = `p4-inv-${randomUUID()}`;
const outsiderUserId = `p4-out-${randomUUID()}`;
const invRoleId = randomUUID();
const itemId = randomUUID();
const vendorId = randomUUID();
const createdPoIds: string[] = [];

beforeAll(async () => {
  const now = new Date();
  await db.insert(authUsers).values([
    { id: invUserId, name: "P4 Inv", email: `${invUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: outsiderUserId, name: "P4 Out", email: `${outsiderUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
  ]);
  await db.insert(organizations).values({ id: orgA, name: "Phase4 Org", code: `P4-${orgA.slice(0, 6)}` });
  await db.insert(locations).values([
    { id: locA1, organizationId: orgA, name: "P4 Loc 1", code: "L1" },
    { id: locA2, organizationId: orgA, name: "P4 Loc 2", code: "L2" },
  ]);
  await db.insert(organizationMemberships).values([
    { userId: invUserId, organizationId: orgA, isActive: true },
  ]);
  await db.insert(locationMemberships).values([
    { userId: invUserId, organizationId: orgA, locationId: locA1, isActive: true },
  ]);
  await db.insert(roles).values({
    id: invRoleId,
    organizationId: orgA,
    name: `P4-Role-${invRoleId.slice(0, 6)}`,
    code: `P4R_${invRoleId.slice(0, 6)}`,
  });
  const permRows = await db
    .select({ id: permissions.id, code: permissions.code })
    .from(permissions)
    .where(
      inArray(permissions.code, [
        "inventory.items:read",
        "inventory.items:write",
        "inventory.settings:update",
        "purchasing.orders:write",
      ]),
    );
  for (const p of permRows) {
    await db.insert(rolePermissions).values({ roleId: invRoleId, permissionId: p.id });
  }
  await db.insert(locationRoleAssignments).values({
    userId: invUserId,
    organizationId: orgA,
    locationId: locA1,
    roleId: invRoleId,
  });
  await db.insert(vendors).values({
    id: vendorId,
    organizationId: orgA,
    locationId: locA1,
    name: "P4 Auto Vendor",
  });
  await db.insert(items).values({
    id: itemId,
    organizationId: orgA,
    locationId: locA1,
    nameEn: "P4 Basmati Rice",
    nameTa: "பாஸ்மதி",
    nameHi: "बासमती",
    currentPrice: "90",
    maxPrice: "110",
    unit: "kg",
    baseMinStock: "10",
  });
});

afterAll(async () => {
  const orgPos = await db
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.organizationId, orgA));
  const allPoIds = orgPos.map((p) => p.id);
  if (allPoIds.length > 0) {
    await db.delete(purchaseOrderLines).where(inArray(purchaseOrderLines.poId, allPoIds));
    await db.delete(purchaseOrders).where(inArray(purchaseOrders.id, allPoIds));
  }
  await db.delete(itemReorderRules).where(inArray(itemReorderRules.organizationId, [orgA]));
  await db.delete(itemBarcodes).where(inArray(itemBarcodes.organizationId, [orgA]));
  await db.delete(items).where(eq(items.id, itemId));
  await db.delete(vendors).where(eq(vendors.id, vendorId));
  await db.delete(locationRoleAssignments).where(eq(locationRoleAssignments.userId, invUserId));
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, invRoleId));
  await db.delete(roles).where(eq(roles.id, invRoleId));
  await db.delete(locationMemberships).where(eq(locationMemberships.userId, invUserId));
  await db.delete(organizationMemberships).where(eq(organizationMemberships.userId, invUserId));
  await db.delete(locations).where(inArray(locations.id, [locA1, locA2]));
  await db.delete(organizations).where(eq(organizations.id, orgA));
  await db.delete(authUsers).where(inArray(authUsers.id, [invUserId, outsiderUserId]));
});

describe("Phase 4: Barcode Lookup & Automated Reorder Rules", () => {
  it("enforces RBAC and location isolation for barcodes", async () => {
    await expect(
      assignItemBarcode(
        { id: outsiderUserId },
        { organizationId: orgA, locationId: locA1, itemId, barcode: "8901234567890" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const assigned = await assignItemBarcode(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1, itemId, barcode: "8901234567890", label: "25kg Bag" },
    );
    expect(assigned.barcode).toBe("8901234567890");

    const found = await lookupItemByBarcode(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1, barcode: "8901234567890" },
    );
    expect(found.nameEn).toBe("P4 Basmati Rice");

    await expect(
      lookupItemByBarcode(
        { id: invUserId },
        { organizationId: orgA, locationId: locA2, barcode: "8901234567890" },
      ),
    ).rejects.toThrow(PlatformServiceError);
  });

  it("creates draft PO when stock is below minQty", async () => {
    await upsertReorderRule(
      { id: invUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        itemId,
        preferredVendorId: vendorId,
        minQty: 10,
        reorderQty: 50,
        autoCreateDraftPo: true,
      },
    );

    const res = await evaluateAndGenerateAutoPOs(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1 },
    );
    expect(res.count).toBe(1);
    createdPoIds.push(...res.createdPoIds);

    const [po] = await db
      .select({ status: purchaseOrders.status, totalAmount: purchaseOrders.totalAmount })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, res.createdPoIds[0]));
    expect(po.status).toBe("draft");
    expect(Number(po.totalAmount)).toBe(4500);
  });
});
