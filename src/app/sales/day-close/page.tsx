import React from "react";
import { DayCloseClient } from "./DayCloseClient";
import { KalkiPageHeader } from "@/components/ui/KalkiPageHeader";

export const metadata = {
  title: "End of Day Close | Kalki BOS",
};

export default function DayClosePage() {
  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "0.5rem 1.25rem" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "0.75rem", marginBottom: "0.5rem" }}>
        <h1 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0, color: "#0f172a" }}>End of Day Close</h1>
        <span style={{ fontSize: "0.78rem", color: "#64748b" }}>Perform blind cash declarations and lock the daily financial summary.</span>
      </div>
      <DayCloseClient />
    </div>
  );
}
