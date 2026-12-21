"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PackageCheck, PackagePlus } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type ReceiptRow = {
  id: string;
  eventType: string;
  sourceType: string | null;
  quantityChange: string;
  balanceAfter: string;
  unitCost: string | null;
  businessDate: string | null;
  notes: string | null;
  recordedAt: string;
  itemName: string;
  unitOfMeasure: string;
  vendorName: string;
  recordedByName: string | null;
};

type PendingPo = {
  id: string;
  poNumber: string | null;
  status: string;
  totalAmount: string;
  vendorName: string;
  createdAt: string;
};

type LedgerItem = {
  id: string;
  itemName: string;
  vendorName: string;
  unitOfMeasure: string;
  currentBalance: number;
  effectiveRate?: number;
};

export function GrnOpeningManager() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const [tab, setTab] = useState<"PENDING" | "HISTORY" | "OPENING">("PENDING");
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [pendingPos, setPendingPos] = useState<PendingPo[]>([]);
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [openingQty, setOpeningQty] = useState<Record<string, string>>({});
  const [openingCost, setOpeningCost] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
      const [grnRes, ledRes] = await Promise.all([
        apiGet<{ receipts: ReceiptRow[]; pendingPos: PendingPo[] }>(`/api/inventory/grn?${q}`),
        apiGet<{ items: LedgerItem[] }>(`/api/inventory-ledger?${q}`),
      ]);
      setReceipts(grnRes.receipts ?? []);
      setPendingPos(grnRes.pendingPos ?? []);
      setLedgerItems(ledRes.items ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load GRN data" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handlePostOpening() {
    if (!selected) return;
    const entries = Object.entries(openingQty)
      .filter(([, v]) => v !== "" && !isNaN(Number(v)))
      .map(([vendorItemId, v]) => ({
        vendorItemId,
        quantity: Number(v),
        unitCost: openingCost[vendorItemId] ? Number(openingCost[vendorItemId]) : null,
      }));
    if (entries.length === 0) {
      setMessage({ tone: "error", text: "Enter opening quantity for at least 1 item." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiSend<{ postedCount: number }>("/api/inventory/grn", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        entries,
      });
      setMessage({ tone: "success", text: `Posted Opening Stock for ${res.postedCount} item(s).` });
      setOpeningQty({});
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to post opening stock" });
    } finally {
      setSaving(false);
    }
  }

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingPos.filter((p) => {
      if (statusFilter !== "ALL" && p.status.toUpperCase() !== statusFilter) return false;
      if (q && !(p.poNumber || p.id).toLowerCase().includes(q) && !p.vendorName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pendingPos, search, statusFilter]);

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (statusFilter !== "ALL" && r.eventType !== statusFilter) return false;
      if (q && !r.itemName.toLowerCase().includes(q) && !r.vendorName.toLowerCase().includes(q) && !(r.notes || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [receipts, search, statusFilter]);

  const filteredLedgerItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledgerItems.filter((it) => {
      if (q && !it.itemName.toLowerCase().includes(q) && !it.vendorName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [ledgerItems, search]);

  const activeListCount =
    tab === "PENDING" ? filteredPending.length : tab === "HISTORY" ? filteredReceipts.length : filteredLedgerItems.length;
  const totalPages = Math.max(1, Math.ceil(activeListCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pagedPending = filteredPending.slice(pageStart, pageStart + pageSize);
  const pagedReceipts = filteredReceipts.slice(pageStart, pageStart + pageSize);
  const pagedLedgerItems = filteredLedgerItems.slice(pageStart, pageStart + pageSize);

  const pendingStatuses = useMemo(
    () => Array.from(new Set(pendingPos.map((p) => p.status.toUpperCase()))).sort(),
    [pendingPos],
  );
  const receiptTypes = useMemo(
    () => Array.from(new Set(receipts.map((r) => r.eventType))).sort(),
    [receipts],
  );

  if (!selected) return <StatusMessage tone="empty">Select a location to manage GRN &amp; Opening Stock.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="GRN" />

      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>Goods Receipt (GRN) &amp; Opening Stock</h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Receive Purchase Orders directly into the Inventory Ledger, view Spot Purchases, or set Day-1 Opening Stock.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.4rem" }}>
            {[
              { k: "PENDING" as const, l: `Pending POs (${pendingPos.length})` },
              { k: "HISTORY" as const, l: `Stock-In Log (${receipts.length})` },
              { k: "OPENING" as const, l: "Set Opening Stock" },
            ].map((t) => (
              <button key={t.k} type="button" className={`kalki-button ${tab === t.k ? "kalki-button--primary" : "kalki-button--secondary"}`} style={{ fontSize: "0.78rem", padding: "0.4rem 0.75rem" }} onClick={() => { setTab(t.k); setStatusFilter("ALL"); setCurrentPage(1); }}>
                {t.l}
              </button>
            ))}
          </div>
        </div>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      <FilterBar
        searchQuery={search}
        onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }}
        searchPlaceholder={tab === "PENDING" ? "Search PO number or vendor…" : tab === "HISTORY" ? "Search item, vendor, or notes…" : "Search item or vendor…"}
        filters={
          tab === "PENDING"
            ? [{
                key: "status",
                label: "PO Status",
                value: statusFilter,
                onChange: (val) => { setStatusFilter(val); setCurrentPage(1); },
                options: [{ label: "All Statuses", value: "ALL" }, ...pendingStatuses.map((s) => ({ label: s, value: s }))],
              }]
            : tab === "HISTORY"
            ? [{
                key: "type",
                label: "Event Type",
                value: statusFilter,
                onChange: (val) => { setStatusFilter(val); setCurrentPage(1); },
                options: [{ label: "All Types", value: "ALL" }, ...receiptTypes.map((t) => ({ label: t, value: t }))],
              }]
            : []
        }
        onResetFilters={() => { setSearch(""); setStatusFilter("ALL"); setCurrentPage(1); }}
      />

      {loading ? (
        <StatusMessage tone="loading">Loading GRN records…</StatusMessage>
      ) : tab === "PENDING" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          {filteredPending.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{pendingPos.length === 0 ? "No approved POs waiting to be received." : "No pending POs match your filters."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.83rem" }}>
                  <thead><tr><th>PO Number</th><th>Vendor</th><th>Amount</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
                  <tbody>
                    {pagedPending.map((p) => (
                      <tr key={p.id}>
                        <td><strong>{p.poNumber || p.id.slice(0, 8)}</strong></td>
                        <td>{p.vendorName}</td>
                        <td>₹{Number(p.totalAmount || 0).toLocaleString("en-IN")}</td>
                        <td><span style={{ fontWeight: 700, fontSize: "0.74rem", color: "#2563eb" }}>{p.status.toUpperCase()}</span></td>
                        <td>{new Date(p.createdAt).toLocaleDateString("en-IN")}</td>
                        <td>
                          <Link href={`/purchasing/receive/${p.id}${qs}`} className="kalki-button kalki-button--primary" style={{ textDecoration: "none", fontSize: "0.76rem", padding: "0.3rem 0.7rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                            <PackageCheck size={13} /> Receive GRN
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination totalItems={filteredPending.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="POs" />
            </>
          )}
        </div>
      ) : tab === "HISTORY" ? (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          {filteredReceipts.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{receipts.length === 0 ? "No stock receipts or opening stock recorded yet." : "No receipts match your filters."}</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                  <thead><tr><th>Date</th><th>Item</th><th>Vendor</th><th>Type / Source</th><th>Qty In</th><th>Unit Cost</th><th>Balance</th><th>Notes</th></tr></thead>
                  <tbody>
                    {pagedReceipts.map((r) => (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{new Date(r.recordedAt).toLocaleDateString("en-IN")}</td>
                        <td><strong>{r.itemName}</strong></td>
                        <td style={{ color: "#64748b" }}>{r.vendorName}</td>
                        <td>{r.eventType} <span style={{ fontSize: "0.72rem", color: "#64748b" }}>({r.sourceType || "—"})</span></td>
                        <td style={{ color: "#059669", fontWeight: 700 }}>+{Number(r.quantityChange)} {r.unitOfMeasure}</td>
                        <td>{r.unitCost ? `₹${Number(r.unitCost).toFixed(2)}` : "—"}</td>
                        <td><strong>{Number(r.balanceAfter)}</strong></td>
                        <td style={{ color: "#64748b" }}>{r.notes || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination totalItems={filteredReceipts.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="receipts" />
            </>
          )}
        </div>
      ) : (
        <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.9rem 1rem", borderBottom: "1px solid #e2e8f0", flexWrap: "wrap", gap: "0.5rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Bulk Opening Stock Entry</h3>
              <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>Sets the starting balance for each entered item (entered values stay saved when changing pages).</p>
            </div>
            <button type="button" className="kalki-button kalki-button--primary" disabled={saving} onClick={() => void handlePostOpening()} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <PackagePlus size={14} /> {saving ? "Posting…" : "Post Opening Stock"}
            </button>
          </div>
          {filteredLedgerItems.length === 0 ? (
            <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No items match your search.</StatusMessage></div>
          ) : (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                  <thead><tr><th>Item</th><th>Vendor</th><th>Current</th><th>Opening Qty</th><th>Unit Cost (₹)</th></tr></thead>
                  <tbody>
                    {pagedLedgerItems.map((it) => (
                      <tr key={it.id}>
                        <td><strong>{it.itemName}</strong></td>
                        <td style={{ color: "#64748b" }}>{it.vendorName}</td>
                        <td>{it.currentBalance} {it.unitOfMeasure}</td>
                        <td style={{ width: "130px" }}>
                          <input type="number" min="0" step="any" className="kalki-input" placeholder="e.g. 25" value={openingQty[it.id] ?? ""} onChange={(e) => setOpeningQty((p) => ({ ...p, [it.id]: e.target.value }))} style={{ padding: "0.3rem 0.45rem" }} />
                        </td>
                        <td style={{ width: "130px" }}>
                          <input type="number" min="0" step="0.01" className="kalki-input" placeholder={String(it.effectiveRate || "")} value={openingCost[it.id] ?? ""} onChange={(e) => setOpeningCost((p) => ({ ...p, [it.id]: e.target.value }))} style={{ padding: "0.3rem 0.45rem" }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination totalItems={filteredLedgerItems.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="items" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
