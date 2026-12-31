"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { convertQuantity, getCompatibleUnits, resolveCompatibleUnit } from "@/domains/inventory/uom";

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
  isTrackable?: boolean;
  isInventoryTracked?: boolean;
};

type RecipeLineView = {
  ingredientItemId: string;
  ingredientName?: string;
  storingUnit?: string;
  quantity: number | string;
  unit: string;
  wastagePercent: number | string;
  unitCost?: number;
  isTrackable?: boolean;
  isInventoryTracked?: boolean;
};

type RecipeView = {
  id: string;
  sellableItemId: string;
  sellableItemName: string;
  name: string;
  yieldQuantity: string;
  isSubRecipe?: boolean;
  scope?: "ORG_TEMPLATE" | "BRANCH";
  notes?: string | null;
  lines: RecipeLineView[];
};

type Props = {
  open: boolean;
  organizationId: string;
  locationId: string;
  sellableItemId: string | null;
  dishTitle: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

/**
 * Slide-over Recipe / BOM builder drawer used inline from TM Bill Mapping
 * so users can build or edit a dish recipe without leaving the mapping table.
 */
export function RecipeBuilderDrawer({
  open,
  organizationId,
  locationId,
  sellableItemId,
  dishTitle,
  onClose,
  onSaved,
}: Props) {
  const [items, setItems] = useState<ItemOption[]>([]);
  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedSellableId, setSelectedSellableId] = useState(sellableItemId || "");
  const [recipeName, setRecipeName] = useState("Standard Recipe");
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [applyOrgWide, setApplyOrgWide] = useState(true);
  const [recipeNotes, setRecipeNotes] = useState("");
  const [rawSearch, setRawSearch] = useState("");
  const [lines, setLines] = useState<RecipeLineView[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRawSearch("");
    setSelectedSellableId(sellableItemId || "");
    setLoading(true);

    const q = new URLSearchParams({ organizationId, locationId });
    Promise.all([
      apiGet<{ recipes: RecipeView[] }>(`/api/inventory/recipes?${q.toString()}`),
      apiGet<{ items: ItemOption[] }>(`/api/items?${q.toString()}&includeAllLocations=true`),
    ])
      .then(([recipeRes, itemsRes]) => {
        const loadedItems = itemsRes.items ?? [];
        const loadedRecipes = recipeRes.recipes ?? [];
        setItems(loadedItems);
        setRecipes(loadedRecipes);

        const targetId =
          sellableItemId ||
          loadedItems.find(
            (i) =>
              (i.itemType === "MENU_ITEM" || i.itemType === "PRODUCT") &&
              i.nameEn.replace(/\s+/g, " ").trim().toLowerCase() ===
                dishTitle.replace(/\s+/g, " ").trim().toLowerCase(),
          )?.id ||
          "";

        setSelectedSellableId(targetId);

        const existing =
          loadedRecipes.find((r) => r.sellableItemId === targetId && r.scope === "BRANCH") ??
          loadedRecipes.find((r) => r.sellableItemId === targetId);

        if (existing) {
          setRecipeName(existing.name);
          setYieldQuantity(existing.yieldQuantity);
          setApplyOrgWide(existing.scope === "ORG_TEMPLATE");
          setRecipeNotes(existing.notes || "");
          setLines(
            existing.lines.map((l) => ({
              ingredientItemId: l.ingredientItemId,
              ingredientName: l.ingredientName,
              storingUnit: l.storingUnit,
              quantity: l.quantity,
              unit: l.unit,
              wastagePercent: l.wastagePercent,
              unitCost: l.unitCost,
              isTrackable: l.isTrackable,
              isInventoryTracked: l.isInventoryTracked,
            })),
          );
        } else {
          setRecipeName("Standard Recipe");
          setYieldQuantity("1");
          setApplyOrgWide(true);
          setRecipeNotes("");
          setLines([]);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load recipe builder");
      })
      .finally(() => setLoading(false));
  }, [open, organizationId, locationId, sellableItemId, dishTitle]);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const sellableItems = useMemo(() => {
    const byName = new Map<string, ItemOption>();
    for (const i of items) {
      if (i.itemType !== "MENU_ITEM" && i.itemType !== "PRODUCT") continue;
      const norm = i.nameEn.replace(/\s+/g, " ").trim().toLowerCase();
      if (!norm) continue;
      const prev = byName.get(norm);
      if (!prev || i.locationId === locationId) byName.set(norm, i);
    }
    return Array.from(byName.values()).sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  }, [items, locationId]);

  const filteredRawMaterials = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    const byName = new Map<string, ItemOption>();
    for (const i of items) {
      if (i.id === selectedSellableId || i.itemType === "EXPENSE") continue;
      if (q && !i.nameEn.toLowerCase().includes(q)) continue;
      const norm = i.nameEn.replace(/\s+/g, " ").trim().toLowerCase();
      const prev = byName.get(norm);
      if (!prev || i.locationId === locationId) byName.set(norm, i);
    }
    return Array.from(byName.values()).sort((a, b) => {
      const aRaw = a.itemType === "RAW_MATERIAL" ? 0 : 1;
      const bRaw = b.itemType === "RAW_MATERIAL" ? 0 : 1;
      if (aRaw !== bRaw) return aRaw - bRaw;
      return a.nameEn.localeCompare(b.nameEn);
    });
  }, [items, rawSearch, selectedSellableId, locationId]);

  const selectedSellable = selectedSellableId ? itemMap.get(selectedSellableId) : undefined;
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

  function applyClone(recipeId: string) {
    const found = recipes.find((r) => r.id === recipeId);
    if (!found) return;
    setYieldQuantity(found.yieldQuantity);
    setLines(
      found.lines.map((l) => ({
        ingredientItemId: l.ingredientItemId,
        ingredientName: l.ingredientName,
        storingUnit: l.storingUnit,
        quantity: l.quantity,
        unit: l.unit,
        wastagePercent: l.wastagePercent,
        unitCost: l.unitCost,
        isTrackable: l.isTrackable,
        isInventoryTracked: l.isInventoryTracked,
      })),
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selectedSellableId || lines.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      await apiSend("/api/inventory/recipes", "POST", {
        organizationId,
        locationId,
        applyOrgWide,
        sellableItemId: selectedSellableId,
        name: recipeName,
        yieldQuantity: Number(yieldQuantity) || 1,
        isSubRecipe: false,
        notes: recipeNotes || null,
        lines: lines.map((l) => ({
          ingredientItemId: l.ingredientItemId,
          quantity: Number(l.quantity) || 0,
          unit: l.unit,
          wastagePercent: Number(l.wastagePercent) || 0,
        })),
      });
      onSaved(`Saved recipe "${recipeName}" for ${dishTitle || selectedSellable?.nameEn || "dish"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recipe");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.45)",
        display: "flex",
        justifyContent: "flex-end",
        zIndex: 60,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="kalki-card"
        style={{
          width: "min(860px, 96vw)",
          height: "100vh",
          borderRadius: 0,
          overflowY: "auto",
          padding: "1.15rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.85rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800, color: "#0f172a" }}>
              Recipe / BOM — {dishTitle}
            </h3>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.78rem", color: "#64748b" }}>
              Build ingredients right here; saving automatically links this TM Bill dish as Recipe / BOM.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", padding: "0.25rem", color: "#475569" }}
            aria-label="Close recipe drawer"
          >
            <X size={20} />
          </button>
        </div>

        {error && <StatusMessage tone="error">{error}</StatusMessage>}
        {loading ? (
          <StatusMessage tone="loading">Loading recipe &amp; raw materials…</StatusMessage>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "0.65rem" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem", fontSize: "0.78rem", fontWeight: 600 }}>
                Catalog Dish *
                <select
                  className="kalki-select"
                  value={selectedSellableId}
                  onChange={(e) => setSelectedSellableId(e.target.value)}
                  required
                >
                  <option value="">Select dish…</option>
                  {sellableItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem", fontSize: "0.78rem", fontWeight: 600 }}>
                Recipe Name *
                <input className="kalki-input" value={recipeName} onChange={(e) => setRecipeName(e.target.value)} required />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem", fontSize: "0.78rem", fontWeight: 600 }}>
                Yield (Portions) *
                <input
                  className="kalki-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={yieldQuantity}
                  onChange={(e) => setYieldQuantity(e.target.value)}
                  required
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.2rem", fontSize: "0.78rem", fontWeight: 600 }}>
                Clone Existing
                <select className="kalki-select" value="" onChange={(e) => applyClone(e.target.value)}>
                  <option value="">Copy ingredients…</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.sellableItemName} — {r.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}>
              <input type="checkbox" checked={applyOrgWide} onChange={(e) => setApplyOrgWide(e.target.checked)} />
              Apply to ALL branches (Org Template)
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "0.75rem", alignItems: "start" }}>
              <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.75rem", background: "#f8fafc" }}>
                <strong style={{ fontSize: "0.84rem" }}>Raw Materials &amp; Sub-Recipes</strong>
                <input
                  className="kalki-input"
                  type="search"
                  value={rawSearch}
                  onChange={(e) => setRawSearch(e.target.value)}
                  placeholder="Search chicken, egg, rice…"
                  style={{ marginTop: "0.45rem", width: "100%" }}
                />
                <div style={{ maxHeight: "320px", overflowY: "auto", marginTop: "0.55rem", display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                  {filteredRawMaterials.slice(0, 60).map((item) => {
                    const added = lines.some((l) => l.ingredientItemId === item.id);
                    return (
                      <div
                        key={item.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "0.4rem 0.55rem",
                          background: "#ffffff",
                          borderRadius: "7px",
                          border: "1px solid #e2e8f0",
                          gap: "0.45rem",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: "0.8rem", color: "#0f172a" }}>{item.nameEn}</div>
                          <div style={{ fontSize: "0.7rem", color: "#64748b" }}>{item.unit}</div>
                        </div>
                        <button
                          type="button"
                          className="kalki-button kalki-button--secondary"
                          disabled={added}
                          onClick={() => addIngredient(item)}
                          style={{ padding: "0.2rem 0.5rem", fontSize: "0.74rem", flexShrink: 0 }}
                        >
                          {added ? "Added" : "+ Add"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.75rem", background: "#ffffff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem", marginBottom: "0.55rem" }}>
                  <strong style={{ fontSize: "0.84rem" }}>Ingredients ({lines.length})</strong>
                  <div style={{ display: "flex", gap: "0.75rem", fontSize: "0.8rem" }}>
                    <span>Cost: <strong>₹{costPerPortion.toFixed(2)}</strong></span>
                    {sellingPrice > 0 && (
                      <span style={{ fontWeight: 700, color: foodCostPct > 40 ? "#dc2626" : foodCostPct > 30 ? "#d97706" : "#059669" }}>
                        {foodCostPct.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>

                {lines.length === 0 ? (
                  <p style={{ fontSize: "0.8rem", color: "#64748b", margin: "1rem 0" }}>
                    Click <strong>+ Add</strong> on ingredients from the left list.
                  </p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table className="kalki-table" style={{ width: "100%", fontSize: "0.78rem" }}>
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
                          return (
                            <tr key={line.ingredientItemId}>
                              <td>
                                <strong>{line.ingredientName ?? master?.nameEn}</strong>
                              </td>
                              <td style={{ width: "76px" }}>
                                <input
                                  className="kalki-input"
                                  type="number"
                                  step="0.001"
                                  min="0.001"
                                  value={line.quantity}
                                  onChange={(e) =>
                                    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))
                                  }
                                  required
                                  style={{ padding: "0.3rem 0.4rem" }}
                                />
                              </td>
                              <td style={{ width: "86px" }}>
                                {(() => {
                                  const resolved = resolveCompatibleUnit(units, line.unit);
                                  return (
                                    <select
                                      className="kalki-select"
                                      value={resolved.value}
                                      onChange={(e) =>
                                        setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l)))
                                      }
                                      style={{ padding: "0.3rem 0.35rem" }}
                                    >
                                      {resolved.isExtra && <option value={line.unit}>{line.unit}</option>}
                                      {units.map((u) => (
                                        <option key={u} value={u}>{u}</option>
                                      ))}
                                    </select>
                                  );
                                })()}
                              </td>
                              <td style={{ width: "64px" }}>
                                <input
                                  className="kalki-input"
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="100"
                                  value={line.wastagePercent}
                                  onChange={(e) =>
                                    setLines((prev) =>
                                      prev.map((l, i) => (i === idx ? { ...l, wastagePercent: e.target.value } : l)),
                                    )
                                  }
                                  style={{ padding: "0.3rem 0.4rem" }}
                                />
                              </td>
                              <td style={{ width: "30px" }}>
                                <button
                                  type="button"
                                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                  style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer" }}
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <input
                  className="kalki-input"
                  value={recipeNotes}
                  onChange={(e) => setRecipeNotes(e.target.value)}
                  placeholder="Optional chef notes…"
                  style={{ marginTop: "0.65rem", width: "100%", fontSize: "0.78rem" }}
                />

                <div style={{ marginTop: "0.75rem", display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                  <button type="button" className="kalki-button kalki-button--secondary" onClick={onClose}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="kalki-button kalki-button--primary"
                    disabled={saving || !selectedSellableId || lines.length === 0}
                  >
                    {saving ? "Saving…" : applyOrgWide ? "Save Org Recipe" : "Save Branch Recipe"}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
