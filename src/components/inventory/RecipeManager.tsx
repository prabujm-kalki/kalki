"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Copy, Layers, Printer, Trash2 } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { convertQuantity, getCompatibleUnits, resolveCompatibleUnit } from "@/domains/inventory/uom";
import { BulkRecipeConfigurator, type BulkRecipeLineDraft } from "./BulkRecipeConfigurator";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type ItemOption = {
  id: string;
  locationId?: string | null;
  nameEn: string;
  unit: string;
  currentPrice?: string;
  prepUnit?: string | null;
  prepUnitConversion?: string | null;
  purchaseUnit?: string | null;
  purchaseUnitConversion?: string | null;
  itemType?: string;
  categoryId?: string | null;
  categoryName?: string | null;
  isTrackable?: boolean;
  isInventoryTracked?: boolean;
};

type RecipeLineView = {
  id?: string;
  ingredientItemId: string;
  ingredientName?: string;
  storingUnit?: string;
  quantity: number | string;
  unit: string;
  wastagePercent: number | string;
  unitCost?: number;
  lineCost?: number;
  hasVendorLink?: boolean;
  isTrackable?: boolean;
  isInventoryTracked?: boolean;
};

type RecipeView = {
  id: string;
  sellableItemId: string;
  sellableItemName: string;
  sellingPrice?: number;
  name: string;
  yieldQuantity: string;
  isSubRecipe?: boolean;
  scope?: "ORG_TEMPLATE" | "BRANCH";
  version?: number;
  notes?: string | null;
  totalBatchCost?: number;
  costPerPortion?: number;
  foodCostPct?: number;
  isActive: boolean;
  lines: RecipeLineView[];
};

