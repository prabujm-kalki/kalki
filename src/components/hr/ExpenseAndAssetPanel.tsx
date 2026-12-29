"use client";

import { useCallback, useEffect, useState } from "react";
import { Receipt, Laptop, CheckCircle2 } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";

export function ExpenseAndAssetPanel() {
  const { selected } = useSessionView();
  const [claims, setClaims] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [cRes, aRes] = await Promise.all([
        apiGet<{ claims: any[] }>(`/api/hr/expenses?${qs}`),
        apiGet<{ assets: any[] }>(`/api/hr/assets?${qs}`).catch(() => ({ assets: [] })),
      ]);
      setClaims(cRes.claims || []);
      setAssets(aRes.assets || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load expenses/assets");
    }
  }, [selected]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function reviewClaim(claimId: string, action: "APPROVE" | "REJECT") {
    if (!selected) return;
    setError(null);
    try {
      const resp = await fetch("/api/hr/expenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          claimId,
          action,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || "Action failed");
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to review claim");
    }
  }

  if (!selected) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Expense Claims & Employee Assets
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
          </p>
        </div>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}

      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
          <Receipt size={18} /> Expense Claims
        </h3>
        {claims.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No expense claims yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {claims.map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {c.employeeName} — {c.category}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#64748b" }}>
                    {c.expenseDate} • {c.description} • Status: <strong>{c.status}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <strong>₹{c.amount}</strong>
                  {c.status === "PENDING" && (
                    <button
                      type="button"
                      onClick={() => reviewClaim(c.id, "APPROVE")}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "5px 10px",
                        borderRadius: "6px",
                        border: "none",
                        backgroundColor: "#16a34a",
                        color: "#ffffff",
                        fontSize: "0.78rem",
                        cursor: "pointer",
                      }}
                    >
                      <CheckCircle2 size={13} /> Approve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
          <Laptop size={18} /> Assigned Employee Assets
        </h3>
        {assets.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No assets assigned.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {assets.map((a) => (
              <div
                key={a.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <strong>{a.assetName}</strong> ({a.assetTag})
                </div>
                <span style={{ fontSize: "0.8rem", color: a.returnedAt ? "#16a34a" : "#d97706" }}>
                  {a.returnedAt ? "Returned" : "Issued"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
