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
    from?: string;
    to?: string;
  }>;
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

  const now = new Date();
  const defaultFrom = new Date(now);
  defaultFrom.setDate(defaultFrom.getDate() - 30);

  const fromDate = searchParams.from ? new Date(`${searchParams.from}T00:00:00.000Z`) : defaultFrom;
  const toDate = searchParams.to ? new Date(`${searchParams.to}T23:59:59.999Z`) : now;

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

  return <FeedbackReportsClient calls={calls} attempts={attempts} />;
}
