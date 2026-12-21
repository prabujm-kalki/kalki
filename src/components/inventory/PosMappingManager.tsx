"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChefHat, CupSoda, Plus, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type MappingRow = {
  id: string;
  externalItemId: string | null;
  externalTitle: string;
  productGroupName: string | null;
  internalItemId: string | null;
  internalItemName: string | null;
  internalItemUnit: string | null;
  vendorItemId: string | null;
  stockMode: "UNMAPPED" | "RECIPE" | "DIRECT" | "NONE";
  suggestedMode: "UNMAPPED" | "RECIPE" | "DIRECT" | "NONE";
  isManual: boolean;
  lastPrice: number | null;
  soldQty30d: number;
  hasRecipe: boolean;
  recipeName: string | null;
  linkedVendorItem: { id: string; vendorName: string; unitOfMeasure: string; lastRate: number | null } | null;
};

type VendorOption = { id: string; name: string };
type SimilarMatch = { id: string; externalTitle: string; stockMode: string; score: number };

export function PosMappingManager() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const [rows, setRows] = useState<MappingRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, unmapped: 0, recipe: 0, direct: 0, none: 0 });
  const [groups, setGroups] = useState<string[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [modeFilter, setModeFilter] = useState("ALL");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Manual dish modal
  const [showManual, setShowManual] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualGroup, setManualGroup] = useState("Food");
  const [manualMode, setManualMode] = useState<"RECIPE" | "DIRECT" | "NONE">("RECIPE");
  const [manualPrice, setManualPrice] = useState("");
  const [manualUnit, setManualUnit] = useState("NOS");
  const [manualVendorId, setManualVendorId] = useState("");
  const [manualPackUnit, setManualPackUnit] = useState("");
  const [manualPackConv, setManualPackConv] = useState("");
  const [similarMatches, setSimilarMatches] = useState<SimilarMatch[]>([]);
  const [savingManual, setSavingManual] = useState(false);

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        stockMode: modeFilter,
        group: groupFilter,
        search,
      });
      const [mapRes, vRes] = await Promise.all([
        apiGet<{ mappings: MappingRow[]; counts: typeof counts; groups: string[] }>(
          `/api/inventory/mapping?${q.toString()}`,
        ),
        apiGet<{ items: VendorOption[] }>(
          `/api/vendors?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
        ).catch(() => ({ items: [] })),
      ]);
      setRows(mapRes.mappings ?? []);
      setCounts(mapRes.counts ?? { total: 0, unmapped: 0, recipe: 0, direct: 0, none: 0 });
      setGroups(mapRes.groups ?? []);
      setVendors(vRes.items ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load mappings" });
    } finally {
      setLoading(false);
    }
  }, [selected, modeFilter, groupFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Live fuzzy similarity check for manual dish creation
  useEffect(() => {
    if (!selected || !showManual || manualTitle.trim().length < 3) {
      setSimilarMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      apiGet<{ similar: SimilarMatch[] }>(
        `/api/inventory/mapping?organizationId=${selected.organizationId}&checkSimilar=${encodeURIComponent(manualTitle)}`,
      )
        .then((r) => setSimilarMatches(r.similar ?? []))
        .catch(() => setSimilarMatches([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [selected, showManual, manualTitle]);

  async function handleSyncTMBill() {
    if (!selected) return;
    setSyncing(true);
    setMessage(null);
    try {
      const res = await apiSend<{ summary: { discovered: number; inserted: number; autoPromotedManual: number } }>(
        "/api/inventory/mapping",
        "POST",
        {
          action: "SYNC_TMBILL",
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          applyOrgWide: true,
        },
      );
      const s = res.summary;
      setMessage({
        tone: "success",
        text: `Synced TM Bill catalog: ${s.discovered} unique dishes (${s.inserted} new, ${s.autoPromotedManual} manual matched).`,
      });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "TM Bill sync failed" });
    } finally {
      setSyncing(false);
    }
  }

  async function handleAutoIgnoreCharges() {
    if (!selected) return;
    setMessage(null);
    try {
      const res = await apiSend<{ appliedCount: number }>("/api/inventory/mapping", "POST", {
        action: "AUTO_APPLY_SUGGESTIONS",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        onlyNoneCharges: true,
      });
      setMessage({ tone: "success", text: `Marked ${res.appliedCount} charge/advance line(s) as Non-Stock (Ignored).` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Auto-ignore failed" });
    }
  }

  async function handleModeChange(row: MappingRow, nextMode: "UNMAPPED" | "RECIPE" | "DIRECT" | "NONE") {
    if (!selected) return;
    try {
      await apiSend("/api/inventory/mapping", "POST", {
        action: "UPDATE_MAPPING",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        mappingId: row.id,
        stockMode: nextMode,
        createMasterItemIfMissing: true,
        unitOfMeasure: nextMode === "DIRECT" ? "Bottle" : "NOS",
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, stockMode: nextMode } : r)));
      void loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to update mode" });
    }
  }

  async function handleBulkSet(nextMode: "RECIPE" | "DIRECT" | "NONE") {
    if (!selected || selectedIds.length === 0) return;
    try {
      await apiSend("/api/inventory/mapping", "POST", {
        action: "BULK_SET_MODE",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        mappingIds: selectedIds,
        stockMode: nextMode,
      });
      setMessage({ tone: "success", text: `Updated ${selectedIds.length} dish(es) to ${nextMode}.` });
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Bulk update failed" });
    }
  }

  async function handleCreateManual(e: FormEvent) {
    e.preventDefault();
    if (!selected || !manualTitle.trim()) return;
    setSavingManual(true);
    setMessage(null);
    try {
      await apiSend("/api/inventory/mapping", "POST", {
        action: "CREATE_MANUAL",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        applyOrgWide: true,
        externalTitle: manualTitle.trim(),
        productGroupName: manualGroup.trim() || "Manual",
        stockMode: manualMode,
        price: Number(manualPrice || 0),
        unit: manualUnit || "NOS",
        vendorId: manualMode === "DIRECT" && manualVendorId ? manualVendorId : null,
        purchaseUnit: manualPackUnit || null,
        purchaseUnitConversion: manualPackConv ? Number(manualPackConv) : null,
      });
      setShowManual(false);
      setManualTitle("");
      setManualPrice("");
      setMessage({ tone: "success", text: `Created manual dish "${manualTitle.trim()}" (${manualMode}).` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to create dish" });
    } finally {
      setSavingManual(false);
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to configure TM Bill dish mappings.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="MAPPING" counts={{ unmapped: counts.unmapped }} />

      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>TM Bill Dish &amp; Stock Mapping</h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Classify every sold dish as <strong>Recipe (BOM)</strong>, <strong>Direct Resale (1:1)</strong>, or <strong>Ignore (Non-Stock)</strong>.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => void handleAutoIgnoreCharges()} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem" }}>
              <Sparkles size={14} /> Ignore Charges
            </button>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => setShowManual(true)} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem" }}>
              <Plus size={14} /> Add Manual Dish
            </button>
            <button type="button" className="kalki-button kalki-button--primary" disabled={syncing} onClick={() => void handleSyncTMBill()} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem" }}>
              <RefreshCw size={14} /> {syncing ? "Syncing…" : "Sync from TM Bill"}
            </button>
          </div>
        </div>

        {/* Mode Summary Chips */}
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
          {[
            { key: "ALL", label: `All (${counts.total})`, bg: "#f8fafc", color: "#0f172a" },
            { key: "UNMAPPED", label: `Unmapped (${counts.unmapped})`, bg: "#fef2f2", color: "#b91c1c" },
            { key: "RECIPE", label: `Recipe / BOM (${counts.recipe})`, bg: "#eff6ff", color: "#1d4ed8" },
            { key: "DIRECT", label: `Direct Resale 1:1 (${counts.direct})`, bg: "#ecfdf5", color: "#047857" },
            { key: "NONE", label: `Ignored (${counts.none})`, bg: "#f1f5f9", color: "#475569" },
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setModeFilter(pill.key)}
              style={{
                padding: "0.35rem 0.8rem",
                borderRadius: "999px",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
                border: modeFilter === pill.key ? "2px solid #0f172a" : "1px solid #e2e8f0",
                background: pill.bg,
                color: pill.color,
              }}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      {/* Manual Dish Entry Card */}
      {showManual && (
        <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleCreateManual(e)} style={{ border: "2px solid #0f172a", position: "relative" }}>
          <button type="button" onClick={() => setShowManual(false)} style={{ position: "absolute", top: "0.85rem", right: "0.85rem", background: "none", border: "none", cursor: "pointer" }}><X size={18} /></button>
          <h3 style={{ margin: "0 0 0.25rem 0" }}>Add Dish Manually (Exact TM Bill Name)</h3>
          <p style={{ margin: "0 0 0.75rem 0", fontSize: "0.8rem", color: "#64748b" }}>
            When TM Bill later syncs this dish name, it automatically links to your recipe or 1:1 stock item.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Exact TM Bill Name *
              <input className="kalki-input" required value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} placeholder="e.g. Chicken Fried Rice" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Tracking Mode *
              <select className="kalki-select" value={manualMode} onChange={(e) => setManualMode(e.target.value as any)}>
                <option value="RECIPE">Track A — Recipe / BOM (Prepared Dish)</option>
                <option value="DIRECT">Track B — Direct Resale (1:1 Stock)</option>
                <option value="NONE">Track C — Non-Stock / Charge</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Category / Group
              <input className="kalki-input" value={manualGroup} onChange={(e) => setManualGroup(e.target.value)} placeholder="Food / Beverages" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Selling Price (₹)
              <input className="kalki-input" type="number" step="0.01" value={manualPrice} onChange={(e) => setManualPrice(e.target.value)} placeholder="0" />
            </label>
            {manualMode === "DIRECT" && (
              <>
                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                  Selling / Stock Unit
                  <select className="kalki-select" value={manualUnit} onChange={(e) => setManualUnit(e.target.value)}>
                    <option value="Bottle">Bottle</option>
                    <option value="pcs">pcs</option>
                    <option value="Cup">Cup</option>
                    <option value="Packet">Packet</option>
                    <option value="Box">Box</option>
                    <option value="Can">Can</option>
                  </select>
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                  Supplier / Vendor
                  <select className="kalki-select" value={manualVendorId} onChange={(e) => setManualVendorId(e.target.value)}>
                    <option value="">Link later in Direct Resale…</option>
                    {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                  Purchase Pack (Optional)
                  <input className="kalki-input" value={manualPackUnit} onChange={(e) => setManualPackUnit(e.target.value)} placeholder="e.g. Crate" />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                  Units per Pack
                  <input className="kalki-input" type="number" value={manualPackConv} onChange={(e) => setManualPackConv(e.target.value)} placeholder="e.g. 24" />
                </label>
              </>
            )}
          </div>
          {similarMatches.length > 0 && (
            <div style={{ marginTop: "0.7rem", padding: "0.6rem 0.8rem", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: "8px", fontSize: "0.8rem" }}>
              <strong style={{ color: "#92400e" }}>Similar TM Bill dishes already exist:</strong>{" "}
              {similarMatches.map((s) => `${s.externalTitle} (${Math.round(s.score * 100)}%)`).join(" · ")}
            </div>
          )}
          <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => setShowManual(false)}>Cancel</button>
            <button type="submit" className="kalki-button kalki-button--primary" disabled={savingManual}>{savingManual ? "Saving…" : "Save Dish"}</button>
          </div>
        </form>
      )}

      {/* Search + Group + Bulk Toolbar */}
      <div className="kalki-card kalki-card--p-sm" style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", flex: 1 }}>
          <div style={{ position: "relative", minWidth: "220px", flex: "1 1 220px", maxWidth: "360px" }}>
            <Search size={15} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input className="kalki-input" style={{ paddingLeft: "32px", width: "100%" }} placeholder="Search dish name or ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="kalki-select" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} style={{ minWidth: "160px" }}>
            <option value="ALL">All Groups</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>

        {selectedIds.length > 0 && (
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>{selectedIds.length} selected:</span>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.6rem" }} onClick={() => void handleBulkSet("RECIPE")}>Recipe</button>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.6rem" }} onClick={() => void handleBulkSet("DIRECT")}>Direct 1:1</button>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.6rem" }} onClick={() => void handleBulkSet("NONE")}>Ignore</button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading TM Bill dishes…</StatusMessage></div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No dishes found. Click &quot;Sync from TM Bill&quot; to pull your menu catalog.</StatusMessage></div>
        ) : (
          <table className="kalki-table" style={{ width: "100%", fontSize: "0.83rem" }}>
            <thead>
              <tr>
                <th style={{ width: "36px" }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.length === rows.length && rows.length > 0}
                    onChange={(e) => setSelectedIds(e.target.checked ? rows.map((r) => r.id) : [])}
                  />
                </th>
                <th>TM Bill Dish Name</th>
                <th>Group</th>
                <th>30d Sold</th>
                <th>Price</th>
                <th>Tracking Mode</th>
                <th>Status / Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 150).map((r) => (
                <tr key={r.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(r.id)}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id),
                        )
                      }
                    />
                  </td>
                  <td>
                    <strong style={{ color: "#0f172a" }}>{r.externalTitle}</strong>
                    <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                      {r.isManual ? "Manual Entry" : `TM ID: ${r.externalItemId || "—"}`}
                      {r.stockMode === "UNMAPPED" && r.suggestedMode !== "UNMAPPED" && (
                        <span style={{ marginLeft: "6px", color: "#2563eb", fontWeight: 600 }}>
                          • Suggested: {r.suggestedMode}
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ color: "#64748b" }}>{r.productGroupName || "—"}</td>
                  <td><strong>{r.soldQty30d}</strong></td>
                  <td>{r.lastPrice !== null ? `₹${r.lastPrice}` : "—"}</td>
                  <td>
                    <select
                      className="kalki-select"
                      value={r.stockMode}
                      onChange={(e) => void handleModeChange(r, e.target.value as any)}
                      style={{
                        fontSize: "0.78rem",
                        padding: "0.3rem 0.5rem",
                        fontWeight: 600,
                        background:
                          r.stockMode === "RECIPE"
                            ? "#eff6ff"
                            : r.stockMode === "DIRECT"
                            ? "#ecfdf5"
                            : r.stockMode === "NONE"
                            ? "#f1f5f9"
                            : "#fef2f2",
                      }}
                    >
                      <option value="UNMAPPED">Unmapped</option>
                      <option value="RECIPE">Recipe / BOM (A)</option>
                      <option value="DIRECT">Direct Resale 1:1 (B)</option>
                      <option value="NONE">Ignore / Non-Stock (C)</option>
                    </select>
                  </td>
                  <td>
                    {r.stockMode === "RECIPE" ? (
                      <Link
                        href={`/inventory/recipes${qs}${qs ? "&" : "?"}sellableItemId=${r.internalItemId || ""}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          color: r.hasRecipe ? "#059669" : "#d97706",
                          textDecoration: "none",
                        }}
                      >
                        <ChefHat size={14} /> {r.hasRecipe ? `Configured (${r.recipeName})` : "Build Recipe →"}
                      </Link>
                    ) : r.stockMode === "DIRECT" ? (
                      <Link
                        href={`/inventory/resale${qs}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          color: r.linkedVendorItem ? "#059669" : "#d97706",
                          textDecoration: "none",
                        }}
                      >
                        <CupSoda size={14} /> {r.linkedVendorItem ? `${r.linkedVendorItem.vendorName}` : "Link Vendor →"}
                      </Link>
                    ) : r.stockMode === "NONE" ? (
                      <span style={{ fontSize: "0.76rem", color: "#64748b" }}>Skipped on sales</span>
                    ) : (
                      <span style={{ fontSize: "0.76rem", color: "#b91c1c" }}>Select mode</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > 150 && (
          <div style={{ padding: "0.75rem 1rem", fontSize: "0.78rem", color: "#64748b", borderTop: "1px solid #e2e8f0" }}>
            Showing top 150 of {rows.length} dishes (sorted by 30-day sales volume). Use search or group filter to narrow.
          </div>
        )}
      </div>
    </div>
  );
}
