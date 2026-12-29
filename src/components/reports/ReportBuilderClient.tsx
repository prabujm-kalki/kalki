"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Play, Save, Clock, FileSpreadsheet, FileText } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import {
  REPORT_ENTITY_CATALOG,
  type ReportColumnMeta,
  type ReportEntityType,
} from "@/domains/platform/reports.service";

export function ReportBuilderClient() {
  const { selected } = useSessionView();
  const [entityType, setEntityType] = useState<ReportEntityType>("SALES_INVOICES");
  const [selectedCols, setSelectedCols] = useState<string[]>(
    REPORT_ENTITY_CATALOG.SALES_INVOICES.columns.map((c) => c.key),
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [reportName, setReportName] = useState("");
  const [columns, setColumns] = useState<ReportColumnMeta[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [sRes, scRes] = await Promise.all([
        apiGet<{ reports: any[] }>(`/api/reports/saved?${qs}`),
        apiGet<{ schedules: any[] }>(`/api/reports/schedules?${qs}`),
      ]);
      setSavedReports(sRes.reports || []);
      setSchedules(scRes.schedules || []);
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
    setColumns([]);
    setRows([]);
  }

  function toggleColumn(key: string) {
    setSelectedCols((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function runPreview() {
    if (!selected) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiPost<{
        columns: ReportColumnMeta[];
        rows: Array<Record<string, unknown>>;
      }>("/api/reports/run", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        entityType,
        columns: selectedCols,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      setColumns(res.columns);
      setRows(res.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run report");
    } finally {
      setLoading(false);
    }
  }

  async function downloadFile(format: "xlsx" | "pdf") {
    if (!selected) return;
    setError(null);
    try {
      const resp = await fetch("/api/reports/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          entityType,
          columns: selectedCols,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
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
        filters: { dateFrom, dateTo },
      });
      setReportName("");
      setStatusMsg("Report saved.");
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save report");
    }
  }

  async function scheduleReport(savedReportId: string) {
    if (!selected) return;
    setError(null);
    try {
      await apiPost("/api/reports/schedules", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        savedReportId,
        frequency: "DAILY",
        channel: "WHATSAPP",
        recipients: [],
      });
      setStatusMsg("Daily WhatsApp digest scheduled.");
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule report");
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Custom Report Builder & Scheduled Digests
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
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
          </table>
        </div>
      )}

      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Saved Reports & Schedules</h3>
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
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>{sr.entityType}</div>
                </div>
                <button
                  type="button"
                  onClick={() => scheduleReport(sr.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <Clock size={13} /> Schedule Daily
                </button>
              </div>
            ))}
          </div>
        )}
        {schedules.length > 0 && (
          <div style={{ marginTop: "12px", fontSize: "0.82rem", color: "#475569" }}>
            Active schedules: {schedules.length} (Next run: {new Date(schedules[0].nextRunAt).toLocaleString()})
          </div>
        )}
      </div>
    </div>
  );
}
