import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { syncTamilCalendarRange } from "@/services/tamilCalendarSync";

const syncSchema = z.object({
  startYear: z.number().int().min(2000).max(2100).default(2026),
  endYear: z.number().int().min(2000).max(2100).default(2036),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = syncSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { startYear, endYear } = parsed.data;
    if (endYear < startYear) {
      return NextResponse.json(
        { success: false, error: "endYear must be >= startYear" },
        { status: 400 }
      );
    }

    const result = await syncTamilCalendarRange(startYear, endYear);
    return NextResponse.json({ success: true, data: result });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to sync Tamil calendar";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
