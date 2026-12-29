"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Landmark, ArrowRightLeft, FileText, X, Search, RotateCcw, ChevronLeft, ChevronRight, EyeOff, SlidersHorizontal } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { fetchBankAccounts, fetchBankingAccountConfig, saveBankingAccountVisibility, processContraTransfer, fetchAccountStatement } from "@/app/finance/banking-actions";
import { fetchLocations } from "@/app/finance/actions";

export function BankingClient() {
  const { selected } = useSessionView();
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  // Transfer State
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transfer, setTransfer] = useState({ fromAccountId: "", toAccountId: "", amount: "", narration: "" });
  const [submitting, setSubmitting] = useState(false);

  // Account Visibility Configuration State
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [configItems, setConfigItems] = useState<any[]>([]);
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configSearch, setConfigSearch] = useState("");

  // Statement State
  const [selectedAccount, setSelectedAccount] = useState<any | null>(null);
  const [statement, setStatement] = useState<{
    rows: any[];
    totalDebit: number;
    totalCredit: number;
    closingBalance: number;
  } | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);

  // Statement Filters & Pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [entryTypeFilter, setEntryTypeFilter] = useState<"ALL" | "DEBIT" | "CREDIT">("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const availableModules = useMemo(() => {
    if (!statement?.rows) return [];
    const mods = new Set<string>();
    for (const r of statement.rows) {
      if (r.sourceModule) mods.add(r.sourceModule);
    }
    return Array.from(mods).sort();
  }, [statement]);

  const filteredRows = useMemo(() => {
    if (!statement?.rows) return [];
    const q = searchQuery.trim().toLowerCase();
    return statement.rows.filter((row) => {
      if (q && !(row.narration || "").toLowerCase().includes(q) && !(row.sourceModule || "").toLowerCase().includes(q)) {
        return false;
      }
      const rowDate = typeof row.entryDate === "string" ? row.entryDate.slice(0, 10) : "";
      if (dateFrom && rowDate < dateFrom) return false;
      if (dateTo && rowDate > dateTo) return false;
      if (entryTypeFilter === "DEBIT" && !(row.debit > 0)) return false;
      if (entryTypeFilter === "CREDIT" && !(row.credit > 0)) return false;
      if (moduleFilter !== "ALL" && row.sourceModule !== moduleFilter) return false;
      return true;
    });
  }, [statement, searchQuery, dateFrom, dateTo, entryTypeFilter, moduleFilter]);

  const filteredTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const r of filteredRows) {
      totalIn += r.debit || 0;
      totalOut += r.credit || 0;
    }
    return { totalIn, totalOut, net: totalIn - totalOut };
  }, [filteredRows]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    entryTypeFilter !== "ALL" ||
    moduleFilter !== "ALL";

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const resetStatementFilters = () => {
    setSearchQuery("");
    setDateFrom("");
    setDateTo("");
    setEntryTypeFilter("ALL");
    setModuleFilter("ALL");
    setCurrentPage(1);
  };

  const loadStatement = async (acc: any, locIdOverride?: string) => {
    if (!selected) return;
    const locId = locIdOverride || selectedLocationId || selected.locationId;
    setSelectedAccount(acc);
    setCurrentPage(1);
    setStatementLoading(true);
    const res = await fetchAccountStatement(selected.organizationId, locId, acc.id);
    if (res.success && res.data) {
      setStatement(res.data);
    } else {
      setStatement(null);
      setError(res.error || "Failed to load statement");
    }
    setStatementLoading(false);
  };

  const loadAccounts = () => {
    if (!selected) return;
    const locId = selectedLocationId || selected.locationId;
    setLoading(true);
    fetchBankAccounts(selected.organizationId, locId).then(res => {
      if (res.success) setAccounts(res.data as any[]);
      else setError(res.error);
      setLoading(false);
    });
  };

  useEffect(() => {
    if (!selected) return;
    fetchLocations(selected.organizationId).then(res => {
      if (res.success) {
        setLocations(res.data as any[]);
        setSelectedLocationId(selected.locationId);
      }
    });
  }, [selected]);

  useEffect(() => {
    if (selectedLocationId) {
      loadAccounts();
      if (selectedAccount) {
        loadStatement(selectedAccount, selectedLocationId);
      }
    }
  }, [selectedLocationId]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (transfer.fromAccountId === transfer.toAccountId) {
      alert("Source and Destination accounts must be different.");
      return;
    }
    const amt = parseFloat(transfer.amount);
    if (amt <= 0) {
      alert("Amount must be greater than zero.");
      return;
    }
    
    setSubmitting(true);
    const res = await processContraTransfer({
      organizationId: selected.organizationId,
      locationId: selectedLocationId,
      fromAccountId: transfer.fromAccountId,
      toAccountId: transfer.toAccountId,
      amount: amt,
      narration: transfer.narration
    });

    if (res.success) {
      setShowTransferModal(false);
      setTransfer({ fromAccountId: "", toAccountId: "", amount: "", narration: "" });
      loadAccounts();
    } else {
      alert("Failed to process transfer: " + res.error);
    }
    setSubmitting(false);
  };

  const openConfigModal = async () => {
    if (!selected) return;
    const locId = selectedLocationId || selected.locationId;
    setShowConfigModal(true);
    setConfigSearch("");
    setConfigLoading(true);
    const res = await fetchBankingAccountConfig(selected.organizationId, locId);
    if (res.success && res.data) {
      setConfigItems(res.data);
    }
    setConfigLoading(false);
  };

  const handleHideAccount = async (e: React.MouseEvent, accId: string) => {
    e.stopPropagation();
    if (!selected) return;
    const locId = selectedLocationId || selected.locationId;
    setAccounts((prev) => prev.filter((a) => a.id !== accId));
    if (selectedAccount?.id === accId) {
      setSelectedAccount(null);
      setStatement(null);
    }
    await saveBankingAccountVisibility(selected.organizationId, locId, [
      { accountId: accId, visible: false },
    ]);
  };

  const handleSaveConfig = async () => {
    if (!selected) return;
    const locId = selectedLocationId || selected.locationId;
    setConfigSaving(true);
    const updates = configItems.map((item) => ({
      accountId: item.id,
      visible: Boolean(item.isVisible),
    }));
    const res = await saveBankingAccountVisibility(selected.organizationId, locId, updates);
    setConfigSaving(false);
    if (res.success) {
      setShowConfigModal(false);
      loadAccounts();
    } else {
      alert("Failed to save configuration: " + res.error);
    }
  };

  if (!selected) return <div className="p-8 text-center">Please select an organization context.</div>;

  return (
    <div className="kalki-main-content">
      <div className="kalki-page-header" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h1 className="kalki-page-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Landmark size={24} style={{ color: "var(--kalki-primary)" }} />
            Bank & Cash Operations
          </h1>
          <p className="kalki-page-description">Manage vaults, petty cash, and internal bank transfers (Contra).</p>
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <select 
            value={selectedLocationId} 
            onChange={e => setSelectedLocationId(e.target.value)}
            className="kalki-select"
            style={{ width: "220px", height: "36px" }}
          >
            {locations.map(l => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <button type="button" onClick={openConfigModal} className="kalki-button kalki-button--secondary" style={{ height: "36px" }}>
            <SlidersHorizontal size={15} style={{ marginRight: "6px" }} /> Configure Accounts
          </button>
          <button onClick={() => setShowTransferModal(true)} className="kalki-button kalki-button--primary" style={{ height: "36px" }}>
            <ArrowRightLeft size={16} style={{ marginRight: "8px" }} /> Record Transfer
          </button>
        </div>
      </div>

      {error && <div style={{ color: "var(--kalki-danger)", marginBottom: "16px" }}>{error}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "24px", marginBottom: "32px" }}>
        {loading ? (
          <div style={{ gridColumn: "1 / -1", padding: "48px", textAlign: "center", color: "var(--kalki-text-secondary)" }}>Loading accounts...</div>
        ) : accounts.length === 0 ? (
          <div className="kalki-section" style={{ gridColumn: "1 / -1", background: "#f8fafc" }}>
            <div className="kalki-section-content" style={{ textAlign: "center", padding: "32px", color: "var(--kalki-text-secondary)" }}>
              No Cash/Bank accounts found. Please set them up in the Chart of Accounts under the "Cash & Cash Equivalents" group.
            </div>
          </div>
        ) : accounts.map(acc => {
          const isSelected = selectedAccount?.id === acc.id;
          return (
            <div
              key={acc.id}
              onClick={() => loadStatement(acc)}
              className="kalki-section"
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                margin: 0,
                cursor: "pointer",
                border: isSelected ? "2px solid var(--kalki-primary)" : undefined,
                transition: "border-color 0.15s ease",
              }}
            >
              <div className="kalki-section-content" style={{ paddingBottom: 0 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
                  <h3 style={{ fontWeight: 600, color: "var(--kalki-text-primary)", margin: 0 }}>{acc.name}</h3>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "12px", fontFamily: "monospace", color: "var(--kalki-text-secondary)" }}>{acc.code}</span>
                    <button
                      type="button"
                      title="Hide from Bank & Cash Operations"
                      onClick={(e) => handleHideAccount(e, acc.id)}
                      style={{
                        background: "transparent",
                        border: "1px solid #e2e8f0",
                        borderRadius: "4px",
                        padding: "3px 5px",
                        cursor: "pointer",
                        color: "#64748b",
                        display: "inline-flex",
                        alignItems: "center",
                      }}
                    >
                      <EyeOff size={13} />
                    </button>
                  </div>
                </div>
                {acc.description && <p style={{ fontSize: "13px", color: "var(--kalki-text-secondary)", margin: 0 }}>{acc.description}</p>}
              </div>
              <div style={{ padding: "16px 20px", marginTop: "16px", borderTop: "1px solid var(--kalki-border)", display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                <div>
                  <span style={{ fontSize: "13px", color: "var(--kalki-text-secondary)", display: "block" }}>Live Balance</span>
                  <span style={{ fontSize: "12px", color: "var(--kalki-primary)", fontWeight: 500 }}>
                    {isSelected ? "Viewing Statement" : "View Statement →"}
                  </span>
                </div>
                <span style={{ fontSize: "24px", fontWeight: "bold", color: acc.balance < 0 ? "var(--kalki-danger)" : "#16a34a" }}>
                  ₹{acc.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {selectedAccount && (
        <div className="kalki-section" style={{ marginBottom: "32px" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--kalki-border)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <FileText size={20} style={{ color: "var(--kalki-primary)" }} />
              <div>
                <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600, color: "var(--kalki-text-primary)" }}>
                  Account Statement: {selectedAccount.name} ({selectedAccount.code})
                </h2>
                <span style={{ fontSize: "12px", color: "var(--kalki-text-secondary)" }}>
                  Posted debit &amp; credit entries for selected location
                </span>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
              {statement && (
                <div style={{ display: "flex", gap: "16px", fontSize: "13px" }}>
                  <span>
                    Total In: <strong style={{ color: "#16a34a" }}>₹{statement.totalDebit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </span>
                  <span>
                    Total Out: <strong style={{ color: "var(--kalki-danger)" }}>₹{statement.totalCredit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </span>
                  <span>
                    Net: <strong style={{ color: statement.closingBalance < 0 ? "var(--kalki-danger)" : "#16a34a" }}>₹{statement.closingBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => { setSelectedAccount(null); setStatement(null); }}
                className="kalki-button kalki-button--secondary"
                style={{ height: "32px", padding: "0 10px", display: "flex", alignItems: "center", gap: "4px" }}
              >
                <X size={14} /> Close
              </button>
            </div>
          </div>

          {/* Standard Filters & Page Size Bar */}
          {statement && statement.rows.length > 0 && (
            <div
              style={{
                padding: "12px 20px",
                borderBottom: "1px solid var(--kalki-border)",
                background: "#f8fafc",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "flex-end",
                gap: "12px",
              }}
            >
              <div style={{ flex: "1 1 200px", minWidth: "180px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  Search Narration
                </label>
                <div style={{ position: "relative" }}>
                  <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "var(--kalki-text-secondary)", pointerEvents: "none" }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                    placeholder="Search item, vendor, note..."
                    className="kalki-input"
                    style={{ paddingLeft: "30px", height: "34px", fontSize: "13px" }}
                  />
                </div>
              </div>

              <div style={{ flex: "0 1 145px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  From Date
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setCurrentPage(1); }}
                  className="kalki-input"
                  style={{ height: "34px", fontSize: "13px" }}
                />
              </div>

              <div style={{ flex: "0 1 145px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  To Date
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setCurrentPage(1); }}
                  className="kalki-input"
                  style={{ height: "34px", fontSize: "13px" }}
                />
              </div>

              <div style={{ flex: "0 1 140px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  Type
                </label>
                <select
                  value={entryTypeFilter}
                  onChange={(e) => { setEntryTypeFilter(e.target.value as "ALL" | "DEBIT" | "CREDIT"); setCurrentPage(1); }}
                  className="kalki-select"
                  style={{ height: "34px", fontSize: "13px" }}
                >
                  <option value="ALL">All (In &amp; Out)</option>
                  <option value="DEBIT">Debit (In)</option>
                  <option value="CREDIT">Credit (Out)</option>
                </select>
              </div>

              <div style={{ flex: "0 1 170px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  Module
                </label>
                <select
                  value={moduleFilter}
                  onChange={(e) => { setModuleFilter(e.target.value); setCurrentPage(1); }}
                  className="kalki-select"
                  style={{ height: "34px", fontSize: "13px" }}
                >
                  <option value="ALL">All Modules</option>
                  {availableModules.map((mod) => (
                    <option key={mod} value={mod}>{mod}</option>
                  ))}
                </select>
              </div>

              <div style={{ flex: "0 0 105px" }}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--kalki-text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
                  Rows / Page
                </label>
                <select
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                  className="kalki-select"
                  style={{ height: "34px", fontSize: "13px" }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetStatementFilters}
                  className="kalki-button kalki-button--secondary"
                  style={{ height: "34px", padding: "0 10px", display: "flex", alignItems: "center", gap: "5px", fontSize: "12px" }}
                >
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </div>
          )}

          {statement && hasActiveFilters && (
            <div
              style={{
                padding: "8px 20px",
                borderBottom: "1px solid var(--kalki-border)",
                background: "#eff6ff",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                fontSize: "12px",
                color: "#1e3a8a",
              }}
            >
              <span>
                Showing <strong>{filteredRows.length}</strong> matching {filteredRows.length === 1 ? "entry" : "entries"} (out of {statement.rows.length})
              </span>
              <div style={{ display: "flex", gap: "16px" }}>
                <span>Filtered In: <strong style={{ color: "#15803d" }}>₹{filteredTotals.totalIn.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
                <span>Filtered Out: <strong style={{ color: "var(--kalki-danger)" }}>₹{filteredTotals.totalOut.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
                <span>Filtered Net: <strong>₹{filteredTotals.net.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
              </div>
            </div>
          )}

          <div style={{ overflowX: "auto" }}>
            {statementLoading ? (
              <div style={{ padding: "32px", textAlign: "center", color: "var(--kalki-text-secondary)" }}>Loading statement...</div>
            ) : !statement || statement.rows.length === 0 ? (
              <div style={{ padding: "32px", textAlign: "center", color: "var(--kalki-text-secondary)" }}>No posted transactions found for this account at the selected location.</div>
            ) : filteredRows.length === 0 ? (
              <div style={{ padding: "32px", textAlign: "center", color: "var(--kalki-text-secondary)" }}>
                No transactions match the selected filters.
              </div>
            ) : (
              <>
                <table className="kalki-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", padding: "12px 16px" }}>Date</th>
                      <th style={{ textAlign: "left", padding: "12px 16px" }}>Module</th>
                      <th style={{ textAlign: "left", padding: "12px 16px" }}>Narration</th>
                      <th style={{ textAlign: "right", padding: "12px 16px" }}>Debit (In)</th>
                      <th style={{ textAlign: "right", padding: "12px 16px" }}>Credit (Out)</th>
                      <th style={{ textAlign: "right", padding: "12px 16px" }}>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedRows.map((row) => (
                      <tr key={row.id} style={{ borderTop: "1px solid var(--kalki-border)" }}>
                        <td style={{ padding: "10px 16px", whiteSpace: "nowrap", fontSize: "13px" }}>
                          {new Date(row.entryDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                        </td>
                        <td style={{ padding: "10px 16px", fontSize: "12px", fontFamily: "monospace", color: "var(--kalki-text-secondary)" }}>
                          {row.sourceModule}
                        </td>
                        <td style={{ padding: "10px 16px", fontSize: "13px" }}>{row.narration}</td>
                        <td style={{ padding: "10px 16px", textAlign: "right", fontSize: "13px", color: row.debit > 0 ? "#16a34a" : "var(--kalki-text-secondary)" }}>
                          {row.debit > 0 ? `₹${row.debit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", textAlign: "right", fontSize: "13px", color: row.credit > 0 ? "var(--kalki-danger)" : "var(--kalki-text-secondary)" }}>
                          {row.credit > 0 ? `₹${row.credit.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", textAlign: "right", fontSize: "13px", fontWeight: 600, color: row.runningBalance < 0 ? "var(--kalki-danger)" : "var(--kalki-text-primary)" }}>
                          ₹{row.runningBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Pagination Footer */}
                <div
                  style={{
                    padding: "12px 20px",
                    borderTop: "1px solid var(--kalki-border)",
                    background: "#f8fafc",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "12px",
                    fontSize: "13px",
                    color: "var(--kalki-text-secondary)",
                  }}
                >
                  <div>
                    Showing{" "}
                    <strong style={{ color: "var(--kalki-text-primary)" }}>
                      {(safePage - 1) * pageSize + 1}
                    </strong>
                    –
                    <strong style={{ color: "var(--kalki-text-primary)" }}>
                      {Math.min(safePage * pageSize, filteredRows.length)}
                    </strong>{" "}
                    of{" "}
                    <strong style={{ color: "var(--kalki-text-primary)" }}>
                      {filteredRows.length}
                    </strong>{" "}
                    {filteredRows.length === 1 ? "entry" : "entries"}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="kalki-button kalki-button--secondary"
                      style={{ height: "32px", padding: "0 10px", display: "flex", alignItems: "center", gap: "4px", fontSize: "12px" }}
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--kalki-text-primary)", padding: "0 6px" }}>
                      Page {safePage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="kalki-button kalki-button--secondary"
                      style={{ height: "32px", padding: "0 10px", display: "flex", alignItems: "center", gap: "4px", fontSize: "12px" }}
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showConfigModal && (
        <div className="kalki-modal-overlay">
          <div className="kalki-modal" style={{ maxWidth: "560px", width: "95%" }}>
            <div className="kalki-modal-header">
              <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <SlidersHorizontal size={18} style={{ color: "var(--kalki-primary)" }} /> Configure Visible Accounts
              </h2>
              <button onClick={() => setShowConfigModal(false)} className="kalki-modal-close">&times;</button>
            </div>
            <div className="kalki-modal-content" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <p style={{ margin: 0, fontSize: "13px", color: "var(--kalki-text-secondary)" }}>
                Choose which accounts to display on this page for the selected branch. You can hide unused cash/bank accounts or enable any other account (such as Owner&apos;s Drawings).
              </p>
              <div style={{ position: "relative" }}>
                <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#64748b" }} />
                <input
                  type="text"
                  value={configSearch}
                  onChange={(e) => setConfigSearch(e.target.value)}
                  placeholder="Search account by name or code..."
                  className="kalki-input"
                  style={{ paddingLeft: "30px" }}
                />
              </div>
              <div style={{ maxHeight: "340px", overflowY: "auto", border: "1px solid var(--kalki-border)", borderRadius: "8px" }}>
                {configLoading ? (
                  <div style={{ padding: "24px", textAlign: "center", color: "var(--kalki-text-secondary)", fontSize: "13px" }}>
                    Loading accounts...
                  </div>
                ) : (
                  (() => {
                    const q = configSearch.trim().toLowerCase();
                    const filtered = configItems.filter((item) => {
                      if (!q) return true;
                      return (
                        String(item.name || "").toLowerCase().includes(q) ||
                        String(item.code || "").toLowerCase().includes(q) ||
                        String(item.groupName || "").toLowerCase().includes(q)
                      );
                    });
                    if (filtered.length === 0) {
                      return (
                        <div style={{ padding: "24px", textAlign: "center", color: "var(--kalki-text-secondary)", fontSize: "13px" }}>
                          No matching accounts found.
                        </div>
                      );
                    }
                    return filtered.map((item) => (
                      <label
                        key={item.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "12px",
                          padding: "10px 12px",
                          borderBottom: "1px solid #f1f5f9",
                          cursor: "pointer",
                          backgroundColor: item.isVisible ? "#f8fafc" : "#ffffff",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(item.isVisible)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setConfigItems((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, isVisible: checked } : x))
                              );
                            }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "13px", fontWeight: 600, color: "#0f172a" }}>
                              {item.code} - {item.name}
                            </div>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>
                              {item.groupName || item.accountType}
                            </div>
                          </div>
                        </div>
                        {item.isDefaultBankCash && (
                          <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 6px", borderRadius: "999px", backgroundColor: "#dbeafe", color: "#1e40af", flexShrink: 0 }}>
                            Bank/Cash
                          </span>
                        )}
                      </label>
                    ));
                  })()
                )}
              </div>
            </div>
            <div className="kalki-modal-footer">
              <button type="button" onClick={() => setShowConfigModal(false)} className="kalki-button kalki-button--secondary">Cancel</button>
              <button type="button" onClick={handleSaveConfig} disabled={configSaving || configLoading} className="kalki-button kalki-button--primary">
                {configSaving ? "Saving..." : "Save Configuration"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTransferModal && (
        <div className="kalki-modal-overlay">
          <div className="kalki-modal">
            <div className="kalki-modal-header">
              <h2 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ArrowRightLeft size={20} style={{ color: "var(--kalki-primary)" }} /> Contra Transfer
              </h2>
              <button onClick={() => setShowTransferModal(false)} className="kalki-modal-close">&times;</button>
            </div>
            <form onSubmit={handleTransfer}>
              <div className="kalki-modal-content">
                <div className="kalki-field">
                  <label className="kalki-label">Transfer From (Credit)</label>
                  <select required value={transfer.fromAccountId} onChange={e => setTransfer({...transfer, fromAccountId: e.target.value})} className="kalki-select">
                    <option value="">Select source account...</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} (₹{a.balance.toLocaleString()})</option>)}
                  </select>
                </div>
                <div className="kalki-field">
                  <label className="kalki-label">Transfer To (Debit)</label>
                  <select required value={transfer.toAccountId} onChange={e => setTransfer({...transfer, toAccountId: e.target.value})} className="kalki-select">
                    <option value="">Select destination account...</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} (₹{a.balance.toLocaleString()})</option>)}
                  </select>
                </div>
                <div className="kalki-field">
                  <label className="kalki-label">Amount (₹)</label>
                  <input required type="number" min="0.01" step="0.01" value={transfer.amount} onChange={e => setTransfer({...transfer, amount: e.target.value})} className="kalki-input" placeholder="0.00" />
                </div>
                <div className="kalki-field">
                  <label className="kalki-label">Narration</label>
                  <input required type="text" value={transfer.narration} onChange={e => setTransfer({...transfer, narration: e.target.value})} className="kalki-input" placeholder="e.g. Cash deposited to bank" />
                </div>
              </div>
              <div className="kalki-modal-footer">
                <button type="button" onClick={() => setShowTransferModal(false)} className="kalki-button kalki-button--secondary">Cancel</button>
                <button type="submit" disabled={submitting} className="kalki-button kalki-button--primary">
                  {submitting ? "Processing..." : "Transfer Funds"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
