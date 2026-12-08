import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tamilCalendarDays } from "@/db/schema/tamilCalendar";
import { and, gte, lte, asc } from "drizzle-orm";

export async function GET(req: NextRequest) {
  try {
    const monthParam = req.nextUrl.searchParams.get("month"); // YYYY-MM
    if (!monthParam || !/^\d{4}-\d{2}$/.test(monthParam)) {
      return NextResponse.json(
        { success: false, error: "Invalid or missing month parameter (expected YYYY-MM)" },
        { status: 400 }
      );
    }

    const [yearStr, monStr] = monthParam.split("-");
    const year = Number(yearStr);
    const month = Number(monStr);
    const lastDay = new Date(year, month, 0).getDate();
    const startDate = `${monthParam}-01`;
    const endDate = `${monthParam}-${String(lastDay).padStart(2, "0")}`;

    const days = await db
      .select()
      .from(tamilCalendarDays)
      .where(
        and(
          gte(tamilCalendarDays.gregorianDate, startDate),
          lte(tamilCalendarDays.gregorianDate, endDate)
        )
      )
      .orderBy(asc(tamilCalendarDays.gregorianDate));

    return NextResponse.json({ success: true, data: days });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Failed to fetch Tamil calendar";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
