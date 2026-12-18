"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSessionView } from "@/components/AppShell";
import { DataTable, type DataTableColumn } from "@/components/DataTable";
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
  const [vendorFilter, setVendorFilter] = useState<string>("ALL");
  const [unitFilter, setUnitFilter] = useState<string>("ALL");
  const [alertSearch, setAlertSearch] = useState("");
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<string>("ALL");
  const [varianceSearch, setVarianceSearch] = useState("");
  const [varianceDirFilter, setVarianceDirFilter] = useState<string>("ALL");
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

  const vendorOptions = useMemo(() => {
    const list = items?.list ?? [];
    const unique = Array.from(new Set(list.map((i) => i.vendorName).filter(Boolean))).sort();
    return [{ label: "All Vendors", value: "ALL" }, ...unique.map((v) => ({ label: v, value: v }))];
  }, [items?.list]);

  const unitOptions = useMemo(() => {
    const list = items?.list ?? [];
    const unique = Array.from(new Set(list.map((i) => i.unitOfMeasure).filter(Boolean))).sort();
    return [{ label: "All Units", value: "ALL" }, ...unique.map((u) => ({ label: u, value: u }))];
  }, [items?.list]);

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
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.itemName.toLowerCase().includes(q) ||
      item.vendorName.toLowerCase().includes(q) ||
      item.unitOfMeasure.toLowerCase().includes(q);
    const isLow = item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock);
    const matchesStatus =
      statusFilter === "ALL" || (statusFilter === "LOW" && isLow) || (statusFilter === "HEALTHY" && !isLow);
    const matchesVendor = vendorFilter === "ALL" || item.vendorName === vendorFilter;
    const matchesUnit = unitFilter === "ALL" || item.unitOfMeasure === unitFilter;
    return matchesSearch && matchesStatus && matchesVendor && matchesUnit;
  });

  const filteredAlerts = alerts.filter((a) => {
    const q = alertSearch.trim().toLowerCase();
    const matchesSearch = !q || a.itemName.toLowerCase().includes(q) || a.vendorName.toLowerCase().includes(q);
    const matchesSeverity = alertSeverityFilter === "ALL" || a.severity === alertSeverityFilter;
    return matchesSearch && matchesSeverity;
  });

  const filteredVariance = variance.filter((v) => {
    const q = varianceSearch.trim().toLowerCase();
    const matchesSearch = !q || v.itemName.toLowerCase().includes(q);
    const matchesDir =
      varianceDirFilter === "ALL" ||
      (varianceDirFilter === "OVER" && v.varianceQty > 0) ||
      (varianceDirFilter === "UNDER" && v.varianceQty <= 0);
    return matchesSearch && matchesDir;
  });

  const ledgerColumns: DataTableColumn<InventoryItemView>[] = [
    {
      key: "itemName",
      header: "Item Name",
      sortValue: (item) => item.itemName,
      render: (item) => <strong>{item.itemName}</strong>,
    },
    {
      key: "vendorName",
      header: "Vendor",
      sortValue: (item) => item.vendorName,
      render: (item) => <span className="muted">{item.vendorName}</span>,
    },
    {
      key: "currentBalance",
      header: "Current Balance",
      sortValue: (item) => item.currentBalance,
      render: (item) => (
        <span>
          <strong>{item.currentBalance}</strong> {item.unitOfMeasure}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (item) => (item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock) ? 0 : 1),
      render: (item) => {
        const isLowStock = item.minimumStock !== null && item.currentBalance <= parseFloat(item.minimumStock);
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "0.2rem 0.6rem",
              borderRadius: "999px",
              fontSize: "0.75rem",
              fontWeight: 600,
              background: isLowStock ? "#fef2f2" : "#ecfdf5",
              color: isLowStock ? "#b91c1c" : "#047857",
              border: isLowStock ? "1px solid #fecaca" : "1px solid #a7f3d0",
            }}
          >
            {isLowStock ? "Low Stock" : "Healthy"}
          </span>
        );
      },
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (item) => (
        <button
          type="button"
          className="secondary-button"
          onClick={() => setSelectedItem(item)}
          style={{ padding: "0.3rem 0.8rem", fontSize: "0.82rem" }}
        >
          Update
        </button>
      ),
    },
  ];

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
      <section className="panel" style={{ padding: "0.75rem 1rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", marginBottom: "0.65rem", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "0.65rem" }}>
            <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, letterSpacing: "-0.01em" }}>Inventory Overview</h2>
            <span className="muted" style={{ fontSize: "0.78rem" }}>Real-time stock, alerts &amp; food cost</span>
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.22rem 0.65rem",
              borderRadius: "999px",
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              fontSize: "0.75rem",
              fontWeight: 600,
            }}
          >
            <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#10b981" }} />
            Live · {selected.locationName}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "0.65rem" }}>
          <div
            onClick={() => { setActiveTab("LEDGER"); setStatusFilter("ALL"); }}
            style={{
              padding: "0.6rem 0.85rem",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#fff",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)",
            }}
          >
            <div>
              <div className="muted" style={{ fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Tracked SKUs</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem", marginTop: "0.15rem" }}>
                <span style={{ fontSize: "1.25rem", fontWeight: 800, lineHeight: 1.1 }}>{totalSkus}</span>
                <span style={{ fontSize: "0.72rem", color: "#059669", fontWeight: 600 }}>{healthyCount} healthy</span>
              </div>
            </div>
            <span style={{ width: "28px", height: "28px", display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "6px", background: "#ecfdf5", color: "#059669", fontSize: "0.85rem" }}>📦</span>
          </div>

          <div
            onClick={() => { setActiveTab("ALERTS"); }}
            style={{
              padding: "0.6rem 0.85rem",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#fff",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)",
            }}
          >
            <div>
              <div className="muted" style={{ fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Below Par</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem", marginTop: "0.15rem" }}>
                <span style={{ fontSize: "1.25rem", fontWeight: 800, lineHeight: 1.1, color: alerts.length > 0 ? "#d97706" : "inherit" }}>{alerts.length}</span>
                <span className="muted" style={{ fontSize: "0.72rem" }}>Reorder alerts →</span>
              </div>
            </div>
            <span style={{ width: "28px", height: "28px", display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "6px", background: "#fffbeb", color: "#d97706", fontSize: "0.85rem", fontWeight: 700 }}>⚠</span>
          </div>

          <div
            onClick={() => { setActiveTab("VARIANCE"); }}
            style={{
              padding: "0.6rem 0.85rem",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#fff",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)",
            }}
          >
            <div>
              <div className="muted" style={{ fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>7-Day Variance</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem", marginTop: "0.15rem" }}>
                <span style={{ fontSize: "1.25rem", fontWeight: 800, lineHeight: 1.1 }}>{variance.length}</span>
                <span style={{ fontSize: "0.72rem", color: "#dc2626", fontWeight: 500 }}>Theo. vs actual</span>
              </div>
            </div>
            <span style={{ width: "28px", height: "28px", display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "6px", background: "#fef2f2", color: "#dc2626", fontSize: "0.85rem" }}>🔥</span>
          </div>

          <a
            href={`/inventory/recipes?organizationId=${selected.organizationId}&locationId=${selected.locationId}`}
            style={{
              padding: "0.6rem 0.85rem",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#fff",
              textDecoration: "none",
              color: "inherit",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)",
            }}
          >
            <div>
              <div className="muted" style={{ fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Recipe / BOM</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem", marginTop: "0.15rem" }}>
                <span style={{ fontSize: "1.05rem", fontWeight: 800, lineHeight: 1.1 }}>Costing</span>
                <span style={{ fontSize: "0.72rem", color: "#2563eb", fontWeight: 600 }}>Configure →</span>
              </div>
            </div>
            <span style={{ width: "28px", height: "28px", display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "6px", background: "#eff6ff", color: "#2563eb", fontSize: "0.85rem", fontWeight: 700 }}>%</span>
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
        <section className="panel" style={{ padding: 0, border: "none", background: "transparent", boxShadow: "none" }}>
          <DataTable
            data={filteredItems}
            columns={ledgerColumns}
            rowKey={(item) => item.id}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search by item name, vendor, or unit…"
            filters={[
              {
                key: "status",
                label: "Stock Status",
                value: statusFilter,
                onChange: (val) => setStatusFilter(val as "ALL" | "HEALTHY" | "LOW"),
                options: [
                  { label: `All (${totalSkus})`, value: "ALL" },
                  { label: `Healthy (${healthyCount})`, value: "HEALTHY" },
                  { label: `Low Stock (${lowStockCount})`, value: "LOW" },
                ],
              },
              {
                key: "vendor",
                label: "Vendor",
                value: vendorFilter,
                onChange: setVendorFilter,
                options: vendorOptions,
              },
              {
                key: "unit",
                label: "Unit",
                value: unitFilter,
                onChange: setUnitFilter,
                options: unitOptions,
              },
            ]}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
              setVendorFilter("ALL");
              setUnitFilter("ALL");
            }}
            defaultPageSize={10}
            pageSizeOptions={[10, 25, 50]}
            emptyMessage="No inventory items match your search or filters."
          />
        </section>
      )}

      {activeTab === "ALERTS" && (
        <section className="panel" style={{ borderLeft: alerts.length > 0 ? "4px solid var(--error)" : "4px solid var(--success)" }}>
          <h3>Low-Stock &amp; Reorder Alerts ({alerts.length})</h3>
          <p className="muted" style={{ marginBottom: "1rem" }}>Items at or below minimum stock with suggested PO quantities.</p>
          <DataTable
            data={filteredAlerts}
            rowKey={(a) => a.vendorItemId}
            searchQuery={alertSearch}
            onSearchChange={setAlertSearch}
            searchPlaceholder="Search alert item or vendor…"
            filters={[
              {
                key: "severity",
                label: "Severity",
                value: alertSeverityFilter,
                onChange: setAlertSeverityFilter,
                options: [
                  { label: "All Severities", value: "ALL" },
                  { label: "Out of Stock", value: "OUT_OF_STOCK" },
                  { label: "Low Stock", value: "LOW_STOCK" },
                ],
              },
            ]}
            onResetFilters={() => {
              setAlertSearch("");
              setAlertSeverityFilter("ALL");
            }}
            defaultPageSize={10}
            pageSizeOptions={[10, 25, 50]}
            emptyMessage="All tracked items are currently above minimum stock."
            columns={[
              { key: "itemName", header: "Item", sortValue: (a) => a.itemName, render: (a) => <strong>{a.itemName}</strong> },
              { key: "vendorName", header: "Vendor", sortValue: (a) => a.vendorName, render: (a) => <span className="muted">{a.vendorName}</span> },
              { key: "balance", header: "Balance / Min", sortValue: (a) => a.currentBalance, render: (a) => `${a.currentBalance} / ${a.minimumStock} ${a.unitOfMeasure}` },
              {
                key: "suggestedPo",
                header: "Suggested PO",
                sortValue: (a) => a.suggestedOrderQty,
                render: (a) => (
                  <>
                    <strong>{a.suggestedOrderQty} {a.unitOfMeasure}</strong>
                    {a.estimatedCost !== null ? ` (~₹${a.estimatedCost})` : ""}
                  </>
                ),
              },
              {
                key: "severity",
                header: "Severity",
                sortValue: (a) => a.severity,
                render: (a) => (
                  <span style={{ color: "var(--error)", fontWeight: 700, fontSize: "0.8rem" }}>{a.severity}</span>
                ),
              },
            ]}
          />
        </section>
      )}

      {activeTab === "VARIANCE" && (
        <section className="panel">
          <h3>Theoretical vs. Actual Usage Variance (Last 7 Days)</h3>
          <p className="muted" style={{ marginBottom: "1rem" }}>Compares POS/Recipe theoretical deductions against physical consumption &amp; waste.</p>
          <DataTable
            data={filteredVariance}
            rowKey={(v) => v.vendorItemId}
            searchQuery={varianceSearch}
            onSearchChange={setVarianceSearch}
            searchPlaceholder="Search item name…"
            filters={[
              {
                key: "direction",
                label: "Variance",
                value: varianceDirFilter,
                onChange: setVarianceDirFilter,
                options: [
                  { label: "All", value: "ALL" },
                  { label: "Over-used (+)", value: "OVER" },
                  { label: "Under-used / Match (≤ 0)", value: "UNDER" },
                ],
              },
            ]}
            onResetFilters={() => {
              setVarianceSearch("");
              setVarianceDirFilter("ALL");
            }}
            defaultPageSize={10}
            pageSizeOptions={[10, 25, 50]}
            emptyMessage="No sales deductions or consumption movements recorded in the last 7 days."
            columns={[
              { key: "itemName", header: "Item", sortValue: (v) => v.itemName, render: (v) => <strong>{v.itemName}</strong> },
              { key: "theoretical", header: "Theoretical (POS)", sortValue: (v) => v.theoreticalUsage, render: (v) => `${v.theoreticalUsage} ${v.unitOfMeasure}` },
              { key: "actual", header: "Actual (Ledger)", sortValue: (v) => v.actualUsage, render: (v) => `${v.actualUsage} ${v.unitOfMeasure}` },
              {
                key: "variance",
                header: "Variance",
                sortValue: (v) => v.varianceQty,
                render: (v) => (
                  <span style={{ color: v.varianceQty > 0 ? "var(--error)" : "var(--success)", fontWeight: 700 }}>
                    {v.varianceQty > 0 ? `+${v.varianceQty}` : v.varianceQty} {v.unitOfMeasure}
                  </span>
                ),
              },
            ]}
          />
        </section>
      )}
    </div>
  );
}
