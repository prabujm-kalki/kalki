"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav } from "./InventoryNav";

type InventoryItemView = {
  id: string;
  itemName: string;
  vendorName: string;
  unitOfMeasure: string;
  minimumStock: string | null;
  currentBalance: number;
};

type EmployeeView = {
  id: string;
  employeeCode: string;
  person: { displayName: string };
};

type LowStockAlertView = {
  vendorItemId: string;
  itemName: string;
  vendorName: string;
  unitOfMeasure: string;
  currentBalance: number;
  minimumStock: number;
  suggestedOrderQty: number;
  estimatedCost: number | null;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
};

type VarianceRowView = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  theoreticalUsage: number;
  actualUsage: number;
  varianceQty: number;
};

export function InventoryDashboard() {
  const { selected } = useSessionView();
  const [items, setItems] = useState<{ requestKey: string; list: InventoryItemView[] } | null>(null);
  const [employees, setEmployees] = useState<{ requestKey: string; list: EmployeeView[] } | null>(null);
  const [alerts, setAlerts] = useState<LowStockAlertView[]>([]);
  const [variance, setVariance] = useState<VarianceRowView[]>([]);
  const [activeTab, setActiveTab] = useState<"LEDGER" | "ALERTS" | "VARIANCE">("LEDGER");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "HEALTHY" | "LOW">("ALL");
  const [error, setError] = useState<{ requestKey: string; message: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [selectedItem, setSelectedItem] = useState<InventoryItemView | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    const requestKey = `${selected.organizationId}:${selected.locationId}`;
    let cancelled = false;

    const query = new URLSearchParams({
      organizationId: selected.organizationId,
      locationId: selected.locationId,
    });
    
    Promise.all([
      apiGet<{ items: InventoryItemView[] }>(`/api/inventory-ledger?${query.toString()}`),
      apiGet<{ employees: EmployeeView[] }>(`/api/employees?${query.toString()}`),
      apiGet<{ alerts: LowStockAlertView[] }>(`/api/inventory/alerts?${query.toString()}`).catch(() => ({ alerts: [] })),
      apiGet<{ report: VarianceRowView[] }>(`/api/inventory/variance?${query.toString()}`).catch(() => ({ report: [] })),
    ]).then(([ledgerPayload, employeesPayload, alertsPayload, variancePayload]) => {
      if (cancelled) return;
      setError(null);
      setItems({ requestKey, list: ledgerPayload.items });
      setEmployees({ requestKey, list: employeesPayload.employees });
      setAlerts(alertsPayload.alerts ?? []);
      setVariance(variancePayload.report ?? []);
    }).catch((caught) => {
      if (!cancelled) setError({ requestKey, message: caught instanceof Error ? caught.message : "Unable to load inventory" });
    });

    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  async function handleRecordMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !selectedItem) return;
    setSubmitting(true);
    setSubmitError(null);
    const formData = new FormData(event.currentTarget);
    try {
      await apiSend("/api/inventory-ledger", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorItemId: selectedItem.id,
        eventType: formData.get("eventType") as string,
        quantityChange: formData.get("quantityChange") as string,
        recordedByEmployeeId: formData.get("recordedByEmployeeId") as string,
        notes: formData.get("notes") as string || undefined,
      });
      setSelectedItem(null);
      setRefreshKey((k) => k + 1);
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : "Failed to record movement");
    } finally {
      setSubmitting(false);
    }
  }

  if (!selected) return <StatusMessage tone="empty">Select an organization location to view inventory.</StatusMessage>;
  const requestKey = `${selected.organizationId}:${selected.locationId}`;
  if (error?.requestKey === requestKey) return <StatusMessage tone="error">{error.message}</StatusMessage>;
  if (!items || items.requestKey !== requestKey || !employees) return <StatusMessage tone="loading">Loading inventory ledger…</StatusMessage>;

  const totalSkus = items.list.length;
  const lowStockCount = items.list.filter(
    (item) => item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock),
  ).length;
  const healthyCount = totalSkus - lowStockCount;

  const filteredItems = items.list.filter((item) => {
    const matchesSearch =
      !searchQuery.trim() ||
      item.itemName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.vendorName.toLowerCase().includes(searchQuery.toLowerCase());
    const isLow = item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock);
    const matchesStatus =
      statusFilter === "ALL" || (statusFilter === "LOW" && isLow) || (statusFilter === "HEALTHY" && !isLow);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="stack">
      <InventoryNav
        active={activeTab}
        onSelect={(sec) => {
          if (sec === "LEDGER" || sec === "ALERTS" || sec === "VARIANCE") {
            setActiveTab(sec);
          }
        }}
        counts={{
          ledger: totalSkus,
          alerts: alerts.length,
          variance: variance.length,
        }}
      />
      <section className="panel">
        <div className="panel-header" style={{ alignItems: "center" }}>
          <div>
            <h2 style={{ margin: 0 }}>Dashboard Overview</h2>
            <p className="muted" style={{ marginTop: "0.25rem" }}>
              Real-time kitchen inventory, food cost analytics, and stock alerts.
            </p>
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.4rem 0.9rem",
              borderRadius: "999px",
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              fontSize: "0.85rem",
              fontWeight: 600,
            }}
          >
            <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#10b981" }} />
            Live Sync · {selected.organizationName} - {selected.locationName}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginTop: "1.25rem" }}>
          <div
            onClick={() => { setActiveTab("LEDGER"); setStatusFilter("ALL"); }}
            style={{
              padding: "1.25rem",
              borderRadius: "12px",
              border: "1px solid var(--border, #e5e7eb)",
              background: "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em" }}>TOTAL TRACKED SKUS</span>
              <span style={{ padding: "0.35rem 0.55rem", borderRadius: "8px", background: "#ecfdf5", color: "#059669", fontWeight: 700 }}>📦</span>
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 800, marginTop: "0.5rem" }}>{totalSkus}</div>
            <div style={{ fontSize: "0.8rem", color: "#059669", marginTop: "0.35rem" }}>↗ {healthyCount} healthy SKUs</div>
          </div>

          <div
            onClick={() => { setActiveTab("ALERTS"); }}
            style={{
              padding: "1.25rem",
              borderRadius: "12px",
              border: "1px solid var(--border, #e5e7eb)",
              background: "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em" }}>ITEMS BELOW PAR</span>
              <span style={{ padding: "0.35rem 0.55rem", borderRadius: "8px", background: "#fffbeb", color: "#d97706", fontWeight: 700 }}>⚠</span>
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 800, marginTop: "0.5rem", color: alerts.length > 0 ? "#d97706" : "inherit" }}>{alerts.length}</div>
            <div className="muted" style={{ fontSize: "0.8rem", marginTop: "0.35rem" }}>Click to view reorder alerts →</div>
          </div>

          <div
            onClick={() => { setActiveTab("VARIANCE"); }}
            style={{
              padding: "1.25rem",
              borderRadius: "12px",
              border: "1px solid var(--border, #e5e7eb)",
              background: "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em" }}>7-DAY VARIANCE ITEMS</span>
              <span style={{ padding: "0.35rem 0.55rem", borderRadius: "8px", background: "#fef2f2", color: "#dc2626", fontWeight: 700 }}>🔥</span>
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 800, marginTop: "0.5rem" }}>{variance.length}</div>
            <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "0.35rem" }}>Theoretical vs. actual usage</div>
          </div>

          <a
            href={`/inventory/recipes?organizationId=${selected.organizationId}&locationId=${selected.locationId}`}
            style={{
              padding: "1.25rem",
              borderRadius: "12px",
              border: "1px solid var(--border, #e5e7eb)",
              background: "#fff",
              textDecoration: "none",
              color: "inherit",
              display: "block",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em" }}>RECIPE / BOM</span>
              <span style={{ padding: "0.35rem 0.55rem", borderRadius: "8px", background: "#eff6ff", color: "#2563eb", fontWeight: 700 }}>%</span>
            </div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, marginTop: "0.65rem" }}>Costing &amp; BOM</div>
            <div style={{ fontSize: "0.8rem", color: "#2563eb", marginTop: "0.45rem" }}>Configure menu recipes →</div>
          </a>
        </div>
      </section>

      {selectedItem && (
        <form className="panel" onSubmit={(e) => void handleRecordMovement(e)} style={{ border: "2px solid var(--accent)", position: "relative" }}>
          <button 
            type="button" 
            onClick={() => setSelectedItem(null)} 
            style={{ position: "absolute", top: "1rem", right: "1rem", background: "none", border: "none", cursor: "pointer", fontSize: "1.2rem" }}
          >
            ✕
          </button>
          <h3>Record Movement for {selectedItem.itemName}</h3>
          <p className="muted">Current Balance: <strong>{selectedItem.currentBalance} {selectedItem.unitOfMeasure}</strong></p>
          
          {submitError && <StatusMessage tone="error">{submitError}</StatusMessage>}
          
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem", marginTop: "1rem" }}>
            <label>
              Event Type *
              <select name="eventType" required disabled={submitting}>
                <option value="">Select Event...</option>
                <option value="RECEIPT">Stock Receipt (Incoming)</option>
                <option value="CONSUMPTION">Consumption (Used)</option>
                <option value="WASTE">Waste (Spoiled/Discarded)</option>
                <option value="ADJUSTMENT">Manual Adjustment</option>
              </select>
            </label>
            <label>
              Quantity Change (Use +/-) *
              <input name="quantityChange" type="number" step="0.01" required disabled={submitting} placeholder="e.g. 5 or -2.5" />
            </label>
            <label>
              Recorded By (Employee) *
              <select name="recordedByEmployeeId" required disabled={submitting}>
                <option value="">Select Employee...</option>
                {employees.list.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.person.displayName} ({emp.employeeCode})</option>
                ))}
              </select>
            </label>
            <label>
              Notes / Reason
              <input name="notes" disabled={submitting} placeholder="Optional reference" />
            </label>
          </div>
          <div className="form-actions" style={{ marginTop: "1rem", display: "flex", gap: "1rem", justifyContent: "flex-end" }}>
            <button type="button" onClick={() => setSelectedItem(null)} disabled={submitting}>Cancel</button>
            <button type="submit" className="action-button" disabled={submitting}>
              {submitting ? "Recording…" : "Confirm Movement"}
            </button>
          </div>
        </form>
      )}

      {activeTab === "LEDGER" && (
        <section className="panel">
          <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) minmax(180px, 240px)", gap: "1rem", marginBottom: "1rem", alignItems: "end" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Search Item or Vendor
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name or vendor…"
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              Stock Status
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "ALL" | "HEALTHY" | "LOW")}>
                <option value="ALL">All ({totalSkus})</option>
                <option value="HEALTHY">Healthy ({healthyCount})</option>
                <option value="LOW">Low Stock ({lowStockCount})</option>
              </select>
            </label>
          </div>

          {filteredItems.length === 0 ? (
            <StatusMessage tone="empty">No inventory items match your filter.</StatusMessage>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", textAlign: "left", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid var(--border)" }}>
                    <th style={{ padding: "1rem" }}>Item Name</th>
                    <th style={{ padding: "1rem" }}>Vendor</th>
                    <th style={{ padding: "1rem" }}>Current Balance</th>
                    <th style={{ padding: "1rem" }}>Status</th>
                    <th style={{ padding: "1rem" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const isLowStock = item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock);
                    return (
                      <tr key={item.id} style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: "1rem" }}><strong>{item.itemName}</strong></td>
                        <td style={{ padding: "1rem" }} className="muted">{item.vendorName}</td>
                        <td style={{ padding: "1rem" }}>
                          <strong>{item.currentBalance}</strong> {item.unitOfMeasure}
                        </td>
                        <td style={{ padding: "1rem" }}>
                          {isLowStock ? <span style={{ color: "var(--error)", fontWeight: "bold" }}>Low Stock</span> : <span style={{ color: "var(--success)" }}>Healthy</span>}
                        </td>
                        <td style={{ padding: "1rem" }}>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => setSelectedItem(item)}
                            style={{ padding: "0.25rem 0.75rem", fontSize: "0.9rem" }}
                          >
                            Update
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "ALERTS" && (
        <section className="panel" style={{ borderLeft: alerts.length > 0 ? "4px solid var(--error)" : "4px solid var(--success)" }}>
        <h3>Low-Stock &amp; Reorder Alerts ({alerts.length})</h3>
        <p className="muted">Items at or below minimum stock with suggested PO quantities.</p>
        {alerts.length === 0 ? (
          <p className="muted" style={{ marginTop: "0.5rem" }}>All tracked items are currently above minimum stock.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.75rem" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ borderBottom: "2px solid var(--border)" }}>
                  <th style={{ padding: "0.75rem" }}>Item</th>
                  <th style={{ padding: "0.75rem" }}>Vendor</th>
                  <th style={{ padding: "0.75rem" }}>Balance / Min</th>
                  <th style={{ padding: "0.75rem" }}>Suggested PO</th>
                  <th style={{ padding: "0.75rem" }}>Severity</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.vendorItemId} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.75rem" }}><strong>{a.itemName}</strong></td>
                    <td style={{ padding: "0.75rem" }} className="muted">{a.vendorName}</td>
                    <td style={{ padding: "0.75rem" }}>{a.currentBalance} / {a.minimumStock} {a.unitOfMeasure}</td>
                    <td style={{ padding: "0.75rem" }}>
                      <strong>{a.suggestedOrderQty} {a.unitOfMeasure}</strong>
                      {a.estimatedCost !== null ? ` (~₹${a.estimatedCost})` : ""}
                    </td>
                    <td style={{ padding: "0.75rem", color: "var(--error)", fontWeight: "bold" }}>{a.severity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {activeTab === "VARIANCE" && (
        <section className="panel">
        <h3>Theoretical vs. Actual Usage Variance (Last 7 Days)</h3>
        <p className="muted">Compares POS/Recipe theoretical deductions against physical consumption &amp; waste.</p>
        {variance.length === 0 ? (
          <p className="muted" style={{ marginTop: "0.5rem" }}>No sales deductions or consumption movements recorded in the last 7 days.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.75rem" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ borderBottom: "2px solid var(--border)" }}>
                  <th style={{ padding: "0.75rem" }}>Item</th>
                  <th style={{ padding: "0.75rem" }}>Theoretical (POS)</th>
                  <th style={{ padding: "0.75rem" }}>Actual (Ledger)</th>
                  <th style={{ padding: "0.75rem" }}>Variance</th>
                </tr>
              </thead>
              <tbody>
                {variance.map((v) => (
                  <tr key={v.vendorItemId} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.75rem" }}><strong>{v.itemName}</strong></td>
                    <td style={{ padding: "0.75rem" }}>{v.theoreticalUsage} {v.unitOfMeasure}</td>
                    <td style={{ padding: "0.75rem" }}>{v.actualUsage} {v.unitOfMeasure}</td>
                    <td style={{ padding: "0.75rem", color: v.varianceQty > 0 ? "var(--error)" : "var(--success)", fontWeight: "bold" }}>
                      {v.varianceQty > 0 ? `+${v.varianceQty}` : v.varianceQty} {v.unitOfMeasure}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
