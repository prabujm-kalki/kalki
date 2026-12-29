"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, Unlock, Plus } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";

export function PeriodLockPanel() {
  const { selected } = useSessionView();
  const [periods, setPeriods] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadPeriods = useCallback(async () => {
    if (!selected) return;
    try {
      const res = await apiGet<{ periods: any[] }>(
        `/api/finance/periods?organizationId=${selected.organizationId}`,
      );
      setPeriods(res.periods || []);
    } catch {
      // Ignore if user lacks read permission
    }
  }, [selected]);

  useEffect(() => {
    loadPeriods();
  }, [loadPeriods]);

  async function handleCreate() {
    if (!selected || !name.trim() || !startDate || !endDate) return;
    setError(null);
    try {
      await apiPost("/api/finance/periods", {
        organizationId: selected.organizationId,
        name: name.trim(),
        startDate,
        endDate,
      });
      setName("");
      setStartDate("");
      setEndDate("");
      await loadPeriods();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create period");
    }
  }

  async function updateStatus(periodId: string, status: "OPEN" | "SOFT_LOCKED" | "CLOSED") {
    if (!selected) return;
    setError(null);
    try {
      const resp = await fetch("/api/finance/periods", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          periodId,
          status,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || "Update failed");
      }
      await loadPeriods();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  }

  if (!selected) return null;

  return (
    <div className="card" style={{ padding: "16px", marginTop: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a" }}>
        Accounting Period Locking
      </h3>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Period name (e.g. FY26 Dec)"
          style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
        />
        <button
          type="button"
          onClick={handleCreate}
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
          <Plus size={14} /> Add Period
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {periods.map((p) => (
          <div
            key={p.id}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                {p.startDate} to {p.endDate} • Status: <strong>{p.status}</strong>
              </div>
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              {p.status !== "CLOSED" ? (
                <button
                  type="button"
                  onClick={() => updateStatus(p.id, "CLOSED")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    border: "1px solid #fecaca",
                    backgroundColor: "#fef2f2",
                    color: "#dc2626",
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <Lock size={13} /> Close Period
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => updateStatus(p.id, "OPEN")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <Unlock size={13} /> Reopen
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
