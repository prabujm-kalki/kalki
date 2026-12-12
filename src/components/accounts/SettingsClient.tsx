"use client";

import React, { useState, useEffect } from "react";
import { Settings, Save, AlertCircle, CheckCircle2, CreditCard, Layers, Percent, Plus, X } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { fetchChartOfAccounts, fetchAccountingMappings, saveAccountingMapping, fetchLocationGstSettings, saveLocationGstSettings, fetchAvailableSalesItems } from "@/app/finance/actions";

export function AccountsSettingsClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(false);
  const [accountsData, setAccountsData] = useState<{ types: any[], groups: any[], accounts: any[] } | null>(null);
  const [mappings, setMappings] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Per-location GST settings
  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstRate, setGstRate] = useState("5");
  const [gstExemptItems, setGstExemptItems] = useState<string[]>([]);
  const [availableItems, setAvailableItems] = useState<string[]>([]);
  const [newExemptItem, setNewExemptItem] = useState("");
  const [savingGst, setSavingGst] = useState(false);
  const [gstSavedMsg, setGstSavedMsg] = useState<string | null>(null);

  // System and Operational Mappings
  const SYSTEM_MAPPINGS = [
    { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALES_REVENUE", label: "Sales Revenue (Income)", helper: "Credits total gross bill revenue" },
    { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "TAX_PAYABLE", label: "GST / Sales Tax Output", helper: "Credits output tax liability collected from customers" },
    { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "VENDOR_PAYABLE", label: "Accounts Payable (Vendors)", helper: "Credits trade vendor balances when bills are approved" },
    { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "GRNI_SUSPENSE", label: "GRNI Suspense Account", helper: "Goods Received Not Invoiced clearing account" },
    { sourceModule: "PURCHASE", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "BANK_CASH", label: "Default Bank / Cash for Purchases", helper: "Default outflow account for vendor payments" },
    { sourceModule: "SYSTEM", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INTER_BRANCH_RECEIVABLE", label: "Inter-Branch Receivable", helper: "Asset account for funds owed between branches" },
    { sourceModule: "SYSTEM", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "INTER_BRANCH_PAYABLE", label: "Inter-Branch Payable", helper: "Liability account for inter-branch balancing" },
    { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "CASH_SHORTAGE_EXPENSE", label: "EOD Cash Shortage", helper: "Expense account when drawer cash is less than billings" },
    { sourceModule: "SALES", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "CASH_OVERAGE_REVENUE", label: "EOD Cash Overage", helper: "Revenue account when drawer cash exceeds billings" },
    { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALARY_EXPENSE", label: "Salary & Wages Expense", helper: "Debits gross salary expense when payroll is processed" },
    { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "SALARY_PAYABLE", label: "Salary Payable", helper: "Credits net salary payable to employees" },
    { sourceModule: "PAYROLL", mappingType: "SYSTEM_DEFAULT", sourceReferenceId: "STATUTORY_PAYABLE", label: "Statutory Deductions Payable", helper: "Credits EPF, ESI, PT, and other statutory deductions" },
  ];

  // Payment Method Tender Mappings
  const PAYMENT_MAPPINGS = [
    { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "CASH", label: "Cash Collections", helper: "Physical currency received in register drawer" },
    { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "UPI", label: "UPI Collections", helper: "Google Pay, PhonePe, Paytm QR received directly into bank" },
    { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "CARD", label: "Credit / Debit Card (POS Swipe)", helper: "Pine Labs / EDC swipe machine settlements" },
    { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "SWIGGY", label: "Swiggy Online Orders", helper: "Receivables from Swiggy online orders" },
    { sourceModule: "SALES", mappingType: "PAYMENT_METHOD", sourceReferenceId: "ZOMATO", label: "Zomato Online Orders", helper: "Receivables from Zomato online orders" },
  ];

  const loadData = () => {
    if (!selected) return;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchChartOfAccounts(selected.organizationId),
      fetchAccountingMappings(selected.organizationId),
      selected.locationId ? fetchLocationGstSettings(selected.locationId) : Promise.resolve(null),
      selected.locationId ? fetchAvailableSalesItems(selected.organizationId, selected.locationId) : Promise.resolve(null),
    ]).then(([accRes, mapRes, gstRes, itemsRes]) => {
      if (accRes.success && mapRes.success) {
        setAccountsData(accRes.data as any);
        setMappings(mapRes.data as any[]);
      } else {
        setError("Failed to load settings data");
      }
      if (gstRes && gstRes.success && gstRes.data) {
        setGstEnabled(gstRes.data.gstEnabled);
        setGstRate(String(gstRes.data.gstRate ?? 5));
        setGstExemptItems(gstRes.data.gstExemptItems || []);
      }
      if (itemsRes && itemsRes.success && itemsRes.data) {
        setAvailableItems(itemsRes.data as string[]);
      }
      setLoading(false);
    });
  };

  useEffect(() => {
    loadData();
  }, [selected]);

  const handleMappingChange = async (def: any, accountId: string) => {
    if (!selected) return;
    const key = `${def.mappingType}-${def.sourceReferenceId}`;
    setSavingKey(key);
    const res = await saveAccountingMapping({
      organizationId: selected.organizationId,
      sourceModule: def.sourceModule,
      mappingType: def.mappingType,
      sourceReferenceId: def.sourceReferenceId,
      accountId
    });
    setSavingKey(null);
    if (res.success) {
      loadData();
    } else {
      alert("Error saving mapping: " + res.error);
    }
  };

  const handleAddExemptItem = () => {
    const trimmed = newExemptItem.trim();
    if (!trimmed) return;
    if (!gstExemptItems.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setGstExemptItems([...gstExemptItems, trimmed]);
    }
    setNewExemptItem("");
  };

  const handleRemoveExemptItem = (idx: number) => {
    setGstExemptItems(gstExemptItems.filter((_, i) => i !== idx));
  };

  const handleSaveGst = async () => {
    if (!selected?.locationId) return;
    setSavingGst(true);
    setGstSavedMsg(null);
    const parsedRate = parseFloat(gstRate);
    const res = await saveLocationGstSettings({
      locationId: selected.locationId,
      gstEnabled,
      gstRate: Number.isFinite(parsedRate) && parsedRate >= 0 ? parsedRate : 0,
      gstExemptItems,
    });
    setSavingGst(false);
    if (res.success) {
      setGstSavedMsg("Saved!");
      setTimeout(() => setGstSavedMsg(null), 3000);
    } else {
      alert("Error saving GST settings: " + res.error);
    }
  };

  if (!selected) {
    return <div className="kalki-main-content" style={{ padding: "32px", textAlign: "center" }}>Please select an organization context.</div>;
  }

  if (error) {
    return <div className="kalki-main-content" style={{ padding: "32px", textAlign: "center", color: "var(--kalki-danger)" }}>{error}</div>;
  }

  return (
    <div className="kalki-main-content">
      {/* Kalki Standard Page Header */}
      <div className="kalki-page-header" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div>
          <h1 className="kalki-page-title" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Settings size={22} style={{ color: "var(--kalki-primary)" }} />
            Accounts Settings
          </h1>
          <p className="kalki-page-description">Configure the General Ledger rules, tender accounts, and automated event mappings.</p>
        </div>
      </div>

      {/* SECTION 1: Tender & Payment Methods (Cash vs UPI vs Card) */}
      <div className="kalki-section" style={{ marginBottom: "24px" }}>
        <div className="kalki-section-header">
          <div className="kalki-section-title">
            <CreditCard size={18} style={{ color: "var(--kalki-primary)" }} />
            Payment & Tender Methods (Cash vs. UPI vs. Card)
          </div>
          <span style={{ fontSize: "12px", color: "var(--kalki-text-secondary)" }}>Routes daily sales breakdown into ledger accounts</span>
        </div>
        
        <div style={{ padding: "16px 20px 8px 20px" }}>
          <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: "var(--kalki-text-secondary)", lineHeight: 1.5 }}>
            Specify which balance sheet accounts receive funds from TMBill & POS. Map UPI directly to your bank account, and Cash to Cash in Hand so daily collections and Trial Balance are 100% accurate.
          </p>
        </div>

        <div className="kalki-table-container" style={{ margin: 0, border: "none", borderTop: "1px solid var(--kalki-border)" }}>
          <table className="kalki-table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ width: "35%" }}>Tender / Channel</th>
                <th style={{ width: "45%" }}>Receiving General Ledger Account</th>
                <th style={{ width: "20%", textAlign: "center" }}>Mapping Status</th>
              </tr>
            </thead>
            <tbody>
              {loading || !accountsData ? (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center", padding: "32px", color: "var(--kalki-text-secondary)" }}>
                    Loading tender accounts...
                  </td>
                </tr>
              ) : (
                PAYMENT_MAPPINGS.map((def, idx) => {
                  const currentMapping = mappings.find(m => 
                    m.sourceModule === def.sourceModule && 
                    m.mappingType === def.mappingType && 
                    m.sourceReferenceId === def.sourceReferenceId
                  );
                  const isSaving = savingKey === `${def.mappingType}-${def.sourceReferenceId}`;

                  return (
                    <tr key={idx} style={{ borderBottom: "1px solid var(--kalki-border)" }}>
                      <td style={{ verticalAlign: "middle" }}>
                        <div style={{ fontWeight: 600, color: "var(--kalki-text-primary)", fontSize: "14px" }}>{def.label}</div>
                        <div style={{ fontSize: "12px", color: "var(--kalki-text-secondary)", marginTop: "2px" }}>{def.helper}</div>
                        <span style={{ display: "inline-block", fontSize: "11px", fontFamily: "monospace", color: "#64748b", background: "#f1f5f9", padding: "1px 6px", borderRadius: "4px", marginTop: "4px" }}>
                          {def.sourceReferenceId}
                        </span>
                      </td>
                      <td style={{ verticalAlign: "middle" }}>
                        <select
                          className="kalki-select"
                          style={{
                            height: "40px",
                            padding: "6px 12px",
                            fontSize: "13px",
                            lineHeight: "24px",
                            fontFamily: "inherit",
                            borderColor: currentMapping ? "var(--kalki-border)" : "#f59e0b"
                          }}
                          value={currentMapping?.accountId || ""}
                          disabled={isSaving}
                          onChange={(e) => handleMappingChange(def, e.target.value)}
                        >
                          <option value="">-- Select Receiving Account --</option>
                          {accountsData.accounts.map(acc => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                        {isSaving ? (
                          <span style={{ fontSize: "12px", color: "var(--kalki-primary)", fontWeight: 500 }}>Saving...</span>
                        ) : currentMapping ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 10px", borderRadius: "999px", background: "#dcfce7", color: "#16a34a", fontSize: "12px", fontWeight: 600 }}>
                            <CheckCircle2 size={13} /> Mapped
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 10px", borderRadius: "999px", background: "#fef3c7", color: "#b45309", fontSize: "12px", fontWeight: 600 }} title="Auto-defaults based on code">
                            <AlertCircle size={13} /> Auto Fallback
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: System & Operational General Ledger Mappings */}
      <div className="kalki-section">
        <div className="kalki-section-header">
          <div className="kalki-section-title">
            <Layers size={18} style={{ color: "var(--kalki-primary)" }} />
            System & Operational Account Mappings
          </div>
          <span style={{ fontSize: "12px", color: "var(--kalki-text-secondary)" }}>Automated double-entry posting rules</span>
        </div>

        <div style={{ padding: "16px 20px 8px 20px" }}>
          <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: "var(--kalki-text-secondary)", lineHeight: 1.5 }}>
            These accounts receive background postings from purchasing approvals, day-close reconciliations, and inter-branch transactions.
          </p>
        </div>

        <div className="kalki-table-container" style={{ margin: 0, border: "none", borderTop: "1px solid var(--kalki-border)" }}>
          <table className="kalki-table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ width: "35%" }}>Transaction Type</th>
                <th style={{ width: "45%" }}>General Ledger Account</th>
                <th style={{ width: "20%", textAlign: "center" }}>Mapping Status</th>
              </tr>
            </thead>
            <tbody>
              {loading || !accountsData ? (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center", padding: "32px", color: "var(--kalki-text-secondary)" }}>
                    Loading mappings...
                  </td>
                </tr>
              ) : (
                SYSTEM_MAPPINGS.map((def, idx) => {
                  const currentMapping = mappings.find(m => 
                    m.sourceModule === def.sourceModule && 
                    m.mappingType === def.mappingType && 
                    m.sourceReferenceId === def.sourceReferenceId
                  );
                  const isSaving = savingKey === `${def.mappingType}-${def.sourceReferenceId}`;

                  return (
                    <tr key={idx} style={{ borderBottom: "1px solid var(--kalki-border)" }}>
                      <td style={{ verticalAlign: "middle" }}>
                        <div style={{ fontWeight: 600, color: "var(--kalki-text-primary)", fontSize: "14px" }}>{def.label}</div>
                        <div style={{ fontSize: "12px", color: "var(--kalki-text-secondary)", marginTop: "2px" }}>{def.helper}</div>
                        <span style={{ display: "inline-block", fontSize: "11px", fontFamily: "monospace", color: "#64748b", background: "#f1f5f9", padding: "1px 6px", borderRadius: "4px", marginTop: "4px" }}>
                          [{def.sourceModule}] {def.sourceReferenceId}
                        </span>
                      </td>
                      <td style={{ verticalAlign: "middle" }}>
                        <select
                          className="kalki-select"
                          style={{
                            height: "40px",
                            padding: "6px 12px",
                            fontSize: "13px",
                            lineHeight: "24px",
                            fontFamily: "inherit",
                            borderColor: currentMapping ? "var(--kalki-border)" : "#f59e0b"
                          }}
                          value={currentMapping?.accountId || ""}
                          disabled={isSaving}
                          onChange={(e) => handleMappingChange(def, e.target.value)}
                        >
                          <option value="">-- Select Account --</option>
                          {accountsData.accounts.map(acc => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                        {isSaving ? (
                          <span style={{ fontSize: "12px", color: "var(--kalki-primary)", fontWeight: 500 }}>Saving...</span>
                        ) : currentMapping ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 10px", borderRadius: "999px", background: "#dcfce7", color: "#16a34a", fontSize: "12px", fontWeight: 600 }}>
                            <CheckCircle2 size={13} /> Mapped
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 10px", borderRadius: "999px", background: "#fef3c7", color: "#b45309", fontSize: "12px", fontWeight: 600 }} title="Auto-resolved dynamically">
                            <AlertCircle size={13} /> Auto Fallback
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Location GST & Tax Configuration */}
      {selected?.locationId && (
        <div className="card" style={{ padding: 0, overflow: "hidden", marginTop: "20px" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--kalki-border)", background: "var(--kalki-surface-2)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Percent size={18} style={{ color: "var(--kalki-primary)" }} />
              <span style={{ fontWeight: 600, fontSize: "15px", color: "var(--kalki-ink)" }}>
                Location GST &amp; Tax Configuration ({selected.locationName})
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              {gstSavedMsg && (
                <span style={{ fontSize: "12px", color: "#16a34a", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <CheckCircle2 size={14} /> {gstSavedMsg}
                </span>
              )}
              <button
                type="button"
                onClick={handleSaveGst}
                disabled={savingGst}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 14px",
                  borderRadius: "6px",
                  border: "none",
                  background: "var(--kalki-primary)",
                  color: "#fff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: savingGst ? "not-allowed" : "pointer",
                  opacity: savingGst ? 0.7 : 1,
                }}
              >
                <Save size={14} /> {savingGst ? "Saving..." : "Save GST Settings"}
              </button>
            </div>
          </div>

          <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--kalki-ink)" }}>Enable GST Calculation for this Location</div>
                <div style={{ fontSize: "12px", color: "var(--kalki-muted)", marginTop: "2px" }}>
                  When disabled, 100% of sales revenue is posted to Sales Revenue with ₹0 GST Output.
                </div>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "13px", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={gstEnabled}
                  onChange={(e) => setGstEnabled(e.target.checked)}
                  style={{ width: "16px", height: "16px", cursor: "pointer" }}
                />
                {gstEnabled ? "GST Enabled" : "GST Disabled"}
              </label>
            </div>

            {gstEnabled && (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px", paddingTop: "12px", borderTop: "1px solid var(--kalki-border)" }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--kalki-ink)" }}>Default Inclusive GST Rate (%)</div>
                    <div style={{ fontSize: "12px", color: "var(--kalki-muted)", marginTop: "2px" }}>
                      Applied to taxable POS sales during End-of-Day Close (e.g., 5 for 5% GST).
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={gstRate}
                    onChange={(e) => setGstRate(e.target.value)}
                    style={{
                      width: "110px",
                      height: "38px",
                      padding: "6px 12px",
                      fontSize: "13px",
                      borderRadius: "6px",
                      border: "1px solid var(--kalki-border)",
                      background: "var(--kalki-surface)",
                      color: "var(--kalki-ink)",
                    }}
                  />
                </div>

                <div style={{ paddingTop: "12px", borderTop: "1px solid var(--kalki-border)" }}>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--kalki-ink)" }}>GST-Exempt Items (Exceptions)</div>
                  <div style={{ fontSize: "12px", color: "var(--kalki-muted)", marginTop: "2px", marginBottom: "10px" }}>
                    Add item or category names (e.g., Hall Booking, Combo Order) that should not have GST calculated.
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
                    <select
                      className="kalki-select"
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && !gstExemptItems.some((item) => item.toLowerCase() === val.toLowerCase())) {
                          setGstExemptItems([...gstExemptItems, val]);
                        }
                      }}
                      style={{
                        minWidth: "240px",
                        maxWidth: "320px",
                        height: "36px",
                        padding: "6px 12px",
                        fontSize: "13px",
                      }}
                    >
                      <option value="">
                        {availableItems.length > 0
                          ? "-- Select from available items --"
                          : "-- No items found --"}
                      </option>
                      {availableItems
                        .filter((item) => !gstExemptItems.some((ex) => ex.toLowerCase() === item.toLowerCase()))
                        .map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                    </select>

                    <input
                      type="text"
                      placeholder="Or enter manual item (e.g. Hall Booking)"
                      value={newExemptItem}
                      onChange={(e) => setNewExemptItem(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddExemptItem();
                        }
                      }}
                      style={{
                        flex: 1,
                        maxWidth: "340px",
                        height: "36px",
                        padding: "6px 12px",
                        fontSize: "13px",
                        borderRadius: "6px",
                        border: "1px solid var(--kalki-border)",
                        background: "var(--kalki-surface)",
                        color: "var(--kalki-ink)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleAddExemptItem}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "6px 12px",
                        borderRadius: "6px",
                        border: "1px solid var(--kalki-border)",
                        background: "var(--kalki-surface-2)",
                        color: "var(--kalki-ink)",
                        fontSize: "13px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>

                  {gstExemptItems.length === 0 ? (
                    <div style={{ fontSize: "12px", color: "var(--kalki-muted)", fontStyle: "italic" }}>
                      No exempt items configured. All sales at this location will use {gstRate || 0}% GST.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {gstExemptItems.map((item, idx) => (
                        <span
                          key={idx}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            borderRadius: "999px",
                            background: "var(--kalki-surface-2)",
                            border: "1px solid var(--kalki-border)",
                            fontSize: "12px",
                            fontWeight: 500,
                            color: "var(--kalki-ink)",
                          }}
                        >
                          {item}
                          <button
                            type="button"
                            onClick={() => handleRemoveExemptItem(idx)}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              cursor: "pointer",
                              color: "var(--kalki-muted)",
                              display: "inline-flex",
                              alignItems: "center",
                            }}
                            title="Remove"
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
