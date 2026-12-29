"use client";

import { useCallback, useEffect, useState } from "react";
import { Wand2, CheckCircle2, Upload } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";

export function BankReconPanel() {
  const { selected } = useSessionView();
  const [lines, setLines] = useState<any[]>([]);
  const [csvText, setCsvText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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

  async function importCsvLines() {
    if (!selected || !csvText.trim()) return;
    setError(null);
    setInfo(null);
    try {
      const parsed = csvText
        .trim()
        .split(/\r?\n/)
        .map((row) => {
          const [txDate, description, referenceNo, debit, credit] = row.split(",").map((s) => s.trim());
          return { txDate, description, referenceNo, debit, credit };
        })
        .filter((l) => l.txDate && l.description);

      const res = await apiPost<{ importedCount: number }>("/api/finance/banking/statements", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        lines: parsed,
      });
      setCsvText("");
      setInfo(`Imported ${res.importedCount} statement line(s).`);
      await loadLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    }
  }

  async function runAutoMatch() {
    if (!selected) return;
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ suggestedCount: number }>("/api/finance/banking/statements", {
        action: "AUTO_MATCH",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      setInfo(`Auto-matched ${res.suggestedCount} line(s).`);
      await loadLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto-match failed");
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
    <div className="card" style={{ padding: "16px", marginTop: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
        <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a" }}>
          Bank Statement Import & Auto-Reconciliation
        </h3>
        <button
          type="button"
          onClick={runAutoMatch}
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
            cursor: "pointer",
          }}
        >
          <Wand2 size={14} /> Auto-Match Invoices & POs
        </button>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {info && <StatusMessage tone="success">{info}</StatusMessage>}

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <textarea
          rows={3}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Paste CSV lines: YYYY-MM-DD, Description, ReferenceNo, Debit, Credit"
          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
        />
        <div>
          <button
            type="button"
            onClick={importCsvLines}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 14px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Upload size={14} /> Import Statement Lines
          </button>
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem" }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left" }}>
              <th style={{ padding: "8px" }}>Date</th>
              <th style={{ padding: "8px" }}>Description</th>
              <th style={{ padding: "8px" }}>Debit</th>
              <th style={{ padding: "8px" }}>Credit</th>
              <th style={{ padding: "8px" }}>Status</th>
              <th style={{ padding: "8px" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ padding: "8px" }}>{l.txDate}</td>
                <td style={{ padding: "8px" }}>{l.description}</td>
                <td style={{ padding: "8px" }}>₹{l.debit}</td>
                <td style={{ padding: "8px" }}>₹{l.credit}</td>
                <td style={{ padding: "8px", fontWeight: 600 }}>{l.matchStatus}</td>
                <td style={{ padding: "8px" }}>
                  {l.matchStatus !== "RECONCILED" && (
                    <button
                      type="button"
                      onClick={() => confirmReconcile(l.id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "4px 10px",
                        borderRadius: "6px",
                        border: "none",
                        backgroundColor: "#16a34a",
                        color: "#ffffff",
                        fontSize: "0.78rem",
                        cursor: "pointer",
                      }}
                    >
                      <CheckCircle2 size={13} /> Reconcile
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
