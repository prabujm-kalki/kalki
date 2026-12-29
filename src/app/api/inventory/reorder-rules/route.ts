import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  evaluateAndGenerateAutoPOs,
  listReorderRules,
  upsertReorderRule,
} from "@/domains/inventory/barcode-reorder.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const rules = await listReorderRules(actor, {
      organizationId: url.searchParams.get("organizationId") ?? "",
      locationId: url.searchParams.get("locationId") ?? "",
    });
    return NextResponse.json({ rules });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.code === "FORBIDDEN" ? 403 : 400 });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const body = await request.json();

    if (body.action === "AUTO_GENERATE_POS") {
      const res = await evaluateAndGenerateAutoPOs(actor, body);
      return NextResponse.json(res);
    }
    const rule = await upsertReorderRule(actor, body);
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.code === "FORBIDDEN" ? 403 : 400 });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
