"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  Wand2,
  CheckCircle2,
  Upload,
  FileSpreadsheet,
  PlusCircle,
  ClipboardList,
  X,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import {
  BankColumnMapping,
  detectHeaderRowIndex,
  extractMappedBankLines,
  ParsedBankLine,
  parsePastedBankCsv,
  suggestBankColumnMapping,
} from "@/lib/bank-statement-parser";

type ImportTab = "UPLOAD" | "QUICK_ADD" | "PASTE";
type StatusFilter = "ALL" | "UNMATCHED" | "SUGGESTED" | "RECONCILED";

const STATUS_BADGE: Record<string, { bg: string; color: string; label: string }> = {
  UNMATCHED: { bg: "#f1f5f9", color: "#475569", label: "Unmatched" },
  SUGGESTED: { bg: "#fef3c7", color: "#92400e", label: "Suggested Match" },
  RECONCILED: { bg: "#dcfce7", color: "#166534", label: "Reconciled" },
};

const SOURCE_LABELS: Record<string, string> = {
  SALES_INVOICE: "Sales Invoice",
  PURCHASE_ORDER: "Purchase Order",
  MANUAL: "Manual",
};

const tabBtnStyle = (active: boolean): React.CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 14px",
  borderRadius: "6px",
  border: active ? "1px solid #4f46e5" : "1px solid #e2e8f0",
  backgroundColor: active ? "#eef2ff" : "#ffffff",
  color: active ? "#4338ca" : "#475569",
  fontWeight: active ? 600 : 500,
  fontSize: "0.83rem",
  cursor: "pointer",
});

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  fontSize: "0.85rem",
  backgroundColor: "#ffffff",
  color: "#0f172a",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "0.75rem",
  fontWeight: 600,
  color: "#475569",
  marginBottom: "4px",
};

