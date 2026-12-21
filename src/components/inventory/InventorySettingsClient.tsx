"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Settings, ShieldAlert } from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

type SettingsState = {
  autoDeductOnSale: boolean;
  inventoryStartDate: string | null;
  allowNegativeStock: boolean;
  blindEodCount: boolean;
  varianceTolerancePct: number;
  varianceAlertAmount: number;
  autoPostEodAdjustment: boolean;
  requireWasteApprovalAboveAmount: number;
  defaultWastageReason: string;
  businessDayStartTime: string;
  isLocationOverride?: boolean;
};

type HygieneState = {
  untrackedRawMaterialsCount: number;
  trackedExpensesCount: number;
  duplicateNamesCount: number;
  untrackedRawMaterials: Array<{ id: string; nameEn: string; unit: string }>;
  trackedExpenses: Array<{ id: string; nameEn: string; unit: string }>;
  duplicates: Array<{ normName: string; cnt: number; units: string }>;
};

export function InventorySettingsClient() {
  const { selected } = useSessionView();
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [hygiene, setHygiene] = useState<HygieneState | null>(null);
  const [applyOrgWide, setApplyOrgWide] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const res = await apiGet<{ settings: SettingsState; hygiene: HygieneState }>(
        `/api/inventory/settings?organizationId=${selected.organizationId}&locationId=${selected.locationId}`,
      );
      setSettings(res.settings);
      setHygiene(res.hygiene);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to load settings" });
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selected || !settings) return;
    setSaving(true);
    setMessage(null);
    try {
      const { isLocationOverride: _ignored, ...settingsPayload } = settings;
      await apiSend("/api/inventory/settings", "PUT", {
        ...settingsPayload,
        organizationId: selected.organizationId,
        locationId: applyOrgWide ? null : selected.locationId,
        inventoryStartDate: settings.inventoryStartDate || null,
      });
      setMessage({ tone: "success", text: `Saved inventory settings (${applyOrgWide ? "org-wide default" : selected.locationName}).` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to save settings" });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleTracking(itemIds: string[], isTrackable: boolean) {
    if (!selected || itemIds.length === 0) return;
    try {
      await apiSend("/api/inventory/settings", "PUT", {
        action: "UPDATE_ITEM_TRACKING",
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        itemIds,
        isTrackable,
      });
      setMessage({ tone: "success", text: `Updated tracking flag for ${itemIds.length} item(s).` });
      await loadData();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Failed to update item tracking" });
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select a location to manage inventory settings.</StatusMessage>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="SETTINGS" />

      <div className="kalki-card kalki-card--p-md">
        <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <Settings size={18} color="#475569" /> Inventory Settings &amp; Data Hygiene
        </h1>
        <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
          Configure cut-off dates, auto-deduction, blind EOD counts, tolerance rules &amp; clean up untracked items.
        </p>
      </div>

      {message && <StatusMessage tone={message.tone === "success" ? "success" : "error"}>{message.text}</StatusMessage>}

      {loading || !settings ? (
        <StatusMessage tone="loading">Loading inventory settings…</StatusMessage>
      ) : (
        <>
          <form className="kalki-card kalki-card--p-md" onSubmit={(e) => void handleSave(e)} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.8rem" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                Inventory Start Date (Cut-off)
                <input className="kalki-input" type="date" value={settings.inventoryStartDate || ""} onChange={(e) => setSettings({ ...settings, inventoryStartDate: e.target.value || null })} />
                <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: 400 }}>Prevents old historical TM Bill orders from deducting stock.</span>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                Business Day Start Time (IST)
                <input className="kalki-input" type="time" value={settings.businessDayStartTime} onChange={(e) => setSettings({ ...settings, businessDayStartTime: e.target.value })} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                EOD Variance Tolerance (%)
                <input className="kalki-input" type="number" step="0.5" min="0" max="100" value={settings.varianceTolerancePct} onChange={(e) => setSettings({ ...settings, varianceTolerancePct: Number(e.target.value) })} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                Variance Alert Threshold (₹)
                <input className="kalki-input" type="number" min="0" value={settings.varianceAlertAmount} onChange={(e) => setSettings({ ...settings, varianceAlertAmount: Number(e.target.value) })} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.8rem", fontWeight: 600 }}>
                Waste Approval Above (₹)
                <input className="kalki-input" type="number" min="0" value={settings.requireWasteApprovalAboveAmount} onChange={(e) => setSettings({ ...settings, requireWasteApprovalAboveAmount: Number(e.target.value) })} />
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.65rem", fontSize: "0.84rem" }}>
              {[
                { key: "autoDeductOnSale" as const, label: "Auto-deduct stock on TM Bill sales" },
                { key: "blindEodCount" as const, label: "Blind EOD Count (hide expected qty from staff)" },
                { key: "autoPostEodAdjustment" as const, label: "Auto-approve & post EOD adjustments without supervisor review" },
                { key: "allowNegativeStock" as const, label: "Allow negative ledger balance during service" },
              ].map((opt) => (
                <label key={opt.key} style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.55rem 0.75rem", border: "1px solid #e2e8f0", borderRadius: "8px", cursor: "pointer", fontWeight: 500 }}>
                  <input type="checkbox" checked={settings[opt.key]} onChange={(e) => setSettings({ ...settings, [opt.key]: e.target.checked })} />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", fontWeight: 600, cursor: "pointer" }}>
                <input type="checkbox" checked={applyOrgWide} onChange={(e) => setApplyOrgWide(e.target.checked)} />
                Save as Org-Wide Default (all branches)
              </label>
              <button type="submit" className="kalki-button kalki-button--primary" disabled={saving}>
                {saving ? "Saving…" : "Save Settings"}
              </button>
            </div>
          </form>

          {/* Data Hygiene Panel */}
          {hygiene && (
            <div className="kalki-card kalki-card--p-md">
              <h3 style={{ margin: "0 0 0.7rem 0", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <ShieldAlert size={17} color="#d97706" /> Master Data Hygiene
              </h3>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
                <div style={{ padding: "0.75rem", border: "1px solid #fde68a", background: "#fffbeb", borderRadius: "8px" }}>
                  <div style={{ fontWeight: 700, color: "#92400e" }}>Untracked Raw Materials ({hygiene.untrackedRawMaterialsCount})</div>
                  <p style={{ fontSize: "0.74rem", color: "#92400e", margin: "0.25rem 0 0.5rem 0" }}>
                    e.g. Egg, Butter, Milk may be disabled. Enable only real kitchen ingredients to track.
                  </p>
                  <div style={{ maxHeight: "180px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                    {hygiene.untrackedRawMaterials.slice(0, 25).map((u) => (
                      <div key={u.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", background: "#fff", padding: "0.25rem 0.5rem", borderRadius: "5px" }}>
                        <span>{u.nameEn} ({u.unit})</span>
                        <button type="button" className="kalki-button kalki-button--secondary" style={{ padding: "0.15rem 0.45rem", fontSize: "0.7rem" }} onClick={() => void handleToggleTracking([u.id], true)}>Track</button>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ padding: "0.75rem", border: "1px solid #fecaca", background: "#fef2f2", borderRadius: "8px" }}>
                  <div style={{ fontWeight: 700, color: "#991b1b" }}>Tracked EXPENSE Items ({hygiene.trackedExpensesCount})</div>
                  <p style={{ fontSize: "0.74rem", color: "#991b1b", margin: "0.25rem 0 0.5rem 0" }}>
                    Expenses should never hold physical stock.
                  </p>
                  {hygiene.trackedExpensesCount === 0 ? (
                    <span style={{ fontSize: "0.76rem", color: "#059669", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}><CheckCircle2 size={13} /> Clean</span>
                  ) : (
                    <button type="button" className="kalki-button kalki-button--danger" style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem" }} onClick={() => void handleToggleTracking(hygiene.trackedExpenses.map((x) => x.id), false)}>
                      Disable Tracking ({hygiene.trackedExpensesCount})
                    </button>
                  )}
                </div>

                <div style={{ padding: "0.75rem", border: "1px solid #e2e8f0", background: "#f8fafc", borderRadius: "8px" }}>
                  <div style={{ fontWeight: 700, color: "#0f172a" }}>Duplicate Item Names ({hygiene.duplicateNamesCount})</div>
                  <p style={{ fontSize: "0.74rem", color: "#64748b", margin: "0.25rem 0 0.5rem 0" }}>
                    Items appearing with multiple units (e.g. Kg vs KG, Packet vs PKT). Review before deletion.
                  </p>
                  <div style={{ maxHeight: "180px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.2rem", fontSize: "0.74rem" }}>
                    {hygiene.duplicates.slice(0, 15).map((d) => (
                      <div key={d.normName} style={{ display: "flex", justifyContent: "space-between", background: "#fff", padding: "0.22rem 0.45rem", borderRadius: "5px" }}>
                        <span>{d.normName}</span>
                        <span style={{ color: "#64748b" }}>{d.cnt}× ({d.units})</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
