"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Receipt, Laptop, CheckCircle2, XCircle, Plus, Sparkles, RotateCcw } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { apiGet, apiPost } from "@/lib/api";
import { StatusMessage } from "@/components/StatusMessage";

const EXPENSE_CATEGORIES = ["TRAVEL", "MEALS", "SUPPLIES", "UTILITIES", "FUEL", "OTHER"];

export function ExpenseAndAssetPanel({ myEmployeeId: propEmployeeId }: { myEmployeeId?: string | null }) {
  const { session, selected } = useSessionView();
  const [claims, setClaims] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [myEmployeeId, setMyEmployeeId] = useState<string | null>(propEmployeeId ?? null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Expense form state
  const [claimEmployeeId, setClaimEmployeeId] = useState("");
  const [category, setCategory] = useState("TRAVEL");
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Asset form state
  const [assetEmployeeId, setAssetEmployeeId] = useState("");
  const [assetTag, setAssetTag] = useState("");
  const [assetName, setAssetName] = useState("");
  const [conditionOnIssue, setConditionOnIssue] = useState("GOOD");
  const [assigningAsset, setAssigningAsset] = useState(false);

  const canReviewClaims = Boolean(
    session?.isOwner ||
      selected?.permissions?.includes("finance.invoices:write") ||
      selected?.permissions?.includes("payroll.advances:write"),
  );
  const canManageAssets = Boolean(
    session?.isOwner || selected?.permissions?.includes("employee.directory:update"),
  );

  useEffect(() => {
    if (propEmployeeId !== undefined) {
      setMyEmployeeId(propEmployeeId);
      if (propEmployeeId && !claimEmployeeId) setClaimEmployeeId(propEmployeeId);
      return;
    }
    if (!selected) return;
    apiGet<{ employeeId: string | null }>(
      `/api/employees/me?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
    )
      .then((res) => {
        setMyEmployeeId(res.employeeId);
        if (res.employeeId) setClaimEmployeeId((prev) => prev || res.employeeId!);
      })
      .catch(() => {});
  }, [propEmployeeId, selected, claimEmployeeId]);

  const loadAll = useCallback(async () => {
    if (!selected) return;
    const qs = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
    try {
      const [cRes, aRes, eRes] = await Promise.all([
        apiGet<{ claims: any[] }>(`/api/hr/expenses?${qs}`),
        apiGet<{ assets: any[] }>(`/api/hr/assets?${qs}`).catch(() => ({ assets: [] })),
        canReviewClaims || canManageAssets
          ? apiGet<{ employees: any[] }>(`/api/employees?${qs}`).catch(() => ({ employees: [] }))
          : Promise.resolve({ employees: [] }),
      ]);
      setClaims(cRes.claims || []);
      setAssets(aRes.assets || []);
      setEmployees(eRes.employees || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load expenses/assets");
    }
  }, [selected, canReviewClaims, canManageAssets]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleScanReceipt(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanningReceipt(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const resp = await fetch("/api/ai/extract-invoice", { method: "POST", body: fd });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Receipt scan failed");
      const d = json.data || {};
      if (d.totalAmount) setAmount(String(d.totalAmount));
      if (d.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(d.invoiceDate)) setExpenseDate(d.invoiceDate);
      const descParts = [d.vendorName, d.notes].filter(Boolean);
      if (descParts.length > 0) setDescription(descParts.join(" — "));
      setSuccessMsg("Receipt scanned! Review the pre-filled details and submit.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan receipt");
    } finally {
      setScanningReceipt(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSubmitClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const targetEmpId = claimEmployeeId || myEmployeeId;
    if (!targetEmpId) {
      setError("Select an employee profile to submit an expense claim.");
      return;
    }
    if (!amount || Number(amount) <= 0 || !description.trim()) {
      setError("Amount and description are required.");
      return;
    }
    setSubmittingClaim(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiPost("/api/hr/expenses", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        employeeId: targetEmpId,
        category,
        expenseDate,
        amount: Number(amount),
        description: description.trim(),
      });
      setAmount("");
      setDescription("");
      setSuccessMsg("Expense claim submitted for approval.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit expense claim");
    } finally {
      setSubmittingClaim(false);
    }
  }

  async function reviewClaim(claimId: string, action: "APPROVE" | "REJECT") {
    if (!selected) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const resp = await fetch("/api/hr/expenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          claimId,
          action,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || "Action failed");
      }
      setSuccessMsg(action === "APPROVE" ? "Expense claim approved." : "Expense claim rejected.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to review claim");
    }
  }

  async function handleAssignAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !assetEmployeeId || !assetTag.trim() || !assetName.trim()) return;
    setAssigningAsset(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiPost("/api/hr/assets", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        employeeId: assetEmployeeId,
        assetTag: assetTag.trim(),
        assetName: assetName.trim(),
        conditionOnIssue,
      });
      setAssetTag("");
      setAssetName("");
      setSuccessMsg("Asset assigned to employee.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign asset");
    } finally {
      setAssigningAsset(false);
    }
  }

  async function handleReturnAsset(assetId: string) {
    if (!selected) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const resp = await fetch("/api/hr/assets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          assetId,
          conditionOnReturn: "GOOD",
        }),
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.error || "Return failed");
      }
      setSuccessMsg("Asset marked as returned.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to return asset");
    }
  }

  if (!selected) return null;

  const employeeNameMap = new Map(
    employees.map((emp) => [emp.id, emp.person?.displayName || emp.employeeCode]),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="kalki-module-topbar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "#0f172a" }}>
            Expense Claims & Employee Assets
          </h1>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748b" }}>
            {selected.organizationName} • {selected.locationName}
          </p>
        </div>
      </div>

      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {successMsg && <StatusMessage tone="success">{successMsg}</StatusMessage>}

      {/* Submit Expense Claim Form */}
      <form
        onSubmit={handleSubmitClaim}
        className="card"
        style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
            <Plus size={17} /> Submit Expense Claim
          </h3>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf"
              onChange={handleScanReceipt}
              style={{ display: "none" }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={scanningReceipt}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                color: "#0f172a",
                fontSize: "0.8rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <Sparkles size={14} color="#2563eb" />
              {scanningReceipt ? "Scanning Receipt..." : "Scan Receipt (AI)"}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
          {canReviewClaims && employees.length > 0 && (
            <select
              value={claimEmployeeId}
              onChange={(e) => setClaimEmployeeId(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
            >
              <option value="">Select Employee...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.person?.displayName || emp.employeeCode}
                </option>
              ))}
            </select>
          )}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
          />
          <input
            type="number"
            min="1"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount (₹)"
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (e.g., Client visit cab)"
            style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.85rem" }}
          />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="submit"
            disabled={submittingClaim}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 16px",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "0.85rem",
              cursor: "pointer",
            }}
          >
            <Plus size={14} /> {submittingClaim ? "Submitting..." : "Submit Claim"}
          </button>
        </div>
      </form>

      {/* Expense Claims List */}
      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
          <Receipt size={18} /> Expense Claims
        </h3>
        {claims.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No expense claims yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {claims.map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {c.employeeName} — {c.category}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#64748b" }}>
                    {c.expenseDate} • {c.description} • Status: <strong>{c.status}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <strong>₹{Number(c.amount || 0).toLocaleString("en-IN")}</strong>
                  {c.status === "PENDING" && canReviewClaims && (
                    <>
                      <button
                        type="button"
                        onClick={() => reviewClaim(c.id, "APPROVE")}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          border: "none",
                          backgroundColor: "#16a34a",
                          color: "#ffffff",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <CheckCircle2 size={13} /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewClaim(c.id, "REJECT")}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          border: "1px solid #fecaca",
                          backgroundColor: "#fef2f2",
                          color: "#dc2626",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <XCircle size={13} /> Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Employee Assets Section */}
      <div className="card" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <h3 style={{ margin: 0, fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
          <Laptop size={18} /> Assigned Employee Assets
        </h3>

        {canManageAssets && employees.length > 0 && (
          <form
            onSubmit={handleAssignAsset}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "8px",
              padding: "10px",
              borderRadius: "8px",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <select
              value={assetEmployeeId}
              onChange={(e) => setAssetEmployeeId(e.target.value)}
              style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
            >
              <option value="">Select Employee...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.person?.displayName || emp.employeeCode}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={assetTag}
              onChange={(e) => setAssetTag(e.target.value)}
              placeholder="Asset Tag (e.g. LAP-01)"
              style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
            />
            <input
              type="text"
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              placeholder="Asset Name (e.g. ThinkPad)"
              style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
            />
            <select
              value={conditionOnIssue}
              onChange={(e) => setConditionOnIssue(e.target.value)}
              style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
            >
              <option value="NEW">NEW</option>
              <option value="GOOD">GOOD</option>
              <option value="FAIR">FAIR</option>
            </select>
            <button
              type="submit"
              disabled={assigningAsset}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "5px",
                padding: "7px 12px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#0f172a",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.82rem",
                cursor: "pointer",
              }}
            >
              <Plus size={14} /> {assigningAsset ? "Assigning..." : "Assign Asset"}
            </button>
          </form>
        )}

        {assets.length === 0 ? (
          <div style={{ fontSize: "0.85rem", color: "#64748b" }}>No assets assigned.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {assets.map((a) => (
              <div
                key={a.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div>
                  <strong>{a.assetName}</strong> ({a.assetTag})
                  {employeeNameMap.get(a.employeeId) && (
                    <span style={{ fontSize: "0.8rem", color: "#64748b", marginLeft: "8px" }}>
                      → {employeeNameMap.get(a.employeeId)}
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "0.8rem", color: a.returnedAt ? "#16a34a" : "#d97706", fontWeight: 600 }}>
                    {a.returnedAt ? "Returned" : "Issued"}
                  </span>
                  {!a.returnedAt && canManageAssets && (
                    <button
                      type="button"
                      onClick={() => handleReturnAsset(a.id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "4px 9px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#f8fafc",
                        fontSize: "0.75rem",
                        cursor: "pointer",
                      }}
                    >
                      <RotateCcw size={12} /> Mark Returned
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
