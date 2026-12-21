import React from "react";
import { EodStockCloseClient } from "./EodStockCloseClient";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getSessionContext } from "@/domains/session/service";

export const metadata = {
  title: "EOD Stock Close | Kalki BOS",
};

export default async function EodStockClosePage({
  searchParams,
}: {
  searchParams: Promise<{ organizationId?: string; locationId?: string }>;
}) {
  const sp = await searchParams;
  const session = await auth.api.getSession({ headers: await headers() });
  const context = session?.user ? await getSessionContext(session.user) : null;
  const activeScope = context?.scopes?.[0];
  const organizationId = sp.organizationId || activeScope?.organizationId || "";
  const locationId = sp.locationId || activeScope?.locationId || "";

  return (
    <div style={{ maxWidth: "900px", margin: "0 auto", padding: "0.5rem 0.75rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: "0.75rem",
          marginBottom: "0.75rem",
        }}
      >
        <h1 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0, color: "#0f172a" }}>
          EOD Stock Close
        </h1>
        <span style={{ fontSize: "0.78rem", color: "#64748b" }}>
          Assign the responsible person and submit end-of-day closing stock to feed the PO Queue.
        </span>
      </div>

      {organizationId && locationId ? (
        <>
          <div
            style={{
              padding: "0.65rem 0.9rem",
              marginBottom: "0.75rem",
              borderRadius: "8px",
              background: "#eff6ff",
              border: "1px solid #bfdbfe",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.5rem",
              flexWrap: "wrap",
              fontSize: "0.8rem",
              color: "#1e40af",
            }}
          >
            <span>
              <strong>New:</strong> Enter EOD Closing Stock with automatic <strong>Expected vs Actual Variance Report</strong> (Raw + Direct 1:1).
            </span>
            <a
              href={`/inventory/eod-count?organizationId=${encodeURIComponent(organizationId)}&locationId=${encodeURIComponent(locationId)}`}
              style={{ fontWeight: 700, color: "#1d4ed8", textDecoration: "none", whiteSpace: "nowrap" }}
            >
              Open Unified EOD Count →
            </a>
          </div>
          <EodStockCloseClient
            organizationId={organizationId}
            locationId={locationId}
          />
        </>
      ) : (
        <div className="card" style={{ padding: "1.5rem", color: "#64748b" }}>
          No active location scope found. Please select a location.
        </div>
      )}
    </div>
  );
}
