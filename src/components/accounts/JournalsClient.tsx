"use client";

import React, { useState, useEffect, useRef } from "react";
import { BookOpen, Plus, Trash2, AlertTriangle, CheckCircle, Save, ChevronDown, Search } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { fetchChartOfAccounts, fetchAccountBalances, fetchLocations, postManualJournal } from "@/app/finance/actions";
import { ManualJournalCategory } from "@/domains/finance/types";

interface BalanceMap {
  byAccountLocation: Record<string, { debit: number; credit: number }>;
  byAccount: Record<string, { debit: number; credit: number }>;
}

function formatLedgerBalance(bal?: { debit: number; credit: number }): { text: string; side: "Dr" | "Cr" | "Zero" } {
  if (!bal) return { text: "₹0.00", side: "Zero" };
  const net = bal.debit - bal.credit;
  if (Math.abs(net) < 0.005) return { text: "₹0.00", side: "Zero" };
  const formatted = Math.abs(net).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return net > 0
    ? { text: `₹${formatted} Dr`, side: "Dr" }
    : { text: `₹${formatted} Cr`, side: "Cr" };
}

function AccountSearchSelect({
  accounts,
  value,
  locationId,
  balances,
  onChange,
}: {
  accounts: any[];
  value: string;
  locationId: string;
  balances: BalanceMap;
  onChange: (accountId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedAccount = accounts.find((a) => a.id === value);

  const getBalanceForAccount = (accountId: string) => {
    if (locationId && balances.byAccountLocation[`${accountId}:${locationId}`]) {
      return balances.byAccountLocation[`${accountId}:${locationId}`];
    }
    return locationId ? undefined : balances.byAccount[accountId];
  };

  const filtered = accounts.filter((a) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      String(a.name || "").toLowerCase().includes(q) ||
      String(a.code || "").toLowerCase().includes(q)
    );
  });

  const openDropdown = () => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setDropdownRect({
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, 320),
      });
    }
    setOpen(true);
    setHighlightIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        const dropdownEl = document.getElementById(`acc-dd-${value || "empty"}`);
        if (dropdownEl && dropdownEl.contains(e.target as Node)) return;
        setOpen(false);
      }
    };
    const handleScrollOrResize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setDropdownRect({
          top: rect.bottom + 4,
          left: rect.left,
          width: Math.max(rect.width, 320),
        });
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open, value]);

  const selectedBal = value ? formatLedgerBalance(getBalanceForAccount(value)) : null;

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openDropdown())}
        className="kalki-select"
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "6px",
          textAlign: "left",
          backgroundColor: "#ffffff",
          cursor: "pointer",
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: selectedAccount ? "#0f172a" : "#64748b",
          }}
        >
          {selectedAccount ? `${selectedAccount.code} - ${selectedAccount.name}` : "Search or select account..."}
        </span>
        <ChevronDown size={14} style={{ flexShrink: 0, color: "#64748b" }} />
      </button>

      {selectedAccount && selectedBal && (
        <div
          style={{
            marginTop: "4px",
            fontSize: "11px",
            fontWeight: 600,
            color:
              selectedBal.side === "Dr"
                ? "#1d4ed8"
                : selectedBal.side === "Cr"
                ? "#15803d"
                : "#64748b",
          }}
        >
          Bal: {selectedBal.text}
        </div>
      )}

      {open && dropdownRect && (
        <div
          id={`acc-dd-${value || "empty"}`}
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            top: dropdownRect.top,
            left: dropdownRect.left,
            width: dropdownRect.width,
            zIndex: 9999,
            backgroundColor: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: "8px",
            boxShadow: "0 10px 25px rgba(15, 23, 42, 0.14)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 10px",
              borderBottom: "1px solid #e2e8f0",
              backgroundColor: "#f8fafc",
            }}
          >
            <Search size={14} color="#64748b" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIndex((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const item = filtered[highlightIndex];
                  if (item) {
                    onChange(item.id);
                    setQuery("");
                    setOpen(false);
                  }
                } else if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
              placeholder="Type name or code (e.g. Owner, 3050, Bank)..."
              style={{
                border: "none",
                outline: "none",
                background: "transparent",
                width: "100%",
                fontSize: "12.5px",
                color: "#0f172a",
              }}
            />
          </div>

          <div style={{ maxHeight: "240px", overflowY: "auto" }}>
            {filtered.length === 0 ? (
              <div style={{ padding: "12px", fontSize: "12px", color: "#64748b", textAlign: "center" }}>
                No matching accounts
              </div>
            ) : (
              filtered.map((a, idx) => {
                const isHighlighted = idx === highlightIndex;
                const isSelected = a.id === value;
                const bal = formatLedgerBalance(getBalanceForAccount(a.id));
                return (
                  <div
                    key={a.id}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onClick={() => {
                      onChange(a.id);
                      setQuery("");
                      setOpen(false);
                    }}
                    style={{
                      padding: "8px 10px",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      fontSize: "12.5px",
                      backgroundColor: isSelected
                        ? "#eff6ff"
                        : isHighlighted
                        ? "#f1f5f9"
                        : "#ffffff",
                      color: isSelected ? "#1d4ed8" : "#0f172a",
                      fontWeight: isSelected ? 600 : 400,
                      borderBottom: "1px solid #f1f5f9",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <span style={{ color: "#64748b", fontWeight: 600 }}>{a.code}</span> - {a.name}
                    </span>
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        flexShrink: 0,
                        color:
                          bal.side === "Dr"
                            ? "#1d4ed8"
                            : bal.side === "Cr"
                            ? "#15803d"
                            : "#94a3b8",
                      }}
                    >
                      {bal.text}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function JournalsClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [balances, setBalances] = useState<BalanceMap>({ byAccountLocation: {}, byAccount: {} });
  
  const [category, setCategory] = useState<ManualJournalCategory>("AUDIT_CORRECTION");
  const [entryDate, setEntryDate] = useState(new Date().toISOString().split('T')[0]);
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<{ id: string; accountId: string; locationId: string; debit: string; credit: string; narration: string }[]>([
    { id: "1", accountId: "", locationId: "", debit: "", credit: "", narration: "" },
    { id: "2", accountId: "", locationId: "", debit: "", credit: "", narration: "" },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    if (selected.locationId) {
      setLines((prev) =>
        prev.map((l) => (l.locationId ? l : { ...l, locationId: selected.locationId }))
      );
    }
    setLoading(true);
    Promise.all([
      fetchChartOfAccounts(selected.organizationId),
      fetchLocations(selected.organizationId),
      fetchAccountBalances(selected.organizationId),
    ]).then(([accRes, locRes, balRes]) => {
      if (accRes.success) setAccounts((accRes.data as any).accounts);
      if (locRes.success) setLocations(locRes.data as any[]);
      if (balRes.success && balRes.data) setBalances(balRes.data);
      setLoading(false);
    });
  }, [selected]);

  const totalDebit = lines.reduce((sum, l) => sum + (parseFloat(l.debit) || 0), 0);
  const totalCredit = lines.reduce((sum, l) => sum + (parseFloat(l.credit) || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;

  const handleAddLine = () => {
    setLines([...lines, { id: Date.now().toString(), accountId: "", locationId: selected?.locationId || "", debit: "", credit: "", narration: "" }]);
  };

  const handleRemoveLine = (id: string) => {
    if (lines.length <= 2) return;
    setLines(lines.filter(l => l.id !== id));
  };

  const handleChange = (id: string, field: string, value: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        if (field === "debit") return { ...l, debit: value, credit: "" };
        if (field === "credit") return { ...l, credit: value, debit: "" };
        return { ...l, [field]: value };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!isBalanced) {
      setError("Cannot post: Total Debits must equal Total Credits.");
      return;
    }
    if (totalDebit <= 0) {
      setError("Cannot post: Total amount must be greater than zero.");
      return;
    }
    
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    const payloadLines = lines
      .filter(l => l.accountId && l.locationId && (parseFloat(l.debit) > 0 || parseFloat(l.credit) > 0))
      .map(l => {
        const d = parseFloat(l.debit) || 0;
        const c = parseFloat(l.credit) || 0;
        return {
          accountId: l.accountId,
          locationId: l.locationId,
          amount: d > 0 ? d : c,
          isDebit: d > 0,
          narration: l.narration || undefined,
        };
      });

    const res = await postManualJournal({
      organizationId: selected.organizationId,
      locationId: lines[0].locationId, // Base location
      category,
      entryDate: new Date(entryDate),
      narration,
      lines: payloadLines
    });

    if (res.success) {
      setSuccess("Journal entry posted successfully!");
      setLines([
        { id: "1", accountId: "", locationId: selected.locationId || "", debit: "", credit: "", narration: "" },
        { id: "2", accountId: "", locationId: selected.locationId || "", debit: "", credit: "", narration: "" },
      ]);
      setNarration("");
      fetchAccountBalances(selected.organizationId).then((balRes) => {
        if (balRes.success && balRes.data) setBalances(balRes.data);
      });
    } else {
      setError(res.error || "Failed to post journal entry.");
    }
    setSubmitting(false);
  };

  if (!selected) return <div className="p-8 text-center">Please select an organization context.</div>;

  return (
    <div className="kalki-main-content">
      <div className="kalki-page-header" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h1 className="kalki-page-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <BookOpen size={24} style={{ color: "var(--kalki-primary)" }} />
            Manual Journals
          </h1>
          <p className="kalki-page-description">Post adjusting entries directly to the ledger.</p>
        </div>
      </div>

      <div className="kalki-section">
        <div className="kalki-section-content">
          <form onSubmit={handleSubmit}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: "16px", paddingBottom: "24px", borderBottom: "1px solid var(--kalki-border)", marginBottom: "24px" }}>
              <div className="kalki-field">
                <label className="kalki-label">Entry Date *</label>
                <input type="date" required value={entryDate} onChange={e => setEntryDate(e.target.value)} className="kalki-input" />
              </div>
              <div className="kalki-field">
                <label className="kalki-label">Category *</label>
                <select required value={category} onChange={e => setCategory(e.target.value as any)} className="kalki-select">
                  <option value="AUDIT_CORRECTION">Audit / Correction</option>
                  <option value="DEPRECIATION">Depreciation</option>
                  <option value="OPENING_BALANCE">Opening Balance</option>
                  <option value="PROVISION">Provision</option>
                </select>
              </div>
              <div className="kalki-field">
                <label className="kalki-label">Narration *</label>
                <input type="text" required value={narration} onChange={e => setNarration(e.target.value)} placeholder="Reason for this journal entry..." className="kalki-input" />
              </div>
            </div>

            <div className="kalki-table-container" style={{ marginBottom: "24px" }}>
              <table className="kalki-table">
                <thead>
                  <tr>
                    <th style={{ width: "30%" }}>Account *</th>
                    <th style={{ width: "20%" }}>Branch *</th>
                    <th>Narration</th>
                    <th style={{ textAlign: "right", width: "120px" }}>Debit (₹)</th>
                    <th style={{ textAlign: "right", width: "120px" }}>Credit (₹)</th>
                    <th style={{ width: "40px" }}></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <AccountSearchSelect
                          accounts={accounts}
                          value={line.accountId}
                          locationId={line.locationId}
                          balances={balances}
                          onChange={(accId) => handleChange(line.id, "accountId", accId)}
                        />
                      </td>
                      <td>
                        <select required value={line.locationId} onChange={e => handleChange(line.id, "locationId", e.target.value)} className="kalki-select">
                          <option value="">Select...</option>
                          {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                        </select>
                      </td>
                      <td>
                        <input type="text" value={line.narration} onChange={e => handleChange(line.id, "narration", e.target.value)} placeholder="Optional detail" className="kalki-input" />
                      </td>
                      <td>
                        <input type="number" min="0" step="0.01" value={line.debit} onChange={e => handleChange(line.id, "debit", e.target.value)} disabled={!!line.credit} className="kalki-input" style={{ textAlign: "right" }} />
                      </td>
                      <td>
                        <input type="number" min="0" step="0.01" value={line.credit} onChange={e => handleChange(line.id, "credit", e.target.value)} disabled={!!line.debit} className="kalki-input" style={{ textAlign: "right" }} />
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button type="button" onClick={() => handleRemoveLine(line.id)} disabled={lines.length <= 2} style={{ background: "none", border: "none", color: lines.length <= 2 ? "var(--kalki-border)" : "var(--kalki-danger)", cursor: lines.length <= 2 ? "not-allowed" : "pointer" }}>
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot style={{ background: "#f8fafc", borderTop: "2px solid var(--kalki-border)" }}>
                  <tr>
                    <td colSpan={3} style={{ textAlign: "right", fontWeight: 600, padding: "12px 16px" }}>Totals:</td>
                    <td style={{ textAlign: "right", fontWeight: 600, padding: "12px 16px" }}>{totalDebit.toFixed(2)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, padding: "12px 16px" }}>{totalCredit.toFixed(2)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button type="button" onClick={handleAddLine} className="kalki-button kalki-button--ghost" style={{ display: "flex", alignItems: "center", gap: "4px", color: "var(--kalki-primary)" }}>
                <Plus size={16} /> Add Line
              </button>

              <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                {!isBalanced && (
                  <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "var(--kalki-danger)", fontSize: "13px", fontWeight: 500 }}>
                    <AlertTriangle size={16} /> Difference: {Math.abs(totalDebit - totalCredit).toFixed(2)}
                  </div>
                )}
                {error && <div style={{ color: "var(--kalki-danger)", fontSize: "13px" }}>{error}</div>}
                {success && <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "#16a34a", fontSize: "13px" }}><CheckCircle size={16} /> {success}</div>}
                
                <button type="submit" disabled={submitting || !isBalanced || totalDebit <= 0} className="kalki-button kalki-button--primary" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <Save size={16} />
                  {submitting ? "Posting..." : "Post Journal"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
