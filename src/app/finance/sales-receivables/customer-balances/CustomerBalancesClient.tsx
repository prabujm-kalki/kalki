"use client";

import React, { useState, useEffect } from "react";
import { useSessionView } from "@/components/AppShell";
import { fetchCustomerBalances, fetchOpenInvoices, processReceipt } from "@/app/finance/receivables-actions";
import { UserCheck, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import SearchFilterBar from "@/components/sales/SearchFilterBar";
import Pagination from "@/components/sales/Pagination";

export function CustomerBalancesClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(false);
  const [balances, setBalances] = useState<any[]>([]);
  const searchParams = useSearchParams();
  const [total, setTotal] = useState(0);

  // Create Receipt modal state
  const [activeCustomer, setActiveCustomer] = useState<any | null>(null);
  const [openInvoices, setOpenInvoices] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [allocations, setAllocations] = useState<Record<string, number>>({});
  const [receiptAmount, setReceiptAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const openReceiptModal = async (customer: any) => {
    setActiveCustomer(customer);
    setReceiptAmount(Number(customer.currentBalance || 0) > 0 ? Number(customer.currentBalance).toFixed(2) : "");
    setPaymentMethod("BANK_TRANSFER");
    setReferenceNumber("");
    setNotes("");
    setAllocations({});
    setOpenInvoices([]);
    setLoadingInvoices(true);
    const res = await fetchOpenInvoices(customer.customerId);
    if (res.success && Array.isArray(res.data)) {
      setOpenInvoices(res.data);
      const initialAllocs: Record<string, number> = {};
      for (const inv of res.data) {
        const due = Number(inv.totalAmount || 0);
        if (due > 0) initialAllocs[inv.id] = Number(due.toFixed(2));
      }
      setAllocations(initialAllocs);
    }
    setLoadingInvoices(false);
  };

  const handleAllocationChange = (invoiceId: string, value: string) => {
    const num = parseFloat(value);
    const next = {
      ...allocations,
      [invoiceId]: isNaN(num) ? 0 : Math.max(0, num),
    };
    setAllocations(next);
    const sum = Object.values(next).reduce((acc, v) => acc + (v || 0), 0);
    setReceiptAmount(sum > 0 ? sum.toFixed(2) : "");
  };

  const handleCreateReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !activeCustomer) return;

    const totalReceiptAmount = Number(receiptAmount);
    if (totalReceiptAmount <= 0) {
      alert("Receipt amount must be greater than 0");
      return;
    }

    const allocs = Object.entries(allocations)
      .filter(([_, amt]) => amt > 0)
      .map(([invoiceId, amountApplied]) => ({ invoiceId, amountApplied }));

    const totalAllocated = allocs.reduce((sum, a) => sum + a.amountApplied, 0);
    if (totalAllocated > totalReceiptAmount + 0.01) {
      alert(`Cannot allocate more than the receipt amount (Allocated: ₹${totalAllocated.toFixed(2)}, Receipt: ₹${totalReceiptAmount.toFixed(2)})`);
      return;
    }

    setSubmitting(true);
    const res = await processReceipt({
      organizationId: selected.organizationId,
      locationId: selected.locationId,
      customerId: activeCustomer.customerId,
      amount: totalReceiptAmount,
      paymentMethod,
      referenceNumber,
      notes,
      allocations: allocs,
    });
    setSubmitting(false);

    if (res.success) {
      setActiveCustomer(null);
      loadBalances();
    } else {
      alert("Failed: " + res.error);
    }
  };

  const totalAllocated = Object.values(allocations).reduce((sum, val) => sum + (val || 0), 0);
  const unallocated = Number(receiptAmount || 0) - totalAllocated;

  const loadBalances = async () => {
    if (!selected) return;
    setLoading(true);
    const q = searchParams.get('q') || undefined;
    const page = parseInt(searchParams.get('page') || '1', 10);
    const res = await fetchCustomerBalances(selected.organizationId, q, page);
    if (res.success) {
      setBalances(res.data || []);
      setTotal(res.total || 0);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadBalances();
  }, [selected, searchParams]);

  return (
    <div className="kalki-main-content">
      <div className="kalki-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 className="kalki-page-title">Customer Balances</h1>
          <p className="kalki-page-description">Customers with outstanding balances. Click Create Receipt to log and allocate a payment.</p>
        </div>
        <SearchFilterBar showDateFilter={false} />
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '64px', color: '#94a3b8' }}>Loading balances...</div>
      ) : balances.length === 0 ? (
        <div className="kalki-section" style={{ marginTop: '24px', textAlign: 'center', padding: '64px', color: '#64748b' }}>
          <UserCheck size={48} style={{ opacity: 0.3, marginBottom: '16px' }} />
          <p>No customers with outstanding balances.</p>
          <p style={{ fontSize: '13px', marginTop: '8px' }}>All customer accounts are fully settled.</p>
        </div>
      ) : (
        <div className="kalki-section" style={{ padding: 0, marginTop: '24px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 280px)' }}>
            <table className="kalki-table">
              <thead>
                <tr>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10 }}>Customer</th>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10, textAlign: 'right' }}>Total Invoiced</th>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10, textAlign: 'right' }}>Total Receipts</th>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10, textAlign: 'right' }}>Credit Notes</th>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10, textAlign: 'right' }}>Outstanding Balance</th>
                  <th style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 10, textAlign: 'center', width: '230px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {balances.map(b => (
                  <tr key={b.customerId}>
                    <td>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>{b.customerName || b.customerId}</div>
                      {b.customerPhone && <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>{b.customerPhone}</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>₹{Number(b.totalInvoiced).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', color: '#16a34a' }}>₹{Number(b.totalReceipts).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', color: '#dc2626' }}>₹{Number(b.totalCreditNotes).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: Number(b.currentBalance) > 0 ? '#b91c1c' : '#15803d' }}>
                      ₹{Number(b.currentBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                        <button
                          className="kalki-button kalki-button--primary"
                          style={{ padding: "5px 10px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}
                          onClick={() => openReceiptModal(b)}
                        >
                          <Plus size={13} /> Create Receipt
                        </button>
                        <button 
                          className="kalki-button" 
                          style={{ padding: "5px 10px", fontSize: "12px", backgroundColor: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1", cursor: "pointer" }}
                          onClick={() => {
                            alert(`Generating Statement of Account PDF for ${b.customerName || b.customerId}...`);
                          }}
                        >
                          Export PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination totalPages={Math.ceil(total / 10)} currentPage={parseInt(searchParams.get("page") || "1", 10)} />
        </div>
      )}

      {activeCustomer && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999
        }}>
          <div style={{
            backgroundColor: '#fff', borderRadius: '12px', width: '700px', maxWidth: '90vw', maxHeight: '90vh',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
            overflow: 'hidden', display: 'flex', flexDirection: 'column'
          }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc' }}>
              <div>
                <h2 style={{ fontSize: '16px', fontWeight: 600, color: '#0f172a', margin: 0 }}>Create Receipt — {activeCustomer.customerName}</h2>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Total Outstanding: ₹{Number(activeCustomer.currentBalance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </div>
              </div>
              <button onClick={() => setActiveCustomer(null)} style={{ background: 'none', border: 'none', fontSize: '20px', color: '#64748b', cursor: 'pointer' }}>&times;</button>
            </div>
            <div style={{ padding: '24px', overflowY: 'auto' }}>
              <form onSubmit={handleCreateReceipt} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '8px' }}>Amount Received (₹) <span style={{ color: '#ef4444' }}>*</span></label>
                    <input
                      required type="number" step="0.01" min="0.01"
                      value={receiptAmount}
                      onChange={e => setReceiptAmount(e.target.value)}
                      className="kalki-input"
                      style={{ width: '100%' }}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '8px' }}>Payment Method <span style={{ color: '#ef4444' }}>*</span></label>
                    <select
                      value={paymentMethod}
                      onChange={e => setPaymentMethod(e.target.value)}
                      className="kalki-select"
                      style={{ width: '100%' }}
                    >
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CASH">Cash</option>
                      <option value="CARD">Credit/Debit Card</option>
                      <option value="UPI">UPI</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '8px' }}>Reference Number</label>
                  <input
                    type="text"
                    value={referenceNumber}
                    onChange={e => setReferenceNumber(e.target.value)}
                    className="kalki-input"
                    style={{ width: '100%' }}
                    placeholder="e.g. Txn ID or Cheque No."
                  />
                </div>

                {loadingInvoices ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>Loading open invoices...</div>
                ) : openInvoices.length > 0 ? (
                  <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <h3 style={{ fontSize: '14px', fontWeight: 600, margin: 0 }}>Allocate to Open Invoices</h3>
                      <div style={{ fontSize: '13px' }}>
                        <span style={{ color: '#64748b' }}>Unallocated: </span>
                        <span style={{ fontWeight: 600, color: unallocated < -0.01 ? '#ef4444' : '#10b981' }}>₹{unallocated.toFixed(2)}</span>
                      </div>
                    </div>
                    <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #cbd5e1', textAlign: 'left' }}>
                          <th style={{ padding: '8px 4px' }}>Invoice #</th>
                          <th style={{ padding: '8px 4px' }}>Date</th>
                          <th style={{ padding: '8px 4px', textAlign: 'right' }}>Balance Due</th>
                          <th style={{ padding: '8px 4px', textAlign: 'right', width: '120px' }}>Apply (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {openInvoices.map(inv => (
                          <tr key={inv.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '8px 4px', fontFamily: 'monospace' }}>{inv.invoiceNumber}</td>
                            <td style={{ padding: '8px 4px' }}>{new Date(inv.invoiceDate).toLocaleDateString()}</td>
                            <td style={{ padding: '8px 4px', textAlign: 'right', fontWeight: 600 }}>₹{Number(inv.totalAmount).toFixed(2)}</td>
                            <td style={{ padding: '4px' }}>
                              <input
                                type="number" step="0.01" min="0" max={Number(inv.totalAmount)}
                                className="kalki-input"
                                style={{ width: '100%', padding: '4px 8px', textAlign: 'right' }}
                                value={allocations[inv.id] ?? ""}
                                onChange={e => handleAllocationChange(inv.id, e.target.value)}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', color: '#64748b', fontSize: '13px', textAlign: 'center' }}>
                    No open invoices found for this customer.
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                  <button type="button" onClick={() => setActiveCustomer(null)} className="kalki-button kalki-button--secondary">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting || unallocated < -0.01} className="kalki-button kalki-button--primary">
                    {submitting ? "Processing..." : "Process Receipt & Post Ledger"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
