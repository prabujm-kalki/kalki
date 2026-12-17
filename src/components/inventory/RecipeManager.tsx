"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";

type ItemOption = {
  id: string;
  nameEn: string;
  unit: string;
};

type RecipeLineView = {
  id?: string;
  ingredientItemId: string;
  ingredientName?: string;
  quantity: number | string;
  unit: string;
  wastagePercent: number | string;
};

type RecipeView = {
  id: string;
  sellableItemId: string;
  sellableItemName: string;
  name: string;
  yieldQuantity: string;
  lines: RecipeLineView[];
};

export function RecipeManager() {
  const { selected } = useSessionView();
  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [sellableItemId, setSellableItemId] = useState("");
  const [recipeName, setRecipeName] = useState("Standard Recipe");
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [lines, setLines] = useState<RecipeLineView[]>([
    { ingredientItemId: "", quantity: 100, unit: "g", wastagePercent: 0 },
  ]);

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

  function addLine() {
    setLines((prev) => [...prev, { ingredientItemId: "", quantity: 100, unit: "g", wastagePercent: 0 }]);
  }

  function removeLine(idx: number) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateLine(idx: number, patch: Partial<RecipeLineView>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected || !sellableItemId) return;
    setSaving(true);
    setError(null);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recipe");
    } finally {
      setSaving(false);
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to manage recipes.</StatusMessage>;
  if (loading) return <StatusMessage tone="loading">Loading recipes…</StatusMessage>;

  return (
    <div className="stack">
      <section className="panel">
        <h3>Configure Item Recipe / BOM</h3>
        <p className="muted">Link sellable menu items to raw ingredients for automatic POS stock deduction.</p>
        {error && <StatusMessage tone="error">{error}</StatusMessage>}

        <form onSubmit={(e) => void handleSave(e)} className="stack" style={{ marginTop: "1rem" }}>
          <div className="grid">
            <label>
              Sellable Menu Item *
              <select value={sellableItemId} onChange={(e) => setSellableItemId(e.target.value)} required>
                <option value="">Select item…</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Recipe Name
              <input value={recipeName} onChange={(e) => setRecipeName(e.target.value)} required />
            </label>
            <label>
              Yield Quantity (Portions)
              <input
                type="number"
                step="0.01"
                value={yieldQuantity}
                onChange={(e) => setYieldQuantity(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="stack" style={{ marginTop: "0.75rem" }}>
            <strong>Ingredients</strong>
            {lines.map((line, idx) => (
              <div key={idx} className="grid" style={{ alignItems: "end" }}>
                <label>
                  Ingredient *
                  <select
                    value={line.ingredientItemId}
                    onChange={(e) => updateLine(idx, { ingredientItemId: e.target.value })}
                    required
                  >
                    <option value="">Select ingredient…</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nameEn} ({item.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Qty *
                  <input
                    type="number"
                    step="0.001"
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                    required
                  />
                </label>
                <label>
                  Unit *
                  <input
                    value={line.unit}
                    onChange={(e) => updateLine(idx, { unit: e.target.value })}
                    placeholder="g, ml, pcs"
                    required
                  />
                </label>
                <label>
                  Wastage %
                  <input
                    type="number"
                    step="0.1"
                    value={line.wastagePercent}
                    onChange={(e) => updateLine(idx, { wastagePercent: e.target.value })}
                  />
                </label>
                {lines.length > 1 && (
                  <button type="button" onClick={() => removeLine(idx)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <div>
              <button type="button" onClick={addLine}>
                + Add Ingredient
              </button>
            </div>
          </div>

          <div style={{ marginTop: "1rem" }}>
            <button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save Recipe"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h3>Active Recipes ({recipes.length})</h3>
        {recipes.length === 0 ? (
          <p className="muted">No recipes configured yet.</p>
        ) : (
          <div className="stack">
            {recipes.map((r) => (
              <div key={r.id} className="card" style={{ padding: "1rem" }}>
                <strong>{r.sellableItemName}</strong> — {r.name} (Yield: {r.yieldQuantity})
                <ul style={{ marginTop: "0.5rem", paddingLeft: "1.25rem" }}>
                  {r.lines.map((l) => (
                    <li key={l.id}>
                      {l.ingredientName}: {l.quantity} {l.unit}
                      {Number(l.wastagePercent) > 0 ? ` (+${l.wastagePercent}% wastage)` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
