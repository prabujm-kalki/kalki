import React from "react";
import { getFeedbackConfig } from "../actions";
import FeedbackSettingsClient from "./FeedbackSettingsClient";
import "../../crm.css";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    organizationId?: string;
    locationId?: string;
  }>;
}

export default async function FeedbackSettingsPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const organizationId = searchParams.organizationId || "";
  const locationId = searchParams.locationId && searchParams.locationId !== "ALL" ? searchParams.locationId : null;

  if (!organizationId) {
    return (
      <div className="crm-container" style={{ padding: "2rem" }}>
        <p style={{ color: "#64748b" }}>Please select an organization from the top bar.</p>
      </div>
    );
  }

  const config = await getFeedbackConfig(organizationId, locationId);

  return (
    <FeedbackSettingsClient
      organizationId={organizationId}
      locationId={locationId}
      initialConfig={{
        cooldownDays: config.cooldownDays,
        maxAttempts: config.maxAttempts,
        retryMode: (config.retryMode as "FIXED_SLOTS" | "ROLLING_DELAY") || "FIXED_SLOTS",
        retryDelayMinutes: config.retryDelayMinutes,
        fixedRoutineSlots: (config.fixedRoutineSlots as string[]) || ["10:30", "15:30"],
        autoExpireAtMidnight: config.autoExpireAtMidnight,
        escalationThreshold: config.escalationThreshold,
        positiveTags: (config.positiveTags as string[]) || [],
        negativeTags: (config.negativeTags as string[]) || [],
        googleReviewTemplateName: config.googleReviewTemplateName || "",
        fallbackFeedbackTemplateName: config.fallbackFeedbackTemplateName || "",
      }}
    />
  );
}
