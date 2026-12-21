"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { CupSoda, Link2, X } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type ResaleRow = {
  mappingId: string;
  externalTitle: string;
  productGroupName: string | null;
  internalItemId: string | null;
  vendorItemId: string | null;
  vendorId: string | null;
  vendorName: string | null;
  unit: string | null;
  purchaseUnit: string | null;
  purchaseUnitConversion: string | null;
  sellingPrice: number;
  purchaseCost: number;
  soldQty30d: number;
  currentBalance: number;
  receiptToday: number;
  soldToday: number;
  minimumStock: number;
  normalQuantity: number;
  isLinkedToVendor: boolean;
  isLowStock: boolean;
};

type VendorOption = { id: string; name: string };

export function DirectResaleManager() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const [rows, setRows] = useState<ResaleRow[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [businessDate, setBusinessDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ResaleRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [linkFilter, setLinkFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [vendorId, setVendorId] = useState("");
  const [unit, setUnit] = useState("Bottle");
  const [packUnit, setPackUnit] = useState("Crate");
  const [packConv, setPackConv] = useState("24");
  const [cost, setCost] = useState("");
  const [minStock, setMinStock] = useState("12");
  const [targetStock, setTargetStock] = useState("48");

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const res = await apiGet<{ businessDate: string; items: ResaleRow[]; vendors: VendorOption[] }>(
        `/api/inventory/resale?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
      );
      setBusinessDate(res.businessDate);
      setRows(res.items ?? []);
      setVendors(res.vendors ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load direct resale items" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openConfig(row: ResaleRow) {
    setEditing(row);
    setVendorId(row.vendorId || vendors[0]?.id || "");
    setUnit(row.unit || "Bottle");
    setPackUnit(row.purchaseUnit || "");
    setPackConv(row.purchaseUnitConversion || "");
    setCost(row.purchaseCost > 0 ? String(row.purchaseCost) : "");
    setMinStock(String(row.minimumStock || 10));
    setTargetStock(String(row.normalQuantity || 30));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected || !editing || !vendorId) return;
    setSaving(true);
    setMessage(null);
    try {
      await apiSend("/api/inventory/resale", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        mappingId: editing.mappingId,
        vendorId,
        unitOfMeasure: unit,
        purchaseUnit: packUnit || null,
        purchaseUnitConversion: packConv ? Number(packConv) : null,
        purchaseCost: cost ? Number(cost) : null,
        minimumStock: minStock ? Number(minStock) : 0,
        normalQuantity: targetStock ? Number(targetStock) : 0,
      });
      setEditing(null);
      setMessage({ tone: "success", text: `Linked "${editing.externalTitle}" for 1:1 purchase & auto-deduction.` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to save link" });
    } finally {
      setSaving(false);
    }
  }

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (linkFilter === "LINKED" && !r.isLinkedToVendor) return false;
      if (linkFilter === "UNLINKED" && r.isLinkedToVendor) return false;
      if (stockFilter === "LOW" && !r.isLowStock) return false;
      if (stockFilter === "HEALTHY" && r.isLowStock) return false;
      if (q) {
        const hit =
          r.externalTitle.toLowerCase().includes(q) ||
          (r.vendorName || "").toLowerCase().includes(q) ||
          (r.productGroupName || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, search, linkFilter, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  if (!selected) return <StatusMessage tone="empty">Select a location to manage direct resale stock.</StatusMessage>;

  const unlinked = rows.filter((r) => !r.isLinkedToVendor).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="RESALE" />

      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>Direct Resale Items (1:1 Stock)</h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Goli Soda, Water Bottles, Ice Creams &amp; Cold Drinks — no recipe needed. Increases on purchase, deducts 1:1 on TM Bill sale. · <strong>{businessDate}</strong>
            </p>
          </div>
          <Link href={`/inventory/mapping${qs}`} className="kalki-button kalki-button--secondary" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
            + Add from TM Bill Mapping
          </Link>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.65rem", marginTop: "0.85rem" }}>
          <div style={{ padding: "0.65rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Total Direct SKUs</div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800 }}>{rows.length}</div>
          </div>
          <div style={{ padding: "0.65rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Needs Vendor Link</div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, color: unlinked > 0 ? "#d97706" : "#059669" }}>{unlinked}</div>
          </div>
          <div style={{ padding: "0.65rem 0.85rem", border: "1px solid #e2e8f0", borderRadius: "8px" }}>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Low Stock</div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "#dc2626" }}>{rows.filter((r) => r.isLowStock).length}</div>
          </div>
        </div>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      {editing && (
        <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleSave(e)} style={{ border: "2px solid #059669", position: "relative" }}>
          <button type="button" onClick={() => setEditing(null)} style={{ position: "absolute", top: "0.85rem", right: "0.85rem", background: "none", border: "none", cursor: "pointer" }}><X size={18} /></button>
          <h3 style={{ margin: "0 0 0.75rem 0" }}>Configure 1:1 Stock — {editing.externalTitle}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Supplier / Vendor *
              <select className="kalki-select" required value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">Select vendor…</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Selling / Count Unit
              <select className="kalki-select" value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="Bottle">Bottle</option>
                <option value="pcs">pcs</option>
                <option value="Cup">Cup</option>
                <option value="Can">Can</option>
                <option value="Packet">Packet</option>
                <option value="Box">Box</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Buy Pack Unit (Optional)
              <input className="kalki-input" value={packUnit} onChange={(e) => setPackUnit(e.target.value)} placeholder="e.g. Crate" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Units per Pack
              <input className="kalki-input" type="number" value={packConv} onChange={(e) => setPackConv(e.target.value)} placeholder="e.g. 24" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Cost per Unit (₹)
              <input className="kalki-input" type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="e.g. 15" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Min Stock Alert
              <input className="kalki-input" type="number" value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Target Par Stock
              <input className="kalki-input" type="number" value={targetStock} onChange={(e) => setTargetStock(e.target.value)} />
            </label>
          </div>
          <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="kalki-button kalki-button--primary" disabled={saving}>{saving ? "Saving…" : "Save 1:1 Setup"}</button>
          </div>
        </form>
      )}

      <FilterBar
        searchQuery={search}
        onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }}
        searchPlaceholder="Search item, vendor, or group…"
        filters={[
          {
            key: "link",
            label: "Vendor Link",
            value: linkFilter,
            onChange: (val) => { setLinkFilter(val); setCurrentPage(1); },
            options: [
              { label: "All Items", value: "ALL" },
              { label: "Needs Link", value: "UNLINKED" },
              { label: "Linked", value: "LINKED" },
            ],
          },
          {
            key: "stock",
            label: "Stock Status",
            value: stockFilter,
            onChange: (val) => { setStockFilter(val); setCurrentPage(1); },
            options: [
              { label: "All Stock", value: "ALL" },
              { label: "Low Stock", value: "LOW" },
              { label: "Healthy", value: "HEALTHY" },
            ],
          },
        ]}
        onResetFilters={() => { setSearch(""); setLinkFilter("ALL"); setStockFilter("ALL"); setCurrentPage(1); }}
      />

      <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading direct resale items…</StatusMessage></div>
        ) : filteredRows.length === 0 ? (
          <div style={{ padding: "1.5rem" }}>
            <StatusMessage tone="empty">
              {rows.length === 0 ? (
                <>No items marked as Direct Resale yet. Go to <strong>TM Bill Mapping</strong> and switch items like <em>Goli Soda</em>, <em>Water Bottle</em>, and <em>Ice Cream</em> to <strong>Direct Resale 1:1 (B)</strong>.</>
              ) : (
                "No direct resale items match your filters."
              )}
            </StatusMessage>
          </div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.83rem" }}>
                <thead>
                  <tr>
                    <th>Item (TM Bill)</th>
                    <th>Vendor &amp; Pack</th>
                    <th>Cost / Sell</th>
                    <th>Today In / Sold</th>
                    <th>Live Balance</th>
                    <th>Min / Target</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((r) => (
                    <tr key={r.mappingId}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                          <CupSoda size={14} color="#059669" />
                          <strong>{r.externalTitle}</strong>
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "#64748b" }}>30d sold: {r.soldQty30d}</div>
                      </td>
                      <td>
                        {r.isLinkedToVendor ? (
                          <div>
                            <span style={{ fontWeight: 600 }}>{r.vendorName}</span>
                            {r.purchaseUnit && r.purchaseUnitConversion ? (
                              <div style={{ fontSize: "0.72rem", color: "#64748b" }}>1 {r.purchaseUnit} = {r.purchaseUnitConversion} {r.unit}</div>
                            ) : null}
                          </div>
                        ) : (
                          <span style={{ color: "#b45309", fontWeight: 700, fontSize: "0.76rem" }}>Not linked</span>
                        )}
                      </td>
                      <td>
                        ₹{r.purchaseCost} / <strong>₹{r.sellingPrice}</strong>
                      </td>
                      <td>
                        <span style={{ color: "#059669", fontWeight: 600 }}>+{r.receiptToday}</span>
                        {" / "}
                        <span style={{ color: "#dc2626", fontWeight: 600 }}>−{r.soldToday}</span>
                      </td>
                      <td>
                        <strong style={{ color: r.isLowStock ? "#dc2626" : "#0f172a" }}>
                          {r.currentBalance} {r.unit || ""}
                        </strong>
                      </td>
                      <td style={{ color: "#64748b" }}>{r.minimumStock} / {r.normalQuantity}</td>
                      <td>
                        <button type="button" className="kalki-button kalki-button--secondary" onClick={() => openConfig(r)} style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                          <Link2 size={13} /> {r.isLinkedToVendor ? "Edit" : "Link Vendor"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filteredRows.length}
              currentPage={safePage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="items"
            />
          </>
        )}
      </div>
    </div>
  );
}
