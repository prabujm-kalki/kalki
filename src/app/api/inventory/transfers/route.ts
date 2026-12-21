import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, authorizeInventoryOperation } from "@/lib/authorization";
import { inventoryPermissions } from "@/lib/authorization-policy";
import { isValidUuid } from "@/domains/inventory/ledger-core";
import {
  cancelStockTransfer,
  createStockTransfer,
  dispatchStockTransfer,
  listStockTransfers,
  receiveStockTransfer,
} from "@/domains/inventory/transfer.service";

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
    permission: inventoryPermissions.transfersRead,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  const data = await listStockTransfers(organizationId, locationId);
  return NextResponse.json(data);
}

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CREATE"),
    organizationId: z.string().uuid(),
    fromLocationId: z.string().uuid(),
    toLocationId: z.string().uuid(),
    notes: z.string().max(400).nullable().optional(),
    lines: z
      .array(
        z.object({
          fromVendorItemId: z.string().uuid(),
          requestedQty: z.number().positive(),
          notes: z.string().nullable().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    action: z.literal("DISPATCH"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    transferId: z.string().uuid(),
    dispatchedQtys: z.record(z.string(), z.number().nonnegative()).optional(),
  }),
  z.object({
    action: z.literal("RECEIVE"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    transferId: z.string().uuid(),
    receivedQtys: z.record(z.string(), z.number().nonnegative()).optional(),
  }),
  z.object({
    action: z.literal("CANCEL"),
    organizationId: z.string().uuid(),
    locationId: z.string().uuid(),
    transferId: z.string().uuid(),
  }),
]);

export async function POST(req: NextRequest) {
  const actor = await requireAuthenticatedUser(req);
  if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transfer payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const p = parsed.data;
  const authLoc = p.action === "CREATE" ? p.fromLocationId : p.locationId;
  const perm = p.action === "CREATE" ? inventoryPermissions.transfersCreate : inventoryPermissions.transfersUpdate;
  const allowed = await authorizeInventoryOperation({
    userId: actor.id,
    organizationId: p.organizationId,
    locationId: authLoc,
    permission: perm,
  });
  if (!allowed) return NextResponse.json({ error: "Access denied" }, { status: 403 });

  try {
    if (p.action === "CREATE") {
      const transfer = await createStockTransfer({
        organizationId: p.organizationId,
        fromLocationId: p.fromLocationId,
        toLocationId: p.toLocationId,
        userId: actor.id,
        notes: p.notes,
        lines: p.lines,
      });
      return NextResponse.json({ success: true, transfer }, { status: 201 });
    }
    if (p.action === "DISPATCH") {
      const transfer = await dispatchStockTransfer({
        organizationId: p.organizationId,
        transferId: p.transferId,
        userId: actor.id,
        dispatchedQtys: p.dispatchedQtys,
      });
      return NextResponse.json({ success: true, transfer });
    }
    if (p.action === "RECEIVE") {
      const transfer = await receiveStockTransfer({
        organizationId: p.organizationId,
        transferId: p.transferId,
        userId: actor.id,
        receivedQtys: p.receivedQtys,
      });
      return NextResponse.json({ success: true, transfer });
    }
    const transfer = await cancelStockTransfer(p.organizationId, p.transferId);
    return NextResponse.json({ success: true, transfer });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Transfer action failed" },
      { status: 400 },
    );
  }
}
