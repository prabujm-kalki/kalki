import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import { executeApprovalAction } from "@/domains/platform/approvals.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json();
    const result = await executeApprovalAction(actor, body);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status =
        error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error("Approval action error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
