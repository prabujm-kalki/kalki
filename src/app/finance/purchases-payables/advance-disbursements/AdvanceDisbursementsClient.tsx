"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useSessionView } from "@/components/AppShell";
import {
  fetchAdvancesDashboardData,
  fetchPaymentAccountsAction,
  disburseAdvanceAction,
} from "@/app/payroll/advances/actions";
import { CheckCircle, Banknote, X } from "lucide-react";

export default function AdvanceDisbursementsClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [paymentAccounts, setPaymentAccounts] = useState<any[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [isDisburseModalOpen, setIsDisburseModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<any>(null);
  const [scheduleRequest, setScheduleRequest] = useState<any>(null);
  const [disburseForm, setDisburseForm] = useState({
    paymentMode: "CASH",
    paymentAccountId: "",
    referenceNumber: "",
    disbursementDate: new Date().toISOString().split("T")[0],
  });

  const loadData = useCallback(async () => {
    if (!selected?.organizationId) return;
    setLoading(true);
    try {
      const [advRes, accRes] = await Promise.all([
        fetchAdvancesDashboardData(selected.organizationId, selected.locationId),
        fetchPaymentAccountsAction(selected.organizationId),
      ]);
      if (advRes.success && advRes.data) {
        setRequests(advRes.data.requests || []);
      }
      if (accRes.success && accRes.data) {
        setPaymentAccounts(accRes.data || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selected?.organizationId, selected?.locationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const suggestAccount = (mode: string) => {
    if (mode === "CASH") {
      return paymentAccounts.find((a) => a.name?.toLowerCase().includes("cash"))?.id || "";
    }
    return paymentAccounts.find((a) => a.name?.toLowerCase().includes("bank"))?.id || "";
  };

  const handleOpenDisburse = (req: any) => {
    setSelectedRequest(req);
    setDisburseForm({
      paymentMode: "CASH",
      paymentAccountId: suggestAccount("CASH"),
      referenceNumber: "",
      disbursementDate: new Date().toISOString().split("T")[0],
    });
    setIsDisburseModalOpen(true);
  };

  const handleDisburse = async () => {
    if (!selectedRequest) return;
    setSubmitting(true);
    try {
      const res = await disburseAdvanceAction({
        requestId: selectedRequest.id,
        paymentMode: disburseForm.paymentMode as "CASH" | "BANK_TRANSFER" | "UPI" | "GPAY" | "NEFT",
        paymentAccountId: disburseForm.paymentAccountId || undefined,
        referenceNumber: disburseForm.referenceNumber || undefined,
        disbursementDate: disburseForm.disbursementDate,
      });
      if (res.success) {
        setIsDisburseModalOpen(false);
        await loadData();
      } else {
        alert(res.error || "Failed to disburse advance.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const pendingDisbursements = requests.filter((r) => r.status === "APPROVED");
  const disbursedHistory = requests.filter((r) => r.status === "DISBURSED");
  const pendingTotal = pendingDisbursements.reduce(
    (sum, r) => sum + Number(r.approvedAmount ?? r.requestedAmount ?? 0),
    0
  );

  return (
    <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Advance Disbursements
          </h2>
          <p style={{ margin: "0.25rem 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            Cashier queue for approved employee salary advances awaiting payout.
          </p>
        </div>
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: "0.75rem",
          background: pendingDisbursements.length > 0 ? "#fef3c7" : "#f1f5f9",
          border: `1px solid ${pendingDisbursements.length > 0 ? "#fde68a" : "#e2e8f0"}`,
          padding: "0.5rem 1rem",
          borderRadius: "8px",
        }}>
          <Banknote size={18} color={pendingDisbursements.length > 0 ? "#b45309" : "#64748b"} />
          <span style={{ fontSize: "0.85rem", fontWeight: 600, color: pendingDisbursements.length > 0 ? "#92400e" : "#475569" }}>
            {pendingDisbursements.length} Pending · ₹{pendingTotal.toLocaleString("en-IN")}
          </span>
        </div>
      </div>

      {/* Pending Disbursements Table */}
      <div className="card" style={{ padding: "1.25rem", overflowX: "auto" }}>
        <h3 style={{ margin: "0 0 1rem", fontSize: "1rem", fontWeight: 600, color: "#0f172a" }}>
          Pending Disbursements ({pendingDisbursements.length})
        </h3>
        {loading ? (
          <div style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>Loading...</div>
        ) : pendingDisbursements.length === 0 ? (
          <div style={{ padding: "2rem", textAlign: "center", color: "#64748b", fontSize: "0.9rem" }}>
            No approved advances pending disbursement.
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                <th style={{ padding: "0.75rem 0.5rem" }}>Date</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Employee</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Advance Type</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Approved Amt</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Status</th>
                <th style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {pendingDisbursements.map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "0.75rem 0.5rem", color: "#334155" }}>
                    {new Date(r.createdAt).toLocaleDateString("en-IN")}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    <div style={{ fontWeight: 600, color: "#0f172a" }}>
                      {r.employeeName || `${r.employee?.firstName || ""} ${r.employee?.lastName || ""}`.trim()}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      {r.employeeCode || r.employee?.employeeCode}
                    </div>
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", color: "#334155" }}>
                    {r.advanceTypeName || r.advanceType?.name || "Advance"}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600, color: "#0f172a" }}>
                    ₹{Number(r.approvedAmount ?? r.requestedAmount).toLocaleString("en-IN")}
                    {r.repaymentMonths ? (
                      <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 400, marginLeft: "0.25rem" }}>
                        ({r.repaymentMonths}mo)
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    <span style={{
                      background: "#dcfce7",
                      color: "#166534",
                      padding: "0.25rem 0.6rem",
                      borderRadius: "999px",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                    }}>
                      PENDING DISBURSEMENT
                    </span>
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", textAlign: "right" }}>
                    <button
                      onClick={() => handleOpenDisburse(r)}
                      style={{
                        background: "#15803d",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: "6px",
                        padding: "0.45rem 0.9rem",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Disburse
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Disbursed History */}
      <div className="card" style={{ padding: "1.25rem", overflowX: "auto" }}>
        <h3 style={{ margin: "0 0 1rem", fontSize: "1rem", fontWeight: 600, color: "#0f172a" }}>
          Recently Disbursed ({disbursedHistory.length})
        </h3>
        {disbursedHistory.length === 0 ? (
          <div style={{ padding: "1.5rem", textAlign: "center", color: "#64748b", fontSize: "0.9rem" }}>
            No disbursed advances yet.
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                <th style={{ padding: "0.75rem 0.5rem" }}>Disbursed Date</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Employee</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Advance Type</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Amount</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Mode</th>
                <th style={{ padding: "0.75rem 0.5rem" }}>Cycles</th>
              </tr>
            </thead>
            <tbody>
              {disbursedHistory.slice(0, 20).map((r) => (
                <tr
                  key={r.id}
                  onClick={() => r.installments?.totalCount > 0 && setScheduleRequest(r)}
                  style={{
                    borderBottom: "1px solid #f1f5f9",
                    cursor: r.installments?.totalCount > 0 ? "pointer" : "default",
                  }}
                >
                  <td style={{ padding: "0.75rem 0.5rem", color: "#334155" }}>
                    {r.disbursedAt ? new Date(r.disbursedAt).toLocaleDateString("en-IN") : "-"}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    <div style={{ fontWeight: 600, color: "#0f172a" }}>
                      {r.employeeName || `${r.employee?.firstName || ""} ${r.employee?.lastName || ""}`.trim()}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      {r.employeeCode || r.employee?.employeeCode}
                    </div>
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", color: "#334155" }}>
                    {r.advanceTypeName || r.advanceType?.name || "Advance"}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600, color: "#0f172a" }}>
                    ₹{Number(r.approvedAmount ?? r.requestedAmount).toLocaleString("en-IN")}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem", color: "#475569" }}>
                    {r.paymentMode || "-"}
                  </td>
                  <td style={{ padding: "0.75rem 0.5rem" }}>
                    {r.installments?.totalCount > 0 ? (
                      <span style={{
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "#1d4ed8",
                        background: "#dbeafe",
                        padding: "0.2rem 0.55rem",
                        borderRadius: "999px",
                      }}>
                        {r.installments.paidCount} / {r.installments.totalCount} Paid
                      </span>
                    ) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Disbursement Modal */}
      {isDisburseModalOpen && selectedRequest && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(15, 23, 42, 0.5)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 1000,
          padding: "1rem",
        }}>
          <div style={{
            background: "#ffffff",
            borderRadius: "12px",
            width: "100%",
            maxWidth: "460px",
            padding: "1.5rem",
            boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1)",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "#0f172a" }}>
                Disburse Advance
              </h3>
              <button
                onClick={() => setIsDisburseModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{
              background: "#f8fafc",
              padding: "0.75rem 1rem",
              borderRadius: "8px",
              marginBottom: "1rem",
              fontSize: "0.875rem",
            }}>
              <div style={{ fontWeight: 600, color: "#0f172a" }}>
                {selectedRequest.employeeName || `${selectedRequest.employee?.firstName || ""} ${selectedRequest.employee?.lastName || ""}`.trim()}
              </div>
              <div style={{ color: "#475569", marginTop: "0.25rem" }}>
                Amount: <strong>₹{Number(selectedRequest.approvedAmount ?? selectedRequest.requestedAmount).toLocaleString("en-IN")}</strong>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                  Payment Mode
                </label>
                <select
                  value={disburseForm.paymentMode}
                  onChange={(e) => {
                    const mode = e.target.value;
                    setDisburseForm({
                      ...disburseForm,
                      paymentMode: mode,
                      paymentAccountId: suggestAccount(mode) || disburseForm.paymentAccountId,
                    });
                  }}
                  style={{ width: "100%", padding: "0.5rem", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.875rem" }}
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                  Payment Account
                </label>
                <select
                  value={disburseForm.paymentAccountId}
                  onChange={(e) => setDisburseForm({ ...disburseForm, paymentAccountId: e.target.value })}
                  style={{ width: "100%", padding: "0.5rem", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.875rem" }}
                >
                  <option value="">Select Account (Optional)</option>
                  {paymentAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                  Disbursement Date
                </label>
                <input
                  type="date"
                  value={disburseForm.disbursementDate}
                  onChange={(e) => setDisburseForm({ ...disburseForm, disbursementDate: e.target.value })}
                  style={{ width: "100%", padding: "0.5rem", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.875rem" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                  Reference Number (Optional)
                </label>
                <input
                  type="text"
                  placeholder="UTR / Cheque / Voucher #"
                  value={disburseForm.referenceNumber}
                  onChange={(e) => setDisburseForm({ ...disburseForm, referenceNumber: e.target.value })}
                  style={{ width: "100%", padding: "0.5rem", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.875rem" }}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.25rem" }}>
              <button
                onClick={() => setIsDisburseModalOpen(false)}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleDisburse}
                disabled={submitting}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.5rem 1rem",
                  borderRadius: "6px",
                  border: "none",
                  background: "#15803d",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  opacity: submitting ? 0.6 : 1,
                }}
              >
                <CheckCircle size={16} />
                {submitting ? "Disbursing..." : "Confirm Disbursement"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Repayment Schedule Modal */}
      {scheduleRequest && (
        <div style={{
          position: "fixed",
          inset: 0,
          background: "rgba(15, 23, 42, 0.5)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 1000,
          padding: "1rem",
        }}>
          <div style={{
            background: "#ffffff",
            borderRadius: "12px",
            width: "100%",
            maxWidth: "540px",
            padding: "1.5rem",
            boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1)",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "#0f172a" }}>
                Installment Schedule — {scheduleRequest.employeeName}
              </h3>
              <button
                onClick={() => setScheduleRequest(null)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{
              display: "flex",
              justifyContent: "space-between",
              background: "#f8fafc",
              padding: "0.75rem 1rem",
              borderRadius: "8px",
              marginBottom: "1rem",
              fontSize: "0.85rem",
              color: "#475569",
            }}>
              <span>
                Completed: <strong>{scheduleRequest.installments?.paidCount || 0} / {scheduleRequest.installments?.totalCount || 0}</strong>
              </span>
              <span>
                Remaining: <strong>₹{Number(scheduleRequest.installments?.remainingAmount || 0).toLocaleString("en-IN")}</strong>
              </span>
            </div>

            <div style={{ maxHeight: "320px", overflowY: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                    <th style={{ padding: "0.6rem 0.5rem" }}>#</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Cycle Date</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Amount</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(scheduleRequest.installments?.schedule || []).map((inst: any) => (
                    <tr key={inst.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "0.6rem 0.5rem" }}>{inst.installmentNumber}</td>
                      <td style={{ padding: "0.6rem 0.5rem" }}>
                        {inst.cycleEndDate ? new Date(inst.cycleEndDate).toLocaleDateString("en-IN") : "-"}
                      </td>
                      <td style={{ padding: "0.6rem 0.5rem", fontWeight: 600 }}>
                        ₹{Number(inst.deductionAmount || 0).toLocaleString("en-IN")}
                      </td>
                      <td style={{ padding: "0.6rem 0.5rem" }}>
                        <span style={{
                          padding: "0.15rem 0.5rem",
                          borderRadius: "999px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          background: inst.status === "PENDING" ? "#fef3c7" : "#dcfce7",
                          color: inst.status === "PENDING" ? "#92400e" : "#166534",
                        }}>
                          {inst.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "1.25rem" }}>
              <button
                onClick={() => setScheduleRequest(null)}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
