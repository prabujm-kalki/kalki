"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, ArrowRight, Phone, Calendar } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import { DEAL_STAGES, type DealStage } from "@/domains/platform/crm-constants";

export function DealPipelineKanban() {
  const { selected } = useSessionView();
  const [deals, setDeals] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [expectedValue, setExpectedValue] = useState("");
  const [expectedCloseDate, setExpectedCloseDate] = useState("");
  const [stage, setStage] = useState<DealStage>("NEW");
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
        contactPhone: contactPhone.trim() || undefined,
        expectedValue: Number(expectedValue || 0),
        expectedCloseDate: expectedCloseDate || undefined,
        stage,
      });
      setTitle("");
      setCustomerName("");
      setContactPhone("");
      setExpectedValue("");
      setExpectedCloseDate("");
      setStage("NEW");
      await loadDeals();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create deal");
    }
  }

  async function moveStage(dealId: string, nextStage: DealStage) {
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
          stage: nextStage,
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

  const totalOpenValue = deals
    .filter((d) => d.stage !== "LOST")
    .reduce((sum, d) => sum + Number(d.expectedValue || 0), 0);

  return (
    <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Sales Deal Pipeline (Kanban)
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
          </p>
        </div>
        <div style={{ textAlign: "right" }}>
          <span style={{ fontSize: "0.75rem", color: "#64748b", display: "block" }}>Active Pipeline Value</span>
          <strong style={{ fontSize: "1.1rem", color: "#16a34a" }}>
            ₹{totalOpenValue.toLocaleString("en-IN")}
          </strong>
        </div>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}

      {/* Quick-Create Deal Form */}
      <form
        onSubmit={handleCreate}
        className="card"
        style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: "10px" }}
      >
        <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "#0f172a" }}>Quick-Create Deal</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Deal title..."
            style={{ flex: "1.5 1 180px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Customer / Company..."
            style={{ flex: "1.2 1 160px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="text"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            placeholder="Phone (optional)"
            style={{ width: "135px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="number"
            value={expectedValue}
            onChange={(e) => setExpectedValue(e.target.value)}
            placeholder="Value (₹)"
            style={{ width: "120px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <input
            type="date"
            value={expectedCloseDate}
            onChange={(e) => setExpectedCloseDate(e.target.value)}
            title="Expected close date"
            style={{ width: "145px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value as DealStage)}
            style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          >
            {DEAL_STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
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
        </div>
      </form>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "12px",
        }}
      >
        {DEAL_STAGES.map((colStage) => {
          const stageDeals = deals.filter((d) => d.stage === colStage);
          const nextStageIdx = DEAL_STAGES.indexOf(colStage) + 1;
          const nextStage = nextStageIdx < DEAL_STAGES.length ? DEAL_STAGES[nextStageIdx] : null;
          return (
            <div
              key={colStage}
              className="card"
              style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px", backgroundColor: "#f8fafc" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: "0.85rem", color: "#0f172a" }}>{colStage}</strong>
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
                  {d.contactPhone && (
                    <div style={{ fontSize: "0.74rem", color: "#64748b", display: "flex", alignItems: "center", gap: "4px" }}>
                      <Phone size={11} /> {d.contactPhone}
                    </div>
                  )}
                  {d.expectedCloseDate && (
                    <div style={{ fontSize: "0.74rem", color: "#64748b", display: "flex", alignItems: "center", gap: "4px" }}>
                      <Calendar size={11} /> Close: {String(d.expectedCloseDate).slice(0, 10)}
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8rem" }}>
                    <strong>₹{Number(d.expectedValue || 0).toLocaleString("en-IN")}</strong>
                    <span style={{ color: "#475569" }}>{d.probability}%</span>
                  </div>
                  <select
                    value={d.stage}
                    onChange={(e) => moveStage(d.id, e.target.value as DealStage)}
                    style={{
                      padding: "4px 6px",
                      borderRadius: "6px",
                      border: "1px solid #e2e8f0",
                      backgroundColor: "#f8fafc",
                      fontSize: "0.74rem",
                    }}
                  >
                    {DEAL_STAGES.map((s) => (
                      <option key={s} value={s}>
                        Stage: {s}
                      </option>
                    ))}
                  </select>
                  {nextStage && colStage !== "WON" && colStage !== "LOST" && (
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
