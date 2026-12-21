import { db } from "@/db";
import { sql } from "drizzle-orm";

export type EodGateTaskType =
  | "eod_closing_stock"
  | "po_placed"
  | "supervisor_cash_flow";

export type EodGateAssignmentRow = {
  taskType: EodGateTaskType;
  employeeId: string;
  userId: string | null;
};

let tableEnsured = false;

export async function ensureEodGateAssignmentsTable(): Promise<void> {
  if (tableEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS eod_gate_assignments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL,
      location_id uuid NOT NULL,
      task_type text NOT NULL,
      employee_id uuid NOT NULL,
      user_id uuid,
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, location_id, task_type)
    )
  `);
  tableEnsured = true;
}

export async function getEodGateAssignments(
  organizationId: string,
  locationId: string
): Promise<Record<EodGateTaskType, EodGateAssignmentRow | null>> {
  const result: Record<EodGateTaskType, EodGateAssignmentRow | null> = {
    eod_closing_stock: null,
    po_placed: null,
    supervisor_cash_flow: null,
  };

  try {
    await ensureEodGateAssignmentsTable();
    const res = await db.execute(sql`
      SELECT task_type, employee_id, user_id
      FROM eod_gate_assignments
      WHERE organization_id = ${organizationId}::uuid
        AND location_id = ${locationId}::uuid
    `);
    for (const row of res.rows || []) {
      const t = String(row.task_type) as EodGateTaskType;
      if (t in result && row.employee_id) {
        result[t] = {
          taskType: t,
          employeeId: String(row.employee_id),
          userId: row.user_id ? String(row.user_id) : null,
        };
      }
    }
  } catch (err) {
    console.warn("Failed to read eod_gate_assignments:", err);
  }

  return result;
}

export async function upsertEodGateAssignment(params: {
  organizationId: string;
  locationId: string;
  taskType: EodGateTaskType;
  employeeId: string;
  userId: string | null;
}): Promise<void> {
  await ensureEodGateAssignmentsTable();
  await db.execute(sql`
    INSERT INTO eod_gate_assignments (
      organization_id,
      location_id,
      task_type,
      employee_id,
      user_id,
      updated_at
    )
    VALUES (
      ${params.organizationId}::uuid,
      ${params.locationId}::uuid,
      ${params.taskType},
      ${params.employeeId}::uuid,
      ${params.userId ? sql`${params.userId}::uuid` : sql`NULL`},
      now()
    )
    ON CONFLICT (organization_id, location_id, task_type)
    DO UPDATE SET
      employee_id = EXCLUDED.employee_id,
      user_id = EXCLUDED.user_id,
      updated_at = now()
  `);
}

export async function clearEodGateAssignment(params: {
  organizationId: string;
  locationId: string;
  taskType: EodGateTaskType;
}): Promise<void> {
  await ensureEodGateAssignmentsTable();
  await db.execute(sql`
    DELETE FROM eod_gate_assignments
    WHERE organization_id = ${params.organizationId}::uuid
      AND location_id = ${params.locationId}::uuid
      AND task_type = ${params.taskType}
  `);
}
