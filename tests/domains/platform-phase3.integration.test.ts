import "dotenv/config";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  authUsers,
  bankStatementLines,
  fiscalPeriods,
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
  assertPeriodOpen,
  autoMatchBankLines,
  createFiscalPeriod,
  importBankStatementLines,
  reconcileBankLine,
  setFiscalPeriodStatus,
} from "@/domains/finance/period-and-recon.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

const orgA = randomUUID();
const locA1 = randomUUID();
const locA2 = randomUUID();
const finUserId = `p3-fin-${randomUUID()}`;
const readOnlyUserId = `p3-ro-${randomUUID()}`;
const finRoleId = randomUUID();
const roRoleId = randomUUID();
const vendorId = randomUUID();
const poId = randomUUID();

beforeAll(async () => {
  const now = new Date();
  await db.insert(authUsers).values([
    { id: finUserId, name: "P3 Finance", email: `${finUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: readOnlyUserId, name: "P3 ReadOnly", email: `${readOnlyUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
  ]);
  await db.insert(organizations).values({ id: orgA, name: "Phase3 Org", code: `P3-${orgA.slice(0, 6)}` });
  await db.insert(locations).values([
    { id: locA1, organizationId: orgA, name: "P3 Loc 1", code: "L1" },
    { id: locA2, organizationId: orgA, name: "P3 Loc 2", code: "L2" },
  ]);
  await db.insert(organizationMemberships).values([
    { userId: finUserId, organizationId: orgA, isActive: true },
    { userId: readOnlyUserId, organizationId: orgA, isActive: true },
  ]);
  await db.insert(locationMemberships).values([
    { userId: finUserId, organizationId: orgA, locationId: locA1, isActive: true },
    { userId: readOnlyUserId, organizationId: orgA, locationId: locA1, isActive: true },
  ]);
  await db.insert(roles).values([
    { id: finRoleId, organizationId: orgA, name: `P3-Fin-${finRoleId.slice(0, 6)}`, code: `P3F_${finRoleId.slice(0, 6)}` },
    { id: roRoleId, organizationId: orgA, name: `P3-RO-${roRoleId.slice(0, 6)}`, code: `P3R_${roRoleId.slice(0, 6)}` },
  ]);
  const permRows = await db
    .select({ id: permissions.id, code: permissions.code })
    .from(permissions)
    .where(inArray(permissions.code, ["finance.invoices:read", "finance.invoices:write"]));
  const pMap = new Map(permRows.map((p) => [p.code, p.id]));
  if (pMap.get("finance.invoices:read")) {
    await db.insert(rolePermissions).values([
      { roleId: finRoleId, permissionId: pMap.get("finance.invoices:read")! },
      { roleId: roRoleId, permissionId: pMap.get("finance.invoices:read")! },
    ]);
  }
  if (pMap.get("finance.invoices:write")) {
    await db.insert(rolePermissions).values([
      { roleId: finRoleId, permissionId: pMap.get("finance.invoices:write")! },
    ]);
  }
  await db.insert(locationRoleAssignments).values([
    { userId: finUserId, organizationId: orgA, locationId: locA1, roleId: finRoleId },
    { userId: readOnlyUserId, organizationId: orgA, locationId: locA1, roleId: roRoleId },
  ]);
  await db.insert(vendors).values({
    id: vendorId,
    organizationId: orgA,
    locationId: locA1,
    name: "P3 Bank Vendor",
  });
  await db.insert(purchaseOrders).values({
    id: poId,
    organizationId: orgA,
    locationId: locA1,
    vendorId,
    poNumber: "PO-P3-001",
    status: "approved",
    totalAmount: "4500.00",
  });
});

afterAll(async () => {
  await db.delete(bankStatementLines).where(inArray(bankStatementLines.organizationId, [orgA]));
  await db.delete(fiscalPeriods).where(inArray(fiscalPeriods.organizationId, [orgA]));
  await db.delete(purchaseOrders).where(inArray(purchaseOrders.id, [poId]));
  await db.delete(vendors).where(inArray(vendors.id, [vendorId]));
  await db.delete(locationRoleAssignments).where(inArray(locationRoleAssignments.userId, [finUserId, readOnlyUserId]));
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [finRoleId, roRoleId]));
  await db.delete(roles).where(inArray(roles.id, [finRoleId, roRoleId]));
  await db.delete(locationMemberships).where(inArray(locationMemberships.userId, [finUserId, readOnlyUserId]));
  await db.delete(organizationMemberships).where(inArray(organizationMemberships.userId, [finUserId, readOnlyUserId]));
  await db.delete(locations).where(inArray(locations.id, [locA1, locA2]));
  await db.delete(organizations).where(inArray(organizations.id, [orgA]));
  await db.delete(authUsers).where(inArray(authUsers.id, [finUserId, readOnlyUserId]));
});

describe("Phase 3: Period Locking & Bank Statement Auto-Reconciliation", () => {
  it("enforces finance write permission and blocks closed fiscal periods", async () => {
    await expect(
      createFiscalPeriod(
        { id: readOnlyUserId },
        { organizationId: orgA, name: "Dec 2026", startDate: "2026-12-01", endDate: "2026-12-31" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const period = await createFiscalPeriod(
      { id: finUserId },
      { organizationId: orgA, name: "Nov 2026", startDate: "2026-11-01", endDate: "2026-11-30" },
    );
    await assertPeriodOpen(orgA, "2026-11-15");

    await setFiscalPeriodStatus({ id: finUserId }, { organizationId: orgA, periodId: period.id, status: "CLOSED" });
    await expect(assertPeriodOpen(orgA, "2026-11-15")).rejects.toThrow(PlatformServiceError);

    await setFiscalPeriodStatus({ id: finUserId }, { organizationId: orgA, periodId: period.id, status: "OPEN" });
    await assertPeriodOpen(orgA, "2026-11-15");
  });

  it("imports bank statement lines, auto-matches PO, and reconciles within location scope", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await expect(
      importBankStatementLines(
        { id: finUserId },
        {
          organizationId: orgA,
          locationId: locA2,
          lines: [{ txDate: today, description: "Unauthorized Loc", debit: 100 }],
        },
      ),
    ).rejects.toThrow(PlatformServiceError);

    const imported = await importBankStatementLines(
      { id: finUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        lines: [{ txDate: today, description: "NEFT P3 Bank Vendor", referenceNo: "UTR123", debit: 4500 }],
      },
    );
    expect(imported.importedCount).toBe(1);

    const matchRes = await autoMatchBankLines({ id: finUserId }, { organizationId: orgA, locationId: locA1 });
    expect(matchRes.suggestedCount).toBe(1);

    const reconciled = await reconcileBankLine(
      { id: finUserId },
      { organizationId: orgA, locationId: locA1, lineId: imported.lines[0].id },
    );
    expect(reconciled.matchStatus).toBe("RECONCILED");
  });
});
