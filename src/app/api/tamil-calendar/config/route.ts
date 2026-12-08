import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  calendarDemandConfig,
  DEFAULT_CALENDAR_DEMAND_CONFIG,
} from "@/db/schema/tamilCalendar";
import { eq } from "drizzle-orm";
import { z } from "zod";

const configUpdateSchema = z.object({
  allowedWeekdays: z.array(z.number().int().min(0).max(6)).optional(),
  excludedTamilMonths: z.array(z.string()).optional(),
  auspiciousThithis: z.array(z.string()).optional(),
  auspiciousNakshatrams: z.array(z.string()).optional(),
  peakTamilMonths: z.array(z.string()).optional(),
  lowTamilMonths: z.array(z.string()).optional(),
  valarpiraiMuhurthamWeight: z.number().int().min(0).max(100).optional(),
  theipiraiMuhurthamWeight: z.number().int().min(0).max(100).optional(),
  weekendWeight: z.number().int().min(0).max(100).optional(),
  peakTamilMonthWeight: z.number().int().min(0).max(100).optional(),
  lowTamilMonthPenalty: z.number().int().min(-100).max(0).optional(),
  festivalWeight: z.number().int().min(0).max(100).optional(),
  peakThreshold: z.number().int().min(0).max(100).optional(),
  highThreshold: z.number().int().min(0).max(100).optional(),
  mediumThreshold: z.number().int().min(0).max(100).optional(),
});

export async function GET() {
  try {
    const rows = await db.select().from(calendarDemandConfig).limit(1);
    if (rows.length === 0) {
      const [inserted] = await db
        .insert(calendarDemandConfig)
        .values({ ...DEFAULT_CALENDAR_DEMAND_CONFIG })
        .returning();
      return NextResponse.json({ success: true, data: inserted });
    }
    return NextResponse.json({ success: true, data: rows[0] });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to load config";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = configUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const existing = await db.select().from(calendarDemandConfig).limit(1);
    if (existing.length === 0) {
      const [inserted] = await db
        .insert(calendarDemandConfig)
        .values({ ...DEFAULT_CALENDAR_DEMAND_CONFIG, ...parsed.data })
        .returning();
      return NextResponse.json({ success: true, data: inserted });
    }

    const [updated] = await db
      .update(calendarDemandConfig)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(calendarDemandConfig.id, existing[0].id))
      .returning();

    return NextResponse.json({ success: true, data: updated });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to update config";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
