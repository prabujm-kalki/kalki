"use client";

import { useCallback, useEffect, useState } from "react";
import { Barcode, RefreshCw, ShoppingCart, Printer } from "lucide-react";
import { jsPDF } from "jspdf";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";

export function BarcodeAndReorderPanel() {
  const { selected } = useSessionView();
  const [barcodes, setBarcodes] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [bRes, rRes] = await Promise.all([
        apiGet<{ barcodes: any[] }>(`/api/inventory/barcodes?${qs}`),
        apiGet<{ rules: any[] }>(`/api/inventory/reorder-rules?${qs}`),
      ]);
      setBarcodes(bRes.barcodes || []);
      setRules(rRes.rules || []);
    } catch {
      // Ignore secondary load errors
    }
  }, [selected]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleBarcodeLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !scanCode.trim()) return;
    setError(null);
    setScanResult(null);
    try {
      const qs = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        code: scanCode.trim(),
      });
      const res = await apiGet<{ item: any }>(`/api/inventory/barcodes?${qs.toString()}`);
      setScanResult(res.item);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Barcode not found");
    }
  }

  async function triggerAutoPOs() {
    if (!selected) return;
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ count: number }>("/api/inventory/reorder-rules", {
        action: "AUTO_GENERATE_POS",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      setInfo(`Generated ${res.count} draft PO(s) from min-stock reorder rules.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto-PO generation failed");
    }
  }

  function printBarcodeSheet() {
    if (barcodes.length === 0) return;
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text("Kalki BOS — Item Barcode Labels", 14, 16);
    let y = 28;
    barcodes.slice(0, 30).forEach((b) => {
      doc.setFontSize(10);
      doc.text(`${b.itemName} (${b.unit})  |  CODE: ${b.barcode}`, 14, y);
      y += 8;
    });
    doc.save("kalki-barcode-labels.pdf");
  }

  if (!selected) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "16px" }}>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {info && <StatusMessage tone="success">{info}</StatusMessage>}

      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
            <Barcode size={18} /> Barcode Scanner Lookup & Labels
          </h3>
          <button
            type="button"
            onClick={printBarcodeSheet}
            disabled={barcodes.length === 0}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Printer size={14} /> Print Label Sheet
          </button>
        </div>

        <form onSubmit={handleBarcodeLookup} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <input
            type="text"
            value={scanCode}
            onChange={(e) => setScanCode(e.target.value)}
            placeholder="Scan or type barcode / SKU and press Enter..."
            style={{ flex: 1, minWidth: "240px", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
          />
          <button
            type="submit"
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Lookup
          </button>
        </form>

        {scanResult && (
          <div style={{ padding: "10px 12px", borderRadius: "8px", backgroundColor: "#eff6ff", border: "1px solid #bfdbfe", fontSize: "0.88rem" }}>
            <strong>{scanResult.nameEn}</strong> ({scanResult.unit}) — Barcode: <code>{scanResult.barcode}</code> • Price: ₹{scanResult.currentPrice}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
            <ShoppingCart size={18} /> Automated Min/Max Reorder Rules
          </h3>
          <button
            type="button"
            onClick={triggerAutoPOs}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 14px",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#16a34a",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={14} /> Run Auto-PO Check
          </button>
        </div>

        {rules.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No active reorder rules configured yet.</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left" }}>
                <th style={{ padding: "8px" }}>Item</th>
                <th style={{ padding: "8px" }}>Preferred Vendor</th>
                <th style={{ padding: "8px" }}>Min Qty</th>
                <th style={{ padding: "8px" }}>Reorder Qty</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "8px" }}>{r.itemName} ({r.unit})</td>
                  <td style={{ padding: "8px" }}>{r.vendorName || "-"}</td>
                  <td style={{ padding: "8px" }}>{r.minQty}</td>
                  <td style={{ padding: "8px" }}>{r.reorderQty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