export function RecipeManager() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const searchParams = useSearchParams();
  const presetSellableId = searchParams.get("sellableItemId") || "";

  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [configuredNotice, setConfiguredNotice] = useState<string | null>(null);
  const [hideConfigured, setHideConfigured] = useState(false);
  const [saving, setSaving] = useState(false);

  // Builder state
  const [sellableItemId, setSellableItemId] = useState(presetSellableId);
  const [recipeName, setRecipeName] = useState("Standard Recipe");
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [applyOrgWide, setApplyOrgWide] = useState(true);
  const [isSubRecipe, setIsSubRecipe] = useState(false);
  const [recipeNotes, setRecipeNotes] = useState("");
  const [rawSearch, setRawSearch] = useState("");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeScopeFilter, setRecipeScopeFilter] = useState("ALL");
  const [recipeTypeFilter, setRecipeTypeFilter] = useState("ALL");
  const [recipeReadyFilter, setRecipeReadyFilter] = useState("ALL");
  const [recipePage, setRecipePage] = useState(1);
  const [recipePageSize, setRecipePageSize] = useState(10);
  const [lines, setLines] = useState<RecipeLineView[]>([]);
  const [builderMode, setBuilderMode] = useState<"SINGLE" | "BULK">("SINGLE");
  const [bulkPresetLines, setBulkPresetLines] = useState<BulkRecipeLineDraft[] | null>(null);
  const [bulkPresetSearch, setBulkPresetSearch] = useState("");

  async function refreshAll() {
    if (!selected) return;
    setLoading(true);
    const query = new URLSearchParams({
      organizationId: selected.organizationId,
      locationId: selected.locationId,
    });
    try {
      const [recipeRes, itemsRes] = await Promise.allSettled([
        apiGet<{ recipes: RecipeView[] }>(`/api/inventory/recipes?${query.toString()}`),
        apiGet<{ items: ItemOption[] }>(`/api/items?${query.toString()}&includeAllLocations=true`),
      ]);
      if (itemsRes.status === "fulfilled") {
        setItems(itemsRes.value.items ?? []);
      }
      if (recipeRes.status === "fulfilled") {
        setRecipes(recipeRes.value.recipes ?? []);
        setError(null);
      } else {
        setError(recipeRes.reason instanceof Error ? recipeRes.reason.message : "Failed to load recipes");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, [selected]);

  useEffect(() => {
    if (presetSellableId) setSellableItemId(presetSellableId);
  }, [presetSellableId]);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const dedupeItemsByNormalizedName = useMemo(() => {
    return (list: ItemOption[]): ItemOption[] => {
      const currentLocId = selected?.locationId;
      const byName = new Map<string, ItemOption>();

      const score = (item: ItemOption): number => {
        let s = 0;
        if (currentLocId && item.locationId === currentLocId) s += 100;
        if (Number(item.currentPrice || 0) > 0) s += 10;
        if (!/[\r\n]/.test(item.nameEn)) s += 1;
        return s;
      };

      for (const item of list) {
        const norm = item.nameEn.replace(/\s+/g, " ").trim().toLowerCase();
        if (!norm) continue;
        const prev = byName.get(norm);
        if (!prev || score(item) > score(prev)) {
          byName.set(norm, item);
        }
      }
      return Array.from(byName.values());
    };
  }, [selected?.locationId]);

  const sellableItems = useMemo(() => {
    const eligible = items.filter((i) => {
      if (isSubRecipe) {
        return i.itemType !== "EXPENSE" && i.itemType !== "CONSUMABLE";
      }
      return i.itemType === "MENU_ITEM" || i.itemType === "PRODUCT";
    });
    return dedupeItemsByNormalizedName(eligible).sort((a, b) =>
      a.nameEn.replace(/\s+/g, " ").trim().localeCompare(b.nameEn.replace(/\s+/g, " ").trim()),
    );
  }, [items, isSubRecipe, dedupeItemsByNormalizedName]);

  const configuredItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of recipes) {
      if (r.isActive) set.add(r.sellableItemId);
    }
    return set;
  }, [recipes]);

  const unconfiguredSellableItems = useMemo(
    () => sellableItems.filter((i) => !configuredItemIds.has(i.id)),
    [sellableItems, configuredItemIds],
  );

  const configuredSellableItems = useMemo(
    () => sellableItems.filter((i) => configuredItemIds.has(i.id) && (!hideConfigured || i.id === sellableItemId)),
    [sellableItems, configuredItemIds, hideConfigured, sellableItemId],
  );

  const subRecipeItemIds = useMemo(
    () => new Set(recipes.filter((r) => r.isSubRecipe).map((r) => r.sellableItemId)),
    [recipes],
  );

  const allRawMaterials = useMemo(() => {
    const eligible = items.filter(
      (i) =>
        i.id !== sellableItemId &&
        (i.itemType === "RAW_MATERIAL" || i.itemType === "CONSUMABLE" || subRecipeItemIds.has(i.id)),
    );
    return dedupeItemsByNormalizedName(eligible).sort((a, b) => {
      // Put RAW_MATERIAL first so chefs see ingredients at top!
      const aRaw = a.itemType === "RAW_MATERIAL" ? 0 : 1;
      const bRaw = b.itemType === "RAW_MATERIAL" ? 0 : 1;
      if (aRaw !== bRaw) return aRaw - bRaw;
      return a.nameEn.localeCompare(b.nameEn);
    });
  }, [items, sellableItemId, subRecipeItemIds, dedupeItemsByNormalizedName]);

  const filteredRawMaterials = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    if (!q) return allRawMaterials;
    return allRawMaterials.filter((i) => i.nameEn.toLowerCase().includes(q));
  }, [allRawMaterials, rawSearch]);

  const filteredRecipes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    return recipes.filter((r) => {
      if (recipeScopeFilter !== "ALL" && r.scope !== recipeScopeFilter) return false;
      if (recipeTypeFilter === "SUB" && !r.isSubRecipe) return false;
      if (recipeTypeFilter === "DISH" && r.isSubRecipe) return false;
      const missingVendor = r.lines.some((l) => l.hasVendorLink === false);
      if (recipeReadyFilter === "READY" && missingVendor) return false;
      if (recipeReadyFilter === "MISSING_VENDOR" && !missingVendor) return false;
      if (q && !r.sellableItemName.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [recipes, recipeSearch, recipeScopeFilter, recipeTypeFilter, recipeReadyFilter]);

  const recipeTotalPages = Math.max(1, Math.ceil(filteredRecipes.length / recipePageSize));
  const safeRecipePage = Math.min(recipePage, recipeTotalPages);
  const pagedRecipes = useMemo(() => {
    const start = (safeRecipePage - 1) * recipePageSize;
    return filteredRecipes.slice(start, start + recipePageSize);
  }, [filteredRecipes, safeRecipePage, recipePageSize]);

  const selectedSellable = sellableItemId ? itemMap.get(sellableItemId) : undefined;
  const sellingPrice = selectedSellable?.currentPrice ? Number(selectedSellable.currentPrice) : 0;

  const totalRecipeCost = useMemo(() => {
    return lines.reduce((sum, l) => {
      const item = itemMap.get(l.ingredientItemId);
      const basePrice = l.unitCost ?? (item?.currentPrice ? Number(item.currentPrice) : 0);
      const storingUnit = item?.unit ?? l.unit;
      const qtyInStoring = convertQuantity(Number(l.quantity) || 0, l.unit, storingUnit, {
        baseUnit: storingUnit,
        prepUnit: item?.prepUnit,
        prepUnitConversion: item?.prepUnitConversion,
        purchaseUnit: item?.purchaseUnit,
        purchaseUnitConversion: item?.purchaseUnitConversion,
      });
      const wastageMult = 1 + (Number(l.wastagePercent) || 0) / 100;
      return sum + qtyInStoring * wastageMult * basePrice;
    }, 0);
  }, [lines, itemMap]);

  const costPerPortion = totalRecipeCost / Math.max(Number(yieldQuantity) || 1, 0.0001);
  const foodCostPct = sellingPrice > 0 ? (costPerPortion / sellingPrice) * 100 : 0;

  function addIngredient(item: ItemOption) {
    if (lines.some((l) => l.ingredientItemId === item.id)) return;
    const compat = getCompatibleUnits({
      unit: item.unit,
      prepUnit: item.prepUnit,
      purchaseUnit: item.purchaseUnit,
    });
    const defaultUnit = compat.includes("g") ? "g" : compat.includes("ml") ? "ml" : item.unit || "pcs";
    setLines((prev) => [
      ...prev,
      {
        ingredientItemId: item.id,
        ingredientName: item.nameEn,
        storingUnit: item.unit,
        quantity: defaultUnit === "g" || defaultUnit === "ml" ? 50 : 1,
        unit: defaultUnit,
        wastagePercent: 0,
        isTrackable: item.isTrackable,
        isInventoryTracked: item.isInventoryTracked,
      },
    ]);
  }

  function removeLine(idx: number) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateLine(idx: number, patch: Partial<RecipeLineView>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function handleSelectDish(nextId: string) {
    setSellableItemId(nextId);
    setSuccessMsg(null);
    if (!nextId) {
      setConfiguredNotice(null);
      return;
    }
    const existing =
      recipes.find((r) => r.sellableItemId === nextId && r.scope === "BRANCH") ??
      recipes.find((r) => r.sellableItemId === nextId);
    if (existing) {
      loadRecipeIntoBuilder(existing, false);
      const scopeLabel = existing.scope === "ORG_TEMPLATE" ? "Org Template" : "Branch Recipe";
      setConfiguredNotice(
        `"${existing.sellableItemName}" already has an active ${scopeLabel} (v${existing.version || 1}). Loaded its ingredients — saving will create a new version (or uncheck "Apply to ALL branches" for a branch override).`,
      );
    } else {
      setConfiguredNotice(null);
      setRecipeName("Standard Recipe");
      setYieldQuantity("1");
      setRecipeNotes("");
      setLines([]);
    }
  }

  function loadRecipeIntoBuilder(r: RecipeView, asClone = false) {
    if (!asClone) {
      setSellableItemId(r.sellableItemId);
      setRecipeName(r.name);
      setApplyOrgWide(r.scope === "ORG_TEMPLATE");
      setIsSubRecipe(Boolean(r.isSubRecipe));
      setRecipeNotes(r.notes || "");
    } else if (!recipeName.trim()) {
      setRecipeName("Standard Recipe");
    }
    setYieldQuantity(r.yieldQuantity);
    setLines(
      r.lines.map((l) => ({
        ingredientItemId: l.ingredientItemId,
        ingredientName: l.ingredientName,
        storingUnit: l.storingUnit ?? itemMap.get(l.ingredientItemId)?.unit ?? l.unit,
        quantity: l.quantity,
        unit: l.unit,
        wastagePercent: l.wastagePercent,
        unitCost: l.unitCost,
        hasVendorLink: l.hasVendorLink,
        isTrackable: l.isTrackable,
        isInventoryTracked: l.isInventoryTracked,
      })),
    );
    setSuccessMsg(null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected || !sellableItemId || lines.length === 0) return;
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiSend<{ autoMappedCount?: number }>("/api/inventory/recipes", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        applyOrgWide,
        sellableItemId,
        name: recipeName,
        yieldQuantity: Number(yieldQuantity) || 1,
        isSubRecipe,
        notes: recipeNotes || null,
        lines: lines.map((l) => ({
          ingredientItemId: l.ingredientItemId,
          quantity: Number(l.quantity) || 0,
          unit: l.unit,
          wastagePercent: Number(l.wastagePercent) || 0,
        })),
      });
      const autoMsg = res?.autoMappedCount ? ` Auto-linked ${res.autoMappedCount} TM Bill item(s).` : "";
      setConfiguredNotice(null);
      setSuccessMsg(`Saved ${applyOrgWide ? "org-wide" : "branch"} recipe "${recipeName}" for ${selectedSellable?.nameEn ?? "dish"}.${autoMsg}`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recipe");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(recipeId: string) {
    if (!selected || !confirm("Deactivate this recipe? It will stop deducting ingredients on sales.")) return;
    try {
      await apiSend(
        `/api/inventory/recipes?id=${encodeURIComponent(recipeId)}&organizationId=${encodeURIComponent(selected.organizationId)}&locationId=${encodeURIComponent(selected.locationId)}`,
        "DELETE",
      );
      setSuccessMsg("Recipe deactivated.");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to deactivate recipe");
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to manage recipes.</StatusMessage>;
  if (loading && items.length === 0) return <StatusMessage tone="loading">Loading Recipe / BOM Builder…</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="RECIPES" />

      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>Recipe / BOM &amp; Sub-Recipe Builder</h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Track A: Link TM Bill dishes to raw materials (e.g., Chicken Fried Rice = 50g Chicken + 1 Egg + 50g Basmati Rice).
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ display: "inline-flex", border: "1px solid #cbd5e1", borderRadius: "8px", overflow: "hidden", background: "#f1f5f9" }}>
              <button
                type="button"
                onClick={() => setBuilderMode("SINGLE")}
                style={{
                  border: "none",
                  padding: "0.35rem 0.75rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: builderMode === "SINGLE" ? "#0f172a" : "transparent",
                  color: builderMode === "SINGLE" ? "#ffffff" : "#334155",
                }}
              >
                Single Dish
              </button>
              <button
                type="button"
                onClick={() => setBuilderMode("BULK")}
                style={{
                  border: "none",
                  padding: "0.35rem 0.75rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  background: builderMode === "BULK" ? "#2563eb" : "transparent",
                  color: builderMode === "BULK" ? "#ffffff" : "#334155",
                }}
              >
                <Layers size={14} /> Bulk Configurator
              </button>
            </div>
            <Link href={`/inventory/mapping${qs}`} className="kalki-button kalki-button--secondary" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
              TM Bill Mapping
            </Link>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => window.print()} style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.8rem" }}>
              <Printer size={14} /> Print Card
            </button>
          </div>
        </div>

        {error && <div style={{ marginTop: "0.75rem" }}><StatusMessage tone="error">{error}</StatusMessage></div>}
        {successMsg && <div style={{ marginTop: "0.75rem" }}><StatusMessage tone="success">{successMsg}</StatusMessage></div>}
        {configuredNotice && (
          <div
            style={{
              marginTop: "0.75rem",
              padding: "0.6rem 0.85rem",
              borderRadius: "8px",
              background: "#eff6ff",
              border: "1px solid #bfdbfe",
              color: "#1e40af",
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            {configuredNotice}
          </div>
        )}

        {builderMode === "BULK" ? (
          <BulkRecipeConfigurator
            organizationId={selected.organizationId}
            locationId={selected.locationId}
            sellableItems={sellableItems}
            rawMaterials={allRawMaterials}
            configuredItemIds={configuredItemIds}
            itemMap={itemMap}
            presetLines={bulkPresetLines}
            presetSearch={bulkPresetSearch}
            onClearPreset={() => {
              setBulkPresetLines(null);
              setBulkPresetSearch("");
            }}
            onSaved={async (msg) => {
              setSuccessMsg(msg);
              setError(null);
              await refreshAll();
            }}
          />
        ) : (
        <form onSubmit={(e) => void handleSave(e)} style={{ display: "flex", flexDirection: "column", gap: "0.85rem", marginTop: "1rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.75rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Dish / Item (Exact TM Bill Name) *
              <select className="kalki-select" value={sellableItemId} onChange={(e) => handleSelectDish(e.target.value)} required>
                <option value="">Select dish…</option>
                {unconfiguredSellableItems.length > 0 && (
                  <optgroup label={`Needs Recipe (${unconfiguredSellableItems.length})`}>
                    {unconfiguredSellableItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nameEn} {item.currentPrice ? `(₹${item.currentPrice})` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {configuredSellableItems.length > 0 && (
                  <optgroup label={`Already Configured (${configuredSellableItems.length})`}>
                    {configuredSellableItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        ✓ {item.nameEn} {item.currentPrice ? `(₹${item.currentPrice})` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Recipe Name *
              <input className="kalki-input" value={recipeName} onChange={(e) => setRecipeName(e.target.value)} required />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Yield (Portions / Batch) *
              <input className="kalki-input" type="number" step="0.01" min="0.01" value={yieldQuantity} onChange={(e) => setYieldQuantity(e.target.value)} required />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
              Clone Existing Recipe
              <select
                className="kalki-select"
                value=""
                onChange={(e) => {
                  const found = recipes.find((r) => r.id === e.target.value);
                  if (found) loadRecipeIntoBuilder(found, true);
                }}
              >
                <option value="">Copy ingredients from…</option>
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.sellableItemName} — {r.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", alignItems: "center", fontSize: "0.82rem" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", cursor: "pointer", fontWeight: 600 }}>
              <input type="checkbox" checked={applyOrgWide} onChange={(e) => setApplyOrgWide(e.target.checked)} />
              Apply to ALL branches (Org Template)
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", cursor: "pointer", fontWeight: 600 }}>
              <input type="checkbox" checked={isSubRecipe} onChange={(e) => setIsSubRecipe(e.target.checked)} />
              Sub-Recipe / Semi-Finished Prep (e.g. Gravy Base, Marinated Chicken)
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", cursor: "pointer", fontWeight: 600 }}>
              <input type="checkbox" checked={hideConfigured} onChange={(e) => setHideConfigured(e.target.checked)} />
              Only show unconfigured dishes
            </label>
          </div>

          {/* Split-Pane Builder (stacks cleanly on mobile) */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "0.85rem", alignItems: "start" }}>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#f8fafc" }}>
              <strong style={{ fontSize: "0.88rem" }}>Raw Materials &amp; Sub-Recipes</strong>
              <input
                className="kalki-input"
                type="search"
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                placeholder="Search chicken, egg, rice…"
                style={{ marginTop: "0.5rem", width: "100%" }}
              />
              <div style={{ maxHeight: "340px", overflowY: "auto", marginTop: "0.65rem", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                {filteredRawMaterials.slice(0, 80).map((item) => {
                  const alreadyAdded = lines.some((l) => l.ingredientItemId === item.id);
                  const untracked = item.isTrackable === false || item.isInventoryTracked === false;
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "0.45rem 0.6rem",
                        background: "#ffffff",
                        borderRadius: "7px",
                        border: "1px solid #e2e8f0",
                        gap: "0.5rem",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.82rem", color: "#0f172a" }}>{item.nameEn}</div>
                        <div style={{ fontSize: "0.72rem", color: untracked ? "#b45309" : "#64748b" }}>
                          {item.unit} {item.itemType === "RAW_MATERIAL" ? "· Raw" : ""} {untracked ? "· Untracked!" : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="kalki-button kalki-button--secondary"
                        disabled={alreadyAdded}
                        onClick={() => addIngredient(item)}
                        style={{ padding: "0.25rem 0.6rem", fontSize: "0.76rem", flexShrink: 0 }}
                      >
                        {alreadyAdded ? "Added" : "+ Add"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#ffffff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.65rem" }}>
                <strong style={{ fontSize: "0.88rem" }}>Recipe Ingredients ({lines.length})</strong>
                <div style={{ display: "flex", gap: "0.85rem", fontSize: "0.84rem" }}>
                  <span>Cost/Portion: <strong>₹{costPerPortion.toFixed(2)}</strong></span>
                  {sellingPrice > 0 && (
                    <span style={{ fontWeight: 700, color: foodCostPct > 40 ? "#dc2626" : foodCostPct > 30 ? "#d97706" : "#059669" }}>
                      Food Cost: {foodCostPct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>

              {lines.length === 0 ? (
                <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "1.25rem 0" }}>
                  Click <strong>+ Add</strong> on ingredients from the catalog to build this recipe.
                </p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th>Qty</th>
                        <th>Unit</th>
                        <th>Waste %</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, idx) => {
                        const master = itemMap.get(line.ingredientItemId);
                        const units = getCompatibleUnits({
                          unit: master?.unit ?? line.storingUnit ?? line.unit,
                          prepUnit: master?.prepUnit,
                          purchaseUnit: master?.purchaseUnit,
                        });
                        const untracked = line.isTrackable === false || line.isInventoryTracked === false;
                        return (
                          <tr key={line.ingredientItemId}>
                            <td>
                              <strong>{line.ingredientName ?? master?.nameEn}</strong>
                              <div style={{ fontSize: "0.7rem", color: untracked ? "#b45309" : "#64748b" }}>
                                {untracked ? "⚠ Not trackable (enable in Settings)" : `Stock: ${line.storingUnit ?? master?.unit}`}
                              </div>
                            </td>
                            <td style={{ width: "86px" }}>
                              <input
                                className="kalki-input"
                                type="number"
                                step="0.001"
                                min="0.001"
                                value={line.quantity}
                                onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                                required
                                style={{ padding: "0.35rem 0.45rem" }}
                              />
                            </td>
                            <td style={{ width: "95px" }}>
                              {(() => {
                                const resolved = resolveCompatibleUnit(units, line.unit);
                                return (
                                  <select
                                    className="kalki-select"
                                    value={resolved.value}
                                    onChange={(e) => updateLine(idx, { unit: e.target.value })}
                                    style={{ padding: "0.35rem 0.4rem" }}
                                  >
                                    {resolved.isExtra && <option value={line.unit}>{line.unit}</option>}
                                    {units.map((u) => <option key={u} value={u}>{u}</option>)}
                                  </select>
                                );
                              })()}
                            </td>
                            <td style={{ width: "72px" }}>
                              <input
                                className="kalki-input"
                                type="number"
                                step="0.5"
                                min="0"
                                max="100"
                                value={line.wastagePercent}
                                onChange={(e) => updateLine(idx, { wastagePercent: e.target.value })}
                                style={{ padding: "0.35rem 0.45rem" }}
                              />
                            </td>
                            <td style={{ width: "36px" }}>
                              <button type="button" onClick={() => removeLine(idx)} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer" }}>✕</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ marginTop: "0.75rem" }}>
                <input
                  className="kalki-input"
                  value={recipeNotes}
                  onChange={(e) => setRecipeNotes(e.target.value)}
                  placeholder="Optional chef notes / preparation tip…"
                  style={{ width: "100%", fontSize: "0.8rem" }}
                />
              </div>

              <div style={{ marginTop: "0.85rem", display: "flex", justifyContent: "flex-end" }}>
                <button type="submit" className="kalki-button kalki-button--primary" disabled={saving || !sellableItemId || lines.length === 0}>
                  {saving ? "Saving…" : applyOrgWide ? "Save Org Recipe Template" : "Save Branch Override"}
                </button>
              </div>
            </div>
          </div>
        </form>
        )}
      </div>

      {/* Active Recipes List */}
      <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
        <div style={{ padding: "0.9rem 1rem 0.6rem 1rem" }}>
          <h3 style={{ margin: 0 }}>Configured Recipes ({recipes.length})</h3>
        </div>
        <FilterBar
          embedded
          searchQuery={recipeSearch}
          onSearchChange={(val) => { setRecipeSearch(val); setRecipePage(1); }}
          searchPlaceholder="Search dish or recipe name…"
          filters={[
            {
              key: "scope",
              label: "Scope",
              value: recipeScopeFilter,
              onChange: (val) => { setRecipeScopeFilter(val); setRecipePage(1); },
              options: [
                { label: "All Scopes", value: "ALL" },
                { label: "All Branches (Org)", value: "ORG_TEMPLATE" },
                { label: "Branch Override", value: "BRANCH" },
              ],
            },
            {
              key: "type",
              label: "Type",
              value: recipeTypeFilter,
              onChange: (val) => { setRecipeTypeFilter(val); setRecipePage(1); },
              options: [
                { label: "All Types", value: "ALL" },
                { label: "Dish Recipe", value: "DISH" },
                { label: "Sub-Recipe / Prep", value: "SUB" },
              ],
            },
            {
              key: "ready",
              label: "Readiness",
              value: recipeReadyFilter,
              onChange: (val) => { setRecipeReadyFilter(val); setRecipePage(1); },
              options: [
                { label: "All", value: "ALL" },
                { label: "Ready to Deduct", value: "READY" },
                { label: "Missing Vendor", value: "MISSING_VENDOR" },
              ],
            },
          ]}
          onResetFilters={() => {
            setRecipeSearch("");
            setRecipeScopeFilter("ALL");
            setRecipeTypeFilter("ALL");
            setRecipeReadyFilter("ALL");
            setRecipePage(1);
          }}
        />
        {filteredRecipes.length === 0 ? (
          <div style={{ padding: "1.25rem" }}>
            <StatusMessage tone="empty">
              {recipes.length === 0
                ? "No recipes configured yet. Build your first recipe above."
                : "No recipes match your active filters."}
            </StatusMessage>
          </div>
        ) : (
          <>
            <div style={{ padding: "1rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "0.75rem" }}>
              {pagedRecipes.map((r) => {
                const missingVendor = r.lines.some((l) => l.hasVendorLink === false);
                return (
                  <div key={r.id} style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#ffffff", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "flex-start" }}>
                      <div>
                        <strong style={{ fontSize: "0.92rem", color: "#0f172a" }}>{r.sellableItemName}</strong>
                        <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                          {r.name} · v{r.version ?? 1} · Yield {r.yieldQuantity} · {r.scope === "ORG_TEMPLATE" ? "All Branches" : "Branch Override"}
                          {r.isSubRecipe ? " · Sub-Recipe" : ""}
                        </div>
                      </div>
                      <span style={{ fontSize: "0.76rem", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: (r.foodCostPct ?? 0) > 40 ? "#fee2e2" : (r.foodCostPct ?? 0) > 30 ? "#fffbeb" : "#ecfdf5", color: (r.foodCostPct ?? 0) > 40 ? "#b91c1c" : (r.foodCostPct ?? 0) > 30 ? "#b45309" : "#047857" }}>
                        ₹{(r.costPerPortion ?? 0).toFixed(2)} {r.foodCostPct ? `(${r.foodCostPct}%)` : ""}
                      </span>
                    </div>

                    <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.78rem", color: "#334155" }}>
                      {r.lines.map((l) => (
                        <li key={l.id ?? l.ingredientItemId}>
                          {l.ingredientName}: <strong>{l.quantity} {l.unit}</strong>
                          {Number(l.wastagePercent) > 0 ? ` (+${l.wastagePercent}% waste)` : ""}
                        </li>
                      ))}
                    </ul>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto", paddingTop: "0.4rem", borderTop: "1px solid #f1f5f9" }}>
                      <span style={{ fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "0.25rem", color: missingVendor ? "#d97706" : "#059669", fontWeight: 600 }}>
                        {missingVendor ? <><AlertTriangle size={12} /> Link ingredient vendor</> : <><CheckCircle2 size={12} /> Ready to auto-deduct</>}
                      </span>
                      <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                        <button
                          type="button"
                          className="kalki-button kalki-button--secondary"
                          style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                          onClick={() => {
                            setBulkPresetLines(
                              r.lines.map((l) => ({
                                ingredientItemId: l.ingredientItemId,
                                ingredientName: l.ingredientName,
                                storingUnit: l.storingUnit,
                                quantity: l.quantity,
                                unit: l.unit,
                                wastagePercent: l.wastagePercent,
                                isTrackable: l.isTrackable,
                                isInventoryTracked: l.isInventoryTracked,
                              })),
                            );
                            const firstKeyword = r.sellableItemName.trim().split(/\s+/)[0] || "";
                            setBulkPresetSearch(firstKeyword.length >= 3 ? firstKeyword : "");
                            setBuilderMode("BULK");
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          title="Apply these ingredients to multiple similar dishes"
                        >
                          <Layers size={12} /> Bulk
                        </button>
                        <button type="button" className="kalki-button kalki-button--secondary" style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem" }} onClick={() => loadRecipeIntoBuilder(r, true)} title="Clone"><Copy size={12} /></button>
                        <button type="button" className="kalki-button kalki-button--secondary" style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem" }} onClick={() => { setBuilderMode("SINGLE"); loadRecipeIntoBuilder(r, false); }}>Edit</button>
                        <button type="button" className="kalki-button kalki-button--danger" style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem" }} onClick={() => void handleDeactivate(r.id)}><Trash2 size={12} /></button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <TablePagination
              totalItems={filteredRecipes.length}
              currentPage={safeRecipePage}
              pageSize={recipePageSize}
              onPageChange={setRecipePage}
              onPageSizeChange={setRecipePageSize}
              itemLabel="recipes"
            />
          </>
        )}
      </div>
    </div>
  );
}
