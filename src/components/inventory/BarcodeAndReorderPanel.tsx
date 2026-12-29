"use client";

import { useCallback, useEffect, useState } from "react";
import { Barcode, RefreshCw, ShoppingCart, Printer, Sparkles, Trash2, Save } from "lucide-react";
import { jsPDF } from "jspdf";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost, apiSend } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";
import { encodeCode128 } from "@/lib/code128";

type BarcodeConfig = {
  barcodePrefix: string;
  barcodeSeparator: string;
  barcodeDigits: number;
  barcodeNextNumber: number;
  autoGenerateBarcode: boolean;
};

type CompactItem = {
  id: string;
  nameEn: string;
  unit: string;
};

function BarcodeSvg({ value, height = 28 }: { value: string; height?: number }) {
  const { segments, totalModules } = encodeCode128(value);
  if (totalModules === 0) return null;
  return (
    <svg
      viewBox={`0 0 ${totalModules} ${height}`}
      style={{ height: `${height}px`, width: "auto", maxWidth: "160px", display: "block", background: "#ffffff" }}
      aria-label={`Barcode ${value}`}
    >
      {segments.map((seg, idx) => (
        <rect key={idx} x={seg.x} y={0} width={seg.width} height={height} fill="#0f172a" />
      ))}
    </svg>
  );
}

function formatPreview(cfg: BarcodeConfig): string {
  const padded = String(Math.max(1, cfg.barcodeNextNumber)).padStart(Math.max(1, cfg.barcodeDigits), "0");
  const cleanPrefix = cfg.barcodePrefix.trim();
  return cleanPrefix ? `${cleanPrefix}${cfg.barcodeSeparator}${padded}` : padded;
}

