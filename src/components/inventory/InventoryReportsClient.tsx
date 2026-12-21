"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Printer } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

export function InventoryReportsClient() {
  const { selected } = useSessionView();
  const [tab, setTab] = useState<"TREND" | "MENU" | "STATEMENT" | "VARIANCE">("TREND");
  const [from, setFrom] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    trend: any[];
    variance: any[];
    menuCosting: any[];
    statement: any[];
    eodSessions: any[];
  }>({ trend: [], variance: [], menuCosting: [], statement: [], eodSessions: [] });

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = `organizationId=${selected.organizationId}&locationId=${selected.locationId}&from=${from}&to=${to}`;
      const res = await apiGet<typeof data>(`/api/inventory/reports?${q}`);
      setData({
        trend: res.trend ?? [],
        variance: res.variance ?? [],
        menuCosting: res.menuCosting ?? [],
        statement: res.statement ?? [],
        eodSessions: res.eodSessions ?? [],
      });
    } finally {
      setLoading(false);
    }
  }, [selected, from, to]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function exportActiveCsv() {
    const dataset =
      tab === "MENU" ? data.menuCosting : tab === "STATEMENT" ? data.statement : tab === "VARIANCE" ? data.variance : data.trend;
    if (!dataset.length) return;
    const cols = Object.keys(dataset[0]);
    const csv = [
      cols.join(","),
      ...dataset.map((row) => cols.map((c) => `"${String(row[c] ?? "").replace(/"/g, '""')}"`).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inventory-${tab.toLowerCase()}-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to view inventory reports.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="REPORTS" />

      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.7rem" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <BarChart3 size={18} color="#2563eb" /> Reports &amp; Food Cost Analytics
            </h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              EOD reconciliation accuracy, shortage/surplus ₹ trends, menu engineering &amp; movement statement.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <input type="date" className="kalki-input" value={from} onChange={(e) => setFrom(e.target.value)} style={{ fontSize: "0.78rem", padding: "0.35rem 0.5rem" }} />
            <span style={{ color: "#64748b" }}>to</span>
            <input type="date" className="kalki-input" value={to} onChange={(e) => setTo(e.target.value)} style={{ fontSize: "0.78rem", padding: "0.35rem 0.5rem" }} />
            <button type="button" className="kalki-button kalki-button--secondary" onClick={exportActiveCsv} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}><Download size={13} /> CSV</button>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => window.print()} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}><Printer size={13} /> Print</button>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.8rem" }}>
          {[
            { k: "TREND" as const, l: "EOD Variance Trend" },
            { k: "MENU" as const, l: `Menu Costing (${data.menuCosting.length})` },
            { k: "STATEMENT" as const, l: `Movement Statement (${data.statement.length})` },
            { k: "VARIANCE" as const, l: `Theo vs Actual (${data.variance.length})` },
          ].map((t) => (
            <button key={t.k} type="button" className={`kalki-button ${tab === t.k ? "kalki-button--primary" : "kalki-button--secondary"}`} style={{ fontSize: "0.78rem", padding: "0.38rem 0.75rem" }} onClick={() => setTab(t.k)}>
              {t.l}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <StatusMessage tone="loading">Generating reports…</StatusMessage>
      ) : tab === "TREND" ? (
        <div className="kalki-card kalki-card--p-md">
          <h3 style={{ margin: "0 0 0.75rem 0" }}>Daily EOD Shortage vs Surplus Value (₹)</h3>
          {data.trend.length === 0 ? (
            <StatusMessage tone="empty">Submit EOD Stock Close counts to populate daily trend charts.</StatusMessage>
          ) : (
            <div style={{ width: "100%", height: "300px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="shortageValue" name="Shortage (₹)" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="surplusValue" name="Surplus (₹)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      ) : tab === "MENU" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
          {data.menuCosting.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">Configure recipes to see Food Cost % and margin per dish.</StatusMessage></div>
          ) : (
            <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
              <thead><tr><th>Dish</th><th>Sell Price</th><th>Recipe Cost</th><th>Margin</th><th>Food Cost %</th><th>30d Sold</th><th>30d Margin</th><th>Health</th></tr></thead>
              <tbody>
                {data.menuCosting.map((r: any) => (
                  <tr key={r.recipeId}>
                    <td><strong>{r.dishName}</strong> <span style={{ color: "#64748b", fontSize: "0.72rem" }}>({r.scope === "ORG_TEMPLATE" ? "Org" : "Branch"})</span></td>
                    <td>₹{r.sellingPrice}</td>
                    <td>₹{r.costPerPortion}</td>
                    <td><strong>₹{r.grossMargin}</strong></td>
                    <td style={{ fontWeight: 700, color: r.health === "HIGH" ? "#dc2626" : r.health === "WATCH" ? "#d97706" : "#059669" }}>{r.foodCostPct}%</td>
                    <td>{r.soldQty30d}</td>
                    <td>₹{r.totalMargin30d.toLocaleString("en-IN")}</td>
                    <td><strong style={{ fontSize: "0.72rem" }}>{r.health}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === "STATEMENT" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
          {data.statement.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No ledger movements in selected date range.</StatusMessage></div>
          ) : (
            <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
              <thead><tr><th>Item</th><th>Open</th><th>+ In</th><th>+ Trf In</th><th>− Trf Out</th><th>− Sales</th><th>− Waste</th><th>Adj</th><th>Close</th><th>Value (₹)</th></tr></thead>
              <tbody>
                {data.statement.map((r: any) => (
                  <tr key={r.vendorItemId}>
                    <td><strong>{r.itemName}</strong> ({r.unitOfMeasure})</td>
                    <td>{r.opening}</td>
                    <td style={{ color: "#059669" }}>+{r.receipts}</td>
                    <td>+{r.transfersIn}</td>
                    <td>−{r.transfersOut}</td>
                    <td style={{ color: "#dc2626" }}>−{r.salesDeduction}</td>
                    <td style={{ color: "#b45309" }}>−{r.wastage}</td>
                    <td>{r.adjustments}</td>
                    <td><strong>{r.closing}</strong></td>
                    <td>₹{r.closingValue.toLocaleString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
          {data.variance.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No sales deductions or actual consumption in this period.</StatusMessage></div>
          ) : (
            <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
              <thead><tr><th>Item</th><th>Theo (POS)</th><th>Actual</th><th>Variance</th><th>Cost Impact (₹)</th></tr></thead>
              <tbody>
                {data.variance.map((v: any) => (
                  <tr key={v.vendorItemId}>
                    <td><strong>{v.itemName}</strong></td>
                    <td>{v.theoreticalUsage} {v.unitOfMeasure}</td>
                    <td>{v.actualUsage} {v.unitOfMeasure}</td>
                    <td style={{ fontWeight: 700, color: v.varianceQty > 0 ? "#dc2626" : "#059669" }}>{v.varianceQty > 0 ? `+${v.varianceQty}` : v.varianceQty} {v.unitOfMeasure}</td>
                    <td style={{ fontWeight: 700, color: (v.varianceCost ?? 0) > 0 ? "#dc2626" : "#059669" }}>{v.varianceCost !== undefined ? `₹${v.varianceCost}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
