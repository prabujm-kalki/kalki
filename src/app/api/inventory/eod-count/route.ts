import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import {
  buildEodPreview,
  getEodSessionDetail,
  listEodSessions,
  reviewEodCountSession,
  submitEodCountSession,
} from "@/domains/inventory/eod-reconciliation.service";

export async function GET(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const locationId = searchParams.get("locationId");
  const sessionId = searchParams.get("sessionId");
  const businessDate = searchParams.get("businessDate");

  if (!isValidUuid(organizationId) || !isValidUuid(locationId)) {
    return NextResponse.json({ error: "Valid organizationId and locationId are required" }, { status: 400 });
  }

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId,
    locationId,
    permission: inventoryPermissions.eodRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  if (sessionId) {
    if (!isValidUuid(sessionId)) {
      return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
    }
    const detail = await getEodSessionDetail(organizationId, sessionId);
    if (!detail) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    return NextResponse.json(detail);
  }

  const [preview, sessions] = await Promise.all([
    buildEodPreview({ organizationId, locationId, businessDate }),
    listEodSessions(organizationId, locationId, 20),
  ]);

  return NextResponse.json({ preview, sessions });
}

const eodActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SUBMIT"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sessionType: z.enum(["EOD", "OPENING", "AUDIT"]).optional().default("EOD"),
    employeeId: z.string().uuid().nullable().optional(),
    taskInstanceId: z.string().uuid().nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
    entries: z
      .array(
        z.object({
          vendorItemId: z.string().uuid(),
          physicalRawQty: z.number().min(0),
          physicalPrepQty: z.number().min(0).optional().default(0),
          reasonCode: z.string().max(60).nullable().optional(),
          notes: z.string().max(400).nullable().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    action: z.literal("REVIEW"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    sessionId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    rejectionReason: z.string().max(400).nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = eodActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid EOD stock count payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const p = parsed.data;
  const requiredPerm =
    p.action === "REVIEW" ? inventoryPermissions.eodApprove : inventoryPermissions.eodCreate;

  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: p.locationId,
    permission: requiredPerm,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    if (p.action === "SUBMIT") {
      const result = await submitEodCountSession({
        organizationId: p.organizationId,
        locationId: p.locationId,
        businessDate: p.businessDate,
        sessionType: p.sessionType,
        userId: actor.id,
        employeeId: p.employeeId,
        taskInstanceId: p.taskInstanceId,
        notes: p.notes,
        entries: p.entries,
      });
      return NextResponse.json({ success: true, ...result }, { status: 201 });
    }

    const result = await reviewEodCountSession({
      organizationId: p.organizationId,
      locationId: p.locationId,
      sessionId: p.sessionId,
      reviewerUserId: actor.id,
      action: p.decision,
      rejectionReason: p.rejectionReason,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("POST /api/inventory/eod-count error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process EOD count" },
      { status: 500 },
    );
  }
}
