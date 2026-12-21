"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeftRight, CheckCircle2, Send, XCircle } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

type TransferRow = {
  id: string;
  transferNumber: string;
  fromLocationId: string;
  toLocationId: string;
  fromLocationName: string;
  toLocationName: string;
  status: "REQUESTED" | "DISPATCHED" | "RECEIVED" | "CANCELLED";
  notes: string | null;
  createdAt: string;
  lines: Array<{ id: string; itemName: string; unitOfMeasure: string; requestedQty: string; dispatchedQty: string | null; receivedQty: string | null }>;
};

type LocationOpt = { id: string; name: string };
type LedgerItem = { id: string; itemName: string; unitOfMeasure: string; currentBalance: number };

export function TransfersManager() {
  const { selected } = useSessionView();
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [locations, setLocations] = useState<LocationOpt[]>([]);
  const [items, setItems] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [toLocationId, setToLocationId] = useState("");
  const [vendorItemId, setVendorItemId] = useState("");
  const [qty, setQty] = useState("");
  const [notes, setNotes] = useState("");

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const q = `organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
      const [tRes, lRes] = await Promise.all([
        apiGet<{ transfers: TransferRow[]; locations: LocationOpt[] }>(`/api/inventory/transfers?${q}`),
        apiGet<{ items: LedgerItem[] }>(`/api/inventory-ledger?${q}`),
      ]);
      setTransfers(tRes.transfers ?? []);
      setLocations((tRes.locations ?? []).filter((l) => l.id !== selected.locationId));
      setItems(lRes.items ?? []);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load transfers" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!selected || !toLocationId || !vendorItemId || !qty) return;
    setSaving(true);
    setMessage(null);
    try {
      await apiSend("/api/inventory/transfers", "POST", {
        action: "CREATE",
        organizationId: selected.organizationId,
        fromLocationId: selected.locationId,
        toLocationId,
        notes: notes || null,
        lines: [{ fromVendorItemId: vendorItemId, requestedQty: Number(qty) }],
      });
      setQty("");
      setNotes("");
      setMessage({ tone: "success", text: "Stock transfer created. Dispatch it to deduct from this branch." });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to create transfer" });
    } finally {
      setSaving(false);
    }
  }

  async function handleAction(transferId: string, action: "DISPATCH" | "RECEIVE" | "CANCEL") {
    if (!selected) return;
    try {
      await apiSend("/api/inventory/transfers", "POST", {
        action,
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        transferId,
      });
      setMessage({ tone: "success", text: `Transfer ${action.toLowerCase()}ed successfully.` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : `Transfer ${action} failed` });
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to manage inter-branch transfers.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="TRANSFERS" />

      <div className="kalki-card kalki-card--p-md">
        <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <ArrowLeftRight size={18} color="#2563eb" /> Inter-Branch Stock Transfers
        </h1>
        <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
          Move stock safely between branches (Anakalpalayam, Avalpoondurai, Erode, Head Office) with Request → Dispatch → Receive tracking.
        </p>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleCreate(e)}>
        <h3 style={{ margin: "0 0 0.7rem 0" }}>New Outbound Transfer from {selected.locationName}</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "0.7rem" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Destination Branch *
            <select className="kalki-select" required value={toLocationId} onChange={(e) => setToLocationId(e.target.value)}>
              <option value="">Select branch…</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Item *
            <select className="kalki-select" required value={vendorItemId} onChange={(e) => setVendorItemId(e.target.value)}>
              <option value="">Select item…</option>
              {items.map((it) => <option key={it.id} value={it.id}>{it.itemName} ({it.currentBalance} {it.unitOfMeasure})</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Quantity *
            <input className="kalki-input" type="number" step="0.001" min="0.001" required value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
            Notes
            <input className="kalki-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional memo" />
          </label>
        </div>
        <div style={{ marginTop: "0.75rem", display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="kalki-button kalki-button--primary" disabled={saving}>{saving ? "Creating…" : "Create Transfer"}</button>
        </div>
      </form>

      <div className="kalki-card kalki-card--p-none" style={{ overflowX: "auto" }}>
        {loading ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="loading">Loading transfers…</StatusMessage></div>
        ) : transfers.length === 0 ? (
          <div style={{ padding: "1.5rem" }}><StatusMessage tone="empty">No inter-branch transfers recorded yet.</StatusMessage></div>
        ) : (
          <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
            <thead><tr><th>Transfer #</th><th>Route</th><th>Items</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
            <tbody>
              {transfers.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.transferNumber}</strong></td>
                  <td>{t.fromLocationName} → <strong>{t.toLocationName}</strong></td>
                  <td>{t.lines.map((l) => `${l.itemName}: ${Number(l.receivedQty ?? l.dispatchedQty ?? l.requestedQty)} ${l.unitOfMeasure}`).join(", ")}</td>
                  <td><strong style={{ fontSize: "0.74rem", color: t.status === "RECEIVED" ? "#059669" : t.status === "DISPATCHED" ? "#2563eb" : t.status === "CANCELLED" ? "#dc2626" : "#d97706" }}>{t.status}</strong></td>
                  <td>{new Date(t.createdAt).toLocaleDateString("en-IN")}</td>
                  <td>
                    <div style={{ display: "inline-flex", gap: "0.3rem" }}>
                      {t.status === "REQUESTED" && t.fromLocationId === selected.locationId && (
                        <>
                          <button type="button" className="kalki-button kalki-button--primary" style={{ padding: "0.25rem 0.6rem", fontSize: "0.74rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }} onClick={() => void handleAction(t.id, "DISPATCH")}><Send size={12} /> Dispatch</button>
                          <button type="button" className="kalki-button kalki-button--danger" style={{ padding: "0.25rem 0.5rem", fontSize: "0.74rem" }} onClick={() => void handleAction(t.id, "CANCEL")}><XCircle size={12} /></button>
                        </>
                      )}
                      {t.status === "DISPATCHED" && t.toLocationId === selected.locationId && (
                        <button type="button" className="kalki-button kalki-button--primary" style={{ padding: "0.25rem 0.6rem", fontSize: "0.74rem", background: "#059669", display: "inline-flex", alignItems: "center", gap: "0.25rem" }} onClick={() => void handleAction(t.id, "RECEIVE")}><CheckCircle2 size={12} /> Receive</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
