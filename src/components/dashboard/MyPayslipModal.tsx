"use client";

import React from "react";
import { X, Download, Loader2, FileText } from "lucide-react";
import { MyLatestPayslip } from "@/app/actions/employee-personal-pulse";

interface MyPayslipModalProps {
  isOpen: boolean;
  onClose: () => void;
  payslip: MyLatestPayslip | null;
  loading: boolean;
  error?: string | null;
}

export function MyPayslipModal({
  isOpen,
  onClose,
  payslip,
  loading,
  error,
}: MyPayslipModalProps) {
  if (!isOpen) return null;

  const earnings = payslip?.components.filter((c) => c.type === "EARNING") || [];
  const deductions = payslip?.components.filter((c) => c.type === "DEDUCTION") || [];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "700px",
          maxHeight: "90vh",
          overflowY: "auto",
          backgroundColor: "#ffffff",
          borderRadius: "14px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.25)",
          padding: "1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "1.25rem",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e2e8f0",
            paddingBottom: "0.75rem",
          }}
        >
          <span style={{ fontWeight: 700, fontSize: "1rem", color: "#0f172a" }}>
            My Latest Payslip
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {payslip && (
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.45rem 0.85rem",
                  borderRadius: "8px",
                  border: "none",
                  backgroundColor: "#2563eb",
                  color: "#ffffff",
                  fontWeight: 600,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                }}
              >
                <Download size={14} />
                Download / Print Payslip
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                background: "transparent",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                padding: "0.4rem",
                cursor: "pointer",
                color: "#475569",
                display: "flex",
                alignItems: "center",
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div
            style={{
              padding: "3rem 1rem",
              textAlign: "center",
              color: "#64748b",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <Loader2 size={28} color="#2563eb" />
            <span>Loading your latest payslip...</span>
          </div>
        ) : error ? (
          <div
            style={{
              padding: "2rem",
              textAlign: "center",
              color: "#991b1b",
              backgroundColor: "#fef2f2",
              borderRadius: "10px",
              border: "1px solid #fecaca",
            }}
          >
            {error}
          </div>
        ) : !payslip ? (
          <div
            style={{
              padding: "3rem 1.5rem",
              textAlign: "center",
              color: "#64748b",
              backgroundColor: "#f8fafc",
              borderRadius: "10px",
              border: "1px solid #e2e8f0",
            }}
          >
            <FileText size={32} style={{ marginBottom: "0.5rem", color: "#94a3b8" }} />
            <div style={{ fontWeight: 700, color: "#0f172a" }}>No Payslip Found</div>
            <div style={{ fontSize: "0.85rem", marginTop: "0.25rem" }}>
              Your payslip will appear here once payroll is processed for you.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0f172a" }}>
                KALKI BOS
              </div>
              <div style={{ fontSize: "0.85rem", color: "#64748b", marginTop: "0.15rem" }}>
                PAYSLIP
              </div>
              <div style={{ fontSize: "0.82rem", color: "#475569", marginTop: "0.25rem" }}>
                For the period <strong>{payslip.periodStart}</strong> to{" "}
                <strong>{payslip.periodEnd}</strong>
              </div>
            </div>

            {/* Employee & Run Metadata */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.75rem",
                padding: "1rem",
                backgroundColor: "#f8fafc",
                borderRadius: "10px",
                border: "1px solid #e2e8f0",
                fontSize: "0.85rem",
              }}
            >
              <div>
                <div style={{ color: "#64748b" }}>
                  Employee Name: <strong style={{ color: "#0f172a" }}>{payslip.employeeName}</strong>
                </div>
                <div style={{ color: "#64748b", marginTop: "0.25rem" }}>
                  Employee Code: <strong style={{ color: "#0f172a" }}>{payslip.employeeCode}</strong>
                </div>
                <div style={{ color: "#64748b", marginTop: "0.25rem" }}>
                  Days Worked:{" "}
                  <strong style={{ color: "#0f172a" }}>
                    {payslip.totalPresentDays} Present / {payslip.totalAbsentDays} Absent
                  </strong>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ color: "#64748b" }}>
                  Processed Date: <strong style={{ color: "#0f172a" }}>{payslip.processedDate}</strong>
                </div>
                <div style={{ color: "#64748b", marginTop: "0.25rem" }}>
                  Status:{" "}
                  <strong style={{ color: "#16a34a" }}>{payslip.status}</strong>
                </div>
              </div>
            </div>

            {/* Earnings & Deductions */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                border: "1px solid #e2e8f0",
                borderRadius: "10px",
                overflow: "hidden",
                fontSize: "0.85rem",
              }}
            >
              <div style={{ borderRight: "1px solid #e2e8f0", padding: "0.85rem" }}>
                <div
                  style={{
                    fontWeight: 700,
                    color: "#334155",
                    borderBottom: "1px solid #e2e8f0",
                    paddingBottom: "0.45rem",
                    marginBottom: "0.5rem",
                  }}
                >
                  EARNINGS
                </div>
                {earnings.length === 0 ? (
                  <div style={{ color: "#94a3b8", fontStyle: "italic" }}>No Earnings</div>
                ) : (
                  earnings.map((e, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "0.25rem 0",
                      }}
                    >
                      <span style={{ color: "#475569" }}>{e.componentName}</span>
                      <span style={{ fontWeight: 600, color: "#0f172a" }}>
                        ₹{e.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    borderTop: "1px solid #e2e8f0",
                    marginTop: "0.5rem",
                    paddingTop: "0.45rem",
                    fontWeight: 700,
                  }}
                >
                  <span>Total Earnings</span>
                  <span>₹{payslip.grossAmount.toFixed(2)}</span>
                </div>
              </div>

              <div style={{ padding: "0.85rem" }}>
                <div
                  style={{
                    fontWeight: 700,
                    color: "#334155",
                    borderBottom: "1px solid #e2e8f0",
                    paddingBottom: "0.45rem",
                    marginBottom: "0.5rem",
                  }}
                >
                  DEDUCTIONS
                </div>
                {deductions.length === 0 ? (
                  <div style={{ color: "#94a3b8", fontStyle: "italic" }}>No Deductions</div>
                ) : (
                  deductions.map((d, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "0.25rem 0",
                      }}
                    >
                      <span style={{ color: "#475569" }}>{d.componentName}</span>
                      <span style={{ fontWeight: 600, color: "#0f172a" }}>
                        ₹{d.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    borderTop: "1px solid #e2e8f0",
                    marginTop: "0.5rem",
                    paddingTop: "0.45rem",
                    fontWeight: 700,
                  }}
                >
                  <span>Total Deductions</span>
                  <span>₹{payslip.deductionsAmount.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Net Pay */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "1rem 1.25rem",
                backgroundColor: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: "10px",
                color: "#166534",
              }}
            >
              <span style={{ fontWeight: 700, fontSize: "1rem" }}>Net Pay</span>
              <span style={{ fontWeight: 800, fontSize: "1.35rem" }}>
                ₹{payslip.netAmount.toFixed(2)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
