"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  EyeOff,
  MessageSquare,
  Printer,
  Search,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type PreviewItem = {
  vendorItemId: string;
  itemId: string | null;
  itemName: string;
  vendorName: string;
  stockMode: "RAW_MATERIAL" | "DIRECT";
  unitOfMeasure: string;
  prepUnit: string | null;
  prepUnitConversion: number | null;
  unitCost: number;
  minStock: number;
  targetStock: number;
  openingQty: number;
  receiptQty: number;
  transferInQty: number;
  transferOutQty: number;
  wasteQty: number;
  saleDeductionQty: number;
  expectedQty: number;
};

type EodSession = {
  id: string;
  businessDate: string;
  sessionType: string;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED";
  totalItems: number;
  matchedItems: number;
  shortageCount: number;
  surplusCount: number;
  totalShortageValue: string;
  totalSurplusValue: string;
  unmappedSalesCount: number;
  createdAt: string;
};

type EodSessionLine = {
  id: string;
  itemName: string;
  stockMode: string;
  unitOfMeasure: string;
  openingQty: string;
  receiptQty: string;
  transferInQty: string;
  transferOutQty: string;
  wasteQty: string;
  saleDeductionQty: string;
  expectedQty: string;
  physicalQty: string;
  varianceQty: string;
  variancePct: string;
  varianceValue: string;
  status: "MATCHED" | "SHORTAGE" | "SURPLUS";
  reasonCode: string | null;
};

