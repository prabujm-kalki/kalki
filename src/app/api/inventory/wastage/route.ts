import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { wastageReasonCodes } from "@/db/schema/inventory";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import {
  listWastageLogs,
  recordWastageLog,
  reviewWastageLog,
} from "@/domains/inventory/wastage.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");

  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.wastageRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const logs = await listWastageLogs(organizationId, locationId, 150);
  const totalValue = logs
    .filter((l) => l.status === "APPROVED")
    .reduce((sum, l) => sum + Number(l.totalValue || 0), 0);
  const pendingCount = logs.filter((l) => l.status === "PENDING_APPROVAL").length;

  return NextResponse.json({
    logs,
    summary: {
      count: logs.length,
      pendingCount,
      approvedValue: Number(totalValue.toFixed(2)),
    },
  });
}

const wastageActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("RECORD"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    vendorItemId: z.string().uuid(),
    quantity: z.number().positive(),
    reasonCode: z.enum(wastageReasonCodes).default("SPOILAGE"),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().max(500).nullable().optional(),
    employeeId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("REVIEW"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    logId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    rejectionReason: z.string().max(400).nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = wastageActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid wastage payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const p = parsed.data;
  const requiredPerm =
    p.action === "REVIEW" ? inventoryPermissions.wastageApprove : inventoryPermissions.wastageCreate;

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: p.locationId,
    permission: requiredPerm,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    if (p.action === "RECORD") {
      const log = await recordWastageLog({
        organizationId: p.organizationId,
        locationId: p.locationId,
        vendorItemId: p.vendorItemId,
        quantity: p.quantity,
        reasonCode: p.reasonCode,
        businessDate: p.businessDate,
        notes: p.notes,
        userId: actor.id,
        employeeId: p.employeeId,
      });
      return NextResponse.json({ success: true, log }, { status: 201 });
    }

    const log = await reviewWastageLog({
      organizationId: p.organizationId,
      locationId: p.locationId,
      logId: p.logId,
      reviewerUserId: actor.id,
      action: p.decision,
      rejectionReason: p.rejectionReason,
    });
    return NextResponse.json({ success: true, log });
  } catch (err) {
    console.error("POST /api/inventory/wastage error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save wastage log" },
      { status: 500 },
    );
  }
}
