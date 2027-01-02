"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

export function InventoryReportsClient() {
  const { selected } = useSessionView();
  const [tab, setTab] = useState<"EOD_DIFF" | "TREND" | "MENU" | "STATEMENT" | "VARIANCE">("EOD_DIFF");
  const [from, setFrom] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<{
    trend: any[];
    variance: any[];
    menuCosting: any[];
    statement: any[];
    eodSessions: any[];
    eodDifferences: any[];
  }>({ trend: [], variance: [], menuCosting: [], statement: [], eodSessions: [], eodDifferences: [] });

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
        eodDifferences: res.eodDifferences ?? [],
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
      tab === "EOD_DIFF"
        ? data.eodDifferences
        : tab === "MENU"
        ? data.menuCosting
        : tab === "STATEMENT"
        ? data.statement
        : tab === "VARIANCE"
        ? data.variance
        : data.trend;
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

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.menuCosting.filter((r: any) => {
      if (healthFilter !== "ALL" && r.health !== healthFilter) return false;
      if (q && !String(r.dishName || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.menuCosting, search, healthFilter]);

  const filteredStatement = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.statement.filter((r: any) => !q || String(r.itemName || "").toLowerCase().includes(q));
  }, [data.statement, search]);

  const filteredVariance = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.variance.filter((v: any) => !q || String(v.itemName || "").toLowerCase().includes(q));
  }, [data.variance, search]);

  const filteredEodDiff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.eodDifferences.filter((r: any) => !q || String(r.itemName || "").toLowerCase().includes(q));
  }, [data.eodDifferences, search]);

  const activeTotal =
    tab === "EOD_DIFF"
      ? filteredEodDiff.length
      : tab === "MENU"
      ? filteredMenu.length
      : tab === "STATEMENT"
      ? filteredStatement.length
      : tab === "VARIANCE"
      ? filteredVariance.length
      : 0;
  const totalPages = Math.max(1, Math.ceil(activeTotal / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;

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
            <input type="date" className="kalki-input" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: "auto", fontSize: "0.78rem", padding: "0.35rem 0.5rem" }} />
            <span style={{ color: "#64748b" }}>to</span>
            <input type="date" className="kalki-input" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: "auto", fontSize: "0.78rem", padding: "0.35rem 0.5rem" }} />
            <button type="button" className="kalki-button kalki-button--secondary" onClick={exportActiveCsv} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}><Download size={13} /> CSV</button>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => window.print()} style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}><Printer size={13} /> Print</button>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.8rem" }}>
          {[
            { k: "EOD_DIFF" as const, l: `EOD Difference (${data.eodDifferences.length})` },
            { k: "TREND" as const, l: "EOD Variance Trend" },
            { k: "MENU" as const, l: `Menu Costing (${data.menuCosting.length})` },
            { k: "STATEMENT" as const, l: `Movement Statement (${data.statement.length})` },
            { k: "VARIANCE" as const, l: `Theo vs Actual (${data.variance.length})` },
          ].map((t) => (
            <button key={t.k} type="button" className={`kalki-button ${tab === t.k ? "kalki-button--primary" : "kalki-button--secondary"}`} style={{ fontSize: "0.78rem", padding: "0.38rem 0.75rem" }} onClick={() => { setTab(t.k); setCurrentPage(1); }}>
              {t.l}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <StatusMessage tone="loading">Generating reports…</StatusMessage>
      ) : tab === "EOD_DIFF" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          <FilterBar embedded searchQuery={search} onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }} searchPlaceholder="Search item name…" onResetFilters={() => { setSearch(""); setCurrentPage(1); }} />
          {filteredEodDiff.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{data.eodDifferences.length === 0 ? "No EOD stock close submissions in this date range." : "No items match your search."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Item</th>
                      <th>Expected</th>
                      <th>EOD Close</th>
                      <th>Difference</th>
                      <th>Impact (₹)</th>
                      <th>Result</th>
                      <th>Stock Posting</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEodDiff.slice(pageStart, pageStart + pageSize).map((r: any) => (
                      <tr key={r.id}>
                        <td>{r.businessDate}</td>
                        <td><strong>{r.itemName}</strong> ({r.unitOfMeasure})</td>
                        <td>{r.expectedQty}</td>
                        <td><strong>{r.physicalQty}</strong></td>
                        <td style={{ fontWeight: 700, color: r.varianceQty < 0 ? "#dc2626" : r.varianceQty > 0 ? "#d97706" : "#059669" }}>
                          {r.varianceQty > 0 ? `+${r.varianceQty}` : r.varianceQty} ({r.variancePct}%)
                        </td>
                        <td style={{ fontWeight: 600, color: r.varianceValue < 0 ? "#dc2626" : r.varianceValue > 0 ? "#d97706" : "#475569" }}>
                          ₹{r.varianceValue}
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, fontSize: "0.72rem", color: r.status === "SHORTAGE" ? "#dc2626" : r.status === "SURPLUS" ? "#d97706" : "#059669" }}>
                            {r.status}
                          </span>
                        </td>
                        <td>
                          {r.sessionStatus === "APPROVED" ? (
                            <span style={{ fontSize: "0.74rem", fontWeight: 600, color: "#059669" }}>Updated</span>
                          ) : (
                            <Link href="/inventory/eod-count" style={{ fontSize: "0.74rem", fontWeight: 600, color: "#2563eb", textDecoration: "underline" }}>
                              {r.sessionStatus} (Review)
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination totalItems={filteredEodDiff.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="lines" />
            </>
          )}
        </div>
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
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          <FilterBar
            embedded
            searchQuery={search}
            onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }}
            searchPlaceholder="Search dish name…"
            filters={[{
              key: "health",
              label: "Cost Health",
              value: healthFilter,
              onChange: (val) => { setHealthFilter(val); setCurrentPage(1); },
              options: [
                { label: "All Health", value: "ALL" },
                { label: "High Cost", value: "HIGH" },
                { label: "Watch", value: "WATCH" },
                { label: "Healthy", value: "HEALTHY" },
              ],
            }]}
            onResetFilters={() => { setSearch(""); setHealthFilter("ALL"); setCurrentPage(1); }}
          />
          {filteredMenu.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{data.menuCosting.length === 0 ? "Configure recipes to see Food Cost % and margin per dish." : "No dishes match your filters."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                  <thead><tr><th>Dish</th><th>Sell Price</th><th>Recipe Cost</th><th>Margin</th><th>Food Cost %</th><th>30d Sold</th><th>30d Margin</th><th>Health</th></tr></thead>
                  <tbody>
                    {filteredMenu.slice(pageStart, pageStart + pageSize).map((r: any) => (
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
              </div>
              <TablePagination totalItems={filteredMenu.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="dishes" />
            </>
          )}
        </div>
      ) : tab === "STATEMENT" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          <FilterBar embedded searchQuery={search} onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }} searchPlaceholder="Search item name…" onResetFilters={() => { setSearch(""); setCurrentPage(1); }} />
          {filteredStatement.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{data.statement.length === 0 ? "No ledger movements in selected date range." : "No items match your search."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                  <thead><tr><th>Item</th><th>Open</th><th>+ In</th><th>+ Trf In</th><th>− Trf Out</th><th>− Sales</th><th>− Waste</th><th>Adj</th><th>Close</th><th>Value (₹)</th></tr></thead>
                  <tbody>
                    {filteredStatement.slice(pageStart, pageStart + pageSize).map((r: any) => (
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
              </div>
              <TablePagination totalItems={filteredStatement.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="items" />
            </>
          )}
        </div>
      ) : (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          <FilterBar embedded searchQuery={search} onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }} searchPlaceholder="Search item name…" onResetFilters={() => { setSearch(""); setCurrentPage(1); }} />
          {filteredVariance.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{data.variance.length === 0 ? "No sales deductions or actual consumption in this period." : "No items match your search."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                  <thead><tr><th>Item</th><th>Theo (POS)</th><th>Actual</th><th>Variance</th><th>Cost Impact (₹)</th></tr></thead>
                  <tbody>
                    {filteredVariance.slice(pageStart, pageStart + pageSize).map((v: any) => (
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
              </div>
              <TablePagination totalItems={filteredVariance.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="items" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
