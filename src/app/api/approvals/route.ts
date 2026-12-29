import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import { getPendingApprovals } from "@/domains/platform/approvals.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const url = new URL(request.url);
    const organizationId = url.searchParams.get("organizationId") ?? "";
    const locationId = url.searchParams.get("locationId") ?? "";
    const category = url.searchParams.get("category");

    const data = await getPendingApprovals(actor, {
      organizationId,
      locationId,
      category,
    });
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status =
        error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("Approvals inbox error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
