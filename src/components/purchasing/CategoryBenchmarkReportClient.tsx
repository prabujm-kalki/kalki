"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  fetchCategoryBenchmarkReport,
  CategoryBenchmarkReportResult,
  BenchmarkStatus,
} from "@/app/purchasing/benchmark-actions";
import type { PurchaseBenchmarkBasis } from "@/db/schema";
import {
  Sliders,
  Download,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  ArrowDownCircle,
  ExternalLink,
} from "lucide-react";

function getIstMonthBounds() {
  const istNowStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [year, month] = istNowStr.split("-");
  return {
    start: `${year}-${month}-01`,
    end: istNowStr,
  };
}

function formatCurrency(val: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function getStatusBadge(status: BenchmarkStatus, variancePct: number | null) {
  switch (status) {
    case "ABOVE_RANGE":
      return {
        label: `Crossed (+${variancePct?.toFixed(1)}%)`,
        bg: "#fef2f2",
        color: "#b91c1c",
        border: "#fecaca",
        icon: AlertTriangle,
      };
    case "BELOW_RANGE":
      return {
        label: `Below (${variancePct?.toFixed(1)}%)`,
        bg: "#eff6ff",
        color: "#1d4ed8",
        border: "#bfdbfe",
        icon: ArrowDownCircle,
      };
    case "WITHIN_RANGE":
      return {
        label: "Within Range",
        bg: "#f0fdf4",
        color: "#15803d",
        border: "#bbf7d0",
        icon: CheckCircle2,
      };
    default:
      return {
        label: "Not Set",
        bg: "#f8fafc",
        color: "#64748b",
        border: "#e2e8f0",
        icon: Sliders,
      };
  }
}

export function CategoryBenchmarkReportClient({
  organizationId,
  locationId,
  initialFrom,
  initialTo,
  initialBasis,
}: {
  organizationId: string;
  locationId: string;
  initialFrom?: string;
  initialTo?: string;
  initialBasis?: PurchaseBenchmarkBasis;
}) {
  const defaults = getIstMonthBounds();
  const [fromDate, setFromDate] = useState(initialFrom || defaults.start);
  const [toDate, setToDate] = useState(initialTo || defaults.end);
  const [basis, setBasis] = useState<PurchaseBenchmarkBasis>(initialBasis || "PCT_OF_SALES");
  const [report, setReport] = useState<CategoryBenchmarkReportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedCat, setExpandedCat] = useState<string | null>(null);

  const loadReport = async (f: string, t: string, b: PurchaseBenchmarkBasis) => {
    if (!organizationId) return;
    setLoading(true);
    const res = await fetchCategoryBenchmarkReport({
      organizationId,
      locationId,
      startDate: f,
      endDate: t,
      basis: b,
    });
    setReport(res);
    setLoading(false);
  };

  useEffect(() => {
    loadReport(fromDate, toDate, basis);
  }, [organizationId, locationId, fromDate, toDate, basis]);

  const handleExportCsv = () => {
    if (!report || report.rows.length === 0) return;
    const headers = [
      "Category",
      "Actual Spend (INR)",
      "% of Purchase",
      "% of Sales",
      "Basis",
      "Min %",
      "Max %",
      "Variance %",
      "Status",
    ];
    const lines = report.rows.map((r) => [
      `"${r.categoryName.replace(/"/g, '""')}"`,
      r.actualSpend,
      `${r.pctOfPurchase}%`,
      `${r.pctOfSales}%`,
      basis === "PCT_OF_SALES" ? "% of Sales" : "% of Total Purchase",
      r.minPct !== null ? `${r.minPct}%` : "",
      r.maxPct !== null ? `${r.maxPct}%` : "",
      r.variancePct !== null ? `${r.variancePct}%` : "",
      r.status,
    ]);
    const csv = [headers.join(","), ...lines.map((l) => l.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `purchase-category-benchmarks-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tenantQs =
    organizationId && locationId
      ? `&organizationId=${organizationId}&locationId=${locationId}`
      : organizationId
        ? `&organizationId=${organizationId}`
        : "";

  const configHref = `/purchasing/configuration${
    organizationId && locationId
      ? `?organizationId=${organizationId}&locationId=${locationId}`
      : organizationId
        ? `?organizationId=${organizationId}`
        : ""
  }`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "10px",
          padding: "14px 18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              backgroundColor: "#f1f5f9",
              padding: "3px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
            }}
          >
            <button
              type="button"
              onClick={() => setBasis("PCT_OF_SALES")}
              style={{
                border: "none",
                padding: "5px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                backgroundColor: basis === "PCT_OF_SALES" ? "#1e293b" : "transparent",
                color: basis === "PCT_OF_SALES" ? "#ffffff" : "#475569",
              }}
            >
              % of Sales
            </button>
            <button
              type="button"
              onClick={() => setBasis("PCT_OF_PURCHASE")}
              style={{
                border: "none",
                padding: "5px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                backgroundColor: basis === "PCT_OF_PURCHASE" ? "#1e293b" : "transparent",
                color: basis === "PCT_OF_PURCHASE" ? "#ffffff" : "#475569",
              }}
            >
              % of Total Purchase
            </button>
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px" }}>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={{
                padding: "5px 8px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                fontSize: "12px",
              }}
            />
            <span style={{ color: "#64748b" }}>to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              style={{
                padding: "5px 8px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                fontSize: "12px",
              }}
            />
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Link
            href={configHref}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 12px",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              backgroundColor: "#eff6ff",
              color: "#2563eb",
              border: "1px solid #bfdbfe",
              textDecoration: "none",
            }}
          >
            <Sliders size={13} />
            Set Benchmark Ranges
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report || report.rows.length === 0}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 12px",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              backgroundColor: "#ffffff",
              color: "#334155",
              border: "1px solid #cbd5e1",
              cursor: "pointer",
            }}
          >
            <Download size={13} />
            Export CSV
          </button>
        </div>
      </div>

      {report && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px" }}>
          <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "14px 18px" }}>
            <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 500 }}>Total Purchase Spend</div>
            <div style={{ fontSize: "22px", fontWeight: 700, color: "#0f172a", marginTop: "4px" }}>
              {formatCurrency(report.totalPurchase)}
            </div>
          </div>

          <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "14px 18px" }}>
            <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 500 }}>
              Total Sales ({basis === "PCT_OF_SALES" ? "Benchmark Base" : "Reference"})
            </div>
            <div style={{ fontSize: "22px", fontWeight: 700, color: "#0f172a", marginTop: "4px" }}>
              {formatCurrency(report.totalSales)}
            </div>
          </div>

          <div style={{ backgroundColor: report.aboveCount > 0 ? "#fef2f2" : "#ffffff", border: `1px solid ${report.aboveCount > 0 ? "#fecaca" : "#e2e8f0"}`, borderRadius: "10px", padding: "14px 18px" }}>
            <div style={{ fontSize: "12px", color: report.aboveCount > 0 ? "#991b1b" : "#64748b", fontWeight: 600 }}>
              Crossed Benchmark
            </div>
            <div style={{ fontSize: "22px", fontWeight: 700, color: report.aboveCount > 0 ? "#dc2626" : "#0f172a", marginTop: "4px" }}>
              {report.aboveCount} {report.aboveCount === 1 ? "Category" : "Categories"}
            </div>
          </div>

          <div style={{ backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "10px", padding: "14px 18px" }}>
            <div style={{ fontSize: "12px", color: "#166534", fontWeight: 600 }}>Within Acceptable Range</div>
            <div style={{ fontSize: "22px", fontWeight: 700, color: "#15803d", marginTop: "4px" }}>
              {report.withinCount} {report.withinCount === 1 ? "Category" : "Categories"}
            </div>
          </div>
        </div>
      )}

      <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px", overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "48px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
            Calculating category benchmarks...
          </div>
        ) : !report || report.rows.length === 0 ? (
          <div style={{ padding: "48px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
            No purchase or benchmark data found for this period.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="kalki-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ width: "32px" }} />
                  <th>Category</th>
                  <th style={{ textAlign: "right" }}>Actual Spend</th>
                  <th style={{ textAlign: "right" }}>
                    Actual % ({basis === "PCT_OF_SALES" ? "of Sales" : "of Purchase"})
                  </th>
                  <th style={{ textAlign: "right" }}>
                    {basis === "PCT_OF_SALES" ? "% of Purchase" : "% of Sales"}
                  </th>
                  <th style={{ textAlign: "center" }}>Acceptable Range</th>
                  <th style={{ textAlign: "center" }}>Status</th>
                  <th style={{ textAlign: "center" }}>Drill-down</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => {
                  const badge = getStatusBadge(row.status, row.variancePct);
                  const BadgeIcon = badge.icon;
                  const isExpanded = expandedCat === row.categoryName;
                  const rowBg = row.status === "ABOVE_RANGE" ? "#fffafa" : "transparent";

                  return (
                    <React.Fragment key={row.categoryName}>
                      <tr style={{ backgroundColor: rowBg }}>
                        <td style={{ textAlign: "center" }}>
                          {row.topItems.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedCat(isExpanded ? null : row.categoryName)}
                              style={{
                                background: "none",
                                border: "none",
                                cursor: "pointer",
                                color: "#64748b",
                                padding: "2px",
                                display: "inline-flex",
                              }}
                              title="Show top items in category"
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </button>
                          )}
                        </td>
                        <td style={{ fontWeight: 600, color: "#0f172a" }}>{row.categoryName}</td>
                        <td style={{ textAlign: "right", fontWeight: 600, color: "#0f172a" }}>
                          {formatCurrency(row.actualSpend)}
                        </td>
                        <td
                          style={{
                            textAlign: "right",
                            fontWeight: 700,
                            color: row.status === "ABOVE_RANGE" ? "#dc2626" : "#0f172a",
                          }}
                        >
                          {row.actualPct.toFixed(1)}%
                        </td>
                        <td style={{ textAlign: "right", color: "#64748b" }}>
                          {basis === "PCT_OF_SALES"
                            ? `${row.pctOfPurchase.toFixed(1)}%`
                            : `${row.pctOfSales.toFixed(1)}%`}
                        </td>
                        <td style={{ textAlign: "center", fontWeight: 500, color: "#334155" }}>
                          {row.maxPct !== null ? `${row.minPct ?? 0}% – ${row.maxPct}%` : "—"}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "3px 10px",
                              borderRadius: "9999px",
                              fontSize: "11px",
                              fontWeight: 600,
                              backgroundColor: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                              whiteSpace: "nowrap",
                            }}
                          >
                            <BadgeIcon size={12} />
                            {badge.label}
                          </span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <Link
                            href={`/purchasing/reports?type=all&category=${encodeURIComponent(row.categoryName)}&from=${fromDate}&to=${toDate}${tenantQs}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "#2563eb",
                              textDecoration: "none",
                            }}
                          >
                            View Bills <ExternalLink size={12} />
                          </Link>
                        </td>
                      </tr>

                      {isExpanded && row.topItems.length > 0 && (
                        <tr>
                          <td colSpan={8} style={{ backgroundColor: "#f8fafc", padding: "12px 24px" }}>
                            <div style={{ fontSize: "11px", fontWeight: 700, color: "#475569", marginBottom: "8px", textTransform: "uppercase" }}>
                              Top Items Driving {row.categoryName} Spend
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "8px" }}>
                              {row.topItems.map((item) => (
                                <div
                                  key={item.itemName}
                                  style={{
                                    backgroundColor: "#ffffff",
                                    border: "1px solid #e2e8f0",
                                    borderRadius: "6px",
                                    padding: "8px 12px",
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    fontSize: "12px",
                                  }}
                                >
                                  <div>
                                    <div style={{ fontWeight: 600, color: "#0f172a" }}>{item.itemName}</div>
                                    <div style={{ fontSize: "11px", color: "#64748b" }}>
                                      {item.qty} {item.uom} • Avg {formatCurrency(item.avgRate)}/{item.uom}
                                    </div>
                                  </div>
                                  <div style={{ fontWeight: 700, color: "#0f172a" }}>
                                    {formatCurrency(item.spend)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
