import React from "react";
import { db } from "@/db";
import { feedbackCalls, feedbackCallAttempts, authUsers } from "@/db/schema";
import { eq, and, gte, lte, desc } from "drizzle-orm";
import FeedbackReportsClient from "./FeedbackReportsClient";
import "../../crm.css";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    organizationId?: string;
    locationId?: string;
    range?: string;
    from?: string;
    to?: string;
  }>;
}

function computeDateRange(range: string, fromParam?: string, toParam?: string) {
  const now = new Date();
  const toDate = toParam ? new Date(`${toParam}T23:59:59.999Z`) : new Date(now);
  if (fromParam) {
    return { fromDate: new Date(`${fromParam}T00:00:00.000Z`), toDate };
  }

  const fromDate = new Date(now);
  fromDate.setHours(0, 0, 0, 0);

  switch (range) {
    case "today":
      break;
    case "this_week": {
      const day = fromDate.getDay();
      const diff = day === 0 ? 6 : day - 1; // Monday start
      fromDate.setDate(fromDate.getDate() - diff);
      break;
    }
    case "last_week": {
      const day = fromDate.getDay();
      const diff = day === 0 ? 6 : day - 1;
      fromDate.setDate(fromDate.getDate() - diff - 7);
      const endOfLastWeek = new Date(fromDate);
      endOfLastWeek.setDate(endOfLastWeek.getDate() + 6);
      endOfLastWeek.setHours(23, 59, 59, 999);
      return { fromDate, toDate: endOfLastWeek };
    }
    case "last_15_days":
      fromDate.setDate(fromDate.getDate() - 15);
      break;
    case "last_month":
      fromDate.setMonth(fromDate.getMonth() - 1);
      break;
    case "last_3_months":
      fromDate.setMonth(fromDate.getMonth() - 3);
      break;
    case "last_6_months":
      fromDate.setMonth(fromDate.getMonth() - 6);
      break;
    default:
      fromDate.setDate(fromDate.getDate() - 30);
      break;
  }

  return { fromDate, toDate };
}

export default async function FeedbackReportsPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const organizationId = searchParams.organizationId || "";
  const locationId = searchParams.locationId;

  if (!organizationId) {
    return (
      <div className="crm-container" style={{ padding: "2rem" }}>
        <p style={{ color: "#64748b" }}>Please select an organization from the top bar.</p>
      </div>
    );
  }

  const activeRange = searchParams.range || "this_week";
  const { fromDate, toDate } = computeDateRange(activeRange, searchParams.from, searchParams.to);

  const callConditions = [
    eq(feedbackCalls.organizationId, organizationId),
    gte(feedbackCalls.createdAt, fromDate),
    lte(feedbackCalls.createdAt, toDate),
  ];
  if (locationId && locationId !== "ALL") {
    callConditions.push(eq(feedbackCalls.locationId, locationId));
  }

  const calls = await db
    .select()
    .from(feedbackCalls)
    .where(and(...callConditions))
    .orderBy(desc(feedbackCalls.createdAt));

  const attempts = await db
    .select({
      calledByUserId: feedbackCallAttempts.calledByUserId,
      callerName: authUsers.name,
      disposition: feedbackCallAttempts.disposition,
    })
    .from(feedbackCallAttempts)
    .leftJoin(authUsers, eq(feedbackCallAttempts.calledByUserId, authUsers.id))
    .where(
      and(
        eq(feedbackCallAttempts.organizationId, organizationId),
        gte(feedbackCallAttempts.attemptedAt, fromDate),
        lte(feedbackCallAttempts.attemptedAt, toDate)
      )
    );

  return (
    <FeedbackReportsClient
      calls={calls}
      attempts={attempts}
      activeRange={activeRange}
      organizationId={organizationId}
      locationId={locationId || ""}
    />
  );
}