export function BankReconPanel() {
  const { selected } = useSessionView();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [lines, setLines] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<ImportTab>("UPLOAD");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // File Upload + Mapping State
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [dataRows, setDataRows] = useState<unknown[][]>([]);
  const [mapping, setMapping] = useState<BankColumnMapping | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [savedPresetApplied, setSavedPresetApplied] = useState(false);

  // Quick Add State
  const [quickDate, setQuickDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [quickType, setQuickType] = useState<"DEBIT" | "CREDIT">("DEBIT");
  const [quickAmount, setQuickAmount] = useState("");
  const [quickDesc, setQuickDesc] = useState("");
  const [quickRef, setQuickRef] = useState("");

  // Paste CSV State
  const [csvText, setCsvText] = useState("");

  const loadLines = useCallback(async () => {
    if (!selected) return;
    try {
      const res = await apiGet<{ lines: any[] }>(
        `/api/finance/banking/statements?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
      );
      setLines(res.lines || []);
    } catch {
      // Ignore secondary errors
    }
  }, [selected]);

  useEffect(() => {
    loadLines();
  }, [loadLines]);

  const parsedFileResult = useMemo(() => {
    if (!mapping || dataRows.length === 0) return { lines: [] as ParsedBankLine[], skippedCount: 0 };
    return extractMappedBankLines(dataRows, mapping);
  }, [dataRows, mapping]);

  const statusCounts = useMemo(() => {
    const counts = { ALL: lines.length, UNMATCHED: 0, SUGGESTED: 0, RECONCILED: 0 };
    for (const l of lines) {
      if (l.matchStatus === "UNMATCHED") counts.UNMATCHED++;
      else if (l.matchStatus === "SUGGESTED") counts.SUGGESTED++;
      else if (l.matchStatus === "RECONCILED") counts.RECONCILED++;
    }
    return counts;
  }, [lines]);

  const filteredLines = useMemo(() => {
    if (statusFilter === "ALL") return lines;
    return lines.filter((l) => l.matchStatus === statusFilter);
  }, [lines, statusFilter]);

  function clearUploadedFile() {
    setFileName(null);
    setHeaders([]);
    setDataRows([]);
    setMapping(null);
    setSavedPresetApplied(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function processFile(file: File) {
    setError(null);
    setInfo(null);
    setSavedPresetApplied(false);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: "",
      });

      if (rawRows.length < 2) {
        throw new Error("The selected file has no transaction rows.");
      }

      const headerIdx = detectHeaderRowIndex(rawRows);
      const extractedHeaders = (rawRows[headerIdx] || []).map((h, i) => {
        const text = String(h ?? "").trim();
        return text || `Column ${i + 1}`;
      });
      const bodyRows = rawRows.slice(headerIdx + 1);

      setFileName(file.name);
      setHeaders(extractedHeaders);
      setDataRows(bodyRows);

      const signature = extractedHeaders.join("|");
      const saved = localStorage.getItem(`kalki_bank_stmt_map_${signature}`);
      if (saved) {
        setMapping(JSON.parse(saved));
        setSavedPresetApplied(true);
      } else {
        setMapping(suggestBankColumnMapping(extractedHeaders));
      }
    } catch (err) {
      clearUploadedFile();
      setError(err instanceof Error ? err.message : "Could not read statement file.");
    }
  }

  async function submitLines(linesToImport: ParsedBankLine[], onSuccess?: () => void) {
    if (!selected) return;
    if (linesToImport.length === 0) {
      setError("No valid statement lines found to import.");
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ importedCount: number }>("/api/finance/banking/statements", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        lines: linesToImport,
      });
      setInfo(`Imported ${res.importedCount} statement line(s).`);
      onSuccess?.();
      await loadLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleImportUploadedFile() {
    if (!mapping) return;
    if (!mapping.dateCol) {
      setError("Please select which column contains the Transaction Date.");
      return;
    }
    if (mapping.amountMode === "SEPARATE" && !mapping.debitCol && !mapping.creditCol) {
      setError("Please select at least one Debit or Credit column.");
      return;
    }
    if (mapping.amountMode === "SINGLE" && !mapping.amountCol) {
      setError("Please select the Amount column.");
      return;
    }

    if (headers.length > 0) {
      const signature = headers.join("|");
      localStorage.setItem(`kalki_bank_stmt_map_${signature}`, JSON.stringify(mapping));
    }

    await submitLines(parsedFileResult.lines, clearUploadedFile);
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(quickAmount);
    if (!quickDate || !Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid date and a positive amount.");
      return;
    }
    if (!quickDesc.trim()) {
      setError("Enter a short description (e.g., Vendor NEFT or Customer UPI).");
      return;
    }

    await submitLines(
      [
        {
          txDate: quickDate,
          description: quickDesc.trim(),
          referenceNo: quickRef.trim() || undefined,
          debit: quickType === "DEBIT" ? amt : 0,
          credit: quickType === "CREDIT" ? amt : 0,
        },
      ],
      () => {
        setQuickAmount("");
        setQuickDesc("");
        setQuickRef("");
      },
    );
  }

  async function handlePasteImport() {
    if (!csvText.trim()) return;
    const { lines: parsed } = parsePastedBankCsv(csvText);
    await submitLines(parsed, () => setCsvText(""));
  }

  async function runAutoMatch() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ suggestedCount: number }>("/api/finance/banking/statements", {
        action: "AUTO_MATCH",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      setInfo(
        res.suggestedCount > 0
          ? `Auto-matched ${res.suggestedCount} line(s) against your Sales Invoices & Purchase Orders.`
          : "No new automatic matches found for unmatched lines.",
      );
      await loadLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto-match failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReconcile(lineId: string) {
    if (!selected) return;
    setError(null);
    try {
      await apiPost("/api/finance/banking/statements", {
        action: "RECONCILE",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        lineId,
      });
      await loadLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reconciliation failed");
    }
  }

  if (!selected) return null;

  return (
    <div
      className="card"
      style={{ padding: "20px", marginTop: "16px", display: "flex", flexDirection: "column", gap: "16px" }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>
            Bank Statement Import & Auto-Reconciliation
          </h3>
          <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
            Upload your bank statement (.xlsx or .csv) or add entries to match against Sales Invoices & Purchase Orders.
          </p>
        </div>
        <button
          type="button"
          onClick={runAutoMatch}
          disabled={busy}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 14px",
            borderRadius: "6px",
            border: "none",
            backgroundColor: "#7c3aed",
            color: "#ffffff",
            fontWeight: 600,
            fontSize: "0.84rem",
            cursor: busy ? "not-allowed" : "pointer",
            opacity: busy ? 0.7 : 1,
          }}
        >
          <Wand2 size={14} /> Auto-Match Invoices & POs
        </button>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {info && <StatusMessage tone="success">{info}</StatusMessage>}

      {/* Import Mode Tabs */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" onClick={() => setActiveTab("UPLOAD")} style={tabBtnStyle(activeTab === "UPLOAD")}>
          <FileSpreadsheet size={15} /> Upload Bank File (.xlsx / .csv)
        </button>
        <button type="button" onClick={() => setActiveTab("QUICK_ADD")} style={tabBtnStyle(activeTab === "QUICK_ADD")}>
          <PlusCircle size={15} /> Quick Add Entry
        </button>
        <button type="button" onClick={() => setActiveTab("PASTE")} style={tabBtnStyle(activeTab === "PASTE")}>
          <ClipboardList size={15} /> Paste CSV / Excel Rows
        </button>
      </div>

      {/* TAB 1: UPLOAD FILE */}
      {activeTab === "UPLOAD" && (
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "16px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          {!fileName ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) processFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${isDragging ? "#4f46e5" : "#cbd5e1"}`,
                borderRadius: "8px",
                padding: "28px 16px",
                textAlign: "center",
                backgroundColor: isDragging ? "#eef2ff" : "#ffffff",
                cursor: "pointer",
                transition: "border-color 0.15s ease",
              }}
            >
              <Upload size={26} style={{ color: "#4f46e5", marginBottom: "8px" }} />
              <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "#0f172a" }}>
                Click to choose your bank statement or drag & drop here
              </div>
              <div style={{ fontSize: "0.8rem", color: "#64748b", marginTop: "4px" }}>
                Supports Excel (.xlsx, .xls) and CSV (.csv) exports from any bank. Columns are auto-detected.
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) processFile(f);
                }}
              />
            </div>
          ) : (
            <>
              {/* Selected File Banner */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  backgroundColor: "#ffffff",
                  padding: "10px 14px",
                  borderRadius: "6px",
                  border: "1px solid #e2e8f0",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <FileSpreadsheet size={18} style={{ color: "#16a34a" }} />
                  <span style={{ fontWeight: 600, fontSize: "0.88rem", color: "#0f172a" }}>{fileName}</span>
                  {savedPresetApplied && (
                    <span
                      style={{
                        fontSize: "0.73rem",
                        backgroundColor: "#dcfce7",
                        color: "#166534",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontWeight: 600,
                      }}
                    >
                      Saved column mapping applied
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={clearUploadedFile}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    border: "none",
                    background: "none",
                    color: "#64748b",
                    cursor: "pointer",
                    fontSize: "0.8rem",
                  }}
                >
                  <X size={14} /> Change file
                </button>
              </div>

              {/* Column Mapping Controls */}
              {mapping && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                    gap: "10px",
                    backgroundColor: "#ffffff",
                    padding: "12px",
                    borderRadius: "6px",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <div>
                    <label style={labelStyle}>Date Column *</label>
                    <select
                      value={mapping.dateCol}
                      onChange={(e) => setMapping({ ...mapping, dateCol: e.target.value })}
                      style={inputStyle}
                    >
                      <option value="">-- Select --</option>
                      {headers.map((h, i) => (
                        <option key={i} value={String(i)}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Description / Narration</label>
                    <select
                      value={mapping.descriptionCol}
                      onChange={(e) => setMapping({ ...mapping, descriptionCol: e.target.value })}
                      style={inputStyle}
                    >
                      <option value="">-- Select --</option>
                      {headers.map((h, i) => (
                        <option key={i} value={String(i)}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Reference / UTR No.</label>
                    <select
                      value={mapping.referenceCol}
                      onChange={(e) => setMapping({ ...mapping, referenceCol: e.target.value })}
                      style={inputStyle}
                    >
                      <option value="">(None)</option>
                      {headers.map((h, i) => (
                        <option key={i} value={String(i)}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Amount Format</label>
                    <select
                      value={mapping.amountMode}
                      onChange={(e) =>
                        setMapping({ ...mapping, amountMode: e.target.value as "SEPARATE" | "SINGLE" })
                      }
                      style={inputStyle}
                    >
                      <option value="SEPARATE">Separate Debit & Credit</option>
                      <option value="SINGLE">Single Amount Column</option>
                    </select>
                  </div>

                  {mapping.amountMode === "SEPARATE" ? (
                    <>
                      <div>
                        <label style={labelStyle}>Debit / Withdrawal</label>
                        <select
                          value={mapping.debitCol}
                          onChange={(e) => setMapping({ ...mapping, debitCol: e.target.value })}
                          style={inputStyle}
                        >
                          <option value="">(None)</option>
                          {headers.map((h, i) => (
                            <option key={i} value={String(i)}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Credit / Deposit</label>
                        <select
                          value={mapping.creditCol}
                          onChange={(e) => setMapping({ ...mapping, creditCol: e.target.value })}
                          style={inputStyle}
                        >
                          <option value="">(None)</option>
                          {headers.map((h, i) => (
                            <option key={i} value={String(i)}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label style={labelStyle}>Amount Column *</label>
                        <select
                          value={mapping.amountCol}
                          onChange={(e) => setMapping({ ...mapping, amountCol: e.target.value })}
                          style={inputStyle}
                        >
                          <option value="">-- Select --</option>
                          {headers.map((h, i) => (
                            <option key={i} value={String(i)}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Dr / Cr Type Column</label>
                        <select
                          value={mapping.typeCol}
                          onChange={(e) => setMapping({ ...mapping, typeCol: e.target.value })}
                          style={inputStyle}
                        >
                          <option value="">(Use +/- sign)</option>
                          {headers.map((h, i) => (
                            <option key={i} value={String(i)}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Live Preview */}
              {parsedFileResult.lines.length > 0 ? (
                <div style={{ backgroundColor: "#ffffff", borderRadius: "6px", border: "1px solid #e2e8f0", overflow: "hidden" }}>
                  <div
                    style={{
                      padding: "8px 12px",
                      backgroundColor: "#f1f5f9",
                      fontSize: "0.78rem",
                      fontWeight: 600,
                      color: "#334155",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>
                      Preview (showing {Math.min(5, parsedFileResult.lines.length)} of{" "}
                      {parsedFileResult.lines.length} valid lines)
                    </span>
                    {parsedFileResult.skippedCount > 0 && (
                      <span style={{ color: "#64748b", fontWeight: 400 }}>
                        {parsedFileResult.skippedCount} non-transaction/blank row(s) skipped
                      </span>
                    )}
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                          <th style={{ padding: "6px 10px" }}>Date</th>
                          <th style={{ padding: "6px 10px" }}>Description</th>
                          <th style={{ padding: "6px 10px" }}>Ref / UTR</th>
                          <th style={{ padding: "6px 10px" }}>Debit</th>
                          <th style={{ padding: "6px 10px" }}>Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedFileResult.lines.slice(0, 5).map((row, idx) => (
                          <tr key={idx} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "6px 10px", whiteSpace: "nowrap" }}>{row.txDate}</td>
                            <td style={{ padding: "6px 10px" }}>{row.description}</td>
                            <td style={{ padding: "6px 10px", color: "#64748b" }}>{row.referenceNo || "—"}</td>
                            <td style={{ padding: "6px 10px" }}>{row.debit > 0 ? `₹${row.debit.toFixed(2)}` : "—"}</td>
                            <td style={{ padding: "6px 10px" }}>{row.credit > 0 ? `₹${row.credit.toFixed(2)}` : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: "0.82rem", color: "#b45309", backgroundColor: "#fef3c7", padding: "8px 12px", borderRadius: "6px" }}>
                  No valid transactions matched yet. Check that the Date and Debit/Credit columns above are mapped correctly.
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={handleImportUploadedFile}
                  disabled={busy || parsedFileResult.lines.length === 0}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 18px",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: "#4f46e5",
                    color: "#ffffff",
                    fontWeight: 600,
                    fontSize: "0.85rem",
                    cursor: busy || parsedFileResult.lines.length === 0 ? "not-allowed" : "pointer",
                    opacity: busy || parsedFileResult.lines.length === 0 ? 0.6 : 1,
                  }}
                >
                  <Upload size={14} /> Import {parsedFileResult.lines.length} Statement Line(s)
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: QUICK ADD SINGLE ENTRY */}
      {activeTab === "QUICK_ADD" && (
        <form
          onSubmit={handleQuickAdd}
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "16px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "10px",
              alignItems: "end",
            }}
          >
            <div>
              <label style={labelStyle}>Transaction Date *</label>
              <input
                type="date"
                value={quickDate}
                onChange={(e) => setQuickDate(e.target.value)}
                style={inputStyle}
                required
              />
            </div>

            <div>
              <label style={labelStyle}>Type *</label>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => setQuickType("DEBIT")}
                  style={{
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                    padding: "8px",
                    borderRadius: "6px",
                    border: quickType === "DEBIT" ? "1px solid #dc2626" : "1px solid #cbd5e1",
                    backgroundColor: quickType === "DEBIT" ? "#fef2f2" : "#ffffff",
                    color: quickType === "DEBIT" ? "#b91c1c" : "#475569",
                    fontWeight: 600,
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <ArrowUpRight size={14} /> Paid Out
                </button>
                <button
                  type="button"
                  onClick={() => setQuickType("CREDIT")}
                  style={{
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                    padding: "8px",
                    borderRadius: "6px",
                    border: quickType === "CREDIT" ? "1px solid #16a34a" : "1px solid #cbd5e1",
                    backgroundColor: quickType === "CREDIT" ? "#f0fdf4" : "#ffffff",
                    color: quickType === "CREDIT" ? "#15803d" : "#475569",
                    fontWeight: 600,
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <ArrowDownLeft size={14} /> Received
                </button>
              </div>
            </div>

            <div>
              <label style={labelStyle}>Amount (₹) *</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                placeholder="e.g., 4500"
                value={quickAmount}
                onChange={(e) => setQuickAmount(e.target.value)}
                style={inputStyle}
                required
              />
            </div>

            <div>
              <label style={labelStyle}>Description *</label>
              <input
                type="text"
                placeholder="e.g., Vendor NEFT payment"
                value={quickDesc}
                onChange={(e) => setQuickDesc(e.target.value)}
                style={inputStyle}
                required
              />
            </div>

            <div>
              <label style={labelStyle}>Reference / UTR</label>
              <input
                type="text"
                placeholder="Optional, e.g., UTR001"
                value={quickRef}
                onChange={(e) => setQuickRef(e.target.value)}
                style={inputStyle}
              />
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={busy}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 16px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#4f46e5",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.84rem",
                cursor: busy ? "not-allowed" : "pointer",
                opacity: busy ? 0.7 : 1,
              }}
            >
              <PlusCircle size={14} /> Add Statement Line
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: PASTE CSV / EXCEL ROWS */}
      {activeTab === "PASTE" && (
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "16px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "#475569" }}>
            Paste rows from CSV or directly from Excel (columns: <code>Date, Description, ReferenceNo, Debit, Credit</code>). Header rows are skipped automatically.
          </div>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={"2026-12-28, Vendor NEFT, UTR001, 4500, 0\n2026-12-28, Customer UPI, UTR002, 0, 12500"}
            style={{ ...inputStyle, fontFamily: "monospace" }}
          />
          <div>
            <button
              type="button"
              onClick={handlePasteImport}
              disabled={busy || !csvText.trim()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 16px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#4f46e5",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.84rem",
                cursor: busy || !csvText.trim() ? "not-allowed" : "pointer",
                opacity: busy || !csvText.trim() ? 0.6 : 1,
              }}
            >
              <Upload size={14} /> Import Pasted Lines
            </button>
          </div>
        </div>
      )}

      {/* Status Filter Pills */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", paddingTop: "4px" }}>
        {(["ALL", "UNMATCHED", "SUGGESTED", "RECONCILED"] as StatusFilter[]).map((st) => {
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              style={{
                padding: "4px 10px",
                borderRadius: "999px",
                border: active ? "1px solid #0f172a" : "1px solid #e2e8f0",
                backgroundColor: active ? "#0f172a" : "#ffffff",
                color: active ? "#ffffff" : "#475569",
                fontSize: "0.76rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {st === "ALL" ? "All" : STATUS_BADGE[st].label} ({statusCounts[st]})
            </button>
          );
        })}
      </div>

      {/* Statement Lines Table */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem" }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left", color: "#475569" }}>
              <th style={{ padding: "8px" }}>Date</th>
              <th style={{ padding: "8px" }}>Description</th>
              <th style={{ padding: "8px" }}>Debit (Out)</th>
              <th style={{ padding: "8px" }}>Credit (In)</th>
              <th style={{ padding: "8px" }}>Status</th>
              <th style={{ padding: "8px" }}>Matched To</th>
              <th style={{ padding: "8px" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredLines.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>
                  No statement lines yet. Upload a bank file or add an entry above to get started.
                </td>
              </tr>
            ) : (
              filteredLines.map((l) => {
                const badge = STATUS_BADGE[l.matchStatus] || STATUS_BADGE.UNMATCHED;
                const debitNum = Number(l.debit || 0);
                const creditNum = Number(l.credit || 0);
                return (
                  <tr key={l.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "8px", whiteSpace: "nowrap" }}>{l.txDate}</td>
                    <td style={{ padding: "8px" }}>
                      <div style={{ fontWeight: 500, color: "#0f172a" }}>{l.description}</div>
                      {l.referenceNo && (
                        <div style={{ fontSize: "0.74rem", color: "#64748b" }}>Ref: {l.referenceNo}</div>
                      )}
                    </td>
                    <td style={{ padding: "8px", color: debitNum > 0 ? "#b91c1c" : "#94a3b8" }}>
                      {debitNum > 0 ? `₹${debitNum.toFixed(2)}` : "—"}
                    </td>
                    <td style={{ padding: "8px", color: creditNum > 0 ? "#15803d" : "#94a3b8" }}>
                      {creditNum > 0 ? `₹${creditNum.toFixed(2)}` : "—"}
                    </td>
                    <td style={{ padding: "8px" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: "999px",
                          backgroundColor: badge.bg,
                          color: badge.color,
                          fontSize: "0.74rem",
                          fontWeight: 600,
                        }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: "8px", fontSize: "0.78rem", color: "#475569" }}>
                      {l.matchedSourceType ? SOURCE_LABELS[l.matchedSourceType] || l.matchedSourceType : "—"}
                    </td>
                    <td style={{ padding: "8px" }}>
                      {l.matchStatus !== "RECONCILED" && (
                        <button
                          type="button"
                          onClick={() => confirmReconcile(l.id)}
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
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <CheckCircle2 size={13} /> Reconcile
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
