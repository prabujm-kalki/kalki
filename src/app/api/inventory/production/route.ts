import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import {
  listProductionData,
  recordProductionBatch,
} from "@/domains/inventory/production.service";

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
    permission: inventoryPermissions.productionRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const data = await listProductionData(organizationId, locationId);
  return NextResponse.json(data);
}

const createBatchSchema = z.object({
  organizationId: z.string().uuid(),
  locationId: z.string().uuid(),
  recipeId: z.string().uuid(),
  batchMultiplier: z.number().positive(),
  actualYield: z.number().positive(),
  notes: z.string().max(400).nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
});

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid production batch payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const p = parsed.data;
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: p.locationId,
    permission: inventoryPermissions.productionCreate,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    const batch = await recordProductionBatch({
      organizationId: p.organizationId,
      locationId: p.locationId,
      recipeId: p.recipeId,
      batchMultiplier: p.batchMultiplier,
      actualYield: p.actualYield,
      notes: p.notes,
      userId: actor.id,
      employeeId: p.employeeId,
    });
    return NextResponse.json({ success: true, batch }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record batch prep" },
      { status: 400 },
    );
  }
}
