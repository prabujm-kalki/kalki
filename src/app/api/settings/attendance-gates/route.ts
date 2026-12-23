import { NextResponse } from "next/server";
import { db } from "@/db";
import { businessRoles } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  DEFAULT_GATE_RULES_CONFIG,
  mergeAttendanceGateConfig,
  normalizeRoleName,
  type AttendanceGateRulesConfig,
} from "@/domains/attendance/punchOutGateService";

async function ensureTable() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS attendance_gate_configs (
      organization_id UUID PRIMARY KEY,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const organizationId = url.searchParams.get("organizationId");
    if (!organizationId) {
      return NextResponse.json(
        { error: "organizationId is required" },
        { status: 400 }
      );
    }

    await ensureTable();
    const [rows, rolesRows] = await Promise.all([
      db.execute(sql`
        SELECT config FROM attendance_gate_configs
        WHERE organization_id = ${organizationId}::uuid
        LIMIT 1
      `),
      db
        .select({ name: businessRoles.name })
        .from(businessRoles)
        .where(
          and(
            eq(businessRoles.organizationId, organizationId),
            eq(businessRoles.isActive, true)
          )
        ),
    ]);

    const saved =
      (rows.rows?.[0]?.config as Partial<AttendanceGateRulesConfig>) || {};
    const config = mergeAttendanceGateConfig(saved);

    const roleMap = new Map<string, string>();
    for (const r of rolesRows) {
      if (!r.name) continue;
      const norm = normalizeRoleName(r.name);
      if (!roleMap.has(norm)) {
        roleMap.set(norm, norm === "supervisor" ? "Supervisor" : r.name.trim());
      }
    }
    const availableRoles = Array.from(roleMap.values()).sort((a, b) =>
      a.localeCompare(b)
    );

    return NextResponse.json({ config, availableRoles });
  } catch (error: any) {
    console.error("Failed to fetch attendance gate config:", error);
    return NextResponse.json({
      config: DEFAULT_GATE_RULES_CONFIG,
      availableRoles: [],
    });
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { organizationId, config } = body || {};
    if (!organizationId || !config) {
      return NextResponse.json(
        { error: "organizationId and config are required" },
        { status: 400 }
      );
    }

    const merged = mergeAttendanceGateConfig(config);

    await ensureTable();
    await db.execute(sql`
      INSERT INTO attendance_gate_configs (organization_id, config, updated_at)
      VALUES (${organizationId}::uuid, ${JSON.stringify(merged)}::jsonb, NOW())
      ON CONFLICT (organization_id)
      DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()
    `);

    return NextResponse.json({ success: true, config: merged });
  } catch (error: any) {
    console.error("Failed to save attendance gate config:", error);
    return NextResponse.json(
      { error: error.message || "Failed to save configuration" },
      { status: 500 }
    );
  }
}
