import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  assignEmployeeAsset,
  listEmployeeAssets,
  returnEmployeeAsset,
} from "@/domains/platform/phase5-crm-hr.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const assets = await listEmployeeAssets(actor, {
      organizationId: url.searchParams.get("organizationId") ?? "",
      locationId: url.searchParams.get("locationId") ?? "",
      employeeId: url.searchParams.get("employeeId") ?? undefined,
    });
    return NextResponse.json({ assets });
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
    const asset = await assignEmployeeAsset(actor, body);
    return NextResponse.json({ asset }, { status: 201 });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const body = await request.json();
    const asset = await returnEmployeeAsset(actor, body);
    return NextResponse.json({ asset });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
