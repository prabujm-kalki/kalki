"use client";

import { useCallback, useEffect, useState } from "react";
import { Target, Plus } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";

export function SalesTargetWidget() {
  const { session, selected } = useSessionView();
  const [periodMonth, setPeriodMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<{
    targets: any[];
    summary: { totalTarget: number; totalWonDeals: number; totalLocationSales: number; overallAttainmentPct: number };
  } | null>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [commissionPct, setCommissionPct] = useState("2");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canManage = Boolean(
    session?.isOwner ||
      selected?.permissions?.includes("sales.orders:write") ||
      selected?.permissions?.includes("crm.customers:write"),
  );

  const loadTargets = useCallback(async () => {
    if (!selected) return;
    try {
      const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}&periodMonth=${periodMonth}`;
      const res = await apiGet<any>(`/api/crm/targets?${qs}`);
      setData(res);
    } catch {
      // Ignore if user lacks permission
    }
  }, [selected, periodMonth]);

  useEffect(() => {
    loadTargets();
  }, [loadTargets]);

  useEffect(() => {
    if (!selected || !showForm || employees.length > 0) return;
    apiGet<{ employees: any[] }>(
      `/api/employees?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
    )
      .then((res) => setEmployees(res.employees || []))
      .catch(() => {});
  }, [selected, showForm, employees.length]);

  async function handleSaveTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !employeeId || !targetAmount) return;
    setSaving(true);
    setError(null);
    try {
      await apiPost("/api/crm/targets", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        employeeId,
        periodMonth,
        targetAmount: Number(targetAmount),
        commissionPct: Number(commissionPct || 0),
      });
      setTargetAmount("");
      setShowForm(false);
      await loadTargets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save target");
    } finally {
      setSaving(false);
    }
  }

  if (!selected) return null;

  const targets = data?.targets || [];
  const summary = data?.summary || {
    totalTarget: 0,
    totalWonDeals: 0,
    totalLocationSales: 0,
    overallAttainmentPct: 0,
  };

  return (
    <div
      className="card"
      style={{
        padding: "1.25rem 1.5rem",
        borderRadius: "0.625rem",
        backgroundColor: "#ffffff",
        border: "1px solid #e2e8f0",
        boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Target size={18} color="#2563eb" />
          <h3 style={{ fontSize: "1rem", fontWeight: 600, margin: 0 }}>Sales Target vs. Achieved</h3>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <input
            type="month"
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value)}
            style={{ padding: "4px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.8rem" }}
          />
          {canManage && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "5px 10px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#2563eb",
                color: "#ffffff",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <Plus size={13} /> Set Target
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: "10px", padding: "8px 10px", borderRadius: "6px", backgroundColor: "#fef2f2", color: "#dc2626", fontSize: "0.8rem" }}>
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSaveTarget}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px",
            marginBottom: "12px",
            padding: "10px",
            borderRadius: "8px",
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
          }}
        >
          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            style={{ flex: "1.2 1 160px", padding: "6px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.82rem" }}
          >
            <option value="">Select Employee...</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.person?.displayName || emp.employeeCode}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            value={targetAmount}
            onChange={(e) => setTargetAmount(e.target.value)}
            placeholder="Target Amount (₹)"
            style={{ width: "145px", padding: "6px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.82rem" }}
          />
          <input
            type="number"
            min="0"
            step="0.1"
            value={commissionPct}
            onChange={(e) => setCommissionPct(e.target.value)}
            placeholder="Comm %"
            style={{ width: "90px", padding: "6px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.82rem" }}
          />
          <button
            type="submit"
            disabled={saving}
            style={{
              padding: "6px 12px",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#0f172a",
              color: "#ffffff",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </form>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", marginBottom: "12px", fontSize: "0.8rem", color: "#475569" }}>
        <span>Total Target: <strong style={{ color: "#0f172a" }}>₹{summary.totalTarget.toLocaleString("en-IN")}</strong></span>
        <span>Won Deals: <strong style={{ color: "#16a34a" }}>₹{summary.totalWonDeals.toLocaleString("en-IN")}</strong></span>
        <span>Branch Sales ({periodMonth}): <strong style={{ color: "#2563eb" }}>₹{summary.totalLocationSales.toLocaleString("en-IN")}</strong></span>
      </div>

      {targets.length === 0 ? (
        <div style={{ fontSize: "0.82rem", color: "#64748b", padding: "8px 0" }}>
          No sales targets configured for {periodMonth}. Click &ldquo;Set Target&rdquo; to assign monthly targets.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {targets.map((t) => {
            const pct = Math.min(100, Math.max(0, t.attainmentPct));
            return (
              <div key={t.id} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                  <span style={{ fontWeight: 600, color: "#0f172a" }}>
                    {t.employeeName} ({t.employeeCode})
                  </span>
                  <span style={{ color: "#475569" }}>
                    ₹{Number(t.achievedAmount).toLocaleString("en-IN")} / ₹{Number(t.targetAmount).toLocaleString("en-IN")} ({t.attainmentPct}%)
                    {t.commissionPct > 0 && ` • Est. Comm: ₹${Number(t.estimatedCommission).toLocaleString("en-IN")}`}
                  </span>
                </div>
                <div style={{ height: "7px", borderRadius: "999px", backgroundColor: "#e2e8f0", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      borderRadius: "999px",
                      backgroundColor: pct >= 100 ? "#16a34a" : pct >= 50 ? "#2563eb" : "#f59e0b",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
