"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Play,
  Save,
  Clock,
  FileSpreadsheet,
  FileText,
  Trash2,
  Send,
  Pause,
  PlayCircle,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import { KalkiModal } from "@/components/ui/KalkiModal";
import {
  REPORT_ENTITY_CATALOG,
  type ReportColumnMeta,
  type ReportDateMode,
  type ReportEntityType,
} from "@/domains/platform/reports-catalog";

export function ReportBuilderClient() {
  const { session, selected } = useSessionView();
  const [entityType, setEntityType] = useState<ReportEntityType>("SALES_INVOICES");
  const [selectedCols, setSelectedCols] = useState<string[]>(
    REPORT_ENTITY_CATALOG.SALES_INVOICES.columns.map((c) => c.key),
  );
  const [dateMode, setDateMode] = useState<ReportDateMode>("YESTERDAY");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [includeAllLocations, setIncludeAllLocations] = useState(false);

  const [reportName, setReportName] = useState("");
  const [columns, setColumns] = useState<ReportColumnMeta[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState<{ rowCount: number; totals: Record<string, number> } | null>(null);

  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [orgRecipients, setOrgRecipients] = useState<Array<{ employeeId: string; name: string; phone: string }>>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Schedule Modal State
  const [scheduleTarget, setScheduleTarget] = useState<any | null>(null);
  const [schedFrequency, setSchedFrequency] = useState<"DAILY" | "WEEKLY" | "MONTHLY">("DAILY");
  const [schedTime, setSchedTime] = useState("08:30");
  const [schedDow, setSchedDow] = useState(1);
  const [schedDom, setSchedDom] = useState(1);
  const [schedFormat, setSchedFormat] = useState<"PDF" | "XLSX" | "NONE">("PDF");
  const [schedAllLocs, setSchedAllLocs] = useState(false);
  const [selectedPhones, setSelectedPhones] = useState<string[]>([]);
  const [customPhones, setCustomPhones] = useState("");
  const [schedSaving, setSchedSaving] = useState(false);
  const [busySchedId, setBusySchedId] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [sRes, scRes] = await Promise.all([
        apiGet<{ reports: any[] }>(`/api/reports/saved?${qs}`),
        apiGet<{ schedules: any[]; logs: any[]; recipients: any[] }>(`/api/reports/schedules?${qs}`),
      ]);
      setSavedReports(sRes.reports || []);
      setSchedules(scRes.schedules || []);
      setLogs(scRes.logs || []);
      setOrgRecipients(scRes.recipients || []);
    } catch {
      // Ignore secondary load errors
    }
  }, [selected]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  function handleEntityChange(next: ReportEntityType) {
    setEntityType(next);
    setSelectedCols(REPORT_ENTITY_CATALOG[next].columns.map((c) => c.key));
    setGroupBy("");
    setStatusFilter("");
    setColumns([]);
    setRows([]);
    setSummary(null);
  }

  function toggleColumn(key: string) {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function getEffectiveDates() {
    const now = new Date();
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (dateMode === "TODAY") return { from: fmt(now), to: fmt(now) };
    if (dateMode === "YESTERDAY") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: fmt(y), to: fmt(y) };
    }
    if (dateMode === "LAST_7_DAYS") {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      return { from: fmt(s), to: fmt(now) };
    }
    if (dateMode === "LAST_30_DAYS") {
      const s = new Date(now);
      s.setDate(s.getDate() - 29);
      return { from: fmt(s), to: fmt(now) };
    }
    if (dateMode === "MONTH_TO_DATE") {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: fmt(s), to: fmt(now) };
    }
    return { from: dateFrom || undefined, to: dateTo || undefined };
  }

  async function runPreview() {
    if (!selected) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    const { from, to } = getEffectiveDates();
    try {
      const res = await apiPost<{
        columns: ReportColumnMeta[];
        rows: Array<Record<string, unknown>>;
        summary: { rowCount: number; totals: Record<string, number> };
      }>("/api/reports/run", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        entityType,
        columns: selectedCols,
        dateFrom: from,
        dateTo: to,
        groupBy: groupBy || undefined,
        statusFilter: statusFilter || undefined,
        includeAllLocations,
      });
      setColumns(res.columns);
      setRows(res.rows);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run report");
    } finally {
      setLoading(false);
    }
  }

  async function downloadFile(format: "xlsx" | "pdf") {
    if (!selected) return;
    setError(null);
    const { from, to } = getEffectiveDates();
    try {
      const resp = await fetch("/api/reports/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          entityType,
          columns: selectedCols,
          dateFrom: from,
          dateTo: to,
          groupBy: groupBy || undefined,
          statusFilter: statusFilter || undefined,
          includeAllLocations,
          format,
        }),
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "Export failed");
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kalki-report-${entityType}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    }
  }

  async function saveCurrentReport() {
    if (!selected || !reportName.trim()) {
      setError("Enter a report name to save.");
      return;
    }
    setError(null);
    try {
      await apiPost("/api/reports/saved", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        name: reportName.trim(),
        entityType,
        columns: selectedCols,
        filters: {
          dateMode,
          dateFrom,
          dateTo,
          groupBy: groupBy || undefined,
          statusFilter: statusFilter || undefined,
        },
      });
      setReportName("");
      setStatusMsg("Report view saved. You can now schedule it below.");
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save report");
    }
  }

  async function confirmSchedule() {
    if (!selected || !scheduleTarget) return;
    const extra = customPhones
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const recipients = Array.from(new Set([...selectedPhones, ...extra]));
    if (recipients.length === 0) {
      setError("Select or enter at least one WhatsApp phone number.");
      return;
    }
    setSchedSaving(true);
    setError(null);
    try {
      await apiPost("/api/reports/schedules", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        savedReportId: scheduleTarget.id,
        frequency: schedFrequency,
        channel: "WHATSAPP",
        recipients,
        sendTime: schedTime,
        dayOfWeek: schedFrequency === "WEEKLY" ? schedDow : null,
        dayOfMonth: schedFrequency === "MONTHLY" ? schedDom : null,
        attachmentFormat: schedFormat,
        includeAllLocations: schedAllLocs,
      });
      setScheduleTarget(null);
      setSelectedPhones([]);
      setCustomPhones("");
      setStatusMsg(`Scheduled ${schedFrequency} (${schedTime} IST) ${schedFormat} digest for "${scheduleTarget.name}".`);
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule report");
    } finally {
      setSchedSaving(false);
    }
  }

  async function toggleSchedule(sc: any) {
    if (!selected) return;
    setBusySchedId(sc.id);
    setError(null);
    try {
      const resp = await fetch("/api/reports/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          scheduleId: sc.id,
          isActive: !sc.isActive,
        }),
      });
      if (!resp.ok) throw new Error("Failed to update schedule");
      setStatusMsg(sc.isActive ? "Schedule paused." : "Schedule resumed.");
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle schedule");
    } finally {
      setBusySchedId(null);
    }
  }

  async function handleRunNow(sc: any) {
    if (!selected) return;
    setBusySchedId(sc.id);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiPost<{ status: string; rowCount: number; errorMessage: string | null }>(
        "/api/reports/schedules/run-now",
        {
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          scheduleId: sc.id,
        },
      );
      if (res.status === "SENT") {
        setStatusMsg(`Sent "${sc.reportName}" (${res.rowCount} rows) via WhatsApp.`);
      } else {
        setError(`Dispatch ${res.status}: ${res.errorMessage || "Check WhatsApp configuration"}`);
      }
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test send failed");
    } finally {
      setBusySchedId(null);
    }
  }

  async function deleteSchedule(scheduleId: string) {
    if (!selected) return;
    setError(null);
    try {
      const qs = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        id: scheduleId,
      });
      const resp = await fetch(`/api/reports/schedules?${qs.toString()}`, { method: "DELETE" });
      if (!resp.ok) throw new Error("Delete failed");
      setStatusMsg("Schedule removed.");
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete schedule");
    }
  }

  if (!selected) {
    return (
      <div className="card" style={{ padding: "24px" }}>
        <StatusMessage tone="loading">Select a location to build reports.</StatusMessage>
      </div>
    );
  }

  const catalogCols = REPORT_ENTITY_CATALOG[entityType].columns;
  const groupableCols = catalogCols.filter((c) => c.groupable);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Custom Report Builder & Scheduled Digests
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {includeAllLocations ? "All Branches" : selected.locationName}
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => downloadFile("xlsx")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              fontWeight: 600,
              fontSize: "0.83rem",
              cursor: "pointer",
            }}
          >
            <FileSpreadsheet size={15} color="#16a34a" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => downloadFile("pdf")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              fontWeight: 600,
              fontSize: "0.83rem",
              cursor: "pointer",
            }}
          >
            <FileText size={15} color="#dc2626" /> Export PDF
          </button>
        </div>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {statusMsg && <StatusMessage tone="success">{statusMsg}</StatusMessage>}

      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
              Data Source
            </label>
            <select
              className="kalki-select"
              value={entityType}
              onChange={(e) => handleEntityChange(e.target.value as ReportEntityType)}
            >
              {(Object.keys(REPORT_ENTITY_CATALOG) as ReportEntityType[]).map((key) => (
                <option key={key} value={key}>
                  {REPORT_ENTITY_CATALOG[key].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
              Date Window
            </label>
            <select
              className="kalki-select"
              value={dateMode}
              onChange={(e) => setDateMode(e.target.value as ReportDateMode)}
            >
              <option value="YESTERDAY">Yesterday (Rolling)</option>
              <option value="TODAY">Today (Rolling)</option>
              <option value="LAST_7_DAYS">Last 7 Days (Rolling)</option>
              <option value="LAST_30_DAYS">Last 30 Days (Rolling)</option>
              <option value="MONTH_TO_DATE">Month to Date (Rolling)</option>
              <option value="FIXED">Fixed Date Range</option>
            </select>
          </div>
          {dateMode === "FIXED" && (
            <>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                  From Date
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                  To Date
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                />
              </div>
            </>
          )}
          <div>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
              Group By (Summary)
            </label>
            <select
              className="kalki-select"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
            >
              <option value="">No Grouping (Detail Rows)</option>
              {includeAllLocations && <option value="locationName">Branch</option>}
              {groupableCols.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
              Status / Type Filter
            </label>
            <input
              type="text"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              placeholder="e.g. PAID, UNPAID, approved"
              style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", width: "180px" }}
            />
          </div>
          {session.isOwner && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.83rem", fontWeight: 600, paddingBottom: "8px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={includeAllLocations}
                onChange={(e) => setIncludeAllLocations(e.target.checked)}
              />
              All Branches
            </label>
          )}
          <button
            type="button"
            onClick={runPreview}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 16px",
              borderRadius: "8px",
              border: "none",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Play size={14} /> Run Report
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
          {catalogCols.map((col) => (
            <label
              key={col.key}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "4px 10px",
                borderRadius: "999px",
                border: "1px solid #e2e8f0",
                backgroundColor: selectedCols.includes(col.key) ? "#eff6ff" : "#f8fafc",
                fontSize: "0.8rem",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={selectedCols.includes(col.key)}
                onChange={() => toggleColumn(col.key)}
              />
              {col.label}
            </label>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="text"
            value={reportName}
            onChange={(e) => setReportName(e.target.value)}
            placeholder="Report name to save..."
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              minWidth: "240px",
            }}
          />
          <button
            type="button"
            onClick={saveCurrentReport}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 14px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Save size={14} /> Save View
          </button>
        </div>
      </div>

      {columns.length > 0 && (
        <div className="card" style={{ padding: "16px", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left" }}>
                {columns.map((c) => (
                  <th key={c.key} style={{ padding: "8px 10px", color: "#475569" }}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} style={{ padding: "16px", textAlign: "center", color: "#64748b" }}>
                    No rows matched.
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => (
                  <tr key={idx} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    {columns.map((c) => (
                      <td key={c.key} style={{ padding: "8px 10px", color: "#0f172a" }}>
                        {String(r[c.key] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
            {summary && Object.keys(summary.totals).length > 0 && (
              <tfoot>
                <tr style={{ borderTop: "2px solid #cbd5e1", backgroundColor: "#f8fafc", fontWeight: 700 }}>
                  {columns.map((c, idx) => (
                    <td key={c.key} style={{ padding: "8px 10px", color: "#0f172a" }}>
                      {idx === 0
                        ? `TOTAL (${summary.rowCount} records)`
                        : summary.totals[c.key] != null
                          ? summary.totals[c.key].toLocaleString("en-IN")
                          : ""}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <h3 style={{ margin: 0, fontSize: "1rem" }}>Saved Reports</h3>
        {savedReports.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No saved reports yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {savedReports.map((sr) => (
              <div
                key={sr.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>{sr.name}</div>
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    {sr.entityType} • Window: {String(sr.filtersJson?.dateMode || "FIXED")}
                    {sr.filtersJson?.groupBy ? ` • Grouped by ${sr.filtersJson.groupBy}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleTarget(sr);
                    setSchedFrequency("DAILY");
                    setSchedTime("08:30");
                    setSchedFormat("PDF");
                    setSchedAllLocs(false);
                    setSelectedPhones([]);
                    setCustomPhones("");
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    borderRadius: "6px",
                    border: "1px solid #2563eb",
                    backgroundColor: "#eff6ff",
                    color: "#1d4ed8",
                    fontWeight: 600,
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <Clock size={13} /> Schedule Digest
                </button>
              </div>
            ))}
          </div>
        )}

        <h3 style={{ margin: "8px 0 0", fontSize: "1rem" }}>Active Schedules ({schedules.length})</h3>
        {schedules.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No schedules configured.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {schedules.map((sc) => (
              <div
                key={sc.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  backgroundColor: sc.isActive ? "#f8fafc" : "#fefce8",
                }}
              >
                <div style={{ fontSize: "0.83rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <strong>{sc.reportName}</strong>
                    <span>
                      • {sc.frequency} at {sc.sendTime || "09:00"} IST ({sc.attachmentFormat || "PDF"})
                    </span>
                    {!sc.isActive && (
                      <span style={{ fontSize: "0.72rem", padding: "1px 6px", borderRadius: "4px", backgroundColor: "#fef08a", color: "#854d0e", fontWeight: 700 }}>
                        PAUSED
                      </span>
                    )}
                    {sc.lastStatus && (
                      <span
                        style={{
                          fontSize: "0.72rem",
                          padding: "1px 6px",
                          borderRadius: "4px",
                          backgroundColor: sc.lastStatus === "SENT" ? "#dcfce7" : "#fee2e2",
                          color: sc.lastStatus === "SENT" ? "#166534" : "#991b1b",
                          fontWeight: 700,
                        }}
                      >
                        Last: {sc.lastStatus}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "#64748b", marginTop: "2px" }}>
                    Recipients: {Array.isArray(sc.recipientsJson) && sc.recipientsJson.length ? sc.recipientsJson.join(", ") : "None"} • Next run:{" "}
                    {new Date(sc.nextRunAt).toLocaleString()}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={busySchedId === sc.id}
                    onClick={() => handleRunNow(sc)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "5px 10px",
                      borderRadius: "6px",
                      border: "1px solid #bfdbfe",
                      backgroundColor: "#eff6ff",
                      color: "#1d4ed8",
                      fontSize: "0.78rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <Send size={12} /> Send Now
                  </button>
                  <button
                    type="button"
                    disabled={busySchedId === sc.id}
                    onClick={() => toggleSchedule(sc)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "5px 10px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      fontSize: "0.78rem",
                      cursor: "pointer",
                    }}
                  >
                    {sc.isActive ? <Pause size={12} /> : <PlayCircle size={12} />}
                    {sc.isActive ? "Pause" : "Resume"}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSchedule(sc.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "5px 10px",
                      borderRadius: "6px",
                      border: "1px solid #fecaca",
                      backgroundColor: "#fef2f2",
                      color: "#dc2626",
                      fontSize: "0.78rem",
                      cursor: "pointer",
                    }}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {logs.length > 0 && (
          <>
            <h3 style={{ margin: "8px 0 0", fontSize: "1rem" }}>Recent Delivery Logs</h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                    <th style={{ padding: "6px 8px" }}>Time</th>
                    <th style={{ padding: "6px 8px" }}>Report</th>
                    <th style={{ padding: "6px 8px" }}>Status</th>
                    <th style={{ padding: "6px 8px" }}>Rows</th>
                    <th style={{ padding: "6px 8px" }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.slice(0, 10).map((l) => (
                    <tr key={l.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "6px 8px" }}>{new Date(l.executedAt).toLocaleString()}</td>
                      <td style={{ padding: "6px 8px" }}>{l.reportName}</td>
                      <td style={{ padding: "6px 8px", fontWeight: 700, color: l.status === "SENT" ? "#16a34a" : "#dc2626" }}>{l.status}</td>
                      <td style={{ padding: "6px 8px" }}>{l.rowCount}</td>
                      <td style={{ padding: "6px 8px", color: "#64748b" }}>{l.errorMessage || "Delivered"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <KalkiModal
        isOpen={Boolean(scheduleTarget)}
        onClose={() => setScheduleTarget(null)}
        title="Schedule Recurring Report Digest"
        subtitle={scheduleTarget?.name}
        maxWidth="540px"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ fontSize: "0.82rem", padding: "10px", borderRadius: "8px", backgroundColor: "#eff6ff", color: "#1e40af" }}>
            Date Window saved on this report:{" "}
            <strong>{String(scheduleTarget?.filtersJson?.dateMode || "FIXED")}</strong>.
            {String(scheduleTarget?.filtersJson?.dateMode || "FIXED") === "FIXED"
              ? " Note: Fixed ranges re-send the same dates each run. Save a view with 'Yesterday' or 'Last 7 Days' for rolling daily updates."
              : " Each scheduled run will automatically shift to the latest rolling window."}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
                Frequency
              </label>
              <select
                className="kalki-select"
                value={schedFrequency}
                onChange={(e) => setSchedFrequency(e.target.value as "DAILY" | "WEEKLY" | "MONTHLY")}
              >
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
                Send Time (IST)
              </label>
              <input
                type="time"
                value={schedTime}
                onChange={(e) => setSchedTime(e.target.value)}
                style={{ width: "100%", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
              />
            </div>
          </div>

          {schedFrequency === "WEEKLY" && (
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
                Day of Week
              </label>
              <select className="kalki-select" value={schedDow} onChange={(e) => setSchedDow(Number(e.target.value))}>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
                <option value={0}>Sunday</option>
              </select>
            </div>
          )}

          {schedFrequency === "MONTHLY" && (
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
                Day of Month (1–28)
              </label>
              <input
                type="number"
                min={1}
                max={28}
                value={schedDom}
                onChange={(e) => setSchedDom(Number(e.target.value))}
                style={{ width: "100%", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
              />
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
              WhatsApp Attachment Format
            </label>
            <select
              className="kalki-select"
              value={schedFormat}
              onChange={(e) => setSchedFormat(e.target.value as "PDF" | "XLSX" | "NONE")}
            >
              <option value="PDF">PDF Document + Summary Caption</option>
              <option value="XLSX">Excel (.xlsx) + Summary Caption</option>
              <option value="NONE">Text Summary Only</option>
            </select>
          </div>

          {session.isOwner && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", fontWeight: 600, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={schedAllLocs}
                onChange={(e) => setSchedAllLocs(e.target.checked)}
              />
              Consolidate All Branches (Owner Rollup)
            </label>
          )}

          {orgRecipients.length > 0 && (
            <div>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
                Select Team Recipients
              </label>
              <div style={{ maxHeight: "110px", overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "6px 8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                {orgRecipients.map((r) => (
                  <label key={r.employeeId} style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={selectedPhones.includes(r.phone)}
                      onChange={() =>
                        setSelectedPhones((prev) =>
                          prev.includes(r.phone) ? prev.filter((p) => p !== r.phone) : [...prev, r.phone],
                        )
                      }
                    />
                    {r.name} ({r.phone})
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: "4px" }}>
              Additional WhatsApp Phone Numbers (comma-separated)
            </label>
            <input
              type="text"
              value={customPhones}
              onChange={(e) => setCustomPhones(e.target.value)}
              placeholder="e.g. 9876543210, 9123456789"
              style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setScheduleTarget(null)}
              style={{ padding: "8px 14px", borderRadius: "6px", border: "1px solid #cbd5e1", backgroundColor: "#ffffff", cursor: "pointer" }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={schedSaving}
              onClick={confirmSchedule}
              style={{ padding: "8px 14px", borderRadius: "6px", border: "none", backgroundColor: "#2563eb", color: "#ffffff", fontWeight: 600, cursor: "pointer" }}
            >
              {schedSaving ? "Saving..." : "Confirm Schedule"}
            </button>
          </div>
        </div>
      </KalkiModal>
    </div>
  );
}
