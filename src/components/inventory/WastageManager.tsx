"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

type WastageLog = {
  id: string;
  businessDate: string;
  itemName: string;
  unitOfMeasure: string;
  quantity: string;
  unitCost: string;
  totalValue: string;
  reasonCode: string;
  notes: string | null;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  createdAt: string;
};

type LedgerItem = { id: string; itemName: string; unitOfMeasure: string; currentBalance: number };

export function WastageManager() {
  const { selected } = useSessionView();
  const [logs, setLogs] = useState<WastageLog[]>([]);
  const [summary, setSummary] = useState({ count: 0, pendingCount: 0, approvedValue: 0 });
  const [items, setItems] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [vendorItemId, setVendorItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reasonCode, setReasonCode] = useState("SPOILAGE");
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [reasonFilter, setReasonFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
      const [wRes, lRes] = await Promise.all([
        apiGet<{ logs: WastageLog[]; summary: typeof summary }>(`/api/inventory/wastage?${q}`),
        apiGet<{ items: LedgerItem[] }>(`/api/inventory-ledger?${q}`),
      ]);
      setLogs(wRes.logs ?? []);
      setSummary(wRes.summary ?? { count: 0, pendingCount: 0, approvedValue: 0 });
      setItems(lRes.items ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load wastage logs" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleRecord(e: FormEvent) {
    e.preventDefault();
    if (!selected || !vendorItemId || !quantity) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiSend<{ log: WastageLog }>("/api/inventory/wastage", "POST", {
        action: "RECORD",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorItemId,
        quantity: Number(quantity),
        reasonCode,
        notes: notes || null,
      });
      setMessage({
        tone: "success",
        text:
          res.log.status === "APPROVED"
            ? `Recorded & deducted ${res.log.quantity} ${res.log.unitOfMeasure} of ${res.log.itemName}.`
            : `Submitted for manager approval (value ₹${res.log.totalValue}).`,
      });
      setQuantity("");
      setNotes("");
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to log wastage" });
    } finally {
      setSaving(false);
    }
  }

  async function handleReview(logId: string, decision: "APPROVE" | "REJECT") {
    if (!selected) return;
    try {
      await apiSend("/api/inventory/wastage", "POST", {
        action: "REVIEW",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        logId,
        decision,
      });
      setMessage({ tone: "success", text: `Wastage entry ${decision === "APPROVE" ? "approved & deducted" : "rejected"}.` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Review failed" });
    }
  }

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (statusFilter !== "ALL" && l.status !== statusFilter) return false;
      if (reasonFilter !== "ALL" && l.reasonCode !== reasonFilter) return false;
      if (q && !l.itemName.toLowerCase().includes(q) && !(l.notes || "").toLowerCase().includes(q) && !l.businessDate.includes(q)) return false;
      return true;
    });
  }, [logs, search, statusFilter, reasonFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedLogs = filteredLogs.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (!selected) return <StatusMessage tone="empty">Select a location to manage wastage logs.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="WASTAGE" />

      <div className="kalki-card kalki-card--p-md">
        <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <Trash2 size={18} color="#dc2626" /> Wastage, Spoilage &amp; Staff Meals
        </h1>
        <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
          Separates known kitchen loss &amp; staff meals from unexplained theft in the EOD variance report.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.65rem", marginTop: "0.85rem" }}>
          <div style={{ padding: "0.6rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Approved Loss</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "#dc2626" }}>₹{summary.approvedValue.toLocaleString("en-IN")}</div>
          </div>
          <div style={{ padding: "0.6rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Pending Approval</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, color: summary.pendingCount > 0 ? "#d97706" : "#059669" }}>{summary.pendingCount}</div>
          </div>
          <div style={{ padding: "0.6rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Total Entries</div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800 }}>{summary.count}</div>
          </div>
        </div>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleRecord(e)}>
        <h3 style={{ margin: "0 0 0.7rem 0" }}>Quick Log Wastage / Loss</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.7rem" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Item *
            <select className="kalki-select" required value={vendorItemId} onChange={(e) => setVendorItemId(e.target.value)}>
              <option value="">Select item…</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>{it.itemName} ({it.currentBalance} {it.unitOfMeasure})</option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Quantity *
            <input className="kalki-input" type="number" step="0.001" min="0.001" required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 0.5" />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Reason *
            <select className="kalki-select" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
              <option value="SPOILAGE">Spoilage</option>
              <option value="DAMAGE">Damage / Breakage</option>
              <option value="EXPIRY">Expiry</option>
              <option value="KITCHEN_ERROR">Kitchen Error / Burnt</option>
              <option value="STAFF_MEAL">Staff Meal</option>
              <option value="PILFERAGE">Pilferage / Shrinkage</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Notes
            <input className="kalki-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason details…" />
          </label>
        </div>
        <div style={{ marginTop: "0.75rem", display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="kalki-button kalki-button--primary" disabled={saving}>
            {saving ? "Logging…" : "Record Wastage"}
          </button>
        </div>
      </form>

      <FilterBar
        searchQuery={search}
        onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }}
        searchPlaceholder="Search item, notes, or date…"
        filters={[
          {
            key: "status",
            label: "Status",
            value: statusFilter,
            onChange: (val) => { setStatusFilter(val); setCurrentPage(1); },
            options: [
              { label: "All Statuses", value: "ALL" },
              { label: "Pending Approval", value: "PENDING_APPROVAL" },
              { label: "Approved", value: "APPROVED" },
              { label: "Rejected", value: "REJECTED" },
            ],
          },
          {
            key: "reason",
            label: "Reason",
            value: reasonFilter,
            onChange: (val) => { setReasonFilter(val); setCurrentPage(1); },
            options: [
              { label: "All Reasons", value: "ALL" },
              { label: "Spoilage", value: "SPOILAGE" },
              { label: "Damage", value: "DAMAGE" },
              { label: "Expiry", value: "EXPIRY" },
              { label: "Kitchen Error", value: "KITCHEN_ERROR" },
              { label: "Staff Meal", value: "STAFF_MEAL" },
              { label: "Pilferage", value: "PILFERAGE" },
              { label: "Other", value: "OTHER" },
            ],
          },
        ]}
        onResetFilters={() => { setSearch(""); setStatusFilter("ALL"); setReasonFilter("ALL"); setCurrentPage(1); }}
      />

      <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading wastage logs…</StatusMessage></div>
        ) : filteredLogs.length === 0 ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{logs.length === 0 ? "No wastage logged yet." : "No wastage logs match your filters."}</StatusMessage></div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                <thead><tr><th>Date</th><th>Item</th><th>Qty</th><th>Value (₹)</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pagedLogs.map((l) => (
                    <tr key={l.id}>
                      <td>{l.businessDate}</td>
                      <td><strong>{l.itemName}</strong>{l.notes ? <div style={{ fontSize: "0.72rem", color: "#64748b" }}>{l.notes}</div> : null}</td>
                      <td style={{ color: "#dc2626", fontWeight: 700 }}>−{Number(l.quantity)} {l.unitOfMeasure}</td>
                      <td>₹{Number(l.totalValue).toFixed(0)}</td>
                      <td>{l.reasonCode}</td>
                      <td><strong style={{ fontSize: "0.74rem", color: l.status === "APPROVED" ? "#059669" : l.status === "REJECTED" ? "#dc2626" : "#d97706" }}>{l.status}</strong></td>
                      <td>
                        {l.status === "PENDING_APPROVAL" ? (
                          <div style={{ display: "inline-flex", gap: "0.3rem" }}>
                            <button type="button" className="kalki-button kalki-button--primary" style={{ padding: "0.25rem 0.5rem", fontSize: "0.72rem", background: "#059669" }} onClick={() => void handleReview(l.id, "APPROVE")}><ThumbsUp size={12} /></button>
                            <button type="button" className="kalki-button kalki-button--danger" style={{ padding: "0.25rem 0.5rem", fontSize: "0.72rem" }} onClick={() => void handleReview(l.id, "REJECT")}><ThumbsDown size={12} /></button>
                          </div>
                        ) : (
                          <span style={{ color: "#94a3b8", fontSize: "0.74rem" }}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination totalItems={filteredLogs.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="entries" />
          </>
        )}
      </div>
    </div>
  );
}
