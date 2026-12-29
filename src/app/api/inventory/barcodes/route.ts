import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  assignItemBarcode,
  autoGenerateBarcodeForItem,
  deleteItemBarcode,
  generateMissingBarcodes,
  listItemBarcodes,
  lookupItemByBarcode,
} from "@/domains/inventory/barcode-reorder.service";
import { PlatformServiceError } from "@/domains/platform/global-search.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const organizationId = url.searchParams.get("organizationId") ?? "";
    const locationId = url.searchParams.get("locationId") ?? "";
    const code = url.searchParams.get("code");

    if (code) {
      const item = await lookupItemByBarcode(actor, { organizationId, locationId, barcode: code });
      return NextResponse.json({ item });
    }
    const barcodes = await listItemBarcodes(actor, { organizationId, locationId });
    return NextResponse.json({ barcodes });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const body = await request.json();
    if (body?.action === "GENERATE_MISSING") {
      const result = await generateMissingBarcodes(actor, body);
      return NextResponse.json(result, { status: 201 });
    }
    if (body?.action === "AUTO_GENERATE") {
      const created = await autoGenerateBarcodeForItem(actor, body);
      return NextResponse.json({ barcode: created }, { status: 201 });
    }
    const created = await assignItemBarcode(actor, body);
    return NextResponse.json({ barcode: created }, { status: 201 });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await requireAuthenticatedUser(request);
    if (!actor) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const url = new URL(request.url);
    const organizationId = url.searchParams.get("organizationId") ?? "";
    const locationId = url.searchParams.get("locationId") ?? "";
    const barcodeId = url.searchParams.get("id") ?? "";
    const deleted = await deleteItemBarcode(actor, { organizationId, locationId, barcodeId });
    return NextResponse.json({ deleted });
  } catch (error) {
    if (error instanceof PlatformServiceError) {
      const status = error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
