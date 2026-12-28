"use client";

import { useState } from "react";
import { X, CheckCircle, FileCheck } from "lucide-react";
import { calculateDiscount, type DiscountType } from "@/lib/discount";

export function PaymentAuditQueue({ initialPos }: { initialPos: any[] }) {
  const [pos, setPos] = useState(initialPos);
  const [auditingPo, setAuditingPo] = useState<any | null>(null);
  const [auditLines, setAuditLines] = useState<any[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  
  // States for Auditor override
  const [verifiedBillAmount, setverifiedBillAmount] = useState<string>("");
  const [discountType, setDiscountType] = useState<DiscountType>("fixed");
  const [discountValue, setDiscountValue] = useState<string>("");
  const [cashierPaymentMethod, setCashierPaymentMethod] = useState<string>("petty_cash");
  const [auditNotes, setauditNotes] = useState<string>("");
  const [billFile, setBillFile] = useState<File | null>(null);
  const [showSellingTiers, setShowSellingTiers] = useState<boolean>(false);
  const [pricingConfig, setPricingConfig] = useState<any>(null);

  const [errorMsg, setErrorMsg] = useState<string>("");

  const formatCurrency = (val: any) => {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(val) || 0);
  };

  const handleAuditClick = async (po: any) => {
    setAuditingPo(po);
    setErrorMsg("");
    setLoadingLines(true);
    setverifiedBillAmount(po.verifiedBillAmount || po.totalAmount || "");
    setDiscountType("fixed");
    setDiscountValue("");
    try {
      // Fetch pricing config if available
      try {
        const { getPricingTierSettings } = await import("@/app/settings/master-data/pricing-actions");
        if (po.organizationId) {
          const cfg = await getPricingTierSettings(po.organizationId);
          setPricingConfig(cfg);
        }
      } catch (e) {
        console.error("Pricing settings load failed", e);
      }

      const res = await fetch(`/api/public/po?token=${po.publicToken}`);
      if (res.ok) {
        const data = await res.json();
        // Default unitRate to lastRate if it is 0 or missing, initialize tierPrices
        const mappedLines = (data.lines || []).map((l: any) => {
          const tiers = l.tierPrices || {};
          return {
            ...l,
            unitRate: l.unitRate ? l.unitRate : (l.lastRate || 0),
            tierPrices: {
              tier1: tiers.tier1 !== undefined ? tiers.tier1 : (l.currentPrice || ""),
              tier2: tiers.tier2 !== undefined ? tiers.tier2 : "",
              tier3: tiers.tier3 !== undefined ? tiers.tier3 : "",
              tier4: tiers.tier4 !== undefined ? tiers.tier4 : "",
            }
          };
        });
        setAuditLines(mappedLines);
      } else {
        setErrorMsg("Failed to load PO details");
      }
    } catch (e) {
      console.error(e);
      setErrorMsg("Error loading PO lines");
    } finally {
      setLoadingLines(false);
    }
  };

  const handleCancelPo = async (po: any) => {
    const confirmCancel = window.confirm(`Are you sure you want to cancel Purchase Order #${po.poNumber || po.id.slice(0, 8)}?`);
    if (!confirmCancel) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/purchase-orders/${po.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by cashier during Payment Audit" })
      });
      if (res.ok) {
        setPos(pos.filter(p => p.id !== po.id));
        setAuditingPo(null);
      } else {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error || "Failed to cancel PO");
      }
    } catch (e) {
      console.error(e);
      setErrorMsg("Error cancelling PO");
    } finally {
      setSubmitting(false);
    }
  };

  const calculatedTotal = auditLines.reduce((acc, line) => {
    const qty = Number(line.receivedQuantity !== undefined && line.receivedQuantity !== null ? line.receivedQuantity : line.orderedQuantity);
    const price = Number(line.unitRate || 0);
    return acc + (qty * price);
  }, 0);

  const grossBillAmount = verifiedBillAmount !== "" ? Number(verifiedBillAmount) : calculatedTotal;
  const discountCalc = calculateDiscount(grossBillAmount, discountType, discountValue);
  const difference = (verifiedBillAmount === "" ? 0 : Number(verifiedBillAmount) - calculatedTotal);

  const submitAudit = async () => {
    setErrorMsg("");
    if (!discountCalc.isValid) {
      setErrorMsg(discountCalc.error || "Invalid discount value.");
      return;
    }

    const finalAmount = discountCalc.netAmount.toString();
    
    if (auditingPo.status !== 'audited' && !billFile) {
      setErrorMsg("It is mandatory to upload the physical bill image/PDF.");
      return;
    }
    if (Math.abs(difference) > 0.01 && !auditNotes.trim()) {
      setErrorMsg(`Discrepancy of ${difference > 0 ? '+' : ''}${difference.toFixed(2)} exists. You must provide a reason in the Audit Notes to proceed.`);
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("verifiedBillAmount", finalAmount);
      formData.append("grossBillAmount", grossBillAmount.toString());
      formData.append("discountType", discountType);
      formData.append("discountValue", discountCalc.discountValue.toString());
      formData.append("discountAmount", discountCalc.discountAmount.toString());
      formData.append("paymentMethod", cashierPaymentMethod);
      formData.append("notes", auditNotes);
      formData.append("lines", JSON.stringify(auditLines));
      if (billFile) {
        formData.append("billFile", billFile);
      }

      // Create new API endpoint for Payment Audit processing
      const res = await fetch(`/api/finance/purchases/audit/${auditingPo.id}`, {
        method: "POST",
        body: formData
      });

      if (res.ok) {
        setPos(pos.filter(p => p.id !== auditingPo.id));
        setAuditingPo(null);
      } else {
        const data = await res.json();
        setErrorMsg("Failed to process audit: " + (data.error || "Unknown error"));
      }
    } catch (e) {
      console.error(e);
      setErrorMsg("Error processing audit");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* Audit Modal */}
      {auditingPo && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.5rem' }}>
          <div style={{ backgroundColor: 'white', width: '100%', maxWidth: '800px', maxHeight: '92vh', borderRadius: '0.5rem', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '0.875rem 1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', gap: '0.5rem' }}>
              <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 'bold', minWidth: 0, wordBreak: 'break-word' }}>Payment Audit - PO #{auditingPo.poNumber || auditingPo.id.split('-')[0].toUpperCase() + '-' + auditingPo.id.substring(1, 5)}</h2>
              <button onClick={() => setAuditingPo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem', flexShrink: 0 }}>
                <X size={20} />
              </button>
            </div>
            
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
              {loadingLines ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Loading line details...</div>
              ) : (
                <>
                  <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                      <p className="muted" style={{ margin: '0 0 0.25rem 0' }}>Vendor</p>
                      <p style={{ margin: 0, fontWeight: 'bold' }}>{auditingPo.vendorName}</p>
                    </div>

                    {(pricingConfig?.multiPricingEnabled ?? true) && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', background: showSellingTiers ? '#eff6ff' : '#f8fafc', padding: '6px 12px', borderRadius: '6px', border: `1px solid ${showSellingTiers ? '#93c5fd' : '#cbd5e1'}` }}>
                        <input 
                          type="checkbox" 
                          checked={showSellingTiers} 
                          onChange={(e) => setShowSellingTiers(e.target.checked)}
                          style={{ cursor: 'pointer', width: '16px', height: '16px' }}
                        />
                        <span style={{ fontSize: '13px', fontWeight: 600, color: showSellingTiers ? '#1d4ed8' : '#475569' }}>
                          🏷️ Update Selling Prices (Multi-Tier)
                        </span>
                      </label>
                    )}
                  </div>

                  <div style={{ overflowX: 'auto', marginBottom: '1.5rem', WebkitOverflowScrolling: 'touch' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem', minWidth: '480px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', backgroundColor: '#f8fafc' }}>
                        <th style={{ padding: '0.5rem' }}>Item</th>
                        <th style={{ padding: '0.5rem', textAlign: 'right' }}>Ordered</th>
                        <th style={{ padding: '0.5rem', textAlign: 'right' }}>Received</th>
                        <th style={{ padding: '0.5rem', textAlign: 'right' }}>Unit Rate (Cost)</th>
                        <th style={{ padding: '0.5rem', textAlign: 'right' }}>Total</th>
                        {showSellingTiers && (
                          <>
                            <th style={{ padding: '0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>{pricingConfig?.pricingTiers?.tier1 || 'Retail'} (₹)</th>
                            <th style={{ padding: '0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>{pricingConfig?.pricingTiers?.tier2 || 'Wholesale'} (₹)</th>
                            <th style={{ padding: '0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>{pricingConfig?.pricingTiers?.tier3 || 'Dealers'} (₹)</th>
                            <th style={{ padding: '0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>{pricingConfig?.pricingTiers?.tier4 || 'Tier 4'} (₹)</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {auditLines.map((line, idx) => {
                        const recQty = Number(line.receivedQuantity !== undefined && line.receivedQuantity !== null ? line.receivedQuantity : line.orderedQuantity);
                        const lineTotal = recQty * Number(line.unitRate || 0);
                        return (
                          <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.5rem' }}>{line.itemName} - {line.unitOfMeasure}</td>
                            <td style={{ padding: '0.5rem', textAlign: 'right', color: 'var(--text-muted)' }}>{line.orderedQuantity}</td>
                            <td style={{ padding: '0.5rem', textAlign: 'right', fontWeight: 'bold', color: recQty === 0 ? '#ef4444' : '#2563eb' }}>
                              {recQty}
                            </td>
                            <td style={{ padding: '0.5rem', textAlign: 'right' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.2rem' }}>
                                <span>₹</span>
                                <input 
                                  type="number" 
                                  value={line.unitRate || 0}
                                  onChange={(e) => {
                                    const newLines = [...auditLines];
                                    newLines[idx].unitRate = e.target.value;
                                    setAuditLines(newLines);
                                  }}
                                  style={{ width: '80px', textAlign: 'right', padding: '0.2rem', border: '1px solid #cbd5e1', borderRadius: '0.25rem' }}
                                />
                              </div>
                            </td>
                            <td style={{ padding: '0.5rem', textAlign: 'right' }}>{formatCurrency(lineTotal)}</td>
                            {showSellingTiers && (
                              <>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>
                                  <input 
                                    type="number" 
                                    placeholder="0"
                                    value={line.tierPrices?.tier1 ?? ''}
                                    onChange={(e) => {
                                      const newLines = [...auditLines];
                                      newLines[idx].tierPrices = { ...(newLines[idx].tierPrices || {}), tier1: e.target.value };
                                      setAuditLines(newLines);
                                    }}
                                    style={{ width: '70px', textAlign: 'right', padding: '0.2rem', border: '1px solid #86efac', borderRadius: '0.25rem', fontSize: '12px' }}
                                  />
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>
                                  <input 
                                    type="number" 
                                    placeholder="0"
                                    value={line.tierPrices?.tier2 ?? ''}
                                    onChange={(e) => {
                                      const newLines = [...auditLines];
                                      newLines[idx].tierPrices = { ...(newLines[idx].tierPrices || {}), tier2: e.target.value };
                                      setAuditLines(newLines);
                                    }}
                                    style={{ width: '70px', textAlign: 'right', padding: '0.2rem', border: '1px solid #86efac', borderRadius: '0.25rem', fontSize: '12px' }}
                                  />
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>
                                  <input 
                                    type="number" 
                                    placeholder="0"
                                    value={line.tierPrices?.tier3 ?? ''}
                                    onChange={(e) => {
                                      const newLines = [...auditLines];
                                      newLines[idx].tierPrices = { ...(newLines[idx].tierPrices || {}), tier3: e.target.value };
                                      setAuditLines(newLines);
                                    }}
                                    style={{ width: '70px', textAlign: 'right', padding: '0.2rem', border: '1px solid #86efac', borderRadius: '0.25rem', fontSize: '12px' }}
                                  />
                                </td>
                                <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', backgroundColor: '#f0fdf4' }}>
                                  <input 
                                    type="number" 
                                    placeholder="0"
                                    value={line.tierPrices?.tier4 ?? ''}
                                    onChange={(e) => {
                                      const newLines = [...auditLines];
                                      newLines[idx].tierPrices = { ...(newLines[idx].tierPrices || {}), tier4: e.target.value };
                                      setAuditLines(newLines);
                                    }}
                                    style={{ width: '70px', textAlign: 'right', padding: '0.2rem', border: '1px solid #86efac', borderRadius: '0.25rem', fontSize: '12px' }}
                                  />
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={4} style={{ padding: '0.75rem 0.5rem', textAlign: 'right', fontWeight: 'bold' }}>Calculated Total:</td>
                        <td style={{ padding: '0.75rem 0.5rem', textAlign: 'right', fontWeight: 'bold', fontSize: '1.1rem' }}>{formatCurrency(calculatedTotal)}</td>
                        {showSellingTiers && <td colSpan={4} style={{ backgroundColor: '#f0fdf4' }}></td>}
                      </tr>
                    </tfoot>
                  </table>
                  </div>

                  <div style={{ backgroundColor: '#f8fafc', padding: '1rem', borderRadius: '0.5rem', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 'bold', margin: 0 }}>Payment Verification</h3>
                      {auditingPo.processOwnerAttachments && auditingPo.processOwnerAttachments.length > 0 && (
                        <a 
                          href={auditingPo.processOwnerAttachments[0]} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          style={{ padding: '0.25rem 0.75rem', backgroundColor: '#3b82f6', color: 'white', borderRadius: '0.25rem', textDecoration: 'none', fontSize: '0.875rem', fontWeight: '500', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                        >
                          <FileCheck size={14} /> View Delivery Proof
                        </a>
                      )}
                    </div>
                    
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '0.5rem' }}>
                          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600' }}>
                            Physical Bill Amount (₹)
                          </label>
                          <button 
                            onClick={() => setverifiedBillAmount(calculatedTotal.toString())}
                            style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.75rem', cursor: 'pointer', padding: 0, fontWeight: '600', textDecoration: 'underline' }}
                          >
                            Use Calculated
                          </button>
                        </div>
                        <input 
                          type="number" 
                          value={verifiedBillAmount !== "" ? verifiedBillAmount : (calculatedTotal !== 0 ? calculatedTotal : "")}
                          onChange={(e) => setverifiedBillAmount(e.target.value)}
                          style={{ width: '100%', padding: '0.5rem', border: '1px solid #cbd5e1', borderRadius: '0.25rem', fontSize: '1rem', fontWeight: 'bold' }}
                          placeholder="0.00"
                        />
                        {Math.abs(difference) > 0.01 && (
                          <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.75rem', color: '#ef4444', fontWeight: '600' }}>
                            Discrepancy: {difference > 0 ? '+' : ''}{formatCurrency(difference)}
                          </p>
                        )}
                      </div>
                      
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '0.5rem' }}>
                          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600' }}>
                            Discount (Optional)
                          </label>
                          <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: '0.25rem', overflow: 'hidden', backgroundColor: '#ffffff' }}>
                            <button
                              type="button"
                              onClick={() => setDiscountType("fixed")}
                              style={{
                                padding: '0.15rem 0.5rem',
                                fontSize: '0.75rem',
                                fontWeight: '600',
                                border: 'none',
                                cursor: 'pointer',
                                backgroundColor: discountType === "fixed" ? '#2563eb' : 'transparent',
                                color: discountType === "fixed" ? '#ffffff' : '#475569',
                              }}
                            >
                              ₹ Fixed
                            </button>
                            <button
                              type="button"
                              onClick={() => setDiscountType("percent")}
                              style={{
                                padding: '0.15rem 0.5rem',
                                fontSize: '0.75rem',
                                fontWeight: '600',
                                border: 'none',
                                borderLeft: '1px solid #cbd5e1',
                                cursor: 'pointer',
                                backgroundColor: discountType === "percent" ? '#2563eb' : 'transparent',
                                color: discountType === "percent" ? '#ffffff' : '#475569',
                              }}
                            >
                              % Percent
                            </button>
                          </div>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          style={{ width: '100%', padding: '0.5rem', border: discountCalc.isValid ? '1px solid #cbd5e1' : '1px solid #ef4444', borderRadius: '0.25rem', fontSize: '1rem', fontWeight: 'bold' }}
                          placeholder={discountType === "percent" ? "0 %" : "0.00 ₹"}
                        />
                        {!discountCalc.isValid ? (
                          <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.75rem', color: '#ef4444', fontWeight: '600' }}>
                            {discountCalc.error}
                          </p>
                        ) : (
                          <div style={{ marginTop: '0.4rem', fontSize: '0.78rem', color: '#475569', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>
                              {discountCalc.discountAmount > 0 ? `Disc: -${formatCurrency(discountCalc.discountAmount)}` : 'No discount'}
                            </span>
                            <span style={{ fontWeight: '700', color: '#0f766e', fontSize: '0.85rem' }}>
                              Net: {formatCurrency(discountCalc.netAmount)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>
                          Payment Method (Cashier)
                        </label>
                        <select 
                          value={cashierPaymentMethod}
                          onChange={(e) => setCashierPaymentMethod(e.target.value)}
                          style={{ width: '100%', padding: '0.5rem', border: '1px solid #cbd5e1', borderRadius: '0.25rem', fontSize: '1rem', fontWeight: 'bold' }}
                        >
                          <option value="petty_cash">Petty Cash</option>
                          <option value="cash_in_hand">Cash in Hand</option>
                          <option value="main_account">Main Account (Bank / UPI)</option>
                          <option value="credit">Credit / To Be Paid Later</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>
                          Upload Bill {auditingPo.status === 'audited' ? '(Optional)' : '(Mandatory)'}
                        </label>
                        <input 
                          type="file" 
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              const file = e.target.files[0];
                              const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf', 'image/webp'];
                              if (!validTypes.includes(file.type)) {
                                setErrorMsg("Invalid file type. Please upload a valid image (JPG, PNG) or PDF.");
                                e.target.value = '';
                                setBillFile(null);
                                return;
                              }
                              if (file.size > 10 * 1024 * 1024) { // 10MB limit
                                setErrorMsg("File size too large. Maximum allowed size is 10MB.");
                                e.target.value = '';
                                setBillFile(null);
                                return;
                              }
                              setErrorMsg(""); // Clear errors
                              setBillFile(file);
                            } else {
                              setBillFile(null);
                            }
                          }}
                          accept="image/*,.pdf"
                          style={{ width: '100%', padding: '0.4rem', border: '1px dashed #cbd5e1', borderRadius: '0.25rem', fontSize: '0.875rem', backgroundColor: 'white' }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', marginBottom: '0.5rem' }}>
                          Audit Notes (Optional)
                        </label>
                        <textarea 
                          value={auditNotes}
                          onChange={(e) => setauditNotes(e.target.value)}
                          style={{ width: '100%', padding: '0.5rem', border: '1px solid #cbd5e1', borderRadius: '0.25rem', fontSize: '0.875rem', minHeight: '60px' }}
                          placeholder={Math.abs(difference) > 0.01 ? "Please explain the discrepancy..." : "Any comments..."}
                        />
                      </div>
                    </div>

                    {discountCalc.discountAmount > 0 && (
                      <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.375rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.875rem' }}>
                        <div style={{ color: '#334155' }}>
                          Gross Bill: <strong>{formatCurrency(discountCalc.grossAmount)}</strong>
                          <span style={{ margin: '0 0.5rem', color: '#94a3b8' }}>|</span>
                          Discount ({discountType === 'percent' ? `${discountCalc.discountValue}%` : 'Fixed'}): <strong style={{ color: '#15803d' }}>-{formatCurrency(discountCalc.discountAmount)}</strong>
                        </div>
                        <div style={{ fontSize: '1rem', fontWeight: '700', color: '#0f766e' }}>
                          Net Payable: {formatCurrency(discountCalc.netAmount)}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
            
            <div style={{ padding: '1rem', borderTop: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', backgroundColor: '#f8fafc' }}>
              <div style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '0.875rem', flex: '1 1 100%' }}>{errorMsg}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', width: '100%', justifyContent: 'flex-end' }}>
                <button 
                  onClick={() => handleCancelPo(auditingPo)}
                  disabled={submitting}
                  style={{ padding: '0.5rem 1rem', border: '1px solid #fecaca', borderRadius: '0.25rem', backgroundColor: '#fef2f2', color: '#dc2626', cursor: submitting ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
                >
                  Cancel Order
                </button>
                <button 
                  onClick={() => setAuditingPo(null)}
                  style={{ padding: '0.5rem 1rem', border: '1px solid #cbd5e1', borderRadius: '0.25rem', backgroundColor: 'white', cursor: 'pointer', fontWeight: '500' }}
                >
                  Close
                </button>
                <button 
                  onClick={submitAudit}
                  disabled={submitting || loadingLines}
                  style={{ padding: '0.5rem 1.5rem', border: 'none', borderRadius: '0.25rem', backgroundColor: '#10b981', color: 'white', cursor: submitting ? 'not-allowed' : 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  <CheckCircle size={16} />
                  {submitting ? 'Processing...' : 'Verify & Send / Complete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Queue List - Desktop Table */}
      <div className="card desktop-only" style={{ backgroundColor: 'white', borderRadius: '0.5rem', border: '1px solid var(--border-color)', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
          <thead>
            <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid var(--border-color)', textAlign: 'left' }}>
              <th style={{ padding: '0.75rem 1rem', fontWeight: '600', color: 'var(--text-muted)' }}>Date</th>
              <th style={{ padding: '0.75rem 1rem', fontWeight: '600', color: 'var(--text-muted)' }}>PO Ref</th>
              <th style={{ padding: '0.75rem 1rem', fontWeight: '600', color: 'var(--text-muted)' }}>Vendor</th>
              <th style={{ padding: '0.75rem 1rem', fontWeight: '600', color: 'var(--text-muted)' }}>Amount</th>
              <th style={{ padding: '0.75rem 1rem', fontWeight: '600', color: 'var(--text-muted)' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {pos.map(po => (
              <tr key={po.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '0.75rem 1rem' }}>{new Date(po.createdAt).toLocaleDateString()}</td>
                <td style={{ padding: '0.75rem 1rem', fontWeight: '500' }}>{po.poNumber || po.id.split('-')[0].toUpperCase() + '-' + po.id.substring(1, 5)}</td>
                <td style={{ padding: '0.75rem 1rem' }}>{po.vendorName}</td>
                <td style={{ padding: '0.75rem 1rem' }}>{formatCurrency(po.verifiedBillAmount || po.totalAmount)}</td>
                <td style={{ padding: '0.75rem 1rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <button 
                      onClick={() => handleAuditClick(po)}
                      style={{ padding: '0.3rem 0.75rem', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '0.25rem', cursor: 'pointer', fontWeight: '500', fontSize: '0.75rem' }}
                    >
                      Audit Bill
                    </button>
                    <button 
                      onClick={() => handleCancelPo(po)}
                      title="Cancel this Purchase Order"
                      style={{ padding: '0.3rem 0.5rem', backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '0.25rem', cursor: 'pointer', fontWeight: '500', fontSize: '0.75rem' }}
                    >
                      Cancel
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {pos.length === 0 && (
              <tr>
                <td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No pending Purchase Orders to audit.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Queue List - Mobile Cards (<= 768px) */}
      <div className="mobile-only">
        {pos.length === 0 ? (
          <div className="kalki-mobile-card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem 1rem' }}>
            No pending Purchase Orders to audit.
          </div>
        ) : (
          pos.map(po => {
            const poRef = po.poNumber || po.id.split('-')[0].toUpperCase() + '-' + po.id.substring(1, 5);
            return (
              <div key={po.id} className="kalki-mobile-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a', wordBreak: 'break-word' }}>
                      {poRef}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.15rem' }}>
                      {po.vendorName}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                      {formatCurrency(po.verifiedBillAmount || po.totalAmount)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                      {new Date(po.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', paddingTop: '0.6rem', borderTop: '1px solid #f1f5f9' }}>
                  <button
                    onClick={() => handleAuditClick(po)}
                    style={{ flex: 1, padding: '0.5rem 0.75rem', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '0.375rem', cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem' }}
                  >
                    Audit Bill
                  </button>
                  <button
                    onClick={() => handleCancelPo(po)}
                    style={{ padding: '0.5rem 0.85rem', backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '0.375rem', cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
