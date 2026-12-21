"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Factory } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { FilterBar, TablePagination } from "@/components/DataTable";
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
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b) =>
      !q || b.batchNumber.toLowerCase().includes(q) || b.outputItemName.toLowerCase().includes(q) || b.businessDate.includes(q),
    );
  }, [batches, search]);

  const totalPages = Math.max(1, Math.ceil(filteredBatches.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedBatches = filteredBatches.slice((safePage - 1) * pageSize, safePage * pageSize);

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

      <FilterBar
        searchQuery={search}
        onSearchChange={(val) => { setSearch(val); setCurrentPage(1); }}
        searchPlaceholder="Search batch #, item, or date…"
        onResetFilters={() => { setSearch(""); setCurrentPage(1); }}
      />

      <div className="kalki-card kalki-card--p-none" style={{ overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading production history…</StatusMessage></div>
        ) : filteredBatches.length === 0 ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">{batches.length === 0 ? "No prep batches recorded yet." : "No prep batches match your search."}</StatusMessage></div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                <thead><tr><th>Batch #</th><th>Date</th><th>Output Item</th><th>Planned / Actual</th><th>Input Cost</th><th>Cost / Unit</th></tr></thead>
                <tbody>
                  {pagedBatches.map((b) => (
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
            </div>
            <TablePagination totalItems={filteredBatches.length} currentPage={safePage} pageSize={pageSize} onPageChange={setCurrentPage} onPageSizeChange={setPageSize} itemLabel="batches" />
          </>
        )}
      </div>
    </div>
  );
}
