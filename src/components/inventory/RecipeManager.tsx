"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { convertQuantity } from "@/domains/inventory/uom";
import { InventoryNav } from "./InventoryNav";

type ItemOption = {
  id: string;
  nameEn: string;
  unit: string;
  currentPrice?: string;
  itemType?: string;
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
};

type RecipeView = {
  id: string;
  sellableItemId: string;
  sellableItemName: string;
  name: string;
  yieldQuantity: string;
  isActive: boolean;
  lines: RecipeLineView[];
};

export function RecipeManager() {
  const { selected } = useSessionView();
  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Builder state
  const [sellableItemId, setSellableItemId] = useState("");
  const [recipeName, setRecipeName] = useState("Standard Recipe");
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [rawSearch, setRawSearch] = useState("");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [lines, setLines] = useState<RecipeLineView[]>([]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoading(true);
    const query = new URLSearchParams({
      organizationId: selected.organizationId,
      locationId: selected.locationId,
    });

    Promise.allSettled([
      apiGet<{ recipes: RecipeView[] }>(`/api/inventory/recipes?${query.toString()}`),
      apiGet<{ items: ItemOption[] }>(`/api/items?${query.toString()}`),
    ])
      .then(([recipeRes, itemsRes]) => {
        if (cancelled) return;
        if (itemsRes.status === "fulfilled") {
          setItems(itemsRes.value.items ?? []);
        }
        if (recipeRes.status === "fulfilled") {
          setRecipes(recipeRes.value.recipes ?? []);
          setError(null);
        } else {
          setError(recipeRes.reason instanceof Error ? recipeRes.reason.message : "Failed to load recipes");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selected]);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const sellableItems = useMemo(() => {
    return items.filter((i) => i.itemType !== "EXPENSE" && i.itemType !== "RAW_MATERIAL");
  }, [items]);

  const filteredRawMaterials = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.id !== sellableItemId &&
        i.itemType !== "EXPENSE" &&
        i.isInventoryTracked !== false &&
        (!q || i.nameEn.toLowerCase().includes(q)),
    );
  }, [items, rawSearch, sellableItemId]);

  const filteredRecipes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    return recipes.filter(
      (r) => !q || r.sellableItemName.toLowerCase().includes(q) || r.name.toLowerCase().includes(q),
    );
  }, [recipes, recipeSearch]);

  const selectedSellable = sellableItemId ? itemMap.get(sellableItemId) : undefined;
  const sellingPrice = selectedSellable?.currentPrice ? Number(selectedSellable.currentPrice) : 0;

  const totalRecipeCost = useMemo(() => {
    return lines.reduce((sum, l) => {
      const item = itemMap.get(l.ingredientItemId);
      const basePrice = item?.currentPrice ? Number(item.currentPrice) : 0;
      const storingUnit = item?.unit ?? l.unit;
      const qtyInStoring = convertQuantity(Number(l.quantity) || 0, l.unit, storingUnit);
      const wastageMult = 1 + (Number(l.wastagePercent) || 0) / 100;
      return sum + qtyInStoring * wastageMult * basePrice;
    }, 0);
  }, [lines, itemMap]);

  const costPerPortion = totalRecipeCost / Math.max(Number(yieldQuantity) || 1, 0.0001);
  const foodCostPct = sellingPrice > 0 ? (costPerPortion / sellingPrice) * 100 : 0;

  function addIngredient(item: ItemOption) {
    if (lines.some((l) => l.ingredientItemId === item.id)) return;
    setLines((prev) => [
      ...prev,
      {
        ingredientItemId: item.id,
        ingredientName: item.nameEn,
        storingUnit: item.unit,
        quantity: 100,
        unit: item.unit || "g",
        wastagePercent: 0,
      },
    ]);
  }

  function removeLine(idx: number) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateLine(idx: number, patch: Partial<RecipeLineView>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function loadRecipeIntoBuilder(r: RecipeView, asClone = false) {
    if (!asClone) {
      setSellableItemId(r.sellableItemId);
      setRecipeName(r.name);
    } else {
      setRecipeName(`${r.name} (Copy)`);
    }
    setYieldQuantity(r.yieldQuantity);
    setLines(
      r.lines.map((l) => ({
        ingredientItemId: l.ingredientItemId,
        ingredientName: l.ingredientName,
        storingUnit: itemMap.get(l.ingredientItemId)?.unit ?? l.unit,
        quantity: l.quantity,
        unit: l.unit,
        wastagePercent: l.wastagePercent,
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
      await apiSend("/api/inventory/recipes", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        sellableItemId,
        name: recipeName,
        yieldQuantity: Number(yieldQuantity) || 1,
        lines: lines.map((l) => ({
          ingredientItemId: l.ingredientItemId,
          quantity: Number(l.quantity) || 0,
          unit: l.unit,
          wastagePercent: Number(l.wastagePercent) || 0,
        })),
      });
      const query = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
      });
      const refreshed = await apiGet<{ recipes: RecipeView[] }>(`/api/inventory/recipes?${query.toString()}`);
      setRecipes(refreshed.recipes ?? []);
      setSuccessMsg(`Saved recipe "${recipeName}" for ${selectedSellable?.nameEn ?? "item"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recipe");
    } finally {
      setSaving(false);
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to manage recipes.</StatusMessage>;
  if (loading) return <StatusMessage tone="loading">Loading Recipe / BOM Builder…</StatusMessage>;

  return (
    <div className="stack">
      <InventoryNav active="RECIPES" />
      <section className="panel">
        <div className="panel-header">
          <div>
            <p className="muted">Inventory Management · Bill of Materials</p>
            <h2>Recipe &amp; Costing Builder</h2>
            <p>{selected.organizationName} · {selected.locationName}</p>
          </div>
          <a
            href={`/inventory?organizationId=${selected.organizationId}&locationId=${selected.locationId}`}
            className="secondary-button"
            style={{ textDecoration: "none", padding: "0.5rem 1rem" }}
          >
            ← Back to Inventory
          </a>
        </div>

        {error && <StatusMessage tone="error">{error}</StatusMessage>}
        {successMsg && <StatusMessage tone="success">{successMsg}</StatusMessage>}

        <form onSubmit={(e) => void handleSave(e)} className="stack" style={{ marginTop: "1rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Sellable Menu Item *
              <select value={sellableItemId} onChange={(e) => setSellableItemId(e.target.value)} required>
                <option value="">Select menu item…</option>
                {(sellableItems.length > 0 ? sellableItems : items.filter((i) => i.itemType !== "EXPENSE")).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nameEn} {item.currentPrice ? `(₹${item.currentPrice})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Recipe Name *
              <input value={recipeName} onChange={(e) => setRecipeName(e.target.value)} required />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Yield (Portions) *
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={yieldQuantity}
                onChange={(e) => setYieldQuantity(e.target.value)}
                required
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Clone Existing Recipe
              <select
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

          {/* Split-Pane Workspace */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(260px, 1fr) minmax(420px, 2fr)",
              gap: "1rem",
              marginTop: "1rem",
              alignItems: "start",
            }}
          >
            {/* Left Pane: Raw Materials Catalog */}
            <div className="card" style={{ padding: "1rem" }}>
              <strong>Raw Materials Catalog</strong>
              <input
                type="search"
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                placeholder="Search raw materials…"
                style={{ marginTop: "0.5rem", width: "100%" }}
              />
              <div style={{ maxHeight: "320px", overflowY: "auto", marginTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {filteredRawMaterials.length === 0 ? (
                  <p className="muted">No matching items.</p>
                ) : (
                  filteredRawMaterials.map((item) => {
                    const alreadyAdded = lines.some((l) => l.ingredientItemId === item.id);
                    return (
                      <div
                        key={item.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "0.5rem",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>{item.nameEn}</div>
                          <div className="muted" style={{ fontSize: "0.8rem" }}>
                            Unit: {item.unit} {item.currentPrice ? `· ₹${item.currentPrice}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={alreadyAdded}
                          onClick={() => addIngredient(item)}
                          style={{ padding: "0.25rem 0.6rem", fontSize: "0.85rem" }}
                        >
                          {alreadyAdded ? "Added" : "+ Add"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Pane: Recipe Ingredients & Live Costing */}
            <div className="card" style={{ padding: "1rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                <strong>Recipe Ingredients ({lines.length})</strong>
                <div style={{ display: "flex", gap: "1rem", fontSize: "0.9rem" }}>
                  <span>Cost/Portion: <strong>₹{costPerPortion.toFixed(2)}</strong></span>
                  {sellingPrice > 0 && (
                    <span
                      style={{
                        fontWeight: "bold",
                        color: foodCostPct > 40 ? "var(--error)" : foodCostPct > 30 ? "#d97706" : "var(--success)",
                      }}
                    >
                      Food Cost: {foodCostPct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>

              {lines.length === 0 ? (
                <p className="muted" style={{ marginTop: "1rem" }}>
                  Click <strong>+ Add</strong> on any raw material from the left panel to build this recipe.
                </p>
              ) : (
                <div style={{ overflowX: "auto", marginTop: "0.75rem" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                    <thead>
                      <tr style={{ borderBottom: "2px solid var(--border)" }}>
                        <th style={{ padding: "0.5rem" }}>Ingredient</th>
                        <th style={{ padding: "0.5rem" }}>Qty</th>
                        <th style={{ padding: "0.5rem" }}>Unit</th>
                        <th style={{ padding: "0.5rem" }}>Wastage %</th>
                        <th style={{ padding: "0.5rem" }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, idx) => (
                        <tr key={line.ingredientItemId} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "0.5rem" }}>
                            <strong>{line.ingredientName ?? itemMap.get(line.ingredientItemId)?.nameEn}</strong>
                            <div className="muted" style={{ fontSize: "0.75rem" }}>Storing: {line.storingUnit ?? line.unit}</div>
                          </td>
                          <td style={{ padding: "0.5rem", width: "90px" }}>
                            <input
                              type="number"
                              step="0.001"
                              min="0.001"
                              value={line.quantity}
                              onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                              required
                            />
                          </td>
                          <td style={{ padding: "0.5rem", width: "80px" }}>
                            <input
                              value={line.unit}
                              onChange={(e) => updateLine(idx, { unit: e.target.value })}
                              required
                            />
                          </td>
                          <td style={{ padding: "0.5rem", width: "80px" }}>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max="100"
                              value={line.wastagePercent}
                              onChange={(e) => updateLine(idx, { wastagePercent: e.target.value })}
                            />
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <button type="button" className="secondary-button" onClick={() => removeLine(idx)}>
                              ✕
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div style={{ marginTop: "1rem", display: "flex", justifyContent: "flex-end" }}>
                <button type="submit" disabled={saving || !sellableItemId || lines.length === 0}>
                  {saving ? "Saving…" : "Save Recipe"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>Active Recipes ({recipes.length})</h3>
          <input
            type="search"
            value={recipeSearch}
            onChange={(e) => setRecipeSearch(e.target.value)}
            placeholder="Filter recipes…"
            style={{ maxWidth: "240px" }}
          />
        </div>
        {filteredRecipes.length === 0 ? (
          <p className="muted">No recipes configured yet.</p>
        ) : (
          <div className="stack" style={{ marginTop: "0.75rem" }}>
            {filteredRecipes.map((r) => (
              <div key={r.id} className="card" style={{ padding: "1rem", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem" }}>
                <div>
                  <strong>{r.sellableItemName}</strong> — {r.name} (Yield: {r.yieldQuantity})
                  <ul style={{ marginTop: "0.5rem", paddingLeft: "1.25rem" }}>
                    {r.lines.map((l) => (
                      <li key={l.id ?? l.ingredientItemId}>
                        {l.ingredientName}: {l.quantity} {l.unit}
                        {Number(l.wastagePercent) > 0 ? ` (+${l.wastagePercent}% wastage)` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
                <button type="button" className="secondary-button" onClick={() => loadRecipeIntoBuilder(r, false)}>
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
