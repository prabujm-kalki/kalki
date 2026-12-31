"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckSquare, Layers, RotateCcw, SlidersHorizontal, Sparkles, Square } from "lucide-react";
import { StatusMessage } from "@/components/StatusMessage";
import { apiSend } from "@/lib/api";
import { getCompatibleUnits, resolveCompatibleUnit } from "@/domains/inventory/uom";
import {
  DEFAULT_PORTION_RULES,
  detectPortionMultiplier,
  scaleRecipeQuantity,
  type PortionRule,
} from "@/domains/inventory/recipe-bulk";

export type BulkItemOption = {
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

export type BulkRecipeLineDraft = {
  ingredientItemId: string;
  ingredientName?: string;
  storingUnit?: string;
  quantity: number | string;
  unit: string;
  wastagePercent: number | string;
  isTrackable?: boolean;
  isInventoryTracked?: boolean;
};

type Props = {
  organizationId: string;
  locationId: string;
  sellableItems: BulkItemOption[];
  rawMaterials: BulkItemOption[];
  configuredItemIds: Set<string>;
  itemMap: Map<string, BulkItemOption>;
  presetLines?: BulkRecipeLineDraft[] | null;
  presetSearch?: string;
  onClearPreset?: () => void;
  onSaved: (message: string) => Promise<void> | void;
};

const PORTION_RULES_STORAGE_KEY = "kalki_bulk_recipe_portion_rules_v1";
const QUICK_QTY_PRESETS = [50, 100, 150, 200, 250, 500, 1];
const QUICK_MULTIPLIERS = [0.25, 0.5, 1, 1.5, 2];

export function BulkRecipeConfigurator({
  organizationId,
  locationId,
  sellableItems,
  rawMaterials,
  configuredItemIds,
  itemMap,
  presetLines,
  presetSearch,
  onClearPreset,
  onSaved,
}: Props) {
  const [dishSearch, setDishSearch] = useState(presetSearch || "");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "UNCONFIGURED" | "CONFIGURED">("ALL");

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [multipliers, setMultipliers] = useState<Record<string, number>>({});
  const [portionRules, setPortionRules] = useState<PortionRule[]>(DEFAULT_PORTION_RULES);
  const [showRulesEditor, setShowRulesEditor] = useState(false);

  const [rawSearch, setRawSearch] = useState("");
  const [lines, setLines] = useState<BulkRecipeLineDraft[]>(presetLines ?? []);
  const [mode, setMode] = useState<"APPEND" | "REPLACE">("APPEND");
  const [applyOrgWide, setApplyOrgWide] = useState(true);
  const [recipeName, setRecipeName] = useState("Standard Recipe");
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load saved portion rules from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PORTION_RULES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as PortionRule[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPortionRules(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (presetLines && presetLines.length > 0) {
      setLines(presetLines);
    }
  }, [presetLines]);

  useEffect(() => {
    if (presetSearch !== undefined && presetSearch !== "") {
      setDishSearch(presetSearch);
    }
  }, [presetSearch]);

  function savePortionRules(next: PortionRule[]) {
    setPortionRules(next);
    try {
      window.localStorage.setItem(PORTION_RULES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of sellableItems) {
      if (item.categoryName) set.add(item.categoryName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sellableItems]);

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    return sellableItems.filter((item) => {
      const isConfigured = configuredItemIds.has(item.id);
      if (statusFilter === "UNCONFIGURED" && isConfigured) return false;
      if (statusFilter === "CONFIGURED" && !isConfigured) return false;
      if (categoryFilter !== "ALL" && (item.categoryName || "") !== categoryFilter) return false;
      if (q && !item.nameEn.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sellableItems, configuredItemIds, statusFilter, categoryFilter, dishSearch]);

  const filteredRaw = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    if (!q) return rawMaterials.slice(0, 60);
    return rawMaterials.filter((r) => r.nameEn.toLowerCase().includes(q)).slice(0, 60);
  }, [rawMaterials, rawSearch]);

  function getItemMultiplier(item: BulkItemOption): number {
    if (multipliers[item.id] !== undefined) return multipliers[item.id];
    return detectPortionMultiplier(item.nameEn, portionRules).multiplier;
  }

  function toggleSelect(item: BulkItemOption) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
        if (multipliers[item.id] === undefined) {
          const detected = detectPortionMultiplier(item.nameEn, portionRules).multiplier;
          setMultipliers((m) => ({ ...m, [item.id]: detected }));
        }
      }
      return next;
    });
  }

  function selectBatch(itemsToSelect: BulkItemOption[]) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const it of itemsToSelect) next.add(it.id);
      return next;
    });
    setMultipliers((prev) => {
      const next = { ...prev };
      for (const it of itemsToSelect) {
        if (next[it.id] === undefined) {
          next[it.id] = detectPortionMultiplier(it.nameEn, portionRules).multiplier;
        }
      }
      return next;
    });
  }

  function redetectAllMultipliers() {
    setMultipliers((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        const item = itemMap.get(id);
        if (item) {
          next[id] = detectPortionMultiplier(item.nameEn, portionRules).multiplier;
        }
      }
      return next;
    });
  }

  function addIngredient(item: BulkItemOption) {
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
        quantity: defaultUnit === "g" || defaultUnit === "ml" ? 100 : 1,
        unit: defaultUnit,
        wastagePercent: 0,
        isTrackable: item.isTrackable,
        isInventoryTracked: item.isInventoryTracked,
      },
    ]);
  }

  function updateLine(idx: number, patch: Partial<BulkRecipeLineDraft>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function removeLine(idx: number) {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  }

  const selectedDishes = useMemo(
    () => sellableItems.filter((i) => selectedIds.has(i.id)),
    [sellableItems, selectedIds],
  );

  const existingSelectedCount = useMemo(
    () => selectedDishes.filter((d) => configuredItemIds.has(d.id)).length,
    [selectedDishes, configuredItemIds],
  );

  async function handleBulkSubmit(e: FormEvent) {
    e.preventDefault();
    if (selectedDishes.length === 0 || lines.length === 0) return;

    setSaving(true);
    setError(null);
    try {
      const res = await apiSend<{
        createdCount: number;
        updatedCount: number;
        totalProcessed: number;
        autoMappedCount: number;
      }>("/api/inventory/recipes/bulk", "POST", {
        organizationId,
        locationId,
        applyOrgWide,
        mode,
        recipeName,
        yieldQuantity: Number(yieldQuantity) || 1,
        isSubRecipe: false,
        lines: lines.map((l) => ({
          ingredientItemId: l.ingredientItemId,
          quantity: Number(l.quantity) || 0,
          unit: l.unit,
          wastagePercent: Number(l.wastagePercent) || 0,
        })),
        targets: selectedDishes.map((d) => ({
          sellableItemId: d.id,
          multiplier: getItemMultiplier(d),
        })),
      });

      const autoMsg = res.autoMappedCount > 0 ? ` Auto-linked ${res.autoMappedCount} TM Bill item(s).` : "";
      const summaryMsg = `Bulk saved ${res.totalProcessed} dish(es): ${res.createdCount} new, ${res.updatedCount} updated (${mode === "APPEND" ? "Added/Updated ingredients" : "Replaced recipe"}).${autoMsg}`;
      setSelectedIds(new Set());
      onClearPreset?.();
      await onSaved(summaryMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply bulk recipes");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleBulkSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: "0.9rem", marginTop: "0.85rem" }}>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}

      {/* Step 1: Filter & Multi-Select Dishes */}
      <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#f8fafc" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <Layers size={16} color="#2563eb" />
            <strong style={{ fontSize: "0.9rem", color: "#0f172a" }}>
              1. Search &amp; Select Dishes ({selectedIds.size} selected of {filteredDishes.length} shown)
            </strong>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="kalki-button kalki-button--secondary"
              style={{ padding: "0.28rem 0.6rem", fontSize: "0.75rem" }}
              onClick={() => selectBatch(filteredDishes)}
              disabled={filteredDishes.length === 0}
            >
              Select All Matching ({filteredDishes.length})
            </button>
            <button
              type="button"
              className="kalki-button kalki-button--secondary"
              style={{ padding: "0.28rem 0.6rem", fontSize: "0.75rem" }}
              onClick={() => selectBatch(filteredDishes.filter((d) => !configuredItemIds.has(d.id)))}
              disabled={filteredDishes.every((d) => configuredItemIds.has(d.id))}
            >
              Select Unconfigured
            </button>
            <button
              type="button"
              className="kalki-button kalki-button--secondary"
              style={{ padding: "0.28rem 0.6rem", fontSize: "0.75rem" }}
              onClick={() => setSelectedIds(new Set())}
              disabled={selectedIds.size === 0}
            >
              Clear
            </button>
            <button
              type="button"
              className="kalki-button kalki-button--secondary"
              style={{ padding: "0.28rem 0.6rem", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
              onClick={() => setShowRulesEditor((v) => !v)}
            >
              <SlidersHorizontal size={12} /> Portion Rules
            </button>
          </div>
        </div>

        {/* Portion Keyword Rules Configurator */}
        {showRulesEditor && (
          <div style={{ marginTop: "0.65rem", padding: "0.7rem", background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "8px", fontSize: "0.78rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.45rem", flexWrap: "wrap", gap: "0.4rem" }}>
              <strong>Auto-Portion Detection Rules (saved in browser)</strong>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button
                  type="button"
                  className="kalki-button kalki-button--secondary"
                  style={{ padding: "0.2rem 0.5rem", fontSize: "0.72rem" }}
                  onClick={redetectAllMultipliers}
                >
                  Re-detect Selected
                </button>
                <button
                  type="button"
                  className="kalki-button kalki-button--secondary"
                  style={{ padding: "0.2rem 0.5rem", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
                  onClick={() => savePortionRules(DEFAULT_PORTION_RULES)}
                >
                  <RotateCcw size={11} /> Reset Defaults
                </button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.5rem" }}>
              {portionRules.map((rule, idx) => (
                <div key={rule.id} style={{ display: "flex", gap: "0.35rem", alignItems: "center", border: "1px solid #e2e8f0", padding: "0.35rem 0.5rem", borderRadius: "6px" }}>
                  <input
                    className="kalki-input"
                    value={rule.keywords.join(", ")}
                    onChange={(e) => {
                      const next = portionRules.map((r, i) =>
                        i === idx
                          ? { ...r, keywords: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) }
                          : r,
                      );
                      savePortionRules(next);
                    }}
                    placeholder="half, 1/2"
                    style={{ flex: 1, padding: "0.25rem 0.4rem", fontSize: "0.74rem" }}
                    title="Comma-separated keywords"
                  />
                  <input
                    className="kalki-input"
                    type="number"
                    step="0.05"
                    min="0.05"
                    max="20"
                    value={rule.multiplier}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 1;
                      const next = portionRules.map((r, i) => (i === idx ? { ...r, multiplier: val } : r));
                      savePortionRules(next);
                    }}
                    style={{ width: "64px", padding: "0.25rem 0.35rem", fontSize: "0.74rem" }}
                    title="Multiplier"
                  />
                  <span style={{ color: "#64748b", fontWeight: 600 }}>x</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Search & Filters */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.5rem", marginTop: "0.65rem" }}>
          <input
            className="kalki-input"
            type="search"
            value={dishSearch}
            onChange={(e) => setDishSearch(e.target.value)}
            placeholder="Search e.g. tandoori, chicken, boneless…"
          />
          <select className="kalki-select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select className="kalki-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "ALL" | "UNCONFIGURED" | "CONFIGURED")}>
            <option value="ALL">All Statuses ({sellableItems.length})</option>
            <option value="UNCONFIGURED">Needs Recipe Only</option>
            <option value="CONFIGURED">Already Configured Only</option>
          </select>
        </div>

        {/* Multi-select Dish List with Portion Multiplier */}
        <div style={{ maxHeight: "270px", overflowY: "auto", marginTop: "0.65rem", border: "1px solid #e2e8f0", borderRadius: "8px", background: "#ffffff" }}>
          {filteredDishes.length === 0 ? (
            <div style={{ padding: "1rem", textAlign: "center", fontSize: "0.82rem", color: "#64748b" }}>
              No dishes match your search/filters.
            </div>
          ) : (
            <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
              <thead>
                <tr>
                  <th style={{ width: "36px" }}></th>
                  <th>Dish Name</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th style={{ width: "210px" }}>Portion Multiplier</th>
                </tr>
              </thead>
              <tbody>
                {filteredDishes.slice(0, 150).map((item) => {
                  const checked = selectedIds.has(item.id);
                  const isConfigured = configuredItemIds.has(item.id);
                  const detected = detectPortionMultiplier(item.nameEn, portionRules);
                  const mult = getItemMultiplier(item);
                  return (
                    <tr
                      key={item.id}
                      style={{ background: checked ? "#eff6ff" : undefined, cursor: "pointer" }}
                      onClick={() => toggleSelect(item)}
                    >
                      <td>
                        {checked ? <CheckSquare size={16} color="#2563eb" /> : <Square size={16} color="#94a3b8" />}
                      </td>
                      <td>
                        <strong style={{ color: "#0f172a" }}>{item.nameEn}</strong>
                        {item.currentPrice ? <span style={{ color: "#64748b", marginLeft: "0.4rem", fontSize: "0.72rem" }}>₹{item.currentPrice}</span> : null}
                      </td>
                      <td style={{ color: "#64748b", fontSize: "0.74rem" }}>{item.categoryName || "—"}</td>
                      <td>
                        <span style={{ fontSize: "0.72rem", fontWeight: 600, color: isConfigured ? "#059669" : "#d97706" }}>
                          {isConfigured ? "✓ Configured" : "Needs Recipe"}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
                          <input
                            className="kalki-input"
                            type="number"
                            step="0.05"
                            min="0.05"
                            max="50"
                            value={mult}
                            onChange={(e) => {
                              const val = Math.max(0.05, Number(e.target.value) || 1);
                              setMultipliers((prev) => ({ ...prev, [item.id]: val }));
                            }}
                            style={{ width: "60px", padding: "0.2rem 0.35rem", fontSize: "0.76rem" }}
                          />
                          {QUICK_MULTIPLIERS.map((qm) => (
                            <button
                              key={qm}
                              type="button"
                              onClick={() => setMultipliers((prev) => ({ ...prev, [item.id]: qm }))}
                              style={{
                                border: "1px solid",
                                borderColor: mult === qm ? "#2563eb" : "#cbd5e1",
                                background: mult === qm ? "#dbeafe" : "#f8fafc",
                                color: mult === qm ? "#1d4ed8" : "#475569",
                                borderRadius: "4px",
                                padding: "0.1rem 0.32rem",
                                fontSize: "0.7rem",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              {qm}x
                            </button>
                          ))}
                          {detected.matchedLabel && (
                            <span style={{ fontSize: "0.68rem", color: "#2563eb" }} title="Auto-detected from dish name">
                              <Sparkles size={10} style={{ verticalAlign: "middle" }} />
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Step 2: Base Ingredients (for 1x Full Portion) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "0.85rem", alignItems: "start" }}>
        <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#f8fafc" }}>
          <strong style={{ fontSize: "0.88rem" }}>2. Pick Ingredient(s) to Apply</strong>
          <input
            className="kalki-input"
            type="search"
            value={rawSearch}
            onChange={(e) => setRawSearch(e.target.value)}
            placeholder="Search chicken boneless, tandoori masala…"
            style={{ marginTop: "0.5rem", width: "100%" }}
          />
          <div style={{ maxHeight: "260px", overflowY: "auto", marginTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            {filteredRaw.map((item) => {
              const added = lines.some((l) => l.ingredientItemId === item.id);
              return (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "0.4rem 0.6rem",
                    background: "#ffffff",
                    borderRadius: "7px",
                    border: "1px solid #e2e8f0",
                    gap: "0.5rem",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "0.81rem", color: "#0f172a" }}>{item.nameEn}</div>
                    <div style={{ fontSize: "0.71rem", color: "#64748b" }}>{item.unit}</div>
                  </div>
                  <button
                    type="button"
                    className="kalki-button kalki-button--secondary"
                    disabled={added}
                    onClick={() => addIngredient(item)}
                    style={{ padding: "0.22rem 0.55rem", fontSize: "0.75rem", flexShrink: 0 }}
                  >
                    {added ? "Added" : "+ Add"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "0.85rem", background: "#ffffff" }}>
          <strong style={{ fontSize: "0.88rem" }}>Base Quantities (for 1x Full Portion)</strong>
          {lines.length === 0 ? (
            <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "1rem 0" }}>
              Add 1 or more ingredients from the left (e.g., <strong>Chicken Boneless — 250 g</strong>). Half (0.5x) dishes will automatically receive <strong>125 g</strong>.
            </p>
          ) : (
            <div style={{ overflowX: "auto", marginTop: "0.6rem" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Base Qty (1x)</th>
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
                          <div style={{ display: "flex", gap: "0.22rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                            {QUICK_QTY_PRESETS.map((qVal) => (
                              <button
                                key={qVal}
                                type="button"
                                onClick={() => updateLine(idx, { quantity: qVal })}
                                style={{
                                  border: "1px solid #cbd5e1",
                                  background: Number(line.quantity) === qVal ? "#dbeafe" : "#f8fafc",
                                  borderRadius: "4px",
                                  padding: "0.08rem 0.3rem",
                                  fontSize: "0.68rem",
                                  cursor: "pointer",
                                }}
                              >
                                {qVal}
                              </button>
                            ))}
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
                                onChange={(e) => updateLine(idx, { unit: e.target.value })}
                                style={{ padding: "0.3rem 0.35rem" }}
                              >
                                {resolved.isExtra && <option value={line.unit}>{line.unit}</option>}
                                {units.map((u) => <option key={u} value={u}>{u}</option>)}
                              </select>
                            );
                          })()}
                        </td>
                        <td style={{ width: "68px" }}>
                          <input
                            className="kalki-input"
                            type="number"
                            step="0.5"
                            min="0"
                            max="100"
                            value={line.wastagePercent}
                            onChange={(e) => updateLine(idx, { wastagePercent: e.target.value })}
                            style={{ padding: "0.3rem 0.4rem" }}
                          />
                        </td>
                        <td style={{ width: "32px" }}>
                          <button type="button" onClick={() => removeLine(idx)} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer" }}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Step 3: Apply Mode, Preview & Submit */}
      <div style={{ border: "1px solid #bfdbfe", borderRadius: "10px", padding: "0.85rem", background: "#eff6ff", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center", fontSize: "0.82rem" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, cursor: "pointer" }}>
              <input type="radio" name="bulkMode" checked={mode === "APPEND"} onChange={() => setMode("APPEND")} />
              Add / Update Ingredient(s) (keeps other existing ingredients)
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, cursor: "pointer" }}>
              <input type="radio" name="bulkMode" checked={mode === "REPLACE"} onChange={() => setMode("REPLACE")} />
              Replace Full Recipe
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, cursor: "pointer" }}>
              <input type="checkbox" checked={applyOrgWide} onChange={(e) => setApplyOrgWide(e.target.checked)} />
              Apply to ALL branches (Org Template)
            </label>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <input
              className="kalki-input"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder="Recipe Name"
              style={{ width: "155px", fontSize: "0.78rem", padding: "0.3rem 0.5rem" }}
              title="Recipe name for new recipes"
            />
            <input
              className="kalki-input"
              type="number"
              step="0.01"
              min="0.01"
              value={yieldQuantity}
              onChange={(e) => setYieldQuantity(e.target.value)}
              style={{ width: "75px", fontSize: "0.78rem", padding: "0.3rem 0.5rem" }}
              title="Yield portions"
            />
          </div>
        </div>

        {/* Live Preview of Selected Dishes */}
        {selectedDishes.length > 0 && lines.length > 0 && (
          <div style={{ background: "#ffffff", borderRadius: "8px", padding: "0.6rem 0.75rem", border: "1px solid #dbeafe", fontSize: "0.76rem", color: "#1e3a8a" }}>
            <div style={{ fontWeight: 700, marginBottom: "0.3rem" }}>
              Preview ({selectedDishes.length} dishes: {selectedDishes.length - existingSelectedCount} new, {existingSelectedCount} existing):
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", maxHeight: "160px", overflowY: "auto" }}>
              {selectedDishes.map((d) => {
                const mult = getItemMultiplier(d);
                const firstLine = lines[0];
                const scaled = scaleRecipeQuantity(Number(firstLine.quantity) || 0, mult);
                return (
                  <span key={d.id} style={{ background: "#f1f5f9", color: "#0f172a", padding: "0.18rem 0.45rem", borderRadius: "6px", border: "1px solid #cbd5e1" }}>
                    {d.nameEn} ({mult}x) → <strong>{scaled} {firstLine.unit}</strong> {firstLine.ingredientName ?? ""}
                    {lines.length > 1 ? ` +${lines.length - 1} more` : ""}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="submit"
            className="kalki-button kalki-button--primary"
            disabled={saving || selectedDishes.length === 0 || lines.length === 0}
          >
            {saving
              ? `Applying to ${selectedDishes.length} dishes…`
              : `Apply to ${selectedDishes.length} Selected Dish${selectedDishes.length === 1 ? "" : "es"}`}
          </button>
        </div>
      </div>
    </form>
  );
}
