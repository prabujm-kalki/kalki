"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ChefHat, CupSoda, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";
import { RecipeBuilderDrawer } from "./RecipeBuilderDrawer";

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

type DisplayMappingRow = MappingRow & {
  mappingIds: string[];
  externalItemIds: string[];
  idBreakdown: string;
  priceDisplay: string;
  hasMixedModes: boolean;
};

const NOISY_GROUPS = new Set(["", "recommended", "favourite", "favorite", "null", "undefined"]);

function normalizeDishKey(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

function pickBestGroup(names: Array<string | null>): string | null {
  const clean = names.map((n) => (n || "").trim()).filter(Boolean);
  if (clean.length === 0) return null;
  const preferred = clean.filter((n) => !NOISY_GROUPS.has(n.toLowerCase()));
  return preferred[0] ?? clean[0];
}

export function PosMappingManager() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const [rows, setRows] = useState<MappingRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, unmapped: 0, recipe: 0, direct: 0, none: 0 });
  const [groups, setGroups] = useState<string[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [viewMode, setViewMode] = useState<"GROUPED" | "ALL_IDS">("GROUPED");
  const [modeFilter, setModeFilter] = useState("ALL");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [suggestionFilter, setSuggestionFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<"SOLD_DESC" | "NAME_ASC" | "PRICE_DESC" | "PRICE_ASC">("SOLD_DESC");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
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
  const [recipeTarget, setRecipeTarget] = useState<{ sellableItemId: string | null; dishTitle: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        stockMode: "ALL",
        group: "ALL",
        search: "",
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
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const displayRows = useMemo<DisplayMappingRow[]>(() => {
    if (viewMode === "ALL_IDS") {
      return rows.map((r) => ({
        ...r,
        productGroupName: pickBestGroup([r.productGroupName]),
        mappingIds: [r.id],
        externalItemIds: r.externalItemId ? [r.externalItemId] : [],
        idBreakdown: r.isManual
          ? "Manual Entry"
          : `TM ID: ${r.externalItemId || "—"}`,
        priceDisplay: r.lastPrice !== null ? `₹${r.lastPrice}` : "—",
        hasMixedModes: false,
      }));
    }

    const buckets = new Map<string, MappingRow[]>();
    for (const r of rows) {
      const key = r.internalItemId || normalizeDishKey(r.externalTitle);
      const list = buckets.get(key) ?? [];
      list.push(r);
      buckets.set(key, list);
    }

    const grouped: DisplayMappingRow[] = [];
    for (const list of buckets.values()) {
      const sorted = [...list].sort(
        (a, b) => (b.soldQty30d ?? 0) - (a.soldQty30d ?? 0),
      );
      const primary = sorted[0];
      const modes = new Set(list.map((r) => r.stockMode));
      const nonZeroPrices = list
        .map((r) => r.lastPrice)
        .filter((p): p is number => p !== null && p > 0);
      const minPrice = nonZeroPrices.length ? Math.min(...nonZeroPrices) : null;
      const maxPrice = nonZeroPrices.length ? Math.max(...nonZeroPrices) : null;
      const extIds = Array.from(
        new Set(list.map((r) => r.externalItemId).filter((v): v is string => Boolean(v))),
      );
      const bestGroup = pickBestGroup(sorted.map((r) => r.productGroupName));
      const totalSold = list.reduce((sum, r) => sum + Number(r.soldQty30d || 0), 0);
      const withRecipe = list.find((r) => r.hasRecipe);
      const withVendor = list.find((r) => r.linkedVendorItem);
      const suggested =
        primary.stockMode === "UNMAPPED"
          ? list.find((r) => r.suggestedMode !== "UNMAPPED")?.suggestedMode ?? "UNMAPPED"
          : primary.stockMode;

      grouped.push({
        ...primary,
        productGroupName: bestGroup,
        soldQty30d: Number(totalSold.toFixed(3)),
        lastPrice: maxPrice ?? primary.lastPrice,
        suggestedMode: suggested,
        hasRecipe: Boolean(withRecipe),
        recipeName: withRecipe?.recipeName ?? primary.recipeName,
        linkedVendorItem: withVendor?.linkedVendorItem ?? primary.linkedVendorItem,
        isManual: list.every((r) => r.isManual),
        mappingIds: list.map((r) => r.id),
        externalItemIds: extIds,
        idBreakdown: sorted
          .map(
            (r) =>
              `${r.externalItemId || "Manual"} (${r.productGroupName || "—"}, 30d: ${r.soldQty30d}, ${r.stockMode})`,
          )
          .join("\n"),
        priceDisplay:
          minPrice === null
            ? "—"
            : minPrice === maxPrice
            ? `₹${minPrice}`
            : `₹${minPrice}–₹${maxPrice}`,
        hasMixedModes: modes.size > 1,
      });
    }
    return grouped;
  }, [rows, viewMode]);

  const activeCounts = useMemo(() => {
    if (viewMode === "ALL_IDS") return counts;
    return {
      total: displayRows.length,
      unmapped: displayRows.filter((r) => r.stockMode === "UNMAPPED").length,
      recipe: displayRows.filter((r) => r.stockMode === "RECIPE").length,
      direct: displayRows.filter((r) => r.stockMode === "DIRECT").length,
      none: displayRows.filter((r) => r.stockMode === "NONE").length,
    };
  }, [viewMode, counts, displayRows]);

  const activeGroups = useMemo(() => {
    const src = viewMode === "GROUPED" ? displayRows : rows;
    return Array.from(
      new Set(src.map((r) => r.productGroupName).filter(Boolean) as string[]),
    ).sort();
  }, [viewMode, displayRows, rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = displayRows.filter((r) => {
      if (modeFilter !== "ALL" && r.stockMode !== modeFilter) return false;
      if (groupFilter !== "ALL" && (r.productGroupName || "") !== groupFilter) return false;
      if (suggestionFilter === "HAS_SUGGESTION" && r.suggestedMode === "UNMAPPED") return false;
      if (suggestionFilter === "DIRECT" && r.suggestedMode !== "DIRECT") return false;
      if (suggestionFilter === "NONE" && r.suggestedMode !== "NONE") return false;
      if (q) {
        const matchTitle = r.externalTitle.toLowerCase().includes(q);
        const matchId = r.externalItemIds.some((id) => id.toLowerCase().includes(q));
        const matchGroup = (r.productGroupName || "").toLowerCase().includes(q);
        if (!matchTitle && !matchId && !matchGroup) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "NAME_ASC") return a.externalTitle.localeCompare(b.externalTitle);
      if (sortBy === "PRICE_DESC") return (b.lastPrice ?? 0) - (a.lastPrice ?? 0);
      if (sortBy === "PRICE_ASC") return (a.lastPrice ?? 0) - (b.lastPrice ?? 0);
      return (b.soldQty30d ?? 0) - (a.soldQty30d ?? 0) || a.externalTitle.localeCompare(b.externalTitle);
    });
  }, [displayRows, modeFilter, groupFilter, suggestionFilter, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const allPageSelected =
    pagedRows.length > 0 &&
    pagedRows.every((r) => r.mappingIds.every((id) => selectedIds.includes(id)));

  function togglePageSelection(checked: boolean) {
    const pageIds = pagedRows.flatMap((r) => r.mappingIds);
    setSelectedIds((prev) => {
      if (checked) return Array.from(new Set([...prev, ...pageIds]));
      const pageSet = new Set(pageIds);
      return prev.filter((id) => !pageSet.has(id));
    });
  }

  function resetAllFilters() {
    setModeFilter("ALL");
    setGroupFilter("ALL");
    setSuggestionFilter("ALL");
    setSortBy("SOLD_DESC");
    setSearch("");
    setCurrentPage(1);
  }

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

  async function handleModeChange(row: DisplayMappingRow, nextMode: "UNMAPPED" | "RECIPE" | "DIRECT" | "NONE") {
    if (!selected) return;
    try {
      if (row.mappingIds.length > 1) {
        await apiSend("/api/inventory/mapping", "POST", {
          action: "BULK_SET_MODE",
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          mappingIds: row.mappingIds,
          stockMode: nextMode,
        });
      } else {
        await apiSend("/api/inventory/mapping", "POST", {
          action: "UPDATE_MAPPING",
          organizationId: selected.organizationId,
          locationId: selected.locationId,
          mappingId: row.id,
          stockMode: nextMode,
          createMasterItemIfMissing: true,
          unitOfMeasure: nextMode === "DIRECT" ? "Bottle" : "NOS",
        });
      }
      const idSet = new Set(row.mappingIds);
      setRows((prev) => prev.map((r) => (idSet.has(r.id) ? { ...r, stockMode: nextMode } : r)));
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
      <InventoryNav active="MAPPING" counts={{ unmapped: activeCounts.unmapped }} />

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
            { key: "ALL", label: `All (${activeCounts.total})`, bg: "#f8fafc", color: "#0f172a" },
            { key: "UNMAPPED", label: `Unmapped (${activeCounts.unmapped})`, bg: "#fef2f2", color: "#b91c1c" },
            { key: "RECIPE", label: `Recipe / BOM (${activeCounts.recipe})`, bg: "#eff6ff", color: "#1d4ed8" },
            { key: "DIRECT", label: `Direct Resale 1:1 (${activeCounts.direct})`, bg: "#ecfdf5", color: "#047857" },
            { key: "NONE", label: `Ignored (${activeCounts.none})`, bg: "#f1f5f9", color: "#475569" },
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => {
                setModeFilter(pill.key);
                setCurrentPage(1);
              }}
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

      {/* Standard Aligned Filter Bar */}
      <FilterBar
        searchQuery={search}
        onSearchChange={(val) => {
          setSearch(val);
          setCurrentPage(1);
        }}
        searchPlaceholder="Search dish name, group, or TM ID…"
        filters={[
          {
            key: "view",
            label: "View",
            value: viewMode,
            onChange: (val) => {
              setViewMode(val as "GROUPED" | "ALL_IDS");
              setGroupFilter("ALL");
              setSelectedIds([]);
              setCurrentPage(1);
            },
            options: [
              { label: `Grouped by Dish (${displayRows.length === rows.length && viewMode === "ALL_IDS" ? new Set(rows.map((r) => r.internalItemId || normalizeDishKey(r.externalTitle))).size : activeCounts.total})`, value: "GROUPED" },
              { label: `All TM IDs (${counts.total})`, value: "ALL_IDS" },
            ],
            minWidth: "175px",
          },
          {
            key: "group",
            label: "Group",
            value: groupFilter,
            onChange: (val) => {
              setGroupFilter(val);
              setCurrentPage(1);
            },
            options: [
              { label: `All Groups (${activeGroups.length})`, value: "ALL" },
              ...activeGroups.map((g) => ({ label: g, value: g })),
            ],
            minWidth: "155px",
          },
          {
            key: "mode",
            label: "Mode",
            value: modeFilter,
            onChange: (val) => {
              setModeFilter(val);
              setCurrentPage(1);
            },
            options: [
              { label: `All (${activeCounts.total})`, value: "ALL" },
              { label: `Unmapped (${activeCounts.unmapped})`, value: "UNMAPPED" },
              { label: `Recipe / BOM (${activeCounts.recipe})`, value: "RECIPE" },
              { label: `Direct Resale 1:1 (${activeCounts.direct})`, value: "DIRECT" },
              { label: `Ignored (${activeCounts.none})`, value: "NONE" },
            ],
            minWidth: "155px",
          },
          {
            key: "suggestion",
            label: "Suggestion",
            value: suggestionFilter,
            onChange: (val) => {
              setSuggestionFilter(val);
              setCurrentPage(1);
            },
            options: [
              { label: "All Dishes", value: "ALL" },
              { label: "Has Auto-Suggestion", value: "HAS_SUGGESTION" },
              { label: "Suggested: Direct 1:1", value: "DIRECT" },
              { label: "Suggested: Ignore", value: "NONE" },
            ],
            minWidth: "160px",
          },
          {
            key: "sort",
            label: "Sort By",
            value: sortBy,
            onChange: (val) => {
              setSortBy(val as typeof sortBy);
              setCurrentPage(1);
            },
            options: [
              { label: "30d Sold (High → Low)", value: "SOLD_DESC" },
              { label: "Dish Name (A → Z)", value: "NAME_ASC" },
              { label: "Price (High → Low)", value: "PRICE_DESC" },
              { label: "Price (Low → High)", value: "PRICE_ASC" },
            ],
            minWidth: "165px",
          },
        ]}
        hasActiveFilters={
          Boolean(search.trim()) ||
          groupFilter !== "ALL" ||
          modeFilter !== "ALL" ||
          suggestionFilter !== "ALL" ||
          sortBy !== "SOLD_DESC"
        }
        onResetFilters={resetAllFilters}
      />

      {selectedIds.length > 0 && (
        <div
          className="kalki-card kalki-card--p-sm"
          style={{
            display: "flex",
            gap: "0.55rem",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            background: "#eff6ff",
            borderColor: "#bfdbfe",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap", fontSize: "0.82rem" }}>
            <strong style={{ color: "#1e3a8a" }}>{selectedIds.length} TM Bill mapping(s) selected</strong>
            {selectedIds.length < filteredRows.flatMap((r) => r.mappingIds).length && (
              <button
                type="button"
                onClick={() => setSelectedIds(Array.from(new Set(filteredRows.flatMap((r) => r.mappingIds))))}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "#1d4ed8",
                  fontWeight: 700,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Select all {filteredRows.length} matching
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              style={{ background: "none", border: "none", padding: 0, color: "#475569", fontSize: "0.78rem", cursor: "pointer" }}
            >
              Clear
            </button>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.65rem" }} onClick={() => void handleBulkSet("RECIPE")}>Mark Recipe</button>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.65rem" }} onClick={() => void handleBulkSet("DIRECT")}>Mark Direct 1:1</button>
            <button type="button" className="kalki-button kalki-button--secondary" style={{ fontSize: "0.76rem", padding: "0.3rem 0.65rem" }} onClick={() => void handleBulkSet("NONE")}>Mark Ignore</button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading TM Bill dishes…</StatusMessage></div>
        ) : filteredRows.length === 0 ? (
          <div style={{ padding: "1.5rem" }}>
            <StatusMessage tone="empty">
              {rows.length === 0
                ? 'No dishes found. Click "Sync from TM Bill" to pull your menu catalog.'
                : "No dishes match your active filters."}
            </StatusMessage>
          </div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.83rem" }}>
                <thead>
                  <tr>
                    <th style={{ width: "36px" }}>
                      <input
                        type="checkbox"
                        aria-label="Select all dishes on current page"
                        checked={allPageSelected}
                        onChange={(e) => togglePageSelection(e.target.checked)}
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
                  {pagedRows.map((r) => {
                    const rowChecked = r.mappingIds.every((id) => selectedIds.includes(id));
                    return (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={rowChecked}
                          onChange={(e) =>
                            setSelectedIds((prev) => {
                              if (e.target.checked) {
                                return Array.from(new Set([...prev, ...r.mappingIds]));
                              }
                              const idSet = new Set(r.mappingIds);
                              return prev.filter((id) => !idSet.has(id));
                            })
                          }
                        />
                      </td>
                      <td>
                        <strong style={{ color: "#0f172a" }}>{r.externalTitle}</strong>
                        <div style={{ fontSize: "0.72rem", color: "#64748b", display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }} title={r.idBreakdown}>
                          {r.isManual ? (
                            <span>Manual Entry</span>
                          ) : r.externalItemIds.length > 1 ? (
                            <>
                              <span style={{ padding: "1px 6px", borderRadius: "999px", background: "#f1f5f9", color: "#334155", fontWeight: 700, fontSize: "0.68rem" }}>
                                {r.mappingIds.length} TM IDs
                              </span>
                              <span>{r.externalItemIds.join(", ")}</span>
                            </>
                          ) : (
                            <span>TM ID: {r.externalItemId || "—"}</span>
                          )}
                          {r.hasMixedModes && (
                            <span style={{ color: "#b45309", fontWeight: 700 }}>• Mixed modes</span>
                          )}
                          {r.stockMode === "UNMAPPED" && r.suggestedMode !== "UNMAPPED" && (
                            <span style={{ color: "#2563eb", fontWeight: 600 }}>
                              • Suggested: {r.suggestedMode}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ color: "#64748b" }}>{r.productGroupName || "—"}</td>
                      <td><strong>{r.soldQty30d}</strong></td>
                      <td>{r.priceDisplay}</td>
                      <td>
                        <select
                          className="kalki-select"
                          value={r.stockMode}
                          onChange={(e) => void handleModeChange(r, e.target.value as any)}
                          style={{
                            width: "auto",
                            minWidth: "170px",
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
                          <button
                            type="button"
                            onClick={() =>
                              setRecipeTarget({
                                sellableItemId: r.internalItemId || null,
                                dishTitle: r.externalTitle,
                              })
                            }
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              color: r.hasRecipe ? "#059669" : "#d97706",
                              background: "none",
                              border: "none",
                              padding: 0,
                              cursor: "pointer",
                            }}
                          >
                            <ChefHat size={14} /> {r.hasRecipe ? `Configured (${r.recipeName})` : "Build Recipe →"}
                          </button>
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
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filteredRows.length}
              currentPage={safePage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="dishes"
            />
          </>
        )}
      </div>
      {selected && (
        <RecipeBuilderDrawer
          open={Boolean(recipeTarget)}
          organizationId={selected.organizationId}
          locationId={selected.locationId}
          sellableItemId={recipeTarget?.sellableItemId ?? null}
          dishTitle={recipeTarget?.dishTitle ?? ""}
          onClose={() => setRecipeTarget(null)}
          onSaved={(msg) => {
            setRecipeTarget(null);
            setMessage({ tone: "success", text: msg });
            void loadData();
          }}
        />
      )}
    </div>
  );
}