export function BarcodeAndReorderPanel() {
  const { selected } = useSessionView();
  const [barcodes, setBarcodes] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [itemsList, setItemsList] = useState<CompactItem[]>([]);
  const [config, setConfig] = useState<BarcodeConfig>({
    barcodePrefix: "ITM",
    barcodeSeparator: "-",
    barcodeDigits: 5,
    barcodeNextNumber: 1,
    autoGenerateBarcode: true,
  });
  const [applyOrgWide, setApplyOrgWide] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [bulkGenerating, setBulkGenerating] = useState(false);

  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<any | null>(null);
  const [assignItemId, setAssignItemId] = useState("");
  const [assignCode, setAssignCode] = useState("");
  const [assigning, setAssigning] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [bRes, rRes, sRes, iRes] = await Promise.all([
        apiGet<{ barcodes: any[] }>(`/api/inventory/barcodes?${qs}`),
        apiGet<{ rules: any[] }>(`/api/inventory/reorder-rules?${qs}`),
        apiGet<{ settings: Partial<BarcodeConfig> }>(`/api/inventory/settings?${qs}`),
        apiGet<{ items: CompactItem[] }>(`/api/items?${qs}&itemType=ALL&compact=true`),
      ]);
      setBarcodes(bRes.barcodes || []);
      setRules(rRes.rules || []);
      if (sRes?.settings) {
        setConfig({
          barcodePrefix: sRes.settings.barcodePrefix ?? "ITM",
          barcodeSeparator: sRes.settings.barcodeSeparator ?? "-",
          barcodeDigits: Number(sRes.settings.barcodeDigits ?? 5),
          barcodeNextNumber: Number(sRes.settings.barcodeNextNumber ?? 1),
          autoGenerateBarcode: sRes.settings.autoGenerateBarcode ?? true,
        });
      }
      setItemsList(iRes.items || []);
    } catch {
      // Ignore secondary load errors
    }
  }, [selected]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingConfig(true);
    setError(null);
    setInfo(null);
    try {
      await apiSend("/api/inventory/settings", "PUT", {
        organizationId: selected.organizationId,
        locationId: applyOrgWide ? null : selected.locationId,
        barcodePrefix: config.barcodePrefix.trim(),
        barcodeSeparator: config.barcodeSeparator,
        barcodeDigits: Number(config.barcodeDigits) || 5,
        barcodeNextNumber: Math.max(1, Number(config.barcodeNextNumber) || 1),
        autoGenerateBarcode: config.autoGenerateBarcode,
      });
      setInfo(`Saved barcode numbering configuration (${applyOrgWide ? "org-wide default" : selected.locationName}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save barcode configuration");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleGenerateMissing() {
    if (!selected) return;
    setBulkGenerating(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ generatedCount: number; nextNumber: number }>("/api/inventory/barcodes", {
        action: "GENERATE_MISSING",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      setInfo(
        res.generatedCount > 0
          ? `Generated ${res.generatedCount} barcode(s) for items without barcodes.`
          : "All active items in this location already have barcodes.",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate missing barcodes");
    } finally {
      setBulkGenerating(false);
    }
  }

  async function handleAssignBarcode(autoGenerate: boolean) {
    if (!selected || !assignItemId) {
      setError("Please select an item first.");
      return;
    }
    if (!autoGenerate && !assignCode.trim()) {
      setError("Enter/scan a barcode or click Auto-Generate.");
      return;
    }
    setAssigning(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiPost<{ barcode: { barcode: string } }>(
        "/api/inventory/barcodes",
        autoGenerate
          ? {
              action: "AUTO_GENERATE",
              organizationId: selected.organizationId,
              locationId: selected.locationId,
              itemId: assignItemId,
            }
          : {
              organizationId: selected.organizationId,
              locationId: selected.locationId,
              itemId: assignItemId,
              barcode: assignCode.trim(),
            },
      );
      setInfo(`Assigned barcode ${res.barcode.barcode}.`);
      setAssignCode("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign barcode");
    } finally {
      setAssigning(false);
    }
  }

  async function handleDeleteBarcode(barcodeId: string) {
    if (!selected) return;
    setError(null);
    setInfo(null);
    try {
      const qs = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        id: barcodeId,
      });
      await apiSend(`/api/inventory/barcodes?${qs.toString()}`, "DELETE");
      setInfo("Removed barcode.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove barcode");
    }
  }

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
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const cols = 3;
    const rowsPerPage = 7;
    const marginX = 12;
    const marginY = 18;
    const cellW = 62;
    const cellH = 36;

    doc.setFontSize(12);
    doc.text("Kalki BOS — Item Barcode Labels", marginX, 11);

    barcodes.forEach((b, index) => {
      const pageIndex = Math.floor(index / (cols * rowsPerPage));
      const posOnPage = index % (cols * rowsPerPage);
      if (index > 0 && posOnPage === 0) {
        doc.addPage();
        doc.setFontSize(12);
        doc.text("Kalki BOS — Item Barcode Labels", marginX, 11);
      }

      const col = posOnPage % cols;
      const row = Math.floor(posOnPage / cols);
      const x = marginX + col * cellW;
      const y = marginY + row * cellH;

      doc.setDrawColor(226, 232, 240);
      doc.rect(x, y, cellW - 4, cellH - 4);

      doc.setFontSize(8.5);
      const title = `${b.itemName} (${b.unit})`.slice(0, 30);
      doc.text(title, x + 3, y + 6);

      const { segments, totalModules } = encodeCode128(String(b.barcode));
      if (totalModules > 0) {
        const maxBarW = cellW - 10;
        const moduleW = Math.min(0.42, maxBarW / totalModules);
        const startX = x + 3 + (maxBarW - totalModules * moduleW) / 2;
        doc.setFillColor(15, 23, 42);
        for (const seg of segments) {
          doc.rect(startX + seg.x * moduleW, y + 9, seg.width * moduleW, 14, "F");
        }
      }

      doc.setFontSize(8);
      doc.text(String(b.barcode), x + (cellW - 4) / 2, y + 28, { align: "center" });
      void pageIndex;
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
          <div>
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
              <Sparkles size={18} /> Barcode Numbering &amp; Auto-Generation
            </h3>
            <p style={{ margin: "2px 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Configure sequential internal Code-128 barcodes (prefix, digits, starting serial) and auto-assign to new or existing items.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateMissing}
            disabled={bulkGenerating}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 12px",
              borderRadius: "6px",
              border: "1px solid #2563eb",
              backgroundColor: "#eff6ff",
              color: "#1d4ed8",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: bulkGenerating ? "not-allowed" : "pointer",
            }}
          >
            <Sparkles size={14} /> {bulkGenerating ? "Generating..." : "Generate for Missing Items"}
          </button>
        </div>

        <form onSubmit={handleSaveConfig} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.8rem", fontWeight: 600, color: "#334155" }}>
              Prefix (optional)
              <input
                type="text"
                maxLength={16}
                value={config.barcodePrefix}
                onChange={(e) => setConfig((c) => ({ ...c, barcodePrefix: e.target.value }))}
                placeholder="ITM"
                style={{ padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.8rem", fontWeight: 600, color: "#334155" }}>
              Separator
              <select
                value={config.barcodeSeparator}
                onChange={(e) => setConfig((c) => ({ ...c, barcodeSeparator: e.target.value }))}
                style={{ padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem", backgroundColor: "#ffffff" }}
              >
                <option value="-">Hyphen (-)</option>
                <option value="">None</option>
                <option value="_">Underscore (_)</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.8rem", fontWeight: 600, color: "#334155" }}>
              Serial Digits
              <input
                type="number"
                min={1}
                max={12}
                value={config.barcodeDigits}
                onChange={(e) => setConfig((c) => ({ ...c, barcodeDigits: Number(e.target.value) || 5 }))}
                style={{ padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.8rem", fontWeight: 600, color: "#334155" }}>
              Next / Starting Number
              <input
                type="number"
                min={1}
                value={config.barcodeNextNumber}
                onChange={(e) => setConfig((c) => ({ ...c, barcodeNextNumber: Number(e.target.value) || 1 }))}
                style={{ padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
              />
            </label>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.84rem", color: "#0f172a", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.autoGenerateBarcode}
                  onChange={(e) => setConfig((c) => ({ ...c, autoGenerateBarcode: e.target.checked }))}
                />
                Auto-generate barcode when creating new items
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.82rem", color: "#475569", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={applyOrgWide}
                  onChange={(e) => setApplyOrgWide(e.target.checked)}
                />
                Apply as org-wide default
              </label>
              <span style={{ padding: "4px 10px", borderRadius: "999px", backgroundColor: "#f1f5f9", fontSize: "0.8rem", color: "#0f172a", fontWeight: 600 }}>
                Next Preview: <code>{formatPreview(config)}</code>
              </span>
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 14px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#0f172a",
                color: "#ffffff",
                fontSize: "0.84rem",
                fontWeight: 600,
                cursor: savingConfig ? "not-allowed" : "pointer",
              }}
            >
              <Save size={14} /> {savingConfig ? "Saving..." : "Save Numbering Config"}
            </button>
          </div>
        </form>
      </div>

      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
            <Barcode size={18} /> Barcode Scanner Lookup, Assignment &amp; Labels ({barcodes.length})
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
              backgroundColor: barcodes.length === 0 ? "#f8fafc" : "#ffffff",
              color: barcodes.length === 0 ? "#94a3b8" : "#0f172a",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: barcodes.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            <Printer size={14} /> Print Label Sheet (Code-128 PDF)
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
          <div style={{ padding: "10px 12px", borderRadius: "8px", backgroundColor: "#eff6ff", border: "1px solid #bfdbfe", fontSize: "0.88rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <strong>{scanResult.nameEn}</strong> ({scanResult.unit}) — Barcode: <code>{scanResult.barcode}</code> • Price: ₹{scanResult.currentPrice}
            </div>
            <BarcodeSvg value={String(scanResult.barcode)} height={26} />
          </div>
        )}

        <div style={{ paddingTop: "8px", borderTop: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ fontSize: "0.83rem", fontWeight: 700, color: "#334155" }}>Assign Barcode to Item</div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={assignItemId}
              onChange={(e) => setAssignItemId(e.target.value)}
              style={{ flex: 1, minWidth: "200px", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", backgroundColor: "#ffffff" }}
            >
              <option value="">Select item...</option>
              {itemsList.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.nameEn} ({it.unit})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={assignCode}
              onChange={(e) => setAssignCode(e.target.value)}
              placeholder="Scan manufacturer EAN or enter code (optional)"
              style={{ flex: 1, minWidth: "220px", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1" }}
            />
            <button
              type="button"
              disabled={assigning || !assignItemId || !assignCode.trim()}
              onClick={() => void handleAssignBarcode(false)}
              style={{
                padding: "8px 14px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                fontWeight: 600,
                fontSize: "0.83rem",
                cursor: assigning || !assignItemId || !assignCode.trim() ? "not-allowed" : "pointer",
              }}
            >
              Assign Entered
            </button>
            <button
              type="button"
              disabled={assigning || !assignItemId}
              onClick={() => void handleAssignBarcode(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "8px 14px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#0f766e",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.83rem",
                cursor: assigning || !assignItemId ? "not-allowed" : "pointer",
              }}
            >
              <Sparkles size={14} /> Auto-Generate
            </button>
          </div>
        </div>

        {barcodes.length > 0 && (
          <div style={{ maxHeight: "260px", overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
              <thead>
                <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left", backgroundColor: "#f8fafc" }}>
                  <th style={{ padding: "8px" }}>Item</th>
                  <th style={{ padding: "8px" }}>Barcode</th>
                  <th style={{ padding: "8px" }}>Label Preview</th>
                  <th style={{ padding: "8px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {barcodes.map((b) => (
                  <tr key={b.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "8px", fontWeight: 600 }}>
                      {b.itemName} <span style={{ color: "#64748b", fontWeight: 400 }}>({b.unit})</span>
                    </td>
                    <td style={{ padding: "8px" }}>
                      <code>{b.barcode}</code>
                    </td>
                    <td style={{ padding: "6px 8px" }}>
                      <BarcodeSvg value={String(b.barcode)} height={22} />
                    </td>
                    <td style={{ padding: "8px", textAlign: "right" }}>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBarcode(b.id)}
                        title="Remove barcode"
                        style={{
                          padding: "4px 8px",
                          borderRadius: "4px",
                          border: "1px solid #fecaca",
                          backgroundColor: "#fef2f2",
                          color: "#b91c1c",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
