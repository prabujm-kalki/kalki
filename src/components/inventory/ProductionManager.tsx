"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Factory } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

type SubRecipeOpt = {
  id: string;
  name: string;
  outputItemName: string;
  outputUnit: string;
  yieldQuantity: string;
  isSubRecipe: boolean;
};

type BatchRow = {
  id: string;
  batchNumber: string;
  businessDate: string;
  outputItemName: string;
  plannedYield: string;
  actualYield: string;
  unitOfMeasure: string;
  totalInputCost: string;
  unitOutputCost: string;
};

export function ProductionManager() {
  const { selected } = useSessionView();
  const [recipes, setRecipes] = useState<SubRecipeOpt[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [recipeId, setRecipeId] = useState("");
  const [multiplier, setMultiplier] = useState("1");
  const [actualYield, setActualYield] = useState("");
  const [notes, setNotes] = useState("");

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const res = await apiGet<{ recipes: SubRecipeOpt[]; batches: BatchRow[] }>(
        `/api/inventory/production?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
      );
      setRecipes(res.recipes ?? []);
      setBatches(res.batches ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load batch prep" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedRecipe = recipes.find((r) => r.id === recipeId);
  const planned = selectedRecipe ? Number(selectedRecipe.yieldQuantity) * (Number(multiplier) || 1) : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selected || !recipeId) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiSend<{ batch: BatchRow }>("/api/inventory/production", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        recipeId,
        batchMultiplier: Number(multiplier) || 1,
        actualYield: Number(actualYield || planned) || 1,
        notes: notes || null,
      });
      setMessage({ tone: "success", text: `Recorded batch ${res.batch.batchNumber}: raw ingredients deducted & output added.` });
      setActualYield("");
      setNotes("");
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Batch prep failed" });
    } finally {
      setSaving(false);
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to record batch prep runs.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="PRODUCTION" />

      <div className="kalki-card kalki-card--p-md">
        <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <Factory size={18} color="#7c3aed" /> Batch Prep &amp; Sub-Recipe Production
        </h1>
        <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
          Convert raw materials into semi-finished kitchen stock (e.g., Marinated Chicken, Gravy Base, Half-Boiled Portions).
        </p>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleSubmit(e)}>
        <h3 style={{ margin: "0 0 0.7rem 0" }}>Record Kitchen Prep Batch</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.7rem" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Sub-Recipe / Dish Recipe *
            <select className="kalki-select" required value={recipeId} onChange={(e) => setRecipeId(e.target.value)}>
              <option value="">Select recipe…</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>{r.outputItemName} — {r.name} (Yield {r.yieldQuantity} {r.outputUnit}){r.isSubRecipe ? " ★" : ""}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Batch Multiplier *
            <input className="kalki-input" type="number" step="0.5" min="0.1" required value={multiplier} onChange={(e) => setMultiplier(e.target.value)} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Actual Yield ({selectedRecipe?.outputUnit || "unit"})
            <input className="kalki-input" type="number" step="0.01" min="0.01" placeholder={planned ? String(planned) : "Actual"} value={actualYield} onChange={(e) => setActualYield(e.target.value)} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Notes
            <input className="kalki-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Morning prep batch…" />
          </label>
        </div>
        <div style={{ marginTop: "0.75rem", display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="kalki-button kalki-button--primary" disabled={saving || recipes.length === 0}>{saving ? "Processing…" : "Post Prep Batch"}</button>
        </div>
      </form>

      <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading production history…</StatusMessage></div>
        ) : batches.length === 0 ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No prep batches recorded yet.</StatusMessage></div>
        ) : (
          <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
            <thead><tr><th>Batch #</th><th>Date</th><th>Output Item</th><th>Planned / Actual</th><th>Input Cost</th><th>Cost / Unit</th></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.batchNumber}</strong></td>
                  <td>{b.businessDate}</td>
                  <td><strong>{b.outputItemName}</strong></td>
                  <td>{Number(b.plannedYield)} / <strong>{Number(b.actualYield)} {b.unitOfMeasure}</strong></td>
                  <td>₹{Number(b.totalInputCost).toFixed(2)}</td>
                  <td><strong>₹{Number(b.unitOutputCost).toFixed(2)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
