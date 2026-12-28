"use client";

import React, { useState, useEffect } from "react";
import { Plus, CheckCircle, XCircle, X, RefreshCw } from "lucide-react";
import styles from "./page.module.css";
import {
  fetchAdvancesDashboardData,
  submitAdvanceRequestAction,
  approveOrRejectAdvanceAction,
  fetchPaymentAccountsAction,
  disburseAdvanceAction,
} from "./actions";
import { useSearchParams } from "next/navigation";
import { AppShell, useSessionView } from "@/components/AppShell";
import { Suspense } from "react";

export function AdvancesDashboardContent({ hideHeader = false }: { hideHeader?: boolean } = {}) {
  const { selected } = useSessionView();
  const searchParams = useSearchParams();
  const orgId = searchParams.get("organizationId") || selected?.organizationId;
  const locationId = searchParams.get("locationId") || selected?.locationId;

  const [requests, setRequests] = useState<any[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [isDisburseModalOpen, setIsDisburseModalOpen] = useState(false);
  const [scheduleModalRequest, setScheduleModalRequest] = useState<any>(null);
  const [paymentAccounts, setPaymentAccounts] = useState<any[]>([]);
  const [disburseForm, setDisburseForm] = useState({
    paymentMode: "CASH" as "CASH" | "GPAY" | "NEFT" | "BANK_TRANSFER" | "UPI",
    paymentAccountId: "",
    referenceNumber: "",
    disbursementDate: new Date().toISOString().split("T")[0],
  });
  
  const [selectedRequest, setSelectedRequest] = useState<any>(null);

  // History Filters
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // New Request Form
  const [reqForm, setReqForm] = useState({
    employeeId: "",
    advanceTypeId: "",
    requestedAmount: "",
    repaymentMonths: "1",
  });

  // Approve Form
  const [approveForm, setApproveForm] = useState({
    approvedAmount: "",
    repaymentMonths: "",
  });

  const loadData = async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetchAdvancesDashboardData(orgId || undefined, locationId || undefined);
      if (res.success && res.data) {
        setRequests(res.data.requests || []);
        setTypes(res.data.types || []);
        setEmployees(res.data.employees || []);
      } else {
        setError(res.error || "Failed to load advance requests");
      }
      const accRes = await fetchPaymentAccountsAction(orgId || undefined);
      if (accRes.success && accRes.data) {
        setPaymentAccounts(accRes.data);
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load dashboard data");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [orgId, locationId]);

  const handleSubmitRequest = async () => {
    if (!reqForm.employeeId || !reqForm.advanceTypeId || !reqForm.requestedAmount) {
      alert("Please fill all required fields.");
      return;
    }
    const res = await submitAdvanceRequestAction({
      employeeId: reqForm.employeeId,
      advanceTypeId: reqForm.advanceTypeId,
      requestedAmount: parseFloat(reqForm.requestedAmount),
      repaymentMonths: parseInt(reqForm.repaymentMonths),
    });

    if (res.success) {
      setIsRequestModalOpen(false);
      loadData();
    } else {
      alert(res.error || "Failed to submit request.");
    }
  };

  const handleOpenApprove = (req: any) => {
    setSelectedRequest(req);
    setApproveForm({
      approvedAmount: req.requestedAmount,
      repaymentMonths: req.repaymentMonths || "1",
    });
    setIsApproveModalOpen(true);
  };

  const handleApprove = async () => {
    if (!approveForm.approvedAmount || !approveForm.repaymentMonths) {
      alert("Amount and repayment months are required.");
      return;
    }
    const res = await approveOrRejectAdvanceAction(
      selectedRequest.id, 
      "APPROVED", 
      parseFloat(approveForm.approvedAmount), 
      parseInt(approveForm.repaymentMonths)
    );

    if (res.success) {
      setIsApproveModalOpen(false);
      loadData();
    } else {
      alert(res.error || "Failed to approve.");
    }
  };

  const handleOpenDisburse = (req: any) => {
    setSelectedRequest(req);
    const defaultCash = paymentAccounts.find((a) => /cash|petty/i.test(a.name))?.id || paymentAccounts[0]?.id || "";
    setDisburseForm({
      paymentMode: "CASH",
      paymentAccountId: defaultCash,
      referenceNumber: "",
      disbursementDate: new Date().toISOString().split("T")[0],
    });
    setIsDisburseModalOpen(true);
  };

  const handleDisburse = async () => {
    if (!selectedRequest) return;
    const res = await disburseAdvanceAction({
      requestId: selectedRequest.id,
      organizationId: orgId || undefined,
      paymentMode: disburseForm.paymentMode,
      paymentAccountId: disburseForm.paymentAccountId || undefined,
      referenceNumber: disburseForm.referenceNumber || undefined,
      disbursementDate: disburseForm.disbursementDate,
    });
    if (res.success) {
      setIsDisburseModalOpen(false);
      loadData();
    } else {
      alert(res.error || "Failed to disburse advance.");
    }
  };

  const handleReject = async (req: any) => {
    if (!confirm("Are you sure you want to reject this request?")) return;
    const res = await approveOrRejectAdvanceAction(req.id, "REJECTED");
    if (res.success) {
      loadData();
    } else {
      alert(res.error || "Failed to reject.");
    }
  };

  const getBadgeClass = (status: string) => {
    if (status === "APPROVED") return styles.badgeApproved;
    if (status === "REJECTED") return styles.badgeRejected;
    return styles.badgePending;
  };

  const pendingRequests = requests.filter(
    r => r.status === "PENDING"
  );

  const historyRequests = requests.filter(
    r => r.status !== "PENDING"
  );

  const filteredHistoryRequests = historyRequests.filter(r => {
    const reqDate = new Date(r.createdAt);
    if (dateFrom) {
      const from = new Date(dateFrom);
      from.setHours(0, 0, 0, 0);
      if (reqDate < from) return false;
    }
    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      if (reqDate > to) return false;
    }
    if (employeeFilter.trim()) {
      const q = employeeFilter.trim().toLowerCase();
      const nameMatch = (r.employeeName || "").toLowerCase().includes(q);
      const codeMatch = (r.employeeCode || "").toLowerCase().includes(q);
      if (!nameMatch && !codeMatch) return false;
    }
    if (typeFilter && r.advanceTypeName !== typeFilter && r.advanceTypeId !== typeFilter) {
      return false;
    }
    if (statusFilter && r.status !== statusFilter) {
      return false;
    }
    return true;
  });

  const hasActiveFilters = Boolean(dateFrom || dateTo || employeeFilter || typeFilter || statusFilter);
  const totalHistoryAmount = filteredHistoryRequests.reduce(
    (sum, r) => sum + Number(r.approvedAmount || r.requestedAmount || 0),
    0
  );

  const renderRequestsTable = (rows: any[], showActions: boolean) => (
    <div className={styles.tableWrapper}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Date</th>
            <th>Employee</th>
            <th>Advance Type</th>
            <th>Requested Amt</th>
            <th>Approved Amt</th>
            <th>Status</th>
            {showActions && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleDateString()}</td>
              <td>
                <div style={{ fontWeight: 500 }}>{r.employeeName}</div>
                <div style={{ fontSize: '12px', color: '#666' }}>{r.employeeCode}</div>
              </td>
              <td>{r.advanceTypeName}</td>
              <td>
                ₹{Number(r.requestedAmount).toLocaleString()}
                {r.repaymentMonths ? (() => {
                  const reqType = types.find(t => t.id === r.advanceTypeId || t.name === r.advanceTypeName);
                  const unitShort = reqType?.repaymentUnit === "WEEKS" ? "wk" : reqType?.repaymentUnit === "PAY_CYCLES" ? "cyc" : "mo";
                  return <span style={{ color: '#666', fontSize: '12px', marginLeft: '4px' }}>({r.repaymentMonths}{unitShort})</span>;
                })() : null}
              </td>
              <td>{r.approvedAmount ? (() => {
                const reqType = types.find(t => t.id === r.advanceTypeId || t.name === r.advanceTypeName);
                const unitShort = reqType?.repaymentUnit === "WEEKS" ? "wk" : reqType?.repaymentUnit === "PAY_CYCLES" ? "cyc" : "mo";
                return `₹${Number(r.approvedAmount).toLocaleString()} (${r.repaymentMonths}${unitShort})`;
              })() : '-'}</td>
              <td>
                <span className={`${styles.badge} ${getBadgeClass(r.status)}`}>
                  {r.status === "APPROVED" ? "PENDING DISBURSEMENT" : r.status}
                </span>
                {r.status === "DISBURSED" && r.paymentMode && (
                  <div style={{ fontSize: "11px", color: "#666", marginTop: "2px" }}>
                    via {r.paymentMode}
                  </div>
                )}
                {r.installments?.totalCount > 0 && (
                  <div style={{ marginTop: "4px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "11px", fontWeight: 600, color: "#0f172a" }}>
                      {r.installments.paidCount}/{r.installments.totalCount} paid
                    </span>
                    <button
                      type="button"
                      onClick={() => setScheduleModalRequest(r)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        fontSize: "11px",
                        color: "#2563eb",
                        textDecoration: "underline",
                        cursor: "pointer",
                      }}
                    >
                      Schedule
                    </button>
                  </div>
                )}
              </td>
              {showActions && (
                <td>
                  {r.status === "PENDING" && (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className={`${styles.btn} ${styles.btnApprove}`} onClick={() => handleOpenApprove(r)}>
                        Approve
                      </button>
                      <button className={`${styles.btn} ${styles.btnReject}`} onClick={() => handleReject(r)}>
                        Reject
                      </button>
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className={styles.container} style={hideHeader ? { padding: 0 } : undefined}>
      <div className={styles.header} style={hideHeader ? { marginBottom: '16px' } : undefined}>
        <div>
          {!hideHeader ? (
            <>
              <h1 className={styles.title}>Employee Advances & Loans</h1>
              <p className={styles.subtitle}>Review and manage advance requests</p>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--kalki-text-secondary)' }}>
              Review, approve, and track employee salary advances and loans.
            </p>
          )}
        </div>
        <button className={styles.btn} onClick={() => {
          setReqForm({ employeeId: "", advanceTypeId: "", requestedAmount: "", repaymentMonths: "1" });
          setIsRequestModalOpen(true);
        }}>
          <Plus size={16} /> New Request
        </button>
      </div>

      {error && <div className={styles.error}>{error}</div>}

      {/* TOP SECTION: NEW & PENDING REQUESTS */}
      <div className={styles.card} style={{ marginBottom: '24px' }}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--kalki-border, #e5e7eb)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
            Pending Requests & Approvals ({pendingRequests.length})
          </h3>
        </div>
        {isLoading ? (
          <div className={styles.noData}>Loading requests...</div>
        ) : pendingRequests.length === 0 ? (
          <div className={styles.noData}>No pending advance requests.</div>
        ) : (
          renderRequestsTable(pendingRequests, true)
        )}
      </div>

      {/* BOTTOM SECTION: APPROVED & DISBURSED HISTORY */}
      <div className={styles.card}>
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--kalki-border, #e5e7eb)', display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
              Approved & Disbursed History ({filteredHistoryRequests.length})
            </h3>
            {!isLoading && filteredHistoryRequests.length > 0 && (
              <div style={{ fontSize: '12px', color: '#666', marginTop: '2px' }}>
                Total Amount: <strong>₹{totalHistoryAmount.toLocaleString()}</strong>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="From Date"
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
            <span style={{ fontSize: '12px', color: '#666' }}>to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="To Date"
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
            <input
              type="text"
              placeholder="Search employee..."
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '13px', minWidth: '160px' }}
            />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '13px' }}
            >
              <option value="">All Types</option>
              {types.map(t => (
                <option key={t.id} value={t.name}>{t.name}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '13px' }}
            >
              <option value="">All Statuses</option>
              <option value="APPROVED">Pending Disbursement</option>
              <option value="DISBURSED">Disbursed</option>
              <option value="SETTLED">Settled</option>
              <option value="REJECTED">Rejected</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  setEmployeeFilter("");
                  setTypeFilter("");
                  setStatusFilter("");
                }}
                style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', background: '#f9fafb', fontSize: '12px', cursor: 'pointer' }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className={styles.noData}>Loading history...</div>
        ) : filteredHistoryRequests.length === 0 ? (
          <div className={styles.noData}>
            {hasActiveFilters ? "No records match the selected filters." : "No approved or disbursed history yet."}
          </div>
        ) : (
          renderRequestsTable(filteredHistoryRequests, true)
        )}
      </div>

      {/* NEW REQUEST MODAL */}
      {isRequestModalOpen && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Submit Advance Request</h2>
              <button className={styles.closeBtn} onClick={() => setIsRequestModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            
            <div className={styles.formGroup}>
              <label className={styles.label}>Select Employee</label>
              <select className={styles.select} value={reqForm.employeeId} onChange={e => setReqForm({...reqForm, employeeId: e.target.value})}>
                <option value="">-- Choose --</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.displayName} ({emp.employeeCode})</option>
                ))}
              </select>
            </div>
            
            <div className={styles.formGroup}>
              <label className={styles.label}>Advance Type</label>
              <select className={styles.select} value={reqForm.advanceTypeId} onChange={e => setReqForm({...reqForm, advanceTypeId: e.target.value})}>
                <option value="">-- Choose --</option>
                {types.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label}>Requested Amount (₹)</label>
              <input type="number" className={styles.input} value={reqForm.requestedAmount} onChange={e => setReqForm({...reqForm, requestedAmount: e.target.value})} />
            </div>
            
            <div className={styles.formGroup}>
              {(() => {
                const selType = types.find(t => t.id === reqForm.advanceTypeId);
                const unitLabel = selType?.repaymentUnit === "WEEKS" ? "Weeks" : selType?.repaymentUnit === "PAY_CYCLES" ? "Cycles" : "Months";
                return (
                  <>
                    <label className={styles.label}>Requested Repayment {unitLabel}</label>
                    <input 
                      type="number" 
                      min="1" 
                      className={styles.input} 
                      value={reqForm.repaymentMonths} 
                      onChange={e => setReqForm({...reqForm, repaymentMonths: e.target.value})} 
                      placeholder={`Number of ${unitLabel.toLowerCase()}`}
                    />
                  </>
                );
              })()}
            </div>

            <div className={styles.modalFooter}>
              <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => setIsRequestModalOpen(false)}>Cancel</button>
              <button className={styles.btn} onClick={handleSubmitRequest}>Submit Request</button>
            </div>
          </div>
        </div>
      )}

      {/* APPROVE MODAL */}
      {isApproveModalOpen && selectedRequest && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Approve Advance Request</h2>
              <button className={styles.closeBtn} onClick={() => setIsApproveModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            
            <div style={{ marginBottom: '16px', padding: '12px', background: '#f8f9fa', borderRadius: '6px' }}>
              <div style={{ fontSize: '13px', color: '#666' }}>Employee</div>
              <div style={{ fontWeight: 500, marginBottom: '8px' }}>{selectedRequest.employeeName}</div>
              <div style={{ display: 'flex', gap: '24px' }}>
                <div>
                  <div style={{ fontSize: '13px', color: '#666' }}>Requested Amount</div>
                  <div style={{ fontWeight: 600, color: '#111' }}>₹{Number(selectedRequest.requestedAmount).toLocaleString()}</div>
                </div>
                {selectedRequest.repaymentMonths && (() => {
                  const reqType = types.find(t => t.id === selectedRequest.advanceTypeId || t.name === selectedRequest.advanceTypeName);
                  const unitLabel = reqType?.repaymentUnit === "WEEKS" ? "Weeks" : reqType?.repaymentUnit === "PAY_CYCLES" ? "Cycles" : "Months";
                  return (
                    <div>
                      <div style={{ fontSize: '13px', color: '#666' }}>Requested Repayment</div>
                      <div style={{ fontWeight: 600, color: '#111' }}>{selectedRequest.repaymentMonths} {unitLabel}</div>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label}>Approved Amount (₹)</label>
              <input type="number" className={styles.input} value={approveForm.approvedAmount} onChange={e => setApproveForm({...approveForm, approvedAmount: e.target.value})} />
            </div>
            
            <div className={styles.formGroup}>
              {(() => {
                const reqType = types.find(t => t.id === selectedRequest.advanceTypeId || t.name === selectedRequest.advanceTypeName);
                const unitLabel = reqType?.repaymentUnit === "WEEKS" ? "Weeks" : reqType?.repaymentUnit === "PAY_CYCLES" ? "Cycles" : "Months";
                return (
                  <>
                    <label className={styles.label}>Approved Repayment {unitLabel}</label>
                    <input 
                      type="number" 
                      min="1" 
                      className={styles.input} 
                      value={approveForm.repaymentMonths} 
                      onChange={e => setApproveForm({...approveForm, repaymentMonths: e.target.value})} 
                      placeholder={`Number of ${unitLabel.toLowerCase()}`}
                    />
                  </>
                );
              })()}
            </div>

            <div className={styles.modalFooter}>
              <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => setIsApproveModalOpen(false)}>Cancel</button>
              <button className={`${styles.btn} ${styles.btnApprove}`} onClick={handleApprove}><CheckCircle size={16}/> Confirm Approval</button>
            </div>
          </div>
        </div>
      )}

      {/* DISBURSEMENT MODAL */}
      {isDisburseModalOpen && selectedRequest && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>Disburse Advance</h2>
              <button className={styles.closeBtn} onClick={() => setIsDisburseModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            <p style={{ fontSize: "13px", color: "#555", marginBottom: "16px" }}>
              Disbursing <strong>₹{Number(selectedRequest.approvedAmount || selectedRequest.requestedAmount).toLocaleString()}</strong> to <strong>{selectedRequest.employeeName}</strong>.
              This will debit <em>Employee Advances (Asset)</em> and credit the selected Cash/Bank account.
            </p>
            <div className={styles.formGroup}>
              <label className={styles.label}>Payment Mode</label>
              <select
                className={styles.select}
                value={disburseForm.paymentMode}
                onChange={(e) => {
                  const mode = e.target.value as any;
                  const suggested =
                    mode === "CASH"
                      ? paymentAccounts.find((a) => /cash|petty/i.test(a.name))?.id
                      : paymentAccounts.find((a) => !/petty/i.test(a.name))?.id;
                  setDisburseForm({
                    ...disburseForm,
                    paymentMode: mode,
                    paymentAccountId: suggested || disburseForm.paymentAccountId,
                  });
                }}
              >
                <option value="CASH">Cash (Petty Cash)</option>
                <option value="GPAY">GPay / UPI</option>
                <option value="NEFT">NEFT / IMPS</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Source Account (Cash / Bank)</label>
              <select
                className={styles.select}
                value={disburseForm.paymentAccountId}
                onChange={(e) => setDisburseForm({ ...disburseForm, paymentAccountId: e.target.value })}
              >
                {paymentAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code ? `${acc.code} - ` : ""}{acc.name}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Disbursement Date</label>
              <input
                type="date"
                className={styles.input}
                value={disburseForm.disbursementDate}
                onChange={(e) => setDisburseForm({ ...disburseForm, disbursementDate: e.target.value })}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.label}>Reference / UTR / Voucher No. (Optional)</label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. UTR123456 or Voucher #42"
                value={disburseForm.referenceNumber}
                onChange={(e) => setDisburseForm({ ...disburseForm, referenceNumber: e.target.value })}
              />
            </div>
            <div className={styles.modalActions}>
              <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => setIsDisburseModalOpen(false)}>Cancel</button>
              <button className={`${styles.btn} ${styles.btnApprove}`} onClick={handleDisburse}><CheckCircle size={16}/> Confirm Disbursement</button>
            </div>
          </div>
        </div>
      )}

      {/* REPAYMENT SCHEDULE MODAL */}
      {scheduleModalRequest && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: "560px" }}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>
                Installment Schedule — {scheduleModalRequest.employeeName}
              </h2>
              <button className={styles.closeBtn} onClick={() => setScheduleModalRequest(null)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ marginBottom: "1rem", fontSize: "0.875rem", color: "#475569", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
              <span>
                Completed: <strong>{scheduleModalRequest.installments?.paidCount || 0} / {scheduleModalRequest.installments?.totalCount || 0}</strong>
              </span>
              <span>
                Remaining: <strong>₹{Number(scheduleModalRequest.installments?.remainingAmount || 0).toLocaleString("en-IN")}</strong>
              </span>
            </div>
            <div style={{ maxHeight: "340px", overflowY: "auto", overflowX: "auto" }}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Cycle Date</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(scheduleModalRequest.installments?.schedule || []).map((inst: any) => (
                    <tr key={inst.id}>
                      <td>{inst.installmentNumber}</td>
                      <td>{inst.cycleEndDate ? new Date(inst.cycleEndDate).toLocaleDateString("en-IN") : "-"}</td>
                      <td>₹{Number(inst.deductionAmount || 0).toLocaleString("en-IN")}</td>
                      <td>
                        <span className={`${styles.badge} ${inst.status === "PENDING" ? styles.badgePending : styles.badgeApproved}`}>
                          {inst.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={styles.modalFooter}>
              <button className={`${styles.btn} ${styles.btnOutline}`} onClick={() => setScheduleModalRequest(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdvancesDashboardPage() {
  return (
    <AppShell>
      <Suspense fallback={<div>Loading...</div>}>
        <AdvancesDashboardContent />
      </Suspense>
    </AppShell>
  );
}
