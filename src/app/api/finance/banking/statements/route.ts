import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  autoMatchBankLines,
  importBankStatementLines,
  listBankStatementLines,
  reconcileBankLine,
} from "@/domains/finance/period-and-recon.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const lines = await listBankStatementLines(actor, {
      organizationId: url.searchParams.get("organizationId") ?? "",
      locationId: url.searchParams.get("locationId") ?? "",
    });
    return NextResponse.json({ lines });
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

    if (body.action === "AUTO_MATCH") {
      const res = await autoMatchBankLines(actor, body);
      return NextResponse.json(res);
    }
    if (body.action === "RECONCILE") {
      const line = await reconcileBankLine(actor, body);
      return NextResponse.json({ line });
    }
    const res = await importBankStatementLines(actor, body);
    return NextResponse.json(res, { status: 201 });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
