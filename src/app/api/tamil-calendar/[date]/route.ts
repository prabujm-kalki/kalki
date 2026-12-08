import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  tamilCalendarDays,
  calendarDemandConfig,
  DEFAULT_CALENDAR_DEMAND_CONFIG,
} from "@/db/schema/tamilCalendar";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  calculateDemandPrediction,
  PakshamType,
} from "@/services/tamilCalendarEngine";

const patchSchema = z.object({
  isMuhurtham: z.boolean().optional(),
  muhurthamType: z.enum(["valarpirai", "theipirai"]).nullable().optional(),
  isFestival: z.boolean().optional(),
  festivalNameEn: z.string().max(160).nullable().optional(),
  festivalNameTa: z.string().max(160).nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ date: string }> }
) {
  try {
    const { date } = await context.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select()
      .from(tamilCalendarDays)
      .where(eq(tamilCalendarDays.gregorianDate, date))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Calendar date not found. Run sync first." },
        { status: 404 }
      );
    }

    const configRows = await db.select().from(calendarDemandConfig).limit(1);
    const config = configRows[0] ?? DEFAULT_CALENDAR_DEMAND_CONFIG;

    const nextIsMuhurtham =
      parsed.data.isMuhurtham !== undefined
        ? parsed.data.isMuhurtham
        : existing.isMuhurtham;
    const nextMuhurthamType = nextIsMuhurtham
      ? parsed.data.muhurthamType !== undefined
        ? parsed.data.muhurthamType
        : existing.muhurthamType || (existing.paksham as PakshamType)
      : null;
    const nextIsFestival =
      parsed.data.isFestival !== undefined
        ? parsed.data.isFestival
        : existing.isFestival;
    const nextFestivalEn =
      parsed.data.festivalNameEn !== undefined
        ? parsed.data.festivalNameEn
        : existing.festivalNameEn;
    const nextFestivalTa =
      parsed.data.festivalNameTa !== undefined
        ? parsed.data.festivalNameTa
        : existing.festivalNameTa;

    const [y, m, d] = date.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

    const demand = calculateDemandPrediction(
      {
        weekday,
        tamilMonth: existing.tamilMonth,
        isMuhurtham: nextIsMuhurtham,
        muhurthamType: nextMuhurthamType as PakshamType | null,
        isFestival: nextIsFestival,
        festivalNameEn: nextFestivalEn,
      },
      config
    );

    const [updated] = await db
      .update(tamilCalendarDays)
      .set({
        isMuhurtham: nextIsMuhurtham,
        muhurthamType: nextMuhurthamType,
        isFestival: nextIsFestival,
        festivalNameEn: nextFestivalEn,
        festivalNameTa: nextFestivalTa,
        isManualOverride: true,
        demandScore: demand.demandScore,
        demandTier: demand.demandTier,
        demandReasons: demand.demandReasons,
        updatedAt: new Date(),
      })
      .where(eq(tamilCalendarDays.gregorianDate, date))
      .returning();

    return NextResponse.json({ success: true, data: updated });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to update calendar day";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
