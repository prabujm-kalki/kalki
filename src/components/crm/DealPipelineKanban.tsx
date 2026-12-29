"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, ArrowRight } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import { DEAL_STAGES, type DealStage } from "@/domains/platform/phase5-crm-hr.service";

export function DealPipelineKanban() {
  const { selected } = useSessionView();
  const [deals, setDeals] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [expectedValue, setExpectedValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadDeals = useCallback(async () => {
    if (!selected) return;
    try {
      const res = await apiGet<{ deals: any[] }>(
        `/api/crm/deals?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
      );
      setDeals(res.deals || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pipeline");
    }
  }, [selected]);

  useEffect(() => {
    loadDeals();
  }, [loadDeals]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !title.trim() || !customerName.trim()) return;
    setError(null);
    try {
      await apiPost("/api/crm/deals", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        title: title.trim(),
        customerName: customerName.trim(),
        expectedValue: Number(expectedValue || 0),
      });
      setTitle("");
      setCustomerName("");
      setExpectedValue("");
      await loadDeals();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create deal");
    }
  }

  async function moveStage(dealId: string, stage: DealStage) {
    if (!selected) return;
    setError(null);
    try {
      const resp = await fetch("/api/crm/deals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          dealId,
          stage,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || "Move failed");
      }
      await loadDeals();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to move deal");
    }
  }

  if (!selected) {
    return (
      <div className="card" style={{ padding: "24px" }}>
        <StatusMessage tone="loading">Select a location to view CRM Pipeline.</StatusMessage>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Sales Pipeline (Kanban)
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
          </p>
        </div>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}

      <form
        onSubmit={handleCreate}
        className="card"
        style={{ padding: "12px 16px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Deal title..."
          style={{ flex: 1, minWidth: "180px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <input
          type="text"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="Customer / Company..."
          style={{ flex: 1, minWidth: "180px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <input
          type="number"
          value={expectedValue}
          onChange={(e) => setExpectedValue(e.target.value)}
          placeholder="Value (₹)"
          style={{ width: "130px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <button
          type="submit"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 14px",
            borderRadius: "6px",
            border: "none",
            backgroundColor: "#2563eb",
            color: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Plus size={14} /> Add Deal
        </button>
      </form>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "12px",
        }}
      >
        {DEAL_STAGES.map((stage) => {
          const stageDeals = deals.filter((d) => d.stage === stage);
          const nextStageIdx = DEAL_STAGES.indexOf(stage) + 1;
          const nextStage = nextStageIdx < DEAL_STAGES.length ? DEAL_STAGES[nextStageIdx] : null;
          return (
            <div
              key={stage}
              className="card"
              style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px", backgroundColor: "#f8fafc" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: "0.85rem", color: "#0f172a" }}>{stage}</strong>
                <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: "999px", backgroundColor: "#e2e8f0" }}>
                  {stageDeals.length}
                </span>
              </div>

              {stageDeals.map((d) => (
                <div
                  key={d.id}
                  style={{
                    padding: "10px",
                    borderRadius: "8px",
                    border: "1px solid #e2e8f0",
                    backgroundColor: "#ffffff",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{d.title}</div>
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>{d.customerName}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8rem" }}>
                    <strong>₹{Number(d.expectedValue || 0).toLocaleString("en-IN")}</strong>
                    <span style={{ color: "#475569" }}>{d.probability}%</span>
                  </div>
                  {nextStage && stage !== "WON" && stage !== "LOST" && (
                    <button
                      type="button"
                      onClick={() => moveStage(d.id, nextStage)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "4px",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#f8fafc",
                        fontSize: "0.74rem",
                        cursor: "pointer",
                      }}
                    >
                      Move to {nextStage} <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
