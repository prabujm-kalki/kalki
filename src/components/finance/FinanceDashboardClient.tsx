"use client";

import React, { useState, useEffect } from "react";
import { Wallet, Landmark, TrendingUp, AlertCircle, FileText, ArrowUpRight, ArrowDownRight, RefreshCw, CheckCircle2 } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { getDashboardData } from "@/app/finance/actions";

export function FinanceDashboardClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = () => {
    if (!selected) return;
    setLoading(true);
    setError(null);
    getDashboardData(selected.organizationId, selected.locationId).then((res) => {
      if (res.success) {
        setData(res.data);
      } else {
        setError(res.error || "Failed to load dashboard data");
      }
      setLoading(false);
    });
  };

  useEffect(() => {
    loadData();
  }, [selected]);

  if (!selected) {
    return (
      <div className="kalki-main-content">
        <div className="kalki-section">
          <div className="kalki-section-content" style={{ textAlign: "center", padding: "40px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: "bold", margin: "0 0 8px 0" }}>No Context Selected</h2>
            <p style={{ color: "var(--kalki-text-secondary)", margin: 0 }}>Please select a valid Location context from the top navigation bar to view the Finance Dashboard.</p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="kalki-main-content">
        <div className="kalki-section">
          <div className="kalki-section-content" style={{ textAlign: "center", padding: "40px" }}>
            <AlertCircle size={48} style={{ color: "var(--kalki-danger)", margin: "0 auto 16px" }} />
            <h2 style={{ fontSize: "18px", fontWeight: "bold", margin: "0 0 8px 0" }}>Dashboard Error</h2>
            <p style={{ color: "var(--kalki-text-secondary)", margin: 0 }}>{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="kalki-main-content">
        <div className="kalki-section">
          <div className="kalki-section-content" style={{ textAlign: "center", padding: "40px", color: "var(--kalki-text-secondary)" }}>
            <RefreshCw size={32} className="lucide-spin" style={{ margin: "0 auto 16px", animation: "spin 2s linear infinite" }} />
            <p>Loading ledger streams...</p>
          </div>
        </div>
      </div>
    );
  }

  const { pendingApprovals, cashBalance, payableBalance, revenueBalance, recentEntries } = data;

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(val);
  };

  return (
    <div className="kalki-main-content" style={{ gap: "18px" }}>
      <div className="kalki-glass-toolbar">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "1.25rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
            <Landmark size={20} style={{ color: "#4f46e5" }} />
            Central Finance Ledger
          </h1>
          <p style={{ margin: "2px 0 0 0", fontSize: "0.8rem", color: "#64748b" }}>Real-time consolidated view of organizational finances.</p>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <button className="kalki-pill-btn kalki-pill-btn--secondary" onClick={() => window.location.reload()}>
            <RefreshCw size={14} /> Sync Ledgers
          </button>
          <button className="kalki-pill-btn kalki-pill-btn--primary">
            <FileText size={14} /> Export Tally Data
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "16px" }}>
        {/* Cash Position */}
        <div className="kalki-kpi-card kalki-kpi-card--mint" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: "12px", fontWeight: 700, color: "#166534", textTransform: "uppercase", letterSpacing: "0.04em", margin: 0 }}>Net Cash / Bank</p>
            <div className="kalki-kpi-icon-badge kalki-kpi-icon-badge--mint">
              <Wallet size={17} />
            </div>
          </div>
          <h3 style={{ fontSize: "24px", fontWeight: 800, margin: "4px 0", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{formatCurrency(cashBalance)}</h3>
          <div>
            <span className="kalki-trend-pill kalki-trend-pill--up">
              <ArrowUpRight size={13} /> Positive Liquidity
            </span>
          </div>
        </div>

        {/* Total Payables */}
        <div className="kalki-kpi-card kalki-kpi-card--rose" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: "12px", fontWeight: 700, color: "#be123c", textTransform: "uppercase", letterSpacing: "0.04em", margin: 0 }}>Vendor Payables</p>
            <div className="kalki-kpi-icon-badge kalki-kpi-icon-badge--rose">
              <TrendingUp size={17} />
            </div>
          </div>
          <h3 style={{ fontSize: "24px", fontWeight: 800, margin: "4px 0", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{formatCurrency(payableBalance)}</h3>
          <div>
            <span className="kalki-trend-pill kalki-trend-pill--down">
              <ArrowDownRight size={13} /> Total Liability
            </span>
          </div>
        </div>

        {/* Revenue */}
        <div className="kalki-kpi-card kalki-kpi-card--sky" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: "12px", fontWeight: 700, color: "#1e40af", textTransform: "uppercase", letterSpacing: "0.04em", margin: 0 }}>Sales Revenue</p>
            <div className="kalki-kpi-icon-badge kalki-kpi-icon-badge--sky">
              <TrendingUp size={17} />
            </div>
          </div>
          <h3 style={{ fontSize: "24px", fontWeight: 800, margin: "4px 0", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{formatCurrency(revenueBalance)}</h3>
          <div>
            <span className="kalki-trend-pill" style={{ background: "#dbeafe", color: "#1d4ed8" }}>
              <ArrowUpRight size={13} /> Recognized Income
            </span>
          </div>
        </div>

        {/* Pending Approvals */}
        <div className="kalki-kpi-card kalki-kpi-card--amber" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: "12px", fontWeight: 700, color: "#b45309", textTransform: "uppercase", letterSpacing: "0.04em", margin: 0 }}>Pending Approvals</p>
            <div className="kalki-kpi-icon-badge kalki-kpi-icon-badge--amber">
              <AlertCircle size={17} />
            </div>
          </div>
          <h3 style={{ fontSize: "24px", fontWeight: 800, margin: "4px 0", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{pendingApprovals}</h3>
          <div>
            <span className="kalki-trend-pill" style={{ background: "#fef3c7", color: "#b45309" }}>
              Requires Maker/Checker
            </span>
          </div>
        </div>
      </div>

      <div className="kalki-surface-card" style={{ overflow: "hidden" }}>
        <div className="kalki-section-header" style={{ padding: "14px 18px", borderBottom: "1px solid #f1f5f9" }}>
          <div className="kalki-section-title" style={{ fontWeight: 700, color: "#0f172a" }}>
            <RefreshCw size={16} style={{ color: "#4f46e5" }} />
            Live Ledger Stream
          </div>
        </div>
        <div className="kalki-table-container">
          <table className="kalki-table">
            <thead>
              <tr>
                <th>Date & ID</th>
                <th>Module / Status</th>
                <th>Narration</th>
                <th style={{ textAlign: "right" }}>Debit (₹)</th>
                <th style={{ textAlign: "right" }}>Credit (₹)</th>
              </tr>
            </thead>
            <tbody>
              {recentEntries.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", padding: "32px", color: "var(--kalki-text-secondary)" }}>
                    <FileText size={48} style={{ opacity: 0.2, margin: "0 auto 12px" }} />
                    No ledger entries found.
                  </td>
                </tr>
              ) : (
                recentEntries.map((entry: any) => {
                  const totalDebit = entry.lines.filter((l:any) => l.isDebit).reduce((s:number, l:any) => s + parseFloat(l.amount), 0);
                  const totalCredit = entry.lines.filter((l:any) => !l.isDebit).reduce((s:number, l:any) => s + parseFloat(l.amount), 0);
                  
                  return (
                    <tr key={entry.id}>
                      <td>
                        <div style={{ fontWeight: 500, color: "var(--kalki-text-primary)" }}>
                          {new Date(entry.entryDate).toLocaleDateString('en-IN', {
                            day: '2-digit', month: 'short', year: 'numeric',
                            hour: '2-digit', minute: '2-digit'
                          })}
                        </div>
                        <div style={{ fontSize: "11px", color: "var(--kalki-text-secondary)", marginTop: "4px", fontFamily: "monospace" }} title={entry.id}>
                          {entry.id.substring(0, 13)}...
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "inline-block", padding: "2px 6px", borderRadius: "4px", fontSize: "10px", fontWeight: "bold", textTransform: "uppercase", background: "#f1f5f9", border: "1px solid var(--kalki-border)", color: "var(--kalki-text-secondary)" }}>
                          {entry.sourceModule}
                        </div>
                        <div style={{ marginTop: "8px", fontSize: "11px", fontWeight: 500, display: "flex", alignItems: "center", gap: "4px" }}>
                          {entry.status === 'POSTED' ? (
                            <span style={{ color: "#16a34a", display: "flex", alignItems: "center", gap: "4px" }}><CheckCircle2 size={12}/> POSTED</span>
                          ) : (
                            <span style={{ color: "#f59e0b", display: "flex", alignItems: "center", gap: "4px" }}><AlertCircle size={12}/> {entry.status}</span>
                          )}
                        </div>
                      </td>
                      <td style={{ maxWidth: "300px" }}>
                        <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--kalki-text-primary)" }} title={entry.narration}>
                          {entry.narration}
                        </div>
                        <div style={{ marginTop: "4px", display: "flex", flexWrap: "wrap", gap: "4px" }}>
                          {entry.lines.map((l:any) => (
                            <span key={l.id} style={{ fontSize: "10px", background: "#f8fafc", padding: "2px 4px", borderRadius: "4px", color: "var(--kalki-text-secondary)", border: "1px solid var(--kalki-border)" }}>
                              {l.sourceReferenceId}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontFamily: "monospace", color: "var(--kalki-text-primary)" }}>
                        {formatCurrency(totalDebit)}
                      </td>
                      <td style={{ textAlign: "right", fontFamily: "monospace", color: "var(--kalki-text-primary)" }}>
                        {formatCurrency(totalCredit)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
