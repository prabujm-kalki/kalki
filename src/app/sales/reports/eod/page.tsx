"use client";

import React, { useState, useEffect, Suspense } from "react";
import { Download, FileText, IndianRupee, Wallet, CheckCircle2, Clock, AlertCircle } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSessionView } from "@/components/AppShell";
import { fetchOrgLocations } from "@/app/sales/reports/actions";
import { fetchDayCloseContext } from "@/domains/sales/eod-actions";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

interface EODContextData {
  isClosed: boolean;
  closedRecord: {
    id: string;
    date: string;
    status?: string;
    closingCashInHand?: string | null;
    declaredUpi?: string | null;
    closedAt?: string | Date | null;
  } | null;
  existingDenominations: { denomination: number; count: number }[];
  openingCash: number;
  cashExpenses: number;
  upiExpenses: number;
  expensesList: {
    id: string;
    voucherNumber: string | null;
    vendorName: string | null;
    itemName: string | null;
    totalAmount: string | null;
    paymentSource: string | null;
    auditStatus: string | null;
  }[];
  contraPettyCash?: {
    in: number;
    out: number;
    net: number;
  };
  systemSales: {
    cash: number;
    upi: number;
    other: number;
    total: number;
  };
}

function EODReportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selected: scope } = useSessionView();

  const todayStr = new Date().toISOString().split("T")[0];
  const currentDate = searchParams.get("date") || todayStr;
  const currentLocation = searchParams.get("locationId") || scope?.locationId || "";

  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [eodData, setEodData] = useState<EODContextData | null>(null);

  useEffect(() => {
    let active = true;
    const loadLocations = async () => {
      if (!scope?.organizationId) return;
      try {
        const locs = await fetchOrgLocations(scope.organizationId);
        if (active) setLocations(locs);
      } catch (err) {
        console.error("Failed to load locations:", err);
      }
    };
    loadLocations();
    return () => { active = false; };
  }, [scope?.organizationId]);

  useEffect(() => {
    let active = true;
    const loadEod = async () => {
      if (!scope?.organizationId || !currentLocation) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDayCloseContext(scope.organizationId, currentLocation, currentDate);
        if (!active) return;
        if (res.error) {
          setError(res.error);
          setEodData(null);
        } else if (res.success && res.data) {
          setEodData(res.data as EODContextData);
        }
      } catch (err: any) {
        if (active) setError(err?.message || "Failed to load EOD report");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadEod();
    return () => { active = false; };
  }, [scope?.organizationId, currentLocation, currentDate]);

  const updateParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`?${params.toString()}`);
  };

  const formatCurrency = (val: number) =>
    `₹${val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const contraNet = eodData?.contraPettyCash?.net ?? 0;

  const expectedCashInDrawer = eodData
    ? eodData.openingCash + eodData.systemSales.cash - eodData.cashExpenses + contraNet
    : 0;

  const actualCountedCash = eodData?.isClosed
    ? eodData.existingDenominations.reduce((sum, d) => sum + d.denomination * d.count, 0) ||
      parseFloat(eodData.closedRecord?.closingCashInHand || "0")
    : null;

  const actualDeclaredUpi = eodData?.isClosed
    ? parseFloat(eodData.closedRecord?.declaredUpi || "0")
    : null;

  const cashVariance = actualCountedCash !== null ? actualCountedCash - expectedCashInDrawer : null;
  const upiVariance = actualDeclaredUpi !== null && eodData ? actualDeclaredUpi - eodData.systemSales.upi : null;

  const selectedLocationName =
    locations.find((l) => l.id === currentLocation)?.name || "Selected Branch";

  const handleExportCSV = () => {
    if (!eodData) return;
    const rows = [
      ["EOD Report", currentDate, selectedLocationName],
      ["Status", eodData.isClosed ? "Closed" : "Open (Pending Close)"],
      [],
      ["Metric", "Amount (INR)"],
      ["Total System Sales", eodData.systemSales.total.toFixed(2)],
      ["Cash Sales", eodData.systemSales.cash.toFixed(2)],
      ["UPI / Online Sales", eodData.systemSales.upi.toFixed(2)],
      ["Other / Card Sales", eodData.systemSales.other.toFixed(2)],
      ["Opening Cash Float", eodData.openingCash.toFixed(2)],
      ["Cash Expenses", eodData.cashExpenses.toFixed(2)],
      ["UPI Expenses", eodData.upiExpenses.toFixed(2)],
      ["Expected Closing Cash", expectedCashInDrawer.toFixed(2)],
      ["Actual Counted Cash", actualCountedCash !== null ? actualCountedCash.toFixed(2) : "N/A"],
      ["Cash Variance", cashVariance !== null ? cashVariance.toFixed(2) : "N/A"],
    ];

    const csvContent = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `EOD_Report_${selectedLocationName.replace(/\s+/g, "_")}_${currentDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = () => {
    if (!eodData) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("End of Day (EOD) Summary Report", 14, 18);
    doc.setFontSize(10);
    doc.text(`Branch: ${selectedLocationName}   |   Date: ${currentDate}   |   Status: ${eodData.isClosed ? "Closed" : "Open"}`, 14, 26);

    autoTable(doc, {
      startY: 32,
      head: [["Tender / Category", "System Expected", "Actual Declared", "Variance"]],
      body: [
        [
          "Cash (incl. Opening Float - Cash Expenses)",
          `Rs. ${expectedCashInDrawer.toFixed(2)}`,
          actualCountedCash !== null ? `Rs. ${actualCountedCash.toFixed(2)}` : "Pending",
          cashVariance !== null ? `Rs. ${cashVariance.toFixed(2)}` : "-",
        ],
        [
          "UPI / QR",
          `Rs. ${eodData.systemSales.upi.toFixed(2)}`,
          actualDeclaredUpi !== null ? `Rs. ${actualDeclaredUpi.toFixed(2)}` : "Pending",
          upiVariance !== null ? `Rs. ${upiVariance.toFixed(2)}` : "-",
        ],
        [
          "Other / Card",
          `Rs. ${eodData.systemSales.other.toFixed(2)}`,
          "-",
          "-",
        ],
        [
          "Total System Sales",
          `Rs. ${eodData.systemSales.total.toFixed(2)}`,
          "-",
          "-",
        ],
      ],
    });

    doc.save(`EOD_Report_${selectedLocationName.replace(/\s+/g, "_")}_${currentDate}.pdf`);
  };

  return (
    <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Header & Controls */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "var(--kalki-text-primary)" }}>
            End of Day (EOD) Report
          </h2>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.875rem", color: "var(--kalki-text-secondary)" }}>
            Daily tender reconciliation, cash drawer movement, and petty cash summary
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <input
            type="date"
            value={currentDate}
            onChange={(e) => updateParam("date", e.target.value)}
            style={{
              padding: "0.5rem 0.75rem",
              borderRadius: "8px",
              border: "1px solid var(--kalki-border)",
              backgroundColor: "var(--kalki-bg-primary)",
              fontSize: "0.875rem",
            }}
          />

          <select
            value={currentLocation}
            onChange={(e) => updateParam("locationId", e.target.value)}
            style={{
              padding: "0.5rem 0.75rem",
              borderRadius: "8px",
              border: "1px solid var(--kalki-border)",
              backgroundColor: "var(--kalki-bg-primary)",
              fontSize: "0.875rem",
            }}
          >
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleExportCSV}
            disabled={!eodData}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.5rem 0.9rem",
              borderRadius: "8px",
              border: "1px solid var(--kalki-border)",
              backgroundColor: "var(--kalki-bg-primary)",
              cursor: eodData ? "pointer" : "not-allowed",
              fontSize: "0.875rem",
              fontWeight: 500,
            }}
          >
            <Download size={15} /> Export CSV
          </button>

          <button
            onClick={handleExportPDF}
            disabled={!eodData}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.5rem 0.9rem",
              borderRadius: "8px",
              border: "1px solid #fecaca",
              backgroundColor: "#fef2f2",
              color: "#b91c1c",
              cursor: eodData ? "pointer" : "not-allowed",
              fontSize: "0.875rem",
              fontWeight: 500,
            }}
          >
            <FileText size={15} /> Export PDF
          </button>
        </div>
      </div>

      {loading && (
        <div className="card" style={{ padding: "2rem", textAlign: "center", color: "var(--kalki-text-secondary)" }}>
          Loading EOD report...
        </div>
      )}

      {error && (
        <div className="card" style={{ padding: "1.25rem", borderLeft: "4px solid #dc2626", color: "#b91c1c", display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && eodData && (
        <>
          {/* Day Close Status Banner */}
          <div
            className="card"
            style={{
              padding: "1rem 1.25rem",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              borderLeft: `4px solid ${eodData.isClosed ? "#16a34a" : "#d97706"}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              {eodData.isClosed ? (
                <CheckCircle2 size={20} color="#16a34a" />
              ) : (
                <Clock size={20} color="#d97706" />
              )}
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                  Day Status: {eodData.isClosed ? "Closed & Reconciled" : "Open (Pending Day Close)"}
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--kalki-text-secondary)" }}>
                  {selectedLocationName} • {currentDate}
                </div>
              </div>
            </div>
          </div>

          {/* KPI Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
            <div className="card" style={{ padding: "1.25rem" }}>
              <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--kalki-text-secondary)", textTransform: "uppercase" }}>
                Total System Sales
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: "0.4rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <IndianRupee size={20} color="#2563eb" />
                {formatCurrency(eodData.systemSales.total)}
              </div>
            </div>

            <div className="card" style={{ padding: "1.25rem" }}>
              <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--kalki-text-secondary)", textTransform: "uppercase" }}>
                Opening Cash Float
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: "0.4rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <Wallet size={20} color="#7c3aed" />
                {formatCurrency(eodData.openingCash)}
              </div>
            </div>

            <div className="card" style={{ padding: "1.25rem" }}>
              <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--kalki-text-secondary)", textTransform: "uppercase" }}>
                Petty Cash Expenses
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: "0.4rem", color: "#dc2626" }}>
                {formatCurrency(eodData.cashExpenses)}
              </div>
              {contraNet !== 0 && (
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", marginTop: "0.25rem" }}>
                  Contra (Petty Cash): {contraNet > 0 ? "+" : ""}{formatCurrency(contraNet)}
                </div>
              )}
            </div>

            <div className="card" style={{ padding: "1.25rem" }}>
              <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--kalki-text-secondary)", textTransform: "uppercase" }}>
                Expected Closing Cash
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: "0.4rem", color: "#16a34a" }}>
                {formatCurrency(expectedCashInDrawer)}
              </div>
            </div>
          </div>

          {/* Tender Reconciliation Table */}
          <div className="card" style={{ padding: "1.25rem" }}>
            <h3 style={{ margin: "0 0 1rem", fontSize: "1rem", fontWeight: 600 }}>
              Payment Mode & Tender Reconciliation
            </h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--kalki-border)", textAlign: "left", color: "var(--kalki-text-secondary)" }}>
                    <th style={{ padding: "0.75rem 0.5rem" }}>Payment Mode</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>System Expected</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>Actual Declared</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>Variance (Over/Short)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: "1px solid var(--kalki-border)" }}>
                    <td style={{ padding: "0.75rem 0.5rem", fontWeight: 500 }}>Cash Drawer (Net)</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>{formatCurrency(expectedCashInDrawer)}</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>
                      {actualCountedCash !== null ? formatCurrency(actualCountedCash) : "Pending"}
                    </td>
                    <td
                      style={{
                        padding: "0.75rem 0.5rem",
                        textAlign: "right",
                        fontWeight: 600,
                        color: cashVariance === null ? "inherit" : cashVariance < 0 ? "#dc2626" : "#16a34a",
                      }}
                    >
                      {cashVariance !== null ? formatCurrency(cashVariance) : "-"}
                    </td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid var(--kalki-border)" }}>
                    <td style={{ padding: "0.75rem 0.5rem", fontWeight: 500 }}>UPI / QR</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>{formatCurrency(eodData.systemSales.upi)}</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>
                      {actualDeclaredUpi !== null ? formatCurrency(actualDeclaredUpi) : "Pending"}
                    </td>
                    <td
                      style={{
                        padding: "0.75rem 0.5rem",
                        textAlign: "right",
                        fontWeight: 600,
                        color: upiVariance === null ? "inherit" : upiVariance < 0 ? "#dc2626" : "#16a34a",
                      }}
                    >
                      {upiVariance !== null ? formatCurrency(upiVariance) : "-"}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: "0.75rem 0.5rem", fontWeight: 500 }}>Other / Card</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>{formatCurrency(eodData.systemSales.other)}</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>-</td>
                    <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>-</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Petty Cash / Spot Expenses */}
          <div className="card" style={{ padding: "1.25rem" }}>
            <h3 style={{ margin: "0 0 1rem", fontSize: "1rem", fontWeight: 600 }}>
              Day Expenses & Paid-Outs ({eodData.expensesList.length})
            </h3>
            {eodData.expensesList.length === 0 ? (
              <div style={{ color: "var(--kalki-text-secondary)", fontSize: "0.875rem" }}>
                No spot purchases or petty cash expenses recorded for this date.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--kalki-border)", textAlign: "left", color: "var(--kalki-text-secondary)" }}>
                      <th style={{ padding: "0.6rem 0.5rem" }}>Voucher #</th>
                      <th style={{ padding: "0.6rem 0.5rem" }}>Vendor / Item</th>
                      <th style={{ padding: "0.6rem 0.5rem" }}>Payment Source</th>
                      <th style={{ padding: "0.6rem 0.5rem", textAlign: "right" }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eodData.expensesList.map((exp) => (
                      <tr key={exp.id} style={{ borderBottom: "1px solid var(--kalki-border)" }}>
                        <td style={{ padding: "0.6rem 0.5rem" }}>{exp.voucherNumber || "-"}</td>
                        <td style={{ padding: "0.6rem 0.5rem" }}>{exp.vendorName || exp.itemName || "-"}</td>
                        <td style={{ padding: "0.6rem 0.5rem" }}>{exp.paymentSource || "PETTY_CASH"}</td>
                        <td style={{ padding: "0.6rem 0.5rem", textAlign: "right", fontWeight: 500 }}>
                          {formatCurrency(parseFloat(exp.totalAmount || "0"))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function EODReportPage() {
  return (
    <Suspense fallback={<div style={{ padding: "1.5rem" }}>Loading EOD Report...</div>}>
      <EODReportContent />
    </Suspense>
  );
}
