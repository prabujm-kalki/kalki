import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  listSalesTargetProgress,
  upsertSalesTarget,
} from "@/domains/platform/phase5-crm-hr.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const data = await listSalesTargetProgress(actor, {
      organizationId: url.searchParams.get("organizationId") ?? "",
      locationId: url.searchParams.get("locationId") ?? "",
      periodMonth: url.searchParams.get("periodMonth") ?? undefined,
    });
    return NextResponse.json(data);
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
    const target = await upsertSalesTarget(actor, body);
    return NextResponse.json({ target }, { status: 201 });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
