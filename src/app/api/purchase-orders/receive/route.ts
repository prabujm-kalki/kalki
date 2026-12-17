import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import { InventoryServiceError, receivePurchaseOrder } from "@/domains/inventory/service";

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

    const body = await request.json();
    const result = await receivePurchaseOrder(actor, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof InventoryServiceError) {
      const status = error.code === "ACCESS_DENIED" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
