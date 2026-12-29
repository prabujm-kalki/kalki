"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle, ExternalLink, RefreshCw, Inbox } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import { KalkiModal } from "@/components/ui/KalkiModal";
import type { UnifiedApprovalItem } from "@/domains/platform/approvals.service";

type TabKey = "ALL" | "PURCHASING" | "HR_ATTENDANCE" | "PAYROLL" | "EXPENSES";

export function ApprovalsInboxClient() {
  const { selected } = useSessionView();
  const [tab, setTab] = useState<TabKey>("ALL");
  const [items, setItems] = useState<UnifiedApprovalItem[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    purchasing: 0,
    hrAttendance: 0,
    payroll: 0,
    expenses: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<UnifiedApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadApprovals = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        category: tab,
      });
      const data = await apiGet<{
        items: UnifiedApprovalItem[];
        counts: typeof counts;
      }>(`/api/approvals?${qs.toString()}`);
      setItems(data.items || []);
      setCounts(
        data.counts || { total: 0, purchasing: 0, hrAttendance: 0, payroll: 0, expenses: 0 },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load approvals");
    } finally {
      setLoading(false);
    }
  }, [selected, tab]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  async function handleAction(
    item: UnifiedApprovalItem,
    action: "APPROVE" | "REJECT",
    reason?: string,
  ) {
    if (!selected) return;
    setBusyId(item.id);
    setError(null);
    try {
      await apiPost("/api/approvals/action", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        itemType: item.itemType,
        itemId: item.id,
        action,
        reason,
      });
      setRejectTarget(null);
      setRejectReason("");
      await loadApprovals();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  if (!selected) {
    return (
      <div className="card" style={{ padding: "24px" }}>
        <StatusMessage tone="loading">
          Select an organization and location to view pending approvals.
        </StatusMessage>
      </div>
    );
  }

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: "ALL", label: "All Pending", count: counts.total },
    { key: "PURCHASING", label: "Purchasing", count: counts.purchasing },
    { key: "HR_ATTENDANCE", label: "HR & Leave", count: counts.hrAttendance },
    { key: "PAYROLL", label: "Payroll Advances", count: counts.payroll },
    { key: "EXPENSES", label: "Expense Claims", count: counts.expenses },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Unified Approval Inbox
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
          </p>
        </div>
        <button
          type="button"
          onClick={loadApprovals}
          disabled={loading}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 14px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            cursor: "pointer",
            fontSize: "0.85rem",
            fontWeight: 600,
            color: "#0f172a",
          }}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 14px",
                borderRadius: "8px",
                border: active ? "1px solid #2563eb" : "1px solid #e2e8f0",
                backgroundColor: active ? "#eff6ff" : "#ffffff",
                color: active ? "#1d4ed8" : "#334155",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
              }}
            >
              <span>{t.label}</span>
              <span
                style={{
                  fontSize: "0.75rem",
                  padding: "1px 7px",
                  borderRadius: "999px",
                  backgroundColor: active ? "#2563eb" : "#f1f5f9",
                  color: active ? "#ffffff" : "#475569",
                }}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}

      <div className="card" style={{ padding: "16px" }}>
        {loading ? (
          <StatusMessage tone="loading">Loading pending approvals...</StatusMessage>
        ) : items.length === 0 ? (
          <div
            style={{
              padding: "36px 16px",
              textAlign: "center",
              color: "#64748b",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Inbox size={32} color="#94a3b8" />
            <div style={{ fontWeight: 600, color: "#334155" }}>All caught up!</div>
            <div style={{ fontSize: "0.85rem" }}>
              No pending approvals in this category for {selected.locationName}.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {items.map((item) => (
              <div
                key={`${item.itemType}-${item.id}`}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  padding: "12px 14px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                }}
              >
                <div style={{ minWidth: "240px", flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span
                      style={{
                        fontSize: "0.7rem",
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: "999px",
                        backgroundColor: "#f1f5f9",
                        color: "#334155",
                      }}
                    >
                      {item.category.replace("_", " ")}
                    </span>
                    <span style={{ fontWeight: 600, color: "#0f172a", fontSize: "0.95rem" }}>
                      {item.title}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "4px" }}>
                    {item.subtitle}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700, color: "#0f172a", fontSize: "0.92rem" }}>
                    {item.amountOrDuration}
                  </span>

                  <Link
                    href={item.href}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "0.8rem",
                      color: "#2563eb",
                      textDecoration: "none",
                      fontWeight: 600,
                    }}
                  >
                    View <ExternalLink size={13} />
                  </Link>

                  {item.canAction && (
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleAction(item, "APPROVE")}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "6px 12px",
                          borderRadius: "6px",
                          border: "none",
                          backgroundColor: "#16a34a",
                          color: "#ffffff",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <CheckCircle2 size={14} /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => setRejectTarget(item)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "6px 12px",
                          borderRadius: "6px",
                          border: "1px solid #fecaca",
                          backgroundColor: "#fef2f2",
                          color: "#dc2626",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <XCircle size={14} /> Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <KalkiModal
        isOpen={Boolean(rejectTarget)}
        onClose={() => {
          setRejectTarget(null);
          setRejectReason("");
        }}
        title="Reject Request"
        subtitle={rejectTarget?.title}
        maxWidth="460px"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#334155" }}>
            Reason for rejection (optional)
          </label>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Enter reason..."
            style={{
              width: "100%",
              padding: "8px 10px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              fontSize: "0.9rem",
            }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button
              type="button"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason("");
              }}
              style={{
                padding: "8px 14px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!rejectTarget || busyId === rejectTarget?.id}
              onClick={() =>
                rejectTarget && handleAction(rejectTarget, "REJECT", rejectReason)
              }
              style={{
                padding: "8px 14px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#dc2626",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Confirm Reject
            </button>
          </div>
        </div>
      </KalkiModal>
    </div>
  );
}
