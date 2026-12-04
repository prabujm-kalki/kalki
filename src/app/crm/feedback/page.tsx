import React from "react";
import { getFeedbackQueue, getFeedbackConfig } from "./actions";
import FeedbackDeskClient from "./FeedbackDeskClient";
import "../crm.css";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    organizationId?: string;
    locationId?: string;
  }>;
}

export default async function FeedbackDeskPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const organizationId = searchParams.organizationId || "";
  const locationId = searchParams.locationId || "";

  if (!organizationId || !locationId || locationId === "ALL") {
    return (
      <div className="crm-container" style={{ padding: "2rem" }}>
        <p style={{ color: "#64748b" }}>
          Please select an organization and a specific branch location from the top bar to open the Calling Desk.
        </p>
      </div>
    );
  }

  let queue: Awaited<ReturnType<typeof getFeedbackQueue>> | null = null;
  let config: Awaited<ReturnType<typeof getFeedbackConfig>> | null = null;
  let loadError: string | null = null;

  try {
    [queue, config] = await Promise.all([
      getFeedbackQueue(organizationId, locationId),
      getFeedbackConfig(organizationId, locationId),
    ]);
  } catch (err: any) {
    loadError = err?.message || "Failed to load feedback calling desk.";
  }

  if (loadError || !config || !queue) {
    return (
      <div className="crm-container" style={{ padding: "2rem" }}>
        <p style={{ color: "#dc2626", fontWeight: 500 }}>
          {loadError || "Unable to load feedback configuration."}
        </p>
      </div>
    );
  }

  return (
    <FeedbackDeskClient
      organizationId={organizationId}
      locationId={locationId}
      initialQueue={queue}
      positiveTags={(config.positiveTags as string[]) || []}
      negativeTags={(config.negativeTags as string[]) || []}
      maxAttempts={config.maxAttempts}
    />
  );
}
