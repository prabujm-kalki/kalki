import "dotenv/config";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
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
  reportSchedules,
  rolePermissions,
  roles,
  savedReports,
  whatsappCommunications,
} from "@/db/schema";
import {
  computeNextRunAt,
  createReportSchedule,
  listReportRunLogs,
  processDueReportSchedules,
  runCustomReport,
  runScheduleNow,
  saveReportDefinition,
  toggleReportSchedule,
} from "@/domains/platform/reports.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

const orgA = randomUUID();
const locA1 = randomUUID();
const locA2 = randomUUID();
const invUserId = `p2-inv-${randomUUID()}`;
const noPermUserId = `p2-noperm-${randomUUID()}`;
const invRoleId = randomUUID();
const itemA1Id = randomUUID();
const itemA2Id = randomUUID();

beforeAll(async () => {
  const now = new Date();
  await db.insert(authUsers).values([
    { id: invUserId, name: "P2 Inv User", email: `${invUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: noPermUserId, name: "P2 NoPerm User", email: `${noPermUserId}@test.local`, emailVerified: true, createdAt: now, updatedAt: now },
  ]);
  await db.insert(organizations).values({ id: orgA, name: "Phase2 Org", code: `P2-${orgA.slice(0, 6)}` });
  await db.insert(locations).values([
    { id: locA1, organizationId: orgA, name: "P2 Loc 1", code: "L1" },
    { id: locA2, organizationId: orgA, name: "P2 Loc 2", code: "L2" },
  ]);
  await db.insert(organizationMemberships).values([
    { userId: invUserId, organizationId: orgA, isActive: true },
    { userId: noPermUserId, organizationId: orgA, isActive: true },
  ]);
  await db.insert(locationMemberships).values([
    { userId: invUserId, organizationId: orgA, locationId: locA1, isActive: true },
    { userId: noPermUserId, organizationId: orgA, locationId: locA1, isActive: true },
  ]);
  await db.insert(roles).values({
    id: invRoleId,
    organizationId: orgA,
    name: `P2-Role-${invRoleId.slice(0, 6)}`,
    code: `P2R_${invRoleId.slice(0, 6)}`,
  });
  const [invPerm] = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(inArray(permissions.code, ["inventory.items:read"]));
  if (invPerm) {
    await db.insert(rolePermissions).values({ roleId: invRoleId, permissionId: invPerm.id });
  }
  await db.insert(locationRoleAssignments).values({
    userId: invUserId,
    organizationId: orgA,
    locationId: locA1,
    roleId: invRoleId,
  });
  await db.insert(items).values([
    {
      id: itemA1Id,
      organizationId: orgA,
      locationId: locA1,
      nameEn: "P2 Cardamom",
      nameTa: "ஏலக்காய்",
      nameHi: "इलायची",
      currentPrice: "200",
      maxPrice: "250",
      unit: "kg",
      baseMinStock: "2",
    },
    {
      id: itemA2Id,
      organizationId: orgA,
      locationId: locA2,
      nameEn: "P2 Other Loc Clove",
      nameTa: "கிராம்பு",
      nameHi: "लौंग",
      currentPrice: "300",
      maxPrice: "350",
      unit: "kg",
      baseMinStock: "2",
    },
  ]);
});

afterAll(async () => {
  await db.delete(whatsappCommunications).where(inArray(whatsappCommunications.organizationId, [orgA]));
  await db.delete(reportSchedules).where(inArray(reportSchedules.organizationId, [orgA]));
  await db.delete(savedReports).where(inArray(savedReports.organizationId, [orgA]));
  await db.delete(items).where(inArray(items.id, [itemA1Id, itemA2Id]));
  await db.delete(locationRoleAssignments).where(inArray(locationRoleAssignments.userId, [invUserId]));
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [invRoleId]));
  await db.delete(roles).where(inArray(roles.id, [invRoleId]));
  await db.delete(locationMemberships).where(inArray(locationMemberships.userId, [invUserId, noPermUserId]));
  await db.delete(organizationMemberships).where(inArray(organizationMemberships.userId, [invUserId, noPermUserId]));
  await db.delete(locations).where(inArray(locations.id, [locA1, locA2]));
  await db.delete(organizations).where(inArray(organizations.id, [orgA]));
  await db.delete(authUsers).where(inArray(authUsers.id, [invUserId, noPermUserId]));
});

describe("Phase 2: Custom Report Builder & Scheduled Digests", () => {
  it("enforces module RBAC and location isolation", async () => {
    await expect(
      runCustomReport(
        { id: noPermUserId },
        { organizationId: orgA, locationId: locA1, entityType: "INVENTORY_ITEMS" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    await expect(
      runCustomReport(
        { id: invUserId },
        { organizationId: orgA, locationId: locA1, entityType: "SALES_INVOICES" },
      ),
    ).rejects.toThrow(PlatformServiceError);

    await expect(
      runCustomReport(
        { id: invUserId },
        { organizationId: orgA, locationId: locA2, entityType: "INVENTORY_ITEMS" },
      ),
    ).rejects.toThrow(PlatformServiceError);
  });

  it("runs whitelisted report, saves definition, and schedules digest", async () => {
    const res = await runCustomReport(
      { id: invUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        entityType: "INVENTORY_ITEMS",
        columns: ["nameEn", "unit"],
      },
    );
    expect(res.columns.map((c) => c.key)).toEqual(["nameEn", "unit"]);
    expect(res.rows.map((r) => r.nameEn)).toContain("P2 Cardamom");
    expect(res.rows.map((r) => r.nameEn)).not.toContain("P2 Other Loc Clove");

    const saved = await saveReportDefinition(
      { id: invUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        name: "Daily Stock Snapshot",
        entityType: "INVENTORY_ITEMS",
        columns: ["nameEn", "unit"],
      },
    );
    expect(saved.name).toBe("Daily Stock Snapshot");

    const sched = await createReportSchedule(
      { id: invUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        savedReportId: saved.id,
        frequency: "DAILY",
        channel: "WHATSAPP",
        recipients: ["+919999999999"],
        sendTime: "08:30",
        attachmentFormat: "PDF",
      },
    );
    expect(sched.frequency).toBe("DAILY");
    expect(sched.sendTime).toBe("08:30");

    // Pause & resume
    const paused = await toggleReportSchedule(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1, scheduleId: sched.id, isActive: false },
    );
    expect(paused.isActive).toBe(false);
    const resumed = await toggleReportSchedule(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1, scheduleId: sched.id, isActive: true },
    );
    expect(resumed.isActive).toBe(true);

    // Run now & verify run log created
    const runNowRes = await runScheduleNow(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1, scheduleId: sched.id },
    );
    expect(runNowRes.rowCount).toBeGreaterThanOrEqual(1);
    const logs = await listReportRunLogs(
      { id: invUserId },
      { organizationId: orgA, locationId: locA1 },
    );
    expect(logs.length).toBeGreaterThanOrEqual(1);

    // GroupBy & All-Locations RBAC
    const grouped = await runCustomReport(
      { id: invUserId },
      {
        organizationId: orgA,
        locationId: locA1,
        entityType: "INVENTORY_ITEMS",
        groupBy: "itemType",
      },
    );
    expect(grouped.summary.rowCount).toBeGreaterThanOrEqual(1);
    expect(grouped.columns.some((c) => c.key === "_count")).toBe(true);

    await expect(
      runCustomReport(
        { id: invUserId },
        {
          organizationId: orgA,
          locationId: locA1,
          entityType: "INVENTORY_ITEMS",
          includeAllLocations: true,
        },
      ),
    ).rejects.toThrow(PlatformServiceError);

    // Exact IST schedule time check (08:30 IST = 03:00 UTC)
    const nextIst = computeNextRunAt("DAILY", new Date("2026-12-29T01:00:00Z"), { sendTime: "08:30" });
    expect(nextIst.toISOString()).toBe("2026-12-29T03:00:00.000Z");

    const dueResult = await processDueReportSchedules(new Date(Date.now() + 86400000 * 2));
    expect(dueResult.processed).toBeGreaterThanOrEqual(1);
  }, 15000);
});
