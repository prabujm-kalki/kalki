"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Calendar, PlayCircle, AlertCircle, Search, ChevronDown, ChevronRight, Download, Plus } from "lucide-react";
import { DraftPayslip } from "@/domains/payroll/calculator";
import { generateDraftPayroll } from "@/app/payroll/processing/actions";
import { useSessionView } from "@/components/AppShell";
import { apiGet } from "@/lib/api";

const DAY_NAME_TO_INDEX: Record<string, number> = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};

const DAY_INDEX_TO_SHORT: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(d: Date): string {
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

function toYMD(val: any): string {
  if (!val) return "";
  if (typeof val === "string") {
    return val.split("T")[0];
  }
  if (val instanceof Date) {
    return formatDate(val);
  }
  return String(val);
}

export function PayrollProcessingTab() {
  const { selected } = useSessionView();
  const organizationId = selected?.organizationId;
  const [frequency, setFrequency] = useState("MONTHLY");
  
  // Settings
  const [settings, setSettings] = useState<any>(null);

  useEffect(() => {
    if (organizationId) {
      apiGet<any>(`/api/settings/statutory?organizationId=${organizationId}`)
        .then((res) => {
          if (res?.settings) {
            setSettings(res.settings);
          }
        })
        .catch((err) => {
          console.warn("Could not load statutory settings:", err);
        });
    }
  }, [organizationId]);
  
  // Date states for Hourly/Daily
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  
  // Date states for Weekly/Monthly
  const [selectedPeriod, setSelectedPeriod] = useState("");

  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DraftPayslip[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<string | null>(null);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [adjType, setAdjType] = useState<"EARNING" | "DEDUCTION">("EARNING");
  const [adjName, setAdjName] = useState("");
  const [adjAmount, setAdjAmount] = useState("");

  const toggleAllFiltered = () => {
    const filteredIds = filteredResults.map((r) => r.employeeId);
    const allIncluded = filteredIds.every((id) => !excludedIds.has(id));
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (allIncluded) {
        filteredIds.forEach((id) => next.add(id));
      } else {
        filteredIds.forEach((id) => next.delete(id));
      }
      return next;
    });
  };

  const toggleExclude = (employeeId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  };

  const handleAddAdjustment = (employeeId: string) => {
    const amt = parseFloat(adjAmount);
    if (!adjName.trim() || isNaN(amt) || amt <= 0) return;
    setResults((prev) =>
      prev
        ? prev.map((r) => {
            if (r.employeeId !== employeeId) return r;
            const newComp = { componentName: adjName.trim(), type: adjType, amount: amt };
            const grossPay = adjType === "EARNING" ? Math.round((r.grossPay + amt) * 100) / 100 : r.grossPay;
            const otherDeductions = adjType === "DEDUCTION" ? Math.round((r.otherDeductions + amt) * 100) / 100 : r.otherDeductions;
            const netPay = adjType === "EARNING" ? Math.round((r.netPay + amt) * 100) / 100 : Math.round((r.netPay - amt) * 100) / 100;
            return { ...r, grossPay, otherDeductions, netPay, components: [...r.components, newComp] };
          })
        : prev
    );
    setAdjName("");
    setAdjAmount("");
  };

  const handleExportCsv = () => {
    if (!results || results.length === 0) return;
    const active = results.filter((r) => !excludedIds.has(r.employeeId));
    const headers = ["Employee Code", "Employee Name", "Present Days", "Absent Days", "Gross Pay", "EPF", "ESI", "PT", "Other & Advances", "Net Pay"];
    const rows = active.map((r) => [
      r.employeeCode,
      `"${r.employeeName.replace(/"/g, '""')}"`,
      r.totalPresentDays ?? 0,
      r.totalAbsentDays ?? 0,
      r.grossPay.toFixed(2),
      r.statutoryDeductions.epf.toFixed(2),
      r.statutoryDeductions.esi.toFixed(2),
      r.statutoryDeductions.pt.toFixed(2),
      (r.otherDeductions + r.loansAndAdvances).toFixed(2),
      r.netPay.toFixed(2),
    ]);
    const csv = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-draft-${frequency.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredResults = useMemo(() => {
    if (!results) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return results;
    return results.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q)
    );
  }, [results, searchQuery]);

  const draftTotals = useMemo(() => {
    if (!results || results.length === 0) {
      return { totalGross: 0, totalStatutory: 0, totalOther: 0, totalNet: 0, totalEmployerContrib: 0 };
    }
    return results
      .filter((r) => !excludedIds.has(r.employeeId))
      .reduce(
        (acc, r) => {
          acc.totalGross += r.grossPay;
          acc.totalStatutory +=
            r.statutoryDeductions.epf +
            r.statutoryDeductions.esi +
            r.statutoryDeductions.pt;
          acc.totalOther += r.otherDeductions + r.loansAndAdvances;
          acc.totalNet += r.netPay;
          // Standard employer statutory share: EPF 1:1 match + ESI (3.25% vs 0.75% employee)
          acc.totalEmployerContrib +=
            r.statutoryDeductions.epf +
            (r.statutoryDeductions.esi > 0 ? r.grossPay * 0.0325 : 0);
          return acc;
        },
        { totalGross: 0, totalStatutory: 0, totalOther: 0, totalNet: 0, totalEmployerContrib: 0 }
      );
  }, [results, excludedIds]);

  // Existing runs state to filter out already-completed cycles
  const [existingRuns, setExistingRuns] = useState<any[]>([]);
  const [showAllCycles, setShowAllCycles] = useState(false);

  const fetchExistingRuns = () => {
    if (organizationId && selected?.locationId) {
      import("@/app/payroll/processing/actions")
        .then(m => m.getPayrollHistory(organizationId, selected.locationId))
        .then(res => {
          if (res.success && res.data) {
            setExistingRuns(res.data);
          }
        })
        .catch(console.error);
    }
  };

  useEffect(() => {
    fetchExistingRuns();
  }, [organizationId, selected?.locationId]);

  // Dynamically compute completed weeks based on configured week cut-off day
  const weeklyOptions = useMemo(() => {
    const endDayName = settings?.payrollWeekEndDay || "SUNDAY";
    const targetEndDayIndex = DAY_NAME_TO_INDEX[endDayName] ?? 0; // Default Sunday = 0
    
    // We only include strictly COMPLETED cycles (past the end day)
    const allOptions: { value: string; label: string; isProcessed: boolean; runStatus?: string }[] = [];
    const now = new Date();
    
    // Step backwards day by day from today until we find the most recent completed week end day
    let curr = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    curr.setDate(curr.getDate() - 1);
    while (curr.getDay() !== targetEndDayIndex) {
      curr.setDate(curr.getDate() - 1);
    }

    // Generate completed weeks (12 weeks historical window)
    for (let i = 0; i < 12; i++) {
      const cycleEnd = new Date(curr);
      const cycleStart = new Date(curr);
      cycleStart.setDate(cycleStart.getDate() - 6);

      const startDateStr = formatDate(cycleStart);
      const endDateStr = formatDate(cycleEnd);
      const val = `${startDateStr}_${endDateStr}`;
      const startDayShort = DAY_INDEX_TO_SHORT[cycleStart.getDay()];
      const endDayShort = DAY_INDEX_TO_SHORT[cycleEnd.getDay()];
      
      // Check if this cycle is already in existingRuns with robust date matching
      const existing = existingRuns.find(r => {
        const rStart = toYMD(r.periodStart);
        const rEnd = toYMD(r.periodEnd);
        return rStart === startDateStr && rEnd === endDateStr;
      });

      const isProcessed = Boolean(existing && existing.status === "LOCKED");
      const statusLabel = existing?.status ? ` [${existing.status.replace(/_/g, ' ')}]` : '';
      const label = `${formatDisplayDate(cycleStart)} to ${formatDisplayDate(cycleEnd)} (${startDayShort}-${endDayShort})${statusLabel}`;

      allOptions.push({ value: val, label, isProcessed, runStatus: existing?.status });
      curr.setDate(curr.getDate() - 7);
    }

    if (showAllCycles) {
      return allOptions;
    }

    // When "Show completed" is unchecked:
    // 1. Filter out already processed runs
    const pendingOnly = allOptions.filter(opt => !opt.isProcessed);
    // 2. If runs exist in system, show only pending ones. If no runs have been processed yet (fresh install/empty history),
    // show the most recent completed weeks (up to 4) instead of dumping all 12 weeks so the user sees a concise actionable list.
    if (existingRuns.length > 0) {
      return pendingOnly;
    }
    return pendingOnly.slice(0, 4);
  }, [settings?.payrollWeekEndDay, existingRuns, showAllCycles]);

  // Dynamically compute past months
  const monthlyOptions = useMemo(() => {
    const allOptions: { value: string; label: string; isProcessed: boolean; runStatus?: string }[] = [];
    const now = new Date();
    
    // Previous completed months (6 months)
    for (let i = 1; i <= 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const val = `${year}-${month}`;
      const lastDay = new Date(year, parseInt(month), 0).getDate();
      const startStr = `${year}-${month}-01`;
      const endStr = `${year}-${month}-${String(lastDay).padStart(2, "0")}`;
      
      const existing = existingRuns.find(r => {
        const rStart = toYMD(r.periodStart);
        const rEnd = toYMD(r.periodEnd);
        return rStart === startStr && rEnd === endStr;
      });
      const isProcessed = Boolean(existing && existing.status === "LOCKED");
      const statusLabel = existing?.status ? ` [${existing.status.replace(/_/g, ' ')}]` : '';
      const label = `${d.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}${statusLabel}`;

      allOptions.push({ value: val, label, isProcessed, runStatus: existing?.status });
    }

    if (showAllCycles) {
      return allOptions;
    }

    const pendingOnly = allOptions.filter(opt => !opt.isProcessed);
    if (existingRuns.length > 0) {
      return pendingOnly;
    }
    return pendingOnly.slice(0, 3);
  }, [existingRuns, showAllCycles]);

  // Auto-select latest completed/unprocessed week or month
  useEffect(() => {
    if (frequency === "WEEKLY" && weeklyOptions.length > 0) {
      if (!selectedPeriod || !weeklyOptions.some(o => o.value === selectedPeriod)) {
        setSelectedPeriod(weeklyOptions[0].value);
      }
    } else if (frequency === "MONTHLY" && monthlyOptions.length > 0) {
      if (!selectedPeriod || !monthlyOptions.some(o => o.value === selectedPeriod)) {
        setSelectedPeriod(monthlyOptions[0].value);
      }
    }
  }, [frequency, weeklyOptions, monthlyOptions, selectedPeriod]);

  // Validation
  let validationError = "";
  const today = new Date().toISOString().split("T")[0];

  if (frequency === "HOURLY" || frequency === "DAILY") {
    if (fromDate && toDate) {
      if (toDate < fromDate) {
        validationError = "'To' date cannot be earlier than 'From' date.";
      }
      if (fromDate > today || toDate > today) {
        validationError = "Future dates are not allowed.";
      }
    }
  }

  const handleGenerate = async () => {
    if (validationError) return;
    setLoading(true);
    setResults(null);
    setErrors([]);

    let start = "";
    let end = "";

    if (frequency === "HOURLY" || frequency === "DAILY") {
      start = fromDate;
      end = toDate;
    } else if (frequency === "MONTHLY") {
      // Mock splitting value like "2026-09"
      if (!selectedPeriod) {
        setLoading(false);
        return;
      }
      const [year, month] = selectedPeriod.split("-");
      start = `${year}-${month}-01`;
      const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
      end = `${year}-${month}-${lastDay}`;
    } else if (frequency === "WEEKLY") {
      // Mock splitting value like "2026-09-21_2026-09-27"
      if (!selectedPeriod) {
        setLoading(false);
        return;
      }
      const parts = selectedPeriod.split("_");
      start = parts[0];
      end = parts[1];
    }

    if (!start || !end) {
      setErrors(["Please select valid dates."]);
      setLoading(false);
      return;
    }

    if (!organizationId || !selected?.locationId) {
      setErrors(["Please select an organization and location."]);
      setLoading(false);
      return;
    }

    const res = await generateDraftPayroll(organizationId, selected.locationId, frequency, start, end);
    if (res.success) {
      setResults(res.data || []);
      if (res.errors && res.errors.length > 0) {
        setErrors(res.errors);
      }
    } else {
      setErrors([res.error || "Failed to generate payroll."]);
    }
    setLoading(false);
  };

  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "1rem 0" }}>
      <div style={{ background: "var(--kalki-card-bg)", border: "1px solid var(--kalki-border)", borderRadius: "8px", padding: "1.5rem", marginBottom: "2rem" }}>
        <h3 style={{ marginTop: 0, marginBottom: "1.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <PlayCircle size={20} color="var(--kalki-primary)" />
          New Payroll Run
        </h3>

        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "1", minWidth: "200px" }}>
            <label style={{ fontSize: "0.9rem", fontWeight: 500 }}>Pay Frequency</label>
            <select 
              className="kalki-input" 
              value={frequency} 
              onChange={(e) => {
                setFrequency(e.target.value);
                setFromDate("");
                setToDate("");
                setSelectedPeriod("");
              }}
              style={{ width: "100%" }}
            >
              <option value="HOURLY">Hourly</option>
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </div>

          {(frequency === "HOURLY" || frequency === "DAILY") && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "1", minWidth: "150px" }}>
                <label style={{ fontSize: "0.9rem", fontWeight: 500 }}>From Date</label>
                <input 
                  type="date" 
                  className="kalki-input" 
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  max={today}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "1", minWidth: "150px" }}>
                <label style={{ fontSize: "0.9rem", fontWeight: 500 }}>To Date</label>
                <input 
                  type="date" 
                  className="kalki-input" 
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  max={today}
                />
              </div>
            </>
          )}

          {frequency === "MONTHLY" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "2", minWidth: "250px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ fontSize: "0.9rem", fontWeight: 500 }}>Select Month</label>
                <label style={{ fontSize: "0.8rem", color: "var(--kalki-text-secondary)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <input 
                    type="checkbox" 
                    checked={showAllCycles} 
                    onChange={e => setShowAllCycles(e.target.checked)} 
                    style={{ cursor: "pointer" }}
                  />
                  Show completed
                </label>
              </div>
              <select 
                className="kalki-input" 
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
              >
                <option value="">-- Select Month --</option>
                {monthlyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {frequency === "WEEKLY" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "2", minWidth: "250px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ fontSize: "0.9rem", fontWeight: 500 }}>Select Week</label>
                <label style={{ fontSize: "0.8rem", color: "var(--kalki-text-secondary)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <input 
                    type="checkbox" 
                    checked={showAllCycles} 
                    onChange={e => setShowAllCycles(e.target.checked)} 
                    style={{ cursor: "pointer" }}
                  />
                  Show completed
                </label>
              </div>
              <select 
                className="kalki-input" 
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
              >
                <option value="">-- Select Week --</option>
                {weeklyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: "1", minWidth: "150px" }}>
            <label style={{ fontSize: "0.9rem", fontWeight: 500, visibility: "hidden" }}>Action</label>
            <button 
              className="kalki-button kalki-button--primary" 
              onClick={handleGenerate} 
              disabled={loading}
              style={{ width: "100%", opacity: loading ? 0.7 : 1 }}
            >
              {loading ? "Processing..." : "Generate Draft"}
            </button>
          </div>
        </div>

        {validationError && (
          <div style={{ marginTop: "1rem", color: "var(--kalki-danger)", fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <AlertCircle size={16} /> {validationError}
          </div>
        )}
      </div>

      {/* Results Area */}
      {errors.length > 0 && (
        <div style={{ background: "rgba(220, 38, 38, 0.1)", border: "1px solid var(--kalki-danger)", borderRadius: "8px", padding: "1rem", marginBottom: "2rem" }}>
          <h4 style={{ color: "var(--kalki-danger)", marginTop: 0 }}>Warnings / Errors</h4>
          <ul style={{ margin: 0, paddingLeft: "1.5rem", color: "var(--kalki-danger)", fontSize: "0.9rem" }}>
            {errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {results && (
        <div style={{ background: "var(--kalki-card-bg)", border: "1px solid var(--kalki-border)", borderRadius: "8px", overflow: "hidden" }}>
          <div style={{ padding: "1rem 1.5rem", borderBottom: "1px solid var(--kalki-border)", background: "var(--kalki-bg)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
            <h4 style={{ margin: 0 }}>Draft Preview ({results.length} Employees)</h4>
            <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
              {results.length > 0 && (
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <Search size={15} style={{ position: "absolute", left: "10px", color: "var(--kalki-text-secondary)", pointerEvents: "none" }} />
                  <input
                    type="text"
                    className="kalki-input"
                    placeholder="Search employee..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ paddingLeft: "32px", minWidth: "200px", fontSize: "0.85rem" }}
                  />
                </div>
              )}
              {results.length > 0 && (
                <button
                  type="button"
                  className="kalki-button"
                  onClick={handleExportCsv}
                  style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", padding: "8px 14px", border: "1px solid var(--kalki-border)", background: "var(--kalki-card-bg)" }}
                >
                  <Download size={15} />
                  Export CSV
                </button>
              )}
              {results.length > 0 && (
              <button 
                className="kalki-button kalki-button--primary"
                onClick={async () => {
                  if (!selected) return;
                  const activeResults = results.filter((r) => !excludedIds.has(r.employeeId));
                  if (activeResults.length === 0) {
                    alert("Please include at least one employee before saving the draft.");
                    return;
                  }
                  const saveStartDate = frequency === "HOURLY" || frequency === "DAILY"
                    ? fromDate
                    : frequency === "MONTHLY"
                      ? `${selectedPeriod}-01`
                      : selectedPeriod.split("_")[0];
                  const saveEndDate = frequency === "HOURLY" || frequency === "DAILY"
                    ? toDate
                    : frequency === "MONTHLY"
                      ? (() => {
                          const [y, m] = selectedPeriod.split("-");
                          const lastDay = new Date(parseInt(y), parseInt(m), 0).getDate();
                          return `${y}-${m}-${String(lastDay).padStart(2, "0")}`;
                        })()
                      : selectedPeriod.split("_")[1];
                  const res = await import("@/app/payroll/processing/actions").then(m => m.savePayrollRun(
                    selected.organizationId, 
                    selected.locationId, 
                    frequency, 
                    saveStartDate,
                    saveEndDate,
                    activeResults
                  ));
                  if (res.success) {
                    alert("Payroll draft saved! You can review and approve it in the Payslips & History tab.");
                    setResults(null);
                    setExcludedIds(new Set());
                    setFromDate("");
                    setToDate("");
                    setSelectedPeriod("");
                    fetchExistingRuns();
                  } else {
                    alert("Failed to save draft: " + (('error' in res) ? res.error : "Unknown error"));
                  }
                }}
                style={{ padding: "8px 24px" }}
              >
                Save Draft
              </button>
            )}
            </div>
          </div>

          {results.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem", padding: "1rem 1.5rem", borderBottom: "1px solid var(--kalki-border)", background: "var(--kalki-card-bg)" }}>
              <div style={{ padding: "0.75rem 1rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-bg)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>Total Gross Pay</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 600, marginTop: "0.25rem" }}>₹{draftTotals.totalGross.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ padding: "0.75rem 1rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-bg)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>Statutory Deductions</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 600, marginTop: "0.25rem", color: "var(--kalki-danger)" }}>₹{draftTotals.totalStatutory.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ padding: "0.75rem 1rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-bg)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>Other &amp; Advances</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 600, marginTop: "0.25rem", color: "var(--kalki-danger)" }}>₹{draftTotals.totalOther.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ padding: "0.75rem 1rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-bg)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>Total Net Payable</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 700, marginTop: "0.25rem", color: "var(--kalki-success)" }}>₹{draftTotals.totalNet.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ padding: "0.75rem 1rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-bg)" }}>
                <div style={{ fontSize: "0.75rem", color: "var(--kalki-text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>Est. Employer EPF/ESI</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 600, marginTop: "0.25rem" }}>₹{draftTotals.totalEmployerContrib.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
            </div>
          )}
          
          {results.length === 0 ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "var(--kalki-text-secondary)" }}>
              <Calendar size={48} style={{ opacity: 0.2, marginBottom: "1rem" }} />
              <p>No eligible employees found for this pay frequency.</p>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="kalki-data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "var(--kalki-bg)", textAlign: "left", borderBottom: "2px solid var(--kalki-border)" }}>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <input
                          type="checkbox"
                          checked={filteredResults.length > 0 && filteredResults.every((r) => !excludedIds.has(r.employeeId))}
                          onChange={toggleAllFiltered}
                          title="Include / Hold all visible employees"
                          style={{ cursor: "pointer" }}
                        />
                        <span>Employee</span>
                      </div>
                    </th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>Gross Pay</th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>EPF</th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>ESI</th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>PT</th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>Other Ded.</th>
                    <th style={{ padding: "1rem", fontWeight: 600 }}>Net Pay</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResults.map((r) => {
                    const isExpanded = expandedEmployeeId === r.employeeId;
                    const isExcluded = excludedIds.has(r.employeeId);
                    return (
                      <React.Fragment key={r.employeeId}>
                        <tr
                          onClick={() => setExpandedEmployeeId(isExpanded ? null : r.employeeId)}
                          style={{ borderBottom: "1px solid var(--kalki-border)", cursor: "pointer", opacity: isExcluded ? 0.45 : 1 }}
                        >
                          <td style={{ padding: "1rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                              <input
                                type="checkbox"
                                checked={!isExcluded}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleExclude(r.employeeId)}
                                title={isExcluded ? "Include employee in run" : "Hold / exclude employee from run"}
                                style={{ cursor: "pointer" }}
                              />
                              {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              <div>
                                <div style={{ fontWeight: 600, textDecoration: isExcluded ? "line-through" : "none" }}>{r.employeeName}</div>
                                <div style={{ fontFamily: "monospace", fontSize: "0.85rem", color: "var(--kalki-text-secondary)" }}>{r.employeeCode}</div>
                              </div>
                            </div>
                          </td>
                          <td style={{ padding: "1rem", fontWeight: 500 }}>₹{r.grossPay.toFixed(2)}</td>
                          <td style={{ padding: "1rem", color: "var(--kalki-danger)" }}>₹{r.statutoryDeductions.epf.toFixed(2)}</td>
                          <td style={{ padding: "1rem", color: "var(--kalki-danger)" }}>₹{r.statutoryDeductions.esi.toFixed(2)}</td>
                          <td style={{ padding: "1rem", color: "var(--kalki-danger)" }}>₹{r.statutoryDeductions.pt.toFixed(2)}</td>
                          <td style={{ padding: "1rem", color: "var(--kalki-danger)" }}>₹{(r.otherDeductions + r.loansAndAdvances).toFixed(2)}</td>
                          <td style={{ padding: "1rem", fontWeight: 600, color: r.netPay <= 0 ? "var(--kalki-danger)" : "var(--kalki-success)" }}>
                            <div>₹{r.netPay.toFixed(2)}</div>
                            {r.netPay <= 0 && (
                              <span style={{ display: "inline-block", marginTop: "2px", fontSize: "0.7rem", padding: "1px 6px", borderRadius: "4px", background: "rgba(220,38,38,0.12)", color: "var(--kalki-danger)" }}>
                                Zero/Neg Net
                              </span>
                            )}
                            {r.netPay > 0 && r.grossPay > 0 && (r.grossPay - r.netPay) / r.grossPay > 0.5 && (
                              <span style={{ display: "inline-block", marginTop: "2px", fontSize: "0.7rem", padding: "1px 6px", borderRadius: "4px", background: "rgba(234,179,8,0.15)", color: "#b45309" }}>
                                High Ded. (&gt;50%)
                              </span>
                            )}
                            {r.previousNetPay != null && r.previousNetPay > 0 && (() => {
                              const pct = ((r.netPay - r.previousNetPay) / r.previousNetPay) * 100;
                              if (Math.abs(pct) < 10) return null;
                              return (
                                <span style={{ display: "inline-block", marginTop: "2px", marginLeft: "4px", fontSize: "0.7rem", padding: "1px 6px", borderRadius: "4px", background: "rgba(59,130,246,0.12)", color: "#2563eb" }}>
                                  {pct > 0 ? "+" : ""}{pct.toFixed(1)}% vs last
                                </span>
                              );
                            })()}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr style={{ background: "var(--kalki-bg)", borderBottom: "1px solid var(--kalki-border)" }}>
                            <td colSpan={7} style={{ padding: "1rem 1.5rem 1.25rem 2.75rem" }}>
                              <div style={{ display: "flex", gap: "1.5rem", marginBottom: "0.75rem", fontSize: "0.85rem", color: "var(--kalki-text-secondary)" }}>
                                <span>Present Days: <strong style={{ color: "var(--kalki-text)" }}>{r.totalPresentDays ?? 0}</strong></span>
                                <span>Absent Days: <strong style={{ color: "var(--kalki-text)" }}>{r.totalAbsentDays ?? 0}</strong></span>
                              </div>
                              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
                                {r.components.map((c, idx) => (
                                  <div key={idx} style={{ display: "flex", justifyContent: "space-between", padding: "0.5rem 0.75rem", borderRadius: "6px", border: "1px solid var(--kalki-border)", background: "var(--kalki-card-bg)", fontSize: "0.85rem" }}>
                                    <span>{c.componentName}</span>
                                    <span style={{ fontWeight: 600, color: c.type === "EARNING" ? "var(--kalki-success)" : "var(--kalki-danger)" }}>
                                      {c.type === "EARNING" ? "+" : "-"}₹{c.amount.toFixed(2)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
                                <select
                                  className="kalki-input"
                                  value={adjType}
                                  onChange={(e) => setAdjType(e.target.value as "EARNING" | "DEDUCTION")}
                                  style={{ fontSize: "0.85rem", padding: "6px 10px" }}
                                >
                                  <option value="EARNING">+ Earning / Bonus</option>
                                  <option value="DEDUCTION">- Deduction / Recovery</option>
                                </select>
                                <input
                                  type="text"
                                  className="kalki-input"
                                  placeholder="Label (e.g. Bonus)"
                                  value={adjName}
                                  onChange={(e) => setAdjName(e.target.value)}
                                  style={{ fontSize: "0.85rem", padding: "6px 10px", minWidth: "160px" }}
                                />
                                <input
                                  type="number"
                                  className="kalki-input"
                                  placeholder="Amount"
                                  value={adjAmount}
                                  onChange={(e) => setAdjAmount(e.target.value)}
                                  style={{ fontSize: "0.85rem", padding: "6px 10px", width: "110px" }}
                                />
                                <button
                                  type="button"
                                  className="kalki-button kalki-button--primary"
                                  onClick={() => handleAddAdjustment(r.employeeId)}
                                  style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.85rem", padding: "6px 12px" }}
                                >
                                  <Plus size={14} /> Add
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
