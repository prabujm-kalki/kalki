import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/authorization";
import {
  createMarketingSegment,
  listMarketingSegments,
} from "@/domains/marketing/segmentService";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId");
    const locationId = searchParams.get("locationId");
    const includeCounts = searchParams.get("includeCounts") === "true";

    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    const segments = await listMarketingSegments({
      organizationId,
      locationId,
      includeCounts,
    });

    return NextResponse.json({ success: true, data: segments });
  } catch (err: any) {
    console.error("[Marketing Segments GET Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to fetch segments" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { organizationId, locationId, name, description, rules } = body || {};

    if (!organizationId || !name) {
      return NextResponse.json(
        { error: "organizationId and name are required" },
        { status: 400 }
      );
    }

    const result = await createMarketingSegment({
      organizationId,
      locationId,
      name,
      description,
      rules: rules || {},
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch (err: any) {
    console.error("[Marketing Segments POST Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to create segment" },
      { status: 500 }
    );
  }
}
