"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { fetchBankAccounts } from "@/app/finance/banking-actions";
import { calculateDiscount, type DiscountType } from "@/lib/discount";

export default function CashierVerifyPage() {
  const router = useRouter();
  const routeParams = useParams();
  const searchParams = useSearchParams();

  const id = typeof routeParams?.id === "string" ? routeParams.id : "";
  const organizationId = searchParams?.get("organizationId") || "";
  const locationId = searchParams?.get("locationId") || "";

  const [po, setPo] = useState<any>(null);
  const [vendorName, setVendorName] = useState("");
  const [lines, setLines] = useState<any[]>([]);
  
  const [cashierBillAmount, setCashierBillAmount] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("fixed");
  const [discountValue, setDiscountValue] = useState("");
  const [cashierPaymentMethod, setCashierPaymentMethod] = useState("CASH");
  const [accountsList, setAccountsList] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [attachments, setAttachments] = useState<{type: string, url: string}[]>([]);
  
  // Dummy states for file uploading in UI
  const [billUrl, setBillUrl] = useState("");
  const [voucherUrl, setVoucherUrl] = useState("");
  const [neftId, setNeftId] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const fetchPODetails = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/purchase-orders/${id}/cashier-details`);
      if (!res.ok) throw new Error("Failed to load PO details");
      const data = await res.json();
      setPo(data.po);
      setVendorName(data.vendorName || "Direct Vendor");

      if (data.po?.organizationId && data.po?.locationId) {
        fetchBankAccounts(data.po.organizationId, data.po.locationId)
          .then((accRes) => {
            if (accRes.success && accRes.data) {
              setAccountsList(accRes.data);
            }
          })
          .catch(console.error);
      }
      
      const initializedLines = (data.lines || []).map((l: any) => ({
        ...l,
        verifiedUnitRate: l.suggestedRate,
      }));
      setLines(initializedLines);
    } catch (err: any) {
      setError(err.message || "Failed to load PO details");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchPODetails();
  }, [fetchPODetails]);

  useEffect(() => {
    if (accountsList.length === 0 || cashierPaymentMethod === "CREDIT") {
      setSelectedAccountId("");
      return;
    }
    if (cashierPaymentMethod === "CASH") {
      const cashAcc =
        accountsList.find((a: any) => a.code === "1120" || a.name.toLowerCase().includes("petty")) ||
        accountsList.find((a: any) => a.code === "1110" || a.name.toLowerCase().includes("cash in hand") || a.name.toLowerCase().includes("till"));
      setSelectedAccountId(cashAcc ? cashAcc.id : "");
    } else {
      const bankAcc = accountsList.find(
        (a: any) => a.code === "1130" || a.name.toLowerCase().includes("bank") || a.name.toLowerCase().includes("current")
      );
      setSelectedAccountId(bankAcc ? bankAcc.id : "");
    }
  }, [cashierPaymentMethod, accountsList]);

  const selectedAccount = accountsList.find((a: any) => a.id === selectedAccountId);
  const currentAvailableBalance = selectedAccount ? Number(selectedAccount.balance || 0) : null;
  const discountCalc = calculateDiscount(cashierBillAmount || 0, discountType, discountValue);
  const numBillAmount = discountCalc.netAmount;

  const handleRateChange = (index: number, value: string) => {
    const newLines = [...lines];
    newLines[index].verifiedUnitRate = value;
    setLines(newLines);
  };

  const calculatedTotal = lines.reduce((sum, line) => {
    return sum + (Number(line.receivedQuantity) * Number(line.verifiedUnitRate));
  }, 0);

  const handleSubmit = async () => {
    setError("");

    if (!cashierBillAmount) {
      setError("Bill amount is required.");
      return;
    }

    if (!discountCalc.isValid) {
      setError(discountCalc.error || "Invalid discount value.");
      return;
    }

    if (cashierPaymentMethod === "CASH" && (!billUrl || !voucherUrl)) {
      setError("Bill and Signed Voucher attachments are mandatory for CASH payments.");
      return;
    }

    if (cashierPaymentMethod === "CREDIT" && !billUrl) {
      setError("Bill attachment is mandatory for CREDIT payments.");
      return;
    }
    
    if (cashierPaymentMethod === "NEFT" && (!billUrl || !neftId)) {
      setError("Bill attachment and NEFT ID are mandatory for NEFT payments.");
      return;
    }

    setSubmitting(true);
    
    // Construct attachments
    const atts = [];
    if (billUrl) atts.push({ type: "BILL", url: billUrl });
    if (voucherUrl && cashierPaymentMethod === "CASH") atts.push({ type: "VOUCHER", url: voucherUrl });
    if (neftId && cashierPaymentMethod === "NEFT") atts.push({ type: "NEFT_ID", text: neftId });

    try {
      const res = await fetch(`/api/purchase-orders/${id}/cashier-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verifiedLines: lines.map(l => ({
            id: l.id,
            itemId: l.itemId,
            verifiedUnitRate: l.verifiedUnitRate
          })),
          cashierBillAmount: discountCalc.netAmount.toString(),
          grossBillAmount: discountCalc.grossAmount.toString(),
          discountType,
          discountValue: discountCalc.discountValue,
          discountAmount: discountCalc.discountAmount,
          cashierPaymentMethod,
          sourceAccountId: cashierPaymentMethod !== "CREDIT" ? selectedAccountId || undefined : undefined,
          cashierAttachments: atts,
          calculatedTotal,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || "Failed to submit verification");
      }

      alert("Cashier verification submitted for Audit.");
      router.push("/purchasing");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <><div style={{ padding: 24 }}>Loading...</div></>;
  if (error && !po) return <><div style={{ padding: 24, color: 'red' }}>{error}</div></>;

  return (
    <>
      <div style={{ padding: "24px", maxWidth: "900px", margin: "0 auto" }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: "24px" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: "bold" }}>Cashier Verification</h1>
            <p style={{ color: "var(--text-muted)", marginTop: "4px" }}>PO: {po.id.substring(0,8).toUpperCase()} | Vendor: {vendorName}</p>
          </div>
          <div style={{ padding: '6px 12px', backgroundColor: '#fff7ed', color: '#ea580c', borderRadius: '4px', fontWeight: 500 }}>
            Status: PENDING CASHIER
          </div>
        </div>

        {error && (
          <div style={{ backgroundColor: "#fee2e2", color: "#b91c1c", padding: "12px", borderRadius: "8px", marginBottom: "16px" }}>
            {error}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '20px', alignItems: 'start' }}>
          {/* Left Column: Lines */}
          <div style={{ backgroundColor: "var(--card-bg)", border: "1px solid var(--border-color)", borderRadius: "8px", overflow: "hidden", minWidth: 0 }}>
            <h3 style={{ padding: "16px", borderBottom: "1px solid var(--border-color)", fontWeight: 600 }}>Verify Item Rates</h3>
            <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead style={{ backgroundColor: "var(--background)", borderBottom: "1px solid var(--border-color)", fontSize: "12px" }}>
                <tr>
                  <th style={{ padding: "12px", textAlign: "left" }}>Item Name</th>
                  <th style={{ padding: "12px", textAlign: "center" }}>Recv Qty</th>
                  <th style={{ padding: "12px", textAlign: "center" }}>Last Rate (₹)</th>
                  <th style={{ padding: "12px", textAlign: "right" }}>Total (₹)</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={line.id} style={{ borderBottom: idx === lines.length - 1 ? "none" : "1px solid var(--border-color)" }}>
                    <td style={{ padding: "12px" }}>{line.itemName}</td>
                    <td style={{ padding: "12px", textAlign: "center", fontWeight: 500 }}>{line.receivedQuantity}</td>
                    <td style={{ padding: "12px", textAlign: "center" }}>
                      <input 
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.verifiedUnitRate}
                        onChange={(e) => handleRateChange(idx, e.target.value)}
                        style={{ 
                          width: "80px", 
                          padding: "6px", 
                          borderRadius: "4px", 
                          border: "1px solid var(--border-color)", 
                          textAlign: "center"
                        }}
                      />
                    </td>
                    <td style={{ padding: "12px", textAlign: "right", fontWeight: 500 }}>
                      {(Number(line.receivedQuantity) * Number(line.verifiedUnitRate)).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div style={{ padding: "16px", backgroundColor: "var(--background)", borderTop: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: 600 }}>System Calculated Total:</span>
              <span style={{ fontSize: "18px", fontWeight: "bold", color: "var(--primary-color)" }}>₹{calculatedTotal.toFixed(2)}</span>
            </div>
          </div>

          {/* Right Column: Inputs */}
          <div style={{ backgroundColor: "var(--card-bg)", border: "1px solid var(--border-color)", borderRadius: "8px", padding: "16px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <h3 style={{ fontWeight: 600, borderBottom: "1px solid var(--border-color)", paddingBottom: "12px" }}>Bill Details</h3>
            
            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "14px", fontWeight: 500 }}>Actual Bill Amount (₹)</label>
              <input 
                type="number" 
                value={cashierBillAmount}
                onChange={(e) => setCashierBillAmount(e.target.value)}
                style={{ width: "100%", padding: "8px", borderRadius: "4px", border: "1px solid var(--border-color)" }}
                placeholder="Enter bill amount"
              />
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <label style={{ fontSize: "14px", fontWeight: 500 }}>Discount (Optional)</label>
                <div style={{ display: "inline-flex", border: "1px solid var(--border-color)", borderRadius: "4px", overflow: "hidden" }}>
                  <button
                    type="button"
                    onClick={() => setDiscountType("fixed")}
                    style={{
                      padding: "2px 8px",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      cursor: "pointer",
                      backgroundColor: discountType === "fixed" ? "var(--primary-color)" : "transparent",
                      color: discountType === "fixed" ? "white" : "inherit",
                    }}
                  >
                    ₹ Fixed
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType("percent")}
                    style={{
                      padding: "2px 8px",
                      fontSize: "12px",
                      fontWeight: 600,
                      border: "none",
                      borderLeft: "1px solid var(--border-color)",
                      cursor: "pointer",
                      backgroundColor: discountType === "percent" ? "var(--primary-color)" : "transparent",
                      color: discountType === "percent" ? "white" : "inherit",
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
                style={{ width: "100%", padding: "8px", borderRadius: "4px", border: discountCalc.isValid ? "1px solid var(--border-color)" : "1px solid #dc2626" }}
                placeholder={discountType === "percent" ? "Enter discount %" : "Enter discount ₹"}
              />
              {!discountCalc.isValid ? (
                <p style={{ color: "#dc2626", fontSize: "12px", marginTop: "4px" }}>{discountCalc.error}</p>
              ) : (
                discountCalc.discountAmount > 0 && (
                  <div style={{ marginTop: "8px", padding: "8px 10px", backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "4px", fontSize: "13px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>Disc: -₹{discountCalc.discountAmount.toFixed(2)}</span>
                    <strong style={{ color: "#0f766e" }}>Net Payable: ₹{discountCalc.netAmount.toFixed(2)}</strong>
                  </div>
                )
              )}
            </div>

            <div>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "14px", fontWeight: 500 }}>Payment Method</label>
              <select 
                value={cashierPaymentMethod}
                onChange={(e) => setCashierPaymentMethod(e.target.value)}
                style={{ width: "100%", padding: "8px", borderRadius: "4px", border: "1px solid var(--border-color)" }}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="NEFT">NEFT</option>
                <option value="CREDIT">Credit</option>
              </select>
            </div>

            {cashierPaymentMethod !== "CREDIT" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <label style={{ fontSize: "14px", fontWeight: 500 }}>
                    {cashierPaymentMethod === "CASH" ? "Cash Drawer / Till Account" : "Source Bank Account"}
                  </label>
                  {currentAvailableBalance !== null && (
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        color: currentAvailableBalance < 0 || currentAvailableBalance < numBillAmount ? "#dc2626" : "#16a34a",
                      }}
                    >
                      Available: ₹{currentAvailableBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
                <select
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  style={{ width: "100%", padding: "8px", borderRadius: "4px", border: "1px solid var(--border-color)" }}
                >
                  <option value="">Select account...</option>
                  {accountsList
                    .filter((a: any) => {
                      if (cashierPaymentMethod === "CASH") {
                        return a.code === "1110" || a.code === "1120" || a.name.toLowerCase().includes("cash") || a.name.toLowerCase().includes("petty");
                      }
                      return a.code === "1130" || a.name.toLowerCase().includes("bank") || a.name.toLowerCase().includes("current") || !a.name.toLowerCase().includes("cash");
                    })
                    .map((acc: any) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.code}) — Balance: ₹{Number(acc.balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div style={{ border: "1px dashed var(--border-color)", padding: "12px", borderRadius: "4px", backgroundColor: "var(--background)" }}>
              <label style={{ display: "block", marginBottom: "6px", fontSize: "14px", fontWeight: 500 }}>Attach Bill (Mandatory)</label>
              <input 
                type="text" 
                value={billUrl}
                onChange={(e) => setBillUrl(e.target.value)}
                placeholder="Paste Bill URL / Upload"
                style={{ width: "100%", padding: "6px", borderRadius: "4px", border: "1px solid var(--border-color)", fontSize: "12px" }}
              />
            </div>

            {cashierPaymentMethod === "CASH" && (
              <div style={{ border: "1px dashed var(--border-color)", padding: "12px", borderRadius: "4px", backgroundColor: "var(--background)" }}>
                <label style={{ display: "block", marginBottom: "6px", fontSize: "14px", fontWeight: 500 }}>Attach Signed Voucher (Mandatory)</label>
                <input 
                  type="text" 
                  value={voucherUrl}
                  onChange={(e) => setVoucherUrl(e.target.value)}
                  placeholder="Paste Voucher URL / Upload"
                  style={{ width: "100%", padding: "6px", borderRadius: "4px", border: "1px solid var(--border-color)", fontSize: "12px" }}
                />
              </div>
            )}

            {cashierPaymentMethod === "NEFT" && (
              <div style={{ border: "1px dashed var(--border-color)", padding: "12px", borderRadius: "4px", backgroundColor: "var(--background)" }}>
                <label style={{ display: "block", marginBottom: "6px", fontSize: "14px", fontWeight: 500 }}>NEFT Transaction ID (Mandatory)</label>
                <input 
                  type="text" 
                  value={neftId}
                  onChange={(e) => setNeftId(e.target.value)}
                  placeholder="Enter NEFT ID"
                  style={{ width: "100%", padding: "6px", borderRadius: "4px", border: "1px solid var(--border-color)", fontSize: "12px" }}
                />
              </div>
            )}

            <button 
              onClick={handleSubmit}
              disabled={submitting}
              style={{
                marginTop: "16px",
                backgroundColor: "var(--primary-color)",
                color: "white",
                padding: "12px",
                borderRadius: "6px",
                border: "none",
                cursor: submitting ? "not-allowed" : "pointer",
                fontWeight: 600,
                width: "100%"
              }}
            >
              {submitting ? "Processing..." : "Submit to Manager Audit"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