export function EodReconciliationClient() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const searchParams = useSearchParams();
  const taskId = searchParams.get("taskId");

  const [mode, setMode] = useState<"COUNT" | "REPORT">("COUNT");
  const [businessDate, setBusinessDate] = useState("");
  const [blindCount, setBlindCount] = useState(false);
  const [tolerancePct, setTolerancePct] = useState(2);
  const [unmappedSalesCount, setUnmappedSalesCount] = useState(0);
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [sessions, setSessions] = useState<EodSession[]>([]);
  const [activeReport, setActiveReport] = useState<{ session: EodSession; lines: EodSessionLine[] } | null>(null);

  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const [prepInputs, setPrepInputs] = useState<Record<string, string>>({});
  const [reasonInputs, setReasonInputs] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<"ALL" | "RAW_MATERIAL" | "DIRECT" | "UNCOUNTED" | "VARIANCE">("ALL");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async (dateOverride?: string) => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      if (dateOverride) q.set("businessDate", dateOverride);
      const res = await apiGet<{
        preview: {
          businessDate: string;
          blindCount: boolean;
          varianceTolerancePct: number;
          unmappedSalesCount: number;
          existingSession: EodSession | null;
          items: PreviewItem[];
        };
        sessions: EodSession[];
      }>(`/api/inventory/eod-count?${q.toString()}`);

      setBusinessDate(res.preview.businessDate);
      setBlindCount(res.preview.blindCount);
      setTolerancePct(res.preview.varianceTolerancePct);
      setUnmappedSalesCount(res.preview.unmappedSalesCount);
      setItems(res.preview.items ?? []);
      setSessions(res.sessions ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load EOD count" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function openSessionReport(sessionId: string) {
    if (!selected) return;
    try {
      const res = await apiGet<{ session: EodSession; lines: EodSessionLine[] }>(
        `/api/inventory/eod-count?organizationId=${selected.organizationId}&locationId=${selected.locationId}&sessionId=${sessionId}`,
      );
      setActiveReport(res);
      setMode("REPORT");
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load report" });
    }
  }

  function calcLivePhysical(item: PreviewItem): { hasEntered: boolean; physical: number; variance: number; status: "MATCHED" | "SHORTAGE" | "SURPLUS" } {
    const rawStr = rawInputs[item.vendorItemId] ?? "";
    const prepStr = prepInputs[item.vendorItemId] ?? "";
    if (rawStr === "" && prepStr === "") return { hasEntered: false, physical: 0, variance: 0, status: "MATCHED" };
    const raw = parseFloat(rawStr) || 0;
    const prep = parseFloat(prepStr) || 0;
    const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 0;
    const physical = Number((raw + prep * conv).toFixed(4));
    const variance = Number((physical - item.expectedQty).toFixed(4));
    const denom =
      Math.abs(item.saleDeductionQty) > 0
        ? Math.abs(item.saleDeductionQty)
        : Math.max(Math.abs(item.openingQty + item.receiptQty + item.transferInQty), 0.0001);
    const pct = Math.abs((variance / denom) * 100);
    const status = Math.abs(variance) > 0.001 && pct > tolerancePct ? (variance < 0 ? "SHORTAGE" : "SURPLUS") : "MATCHED";
    return { hasEntered: true, physical, variance, status };
  }

  const countedCount = useMemo(
    () => items.filter((it) => (rawInputs[it.vendorItemId] ?? "") !== "" || (prepInputs[it.vendorItemId] ?? "") !== "").length,
    [items, rawInputs, prepInputs],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (q && !it.itemName.toLowerCase().includes(q) && !it.vendorName.toLowerCase().includes(q)) return false;
      const live = calcLivePhysical(it);
      if (chip === "RAW_MATERIAL") return it.stockMode === "RAW_MATERIAL";
      if (chip === "DIRECT") return it.stockMode === "DIRECT";
      if (chip === "UNCOUNTED") return !live.hasEntered;
      if (chip === "VARIANCE") return live.hasEntered && live.status !== "MATCHED";
      return true;
    });
  }, [items, search, chip, rawInputs, prepInputs, tolerancePct]);

  async function handleSubmit() {
    if (!selected) return;
    const entries = items
      .filter((it) => (rawInputs[it.vendorItemId] ?? "") !== "" || (prepInputs[it.vendorItemId] ?? "") !== "")
      .map((it) => ({
        vendorItemId: it.vendorItemId,
        physicalRawQty: parseFloat(rawInputs[it.vendorItemId] || "0") || 0,
        physicalPrepQty: parseFloat(prepInputs[it.vendorItemId] || "0") || 0,
        reasonCode: reasonInputs[it.vendorItemId] || null,
      }));

    if (entries.length === 0) {
      setMessage({ tone: "error", text: "Enter physical closing stock for at least 1 item before submitting." });
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiSend<{
        session: EodSession;
        lines: EodSessionLine[];
        autoApproveDecision?: { autoApprove: boolean; exceededLinesCount: number };
      }>(
        "/api/inventory/eod-count",
        "POST",
        {
          action: "SUBMIT",
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          businessDate,
          sessionType: "EOD",
          taskInstanceId: taskId || null,
          entries,
        },
      );
      setActiveReport({ session: res.session, lines: res.lines });
      setMode("REPORT");
      const isApproved = res.session.status === "APPROVED";
      setMessage({
        tone: "success",
        text: isApproved
          ? `EOD Stock Close submitted & auto-approved for ${businessDate} (${entries.length} items). Actual stock updated to physical count.`
          : `EOD Stock Close submitted for ${businessDate} (${entries.length} items). Large variance detected (${res.autoApproveDecision?.exceededLinesCount ?? 0} item(s)) — awaiting supervisor approval before updating actual stock.`,
      });
      await loadData(businessDate);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to submit EOD stock" });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReview(decision: "APPROVE" | "REJECT") {
    if (!selected || !activeReport) return;
    setReviewing(true);
    setMessage(null);
    try {
      const res = await apiSend<{ session: EodSession; adjustedCount: number }>(
        "/api/inventory/eod-count",
        "POST",
        {
          action: "REVIEW",
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          sessionId: activeReport.session.id,
          decision,
        },
      );
      setActiveReport((prev) => (prev ? { ...prev, session: res.session } : null));
      setMessage({
        tone: "success",
        text:
          decision === "APPROVE"
            ? `Approved! Posted ${res.adjustedCount} variance adjustment(s) to ledger. Tomorrow's Opening Stock now matches physical count.`
            : "EOD count rejected. Staff can recount and resubmit.",
      });
      await loadData(businessDate);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to review session" });
    } finally {
      setReviewing(false);
    }
  }

  function exportCsv() {
    if (!activeReport) return;
    const headers = ["Item", "Mode", "Unit", "Opening", "In", "Transfer In", "Transfer Out", "Waste", "Sales", "Expected", "Physical", "Variance Qty", "Variance %", "Variance Rs", "Status"];
    const rows = activeReport.lines.map((l) => [
      `"${l.itemName.replace(/"/g, '""')}"`,
      l.stockMode,
      l.unitOfMeasure,
      l.openingQty,
      l.receiptQty,
      l.transferInQty,
      l.transferOutQty,
      l.wasteQty,
      l.saleDeductionQty,
      l.expectedQty,
      l.physicalQty,
      l.varianceQty,
      l.variancePct,
      l.varianceValue,
      l.status,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `eod-stock-report-${activeReport.session.businessDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function shareWhatsApp() {
    if (!activeReport || !selected) return;
    const s = activeReport.session;
    const topShort = activeReport.lines
      .filter((l) => l.status === "SHORTAGE")
      .slice(0, 5)
      .map((l) => `• ${l.itemName}: ${l.varianceQty} ${l.unitOfMeasure} (₹${l.varianceValue})`)
      .join("\n");
    const text = `*EOD Stock Reconciliation — ${selected.locationName} (${s.businessDate})*\nStatus: ${s.status}\nMatched: ${s.matchedItems}/${s.totalItems}\nShortages: ${s.shortageCount} (−₹${Number(s.totalShortageValue).toFixed(0)})\nSurpluses: ${s.surplusCount} (+₹${Number(s.totalSurplusValue).toFixed(0)})${topShort ? `\n\n*Top Shortages:*\n${topShort}` : ""}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  if (!selected) return <StatusMessage tone="empty">Select a location for EOD Stock Close.</StatusMessage>;

  const pctDone = items.length > 0 ? Math.round((countedCount / items.length) * 100) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", paddingBottom: "4.5rem" }}>
      <InventoryNav active="EOD" />

      {/* Compact Header & Date Picker */}
      <div className="kalki-card kalki-card--p-sm">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <ClipboardCheck size={18} color="#2563eb" /> EOD Stock Close &amp; Report
            </h1>
            <p style={{ margin: "0.1rem 0 0 0", fontSize: "0.75rem", color: "#64748b" }}>
              {selected.locationName} · Matches Expected vs Physical Closing
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="date"
              className="kalki-input"
              value={businessDate}
              onChange={(e) => { setBusinessDate(e.target.value); void loadData(e.target.value); }}
              style={{ padding: "0.35rem 0.55rem", fontSize: "0.8rem" }}
            />
            <button
              type="button"
              onClick={() => setMode("COUNT")}
              className={`kalki-button ${mode === "COUNT" ? "kalki-button--primary" : "kalki-button--secondary"}`}
              style={{ padding: "0.35rem 0.7rem", fontSize: "0.78rem" }}
            >
              Count
            </button>
            <button
              type="button"
              onClick={() => {
                if (!activeReport && sessions.length > 0) void openSessionReport(sessions[0].id);
                else setMode("REPORT");
              }}
              className={`kalki-button ${mode === "REPORT" ? "kalki-button--primary" : "kalki-button--secondary"}`}
              style={{ padding: "0.35rem 0.7rem", fontSize: "0.78rem" }}
            >
              Report ({sessions.length})
            </button>
          </div>
        </div>

        {/* Sticky-friendly Progress Strip for Count Mode */}
        {mode === "COUNT" && (
          <div style={{ marginTop: "0.65rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", fontWeight: 700, color: "#334155", marginBottom: "0.25rem" }}>
              <span>Counted: {countedCount} / {items.length} ({pctDone}%)</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: blindCount ? "#7c3aed" : "#64748b" }}>
                {blindCount ? <><EyeOff size={12} /> Blind Count ON</> : `Tolerance ±${tolerancePct}%`}
              </span>
            </div>
            <div style={{ height: "6px", width: "100%", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${pctDone}%`, background: pctDone === 100 ? "#10b981" : "#2563eb", transition: "width 0.2s ease" }} />
            </div>
          </div>
        )}
      </div>

      {unmappedSalesCount > 0 && (
        <div style={{ padding: "0.55rem 0.85rem", borderRadius: "8px", background: "#fffbeb", border: "1px solid #fde68a", fontSize: "0.78rem", color: "#92400e", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
            <AlertTriangle size={14} /> <strong>{unmappedSalesCount}</strong> sold TM Bill dish(es) are unmapped — expected stock may be higher than actual.
          </span>
          <Link href={`/inventory/mapping${qs}`} style={{ color: "#92400e", fontWeight: 700 }}>Map now →</Link>
        </div>
      )}

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      {loading ? (
        <StatusMessage tone="loading">Loading EOD stock sheet…</StatusMessage>
      ) : mode === "COUNT" ? (
        <>
          {/* Compact Search & Filter Chips */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input
                className="kalki-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Quick search chicken, rice, goli soda…"
                style={{ width: "100%", padding: "0.48rem 0.75rem 0.48rem 32px", fontSize: "0.85rem" }}
              />
            </div>
            <div style={{ display: "flex", gap: "0.35rem", overflowX: "auto", paddingBottom: "2px" }}>
              {[
                { k: "ALL" as const, l: `All (${items.length})` },
                { k: "RAW_MATERIAL" as const, l: "Raw Materials" },
                { k: "DIRECT" as const, l: "Direct 1:1" },
                { k: "UNCOUNTED" as const, l: `Pending (${items.length - countedCount})` },
                ...(!blindCount ? [{ k: "VARIANCE" as const, l: "Variance" }] : []),
              ].map((c) => (
                <button
                  key={c.k}
                  type="button"
                  onClick={() => setChip(c.k)}
                  style={{
                    padding: "0.32rem 0.7rem",
                    borderRadius: "999px",
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    border: chip === c.k ? "1px solid #0f172a" : "1px solid #cbd5e1",
                    background: chip === c.k ? "#0f172a" : "#ffffff",
                    color: chip === c.k ? "#ffffff" : "#475569",
                  }}
                >
                  {c.l}
                </button>
              ))}
            </div>
          </div>

          {items.length === 0 ? (
            <StatusMessage tone="empty">
              No trackable vendor items found for {selected.locationName}. Add items &amp; link vendors (or configure Direct Resale items) first.
            </StatusMessage>
          ) : (
            <>
              {/* Desktop Full Reconciliation Table */}
              <div className="desktop-only kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                  <thead>
                    <tr>
                      <th>Item</th>
                      {!blindCount && (
                        <>
                          <th>Open</th>
                          <th>+ In</th>
                          <th>− Sales</th>
                          <th>− Waste</th>
                          <th>Expected</th>
                        </>
                      )}
                      <th>Physical Closing</th>
                      {!blindCount && <th>Variance</th>}
                      <th>Reason (if variance)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((it) => {
                      const live = calcLivePhysical(it);
                      return (
                        <tr
                          key={it.vendorItemId}
                          style={{
                            background:
                              live.hasEntered && !blindCount && live.status === "SHORTAGE"
                                ? "#fef2f2"
                                : live.hasEntered && !blindCount && live.status === "SURPLUS"
                                ? "#fffbeb"
                                : live.hasEntered
                                ? "#f0fdf4"
                                : undefined,
                          }}
                        >
                          <td>
                            <strong>{it.itemName}</strong>
                            <div style={{ fontSize: "0.7rem", color: "#64748b" }}>
                              {it.stockMode === "DIRECT" ? "Direct 1:1" : "Raw"} · {it.unitOfMeasure}
                              {it.prepUnit ? ` + ${it.prepUnit} (${it.prepUnitConversion})` : ""}
                            </div>
                          </td>
                          {!blindCount && (
                            <>
                              <td>{it.openingQty}</td>
                              <td style={{ color: "#059669" }}>+{it.receiptQty + it.transferInQty}</td>
                              <td style={{ color: "#dc2626" }}>−{it.saleDeductionQty}</td>
                              <td style={{ color: "#b45309" }}>−{it.wasteQty + it.transferOutQty}</td>
                              <td><strong>{it.expectedQty}</strong></td>
                            </>
                          )}
                          <td>
                            <div style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="kalki-input"
                                value={rawInputs[it.vendorItemId] ?? ""}
                                onChange={(e) => setRawInputs((p) => ({ ...p, [it.vendorItemId]: e.target.value }))}
                                placeholder={it.unitOfMeasure}
                                style={{ width: "80px", padding: "0.32rem 0.45rem", textAlign: "center", fontWeight: 700 }}
                              />
                              {it.prepUnit && (
                                <>
                                  <span style={{ color: "#94a3b8" }}>+</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    className="kalki-input"
                                    value={prepInputs[it.vendorItemId] ?? ""}
                                    onChange={(e) => setPrepInputs((p) => ({ ...p, [it.vendorItemId]: e.target.value }))}
                                    placeholder={it.prepUnit}
                                    style={{ width: "70px", padding: "0.32rem 0.4rem", textAlign: "center", background: "#f0f9ff", borderColor: "#38bdf8" }}
                                  />
                                </>
                              )}
                            </div>
                          </td>
                          {!blindCount && (
                            <td>
                              {live.hasEntered ? (
                                <strong style={{ color: live.status === "SHORTAGE" ? "#dc2626" : live.status === "SURPLUS" ? "#d97706" : "#059669" }}>
                                  {live.variance > 0 ? `+${live.variance}` : live.variance}
                                </strong>
                              ) : (
                                <span style={{ color: "#94a3b8" }}>—</span>
                              )}
                            </td>
                          )}
                          <td>
                            <select
                              className="kalki-select"
                              value={reasonInputs[it.vendorItemId] ?? ""}
                              onChange={(e) => setReasonInputs((p) => ({ ...p, [it.vendorItemId]: e.target.value }))}
                              style={{ fontSize: "0.74rem", padding: "0.28rem 0.4rem" }}
                            >
                              <option value="">None</option>
                              <option value="OVER_PORTIONING">Over-portioning</option>
                              <option value="UNLOGGED_WASTE">Unlogged waste</option>
                              <option value="BREAKAGE">Breakage</option>
                              <option value="STAFF_MEAL">Staff meal</option>
                              <option value="UNBILLED_SALE">Unbilled sale</option>
                              <option value="RECIPE_MISMATCH">Recipe qty mismatch</option>
                              <option value="COUNTING_ERROR">Counting error</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Ultra-Compact Mobile Single-Thumb Preview Cards (<= 768px) */}
              <div className="mobile-only" style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {filteredItems.map((it) => {
                  const live = calcLivePhysical(it);
                  const borderCol = !live.hasEntered
                    ? "#cbd5e1"
                    : !blindCount && live.status === "SHORTAGE"
                    ? "#dc2626"
                    : !blindCount && live.status === "SURPLUS"
                    ? "#d97706"
                    : "#10b981";
                  return (
                    <div
                      key={it.vendorItemId}
                      style={{
                        background: "#ffffff",
                        border: "1px solid #e2e8f0",
                        borderLeft: `4px solid ${borderCol}`,
                        borderRadius: "8px",
                        padding: "0.55rem 0.65rem",
                      }}
                    >
                      {/* Row 1: Name + Mode + Expected Pill */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: "0.86rem", color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {it.itemName}
                          </div>
                          <div style={{ fontSize: "0.68rem", color: "#64748b" }}>
                            {it.stockMode === "DIRECT" ? "1:1" : "Raw"} · {it.unitOfMeasure}
                            {!blindCount && ` · Exp: ${it.expectedQty}`}
                          </div>
                        </div>
                        {!blindCount && live.hasEntered && (
                          <span
                            style={{
                              fontSize: "0.7rem",
                              fontWeight: 800,
                              padding: "2px 6px",
                              borderRadius: "999px",
                              background: live.status === "SHORTAGE" ? "#fee2e2" : live.status === "SURPLUS" ? "#fef3c7" : "#dcfce7",
                              color: live.status === "SHORTAGE" ? "#b91c1c" : live.status === "SURPLUS" ? "#b45309" : "#15803d",
                              flexShrink: 0,
                            }}
                          >
                            {live.status === "MATCHED" ? "OK" : `${live.variance > 0 ? "+" : ""}${live.variance}`}
                          </span>
                        )}
                      </div>

                      {/* Row 2: Compact Inline Numeric Inputs + Quick 0 */}
                      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginTop: "0.4rem" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", flex: 1 }}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            placeholder="0"
                            value={rawInputs[it.vendorItemId] ?? ""}
                            onChange={(e) => setRawInputs((p) => ({ ...p, [it.vendorItemId]: e.target.value }))}
                            style={{
                              width: "100%",
                              height: "36px",
                              padding: "0 0.45rem",
                              borderRadius: "6px",
                              border: "1px solid #cbd5e1",
                              fontSize: "0.95rem",
                              fontWeight: 700,
                              textAlign: "center",
                            }}
                          />
                          <span style={{ fontSize: "0.7rem", color: "#64748b", whiteSpace: "nowrap" }}>{it.unitOfMeasure}</span>
                        </div>

                        {it.prepUnit && (
                          <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", flex: 1 }}>
                            <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>+</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              placeholder="0"
                              value={prepInputs[it.vendorItemId] ?? ""}
                              onChange={(e) => setPrepInputs((p) => ({ ...p, [it.vendorItemId]: e.target.value }))}
                              style={{
                                width: "100%",
                                height: "36px",
                                padding: "0 0.45rem",
                                borderRadius: "6px",
                                border: "1px solid #38bdf8",
                                background: "#f0f9ff",
                                fontSize: "0.95rem",
                                fontWeight: 700,
                                textAlign: "center",
                                color: "#0369a1",
                              }}
                            />
                            <span style={{ fontSize: "0.7rem", color: "#0369a1", whiteSpace: "nowrap" }}>{it.prepUnit}</span>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setRawInputs((p) => ({ ...p, [it.vendorItemId]: "0" }));
                            setPrepInputs((p) => ({ ...p, [it.vendorItemId]: "0" }));
                          }}
                          style={{
                            height: "36px",
                            padding: "0 0.55rem",
                            borderRadius: "6px",
                            border: "1px solid #e2e8f0",
                            background: "#f8fafc",
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            color: "#475569",
                            flexShrink: 0,
                          }}
                        >
                          = 0
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Sticky Bottom Submit Bar */}
              <div
                style={{
                  position: "fixed",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  background: "rgba(255,255,255,0.97)",
                  borderTop: "1px solid #cbd5e1",
                  padding: "0.65rem 1rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.75rem",
                  zIndex: 40,
                  boxShadow: "0 -2px 10px rgba(15,23,42,0.06)",
                }}
              >
                <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#0f172a" }}>
                  {countedCount} / {items.length} counted
                </span>
                <button
                  type="button"
                  className="kalki-button kalki-button--primary"
                  disabled={submitting || countedCount === 0}
                  onClick={() => void handleSubmit()}
                  style={{ padding: "0.55rem 1.15rem", fontSize: "0.86rem" }}
                >
                  {submitting ? "Reconciling…" : "Submit EOD & Generate Report"}
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        /* Reconciliation Report View */
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {/* Past Sessions Strip */}
          {sessions.length > 0 && (
            <div style={{ display: "flex", gap: "0.4rem", overflowX: "auto", paddingBottom: "2px" }}>
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void openSessionReport(s.id)}
                  style={{
                    padding: "0.35rem 0.7rem",
                    borderRadius: "8px",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    border: activeReport?.session.id === s.id ? "2px solid #0f172a" : "1px solid #cbd5e1",
                    background: "#ffffff",
                  }}
                >
                  {s.businessDate} · <span style={{ color: s.status === "APPROVED" ? "#059669" : s.status === "REJECTED" ? "#dc2626" : "#d97706" }}>{s.status}</span>
                </button>
              ))}
            </div>
          )}

          {!activeReport ? (
            <StatusMessage tone="empty">No EOD report selected yet. Submit a count or pick a past date above.</StatusMessage>
          ) : (
            <div className="kalki-card kalki-card--p-md">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", marginBottom: "0.85rem" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                    EOD Stock Reconciliation Report — {activeReport.session.businessDate}
                  </h2>
                  <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.78rem", color: "#64748b" }}>
                    Status: <strong>{activeReport.session.status}</strong> · {activeReport.session.matchedItems}/{activeReport.session.totalItems} matched
                  </p>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  <button type="button" className="kalki-button kalki-button--secondary" onClick={exportCsv} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <Download size={13} /> CSV
                  </button>
                  <button type="button" className="kalki-button kalki-button--secondary" onClick={() => window.print()} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <Printer size={13} /> Print
                  </button>
                  <button type="button" className="kalki-button kalki-button--secondary" onClick={shareWhatsApp} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#15803d" }}>
                    <MessageSquare size={13} /> WhatsApp
                  </button>
                  {activeReport.session.status === "SUBMITTED" && (
                    <>
                      <button type="button" className="kalki-button kalki-button--danger" disabled={reviewing} onClick={() => void handleReview("REJECT")} style={{ fontSize: "0.76rem", padding: "0.35rem 0.7rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                        <ThumbsDown size={13} /> Reject
                      </button>
                      <button type="button" className="kalki-button kalki-button--primary" disabled={reviewing} onClick={() => void handleReview("APPROVE")} style={{ fontSize: "0.76rem", padding: "0.35rem 0.7rem", display: "inline-flex", alignItems: "center", gap: "0.25rem", background: "#059669" }}>
                        <ThumbsUp size={13} /> Approve &amp; Post
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.6rem", marginBottom: "0.9rem" }}>
                <div style={repKpi}><div style={repLabel}>Matched</div><div style={{ ...repVal, color: "#059669" }}>{activeReport.session.matchedItems} / {activeReport.session.totalItems}</div></div>
                <div style={repKpi}><div style={repLabel}>Shortages</div><div style={{ ...repVal, color: "#dc2626" }}>{activeReport.session.shortageCount} (−₹{Number(activeReport.session.totalShortageValue).toFixed(0)})</div></div>
                <div style={repKpi}><div style={repLabel}>Surpluses</div><div style={{ ...repVal, color: "#d97706" }}>{activeReport.session.surplusCount} (+₹{Number(activeReport.session.totalSurplusValue).toFixed(0)})</div></div>
                <div style={repKpi}><div style={repLabel}>Unmapped Dishes</div><div style={{ ...repVal, color: activeReport.session.unmappedSalesCount > 0 ? "#b45309" : "#059669" }}>{activeReport.session.unmappedSalesCount}</div></div>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Open</th>
                      <th>+ In</th>
                      <th>− Sales</th>
                      <th>− Waste</th>
                      <th>Expected</th>
                      <th>Actual</th>
                      <th>Variance</th>
                      <th>Value (₹)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReport.lines.map((l) => (
                      <tr key={l.id}>
                        <td><strong>{l.itemName}</strong> <span style={{ color: "#64748b", fontSize: "0.7rem" }}>({l.stockMode === "DIRECT" ? "1:1" : "Raw"})</span></td>
                        <td>{Number(l.openingQty)}</td>
                        <td style={{ color: "#059669" }}>+{Number(l.receiptQty) + Number(l.transferInQty)}</td>
                        <td style={{ color: "#dc2626" }}>−{Number(l.saleDeductionQty)}</td>
                        <td style={{ color: "#b45309" }}>−{Number(l.wasteQty) + Number(l.transferOutQty)}</td>
                        <td><strong>{Number(l.expectedQty)}</strong></td>
                        <td><strong>{Number(l.physicalQty)}</strong> {l.unitOfMeasure}</td>
                        <td style={{ fontWeight: 700, color: l.status === "SHORTAGE" ? "#dc2626" : l.status === "SURPLUS" ? "#d97706" : "#059669" }}>
                          {Number(l.varianceQty) > 0 ? `+${Number(l.varianceQty)}` : Number(l.varianceQty)} ({l.variancePct}%)
                        </td>
                        <td style={{ fontWeight: 700, color: Number(l.varianceValue) < 0 ? "#dc2626" : Number(l.varianceValue) > 0 ? "#d97706" : "#059669" }}>
                          {Number(l.varianceValue) < 0 ? `−₹${Math.abs(Number(l.varianceValue)).toFixed(0)}` : `₹${Number(l.varianceValue).toFixed(0)}`}
                        </td>
                        <td>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem", fontSize: "0.72rem", fontWeight: 700, color: l.status === "SHORTAGE" ? "#b91c1c" : l.status === "SURPLUS" ? "#b45309" : "#047857" }}>
                            {l.status === "MATCHED" && <CheckCircle2 size={12} />} {l.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const repKpi: React.CSSProperties = {
  padding: "0.6rem 0.8rem",
  border: "1px solid #e2e8f0",
  borderRadius: "8px",
  background: "#f8fafc",
};
const repLabel: React.CSSProperties = {
  fontSize: "0.68rem",
  fontWeight: 700,
  textTransform: "uppercase",
  color: "#64748b",
};
const repVal: React.CSSProperties = {
  fontSize: "1.05rem",
  fontWeight: 800,
  marginTop: "0.15rem",
};
