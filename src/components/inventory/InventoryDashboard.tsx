"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardCheck,
  History,
  IndianRupee,
  Package,
  ShoppingCart,
  TrendingDown,
  X,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { DataTable, type DataTableColumn } from "@/components/DataTable";
import { StatusMessage } from "@/components/StatusMessage";
import { apiGet, apiSend } from "@/lib/api";
import { InventoryNav, useInventoryScopeQuery } from "./InventoryNav";

type InventoryItemView = {
  id: string;
  itemId?: string | null;
  vendorId?: string;
  itemName: string;
  vendorName: string;
  unitOfMeasure: string;
  minimumStock: string | null;
  effectiveMin?: number;
  effectiveRate?: number;
  stockValue?: number;
  itemType?: string | null;
  currentBalance: number;
};

type EmployeeView = {
  id: string;
  employeeCode: string;
  person: { displayName: string };
};

type LowStockAlertView = {
  vendorItemId: string;
  itemId?: string | null;
  itemName: string;
  vendorId: string;
  vendorName: string;
  unitOfMeasure: string;
  currentBalance: number;
  minimumStock: number;
  suggestedOrderQty: number;
  estimatedCost: number | null;
  daysOfStockLeft: number | null;
  openPoQty?: number;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
};

type VarianceRowView = {
  vendorItemId: string;
  itemName: string;
  unitOfMeasure: string;
  theoreticalUsage: number;
  actualUsage: number;
  varianceQty: number;
  unitCost?: number;
  theoreticalCost?: number;
  actualCost?: number;
  varianceCost?: number;
};

type LedgerHistoryRow = {
  id: string;
  eventType: string;
  quantityChange: string;
  balanceAfter: string;
  businessDate: string | null;
  unitCost: string | null;
  sourceType: string | null;
  notes: string | null;
  recordedAt: string;
  recordedByName: string | null;
  unitOfMeasure: string;
};

export function InventoryDashboard() {
  const { selected } = useSessionView();
  const qs = useInventoryScopeQuery();
  const [items, setItems] = useState<{ requestKey: string; list: InventoryItemView[] } | null>(null);
  const [employees, setEmployees] = useState<EmployeeView[]>([]);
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
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [selectedItem, setSelectedItem] = useState<InventoryItemView | null>(null);
  const [historyItem, setHistoryItem] = useState<InventoryItemView | null>(null);
  const [historyRows, setHistoryRows] = useState<LedgerHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingPo, setGeneratingPo] = useState(false);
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
      apiGet<{ employees: EmployeeView[] }>(`/api/employees?${query.toString()}`).catch(() => ({ employees: [] })),
      apiGet<{ alerts: LowStockAlertView[] }>(`/api/inventory/alerts?${query.toString()}`).catch(() => ({ alerts: [] })),
      apiGet<{ report: VarianceRowView[] }>(`/api/inventory/variance?${query.toString()}`).catch(() => ({ report: [] })),
    ])
      .then(([ledgerPayload, employeesPayload, alertsPayload, variancePayload]) => {
        if (cancelled) return;
        setError(null);
        setItems({ requestKey, list: ledgerPayload.items ?? [] });
        setEmployees(employeesPayload.employees ?? []);
        setAlerts(alertsPayload.alerts ?? []);
        setVariance(variancePayload.report ?? []);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError({ requestKey, message: caught instanceof Error ? caught.message : "Unable to load inventory" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  async function openHistory(item: InventoryItemView) {
    if (!selected) return;
    setHistoryItem(item);
    setHistoryLoading(true);
    setHistoryRows([]);
    try {
      const q = new URLSearchParams({
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorItemId: item.id,
      });
      const res = await apiGet<{ history: LedgerHistoryRow[] }>(`/api/inventory-ledger?${q.toString()}`);
      setHistoryRows(res.history ?? []);
    } catch {
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleRecordMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !selectedItem) return;
    setSubmitting(true);
    setSubmitError(null);
    const formData = new FormData(event.currentTarget);
    const eventType = String(formData.get("eventType") || "");
    const rawQty = Number(formData.get("quantityChange") || 0);
    const signedQty =
      ["CONSUMPTION", "WASTE", "SHRINKAGE", "DAMAGE", "EXPIRY", "STAFF_MEAL"].includes(eventType) && rawQty > 0
        ? -rawQty
        : rawQty;

    try {
      await apiSend("/api/inventory-ledger", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorItemId: selectedItem.id,
        eventType,
        quantityChange: String(signedQty),
        recordedByEmployeeId: (formData.get("recordedByEmployeeId") as string) || null,
        notes: (formData.get("notes") as string) || undefined,
      });
      setSelectedItem(null);
      setBanner({ tone: "success", text: `Recorded ${eventType} (${signedQty}) for ${selectedItem.itemName}.` });
      setRefreshKey((k) => k + 1);
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : "Failed to record movement");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateDraftPo(vendorId?: string) {
    if (!selected) return;
    setGeneratingPo(true);
    setBanner(null);
    try {
      const res = await apiSend<{ createdCount: number }>("/api/inventory/alerts", "POST", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorId,
      });
      setBanner({
        tone: "success",
        text: `Generated ${res.createdCount} draft Purchase Order(s) in Purchasing.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to generate draft PO",
      });
    } finally {
      setGeneratingPo(false);
    }
  }

  const vendorOptions = useMemo(() => {
    const list = items?.list ?? [];
    const unique = Array.from(
      new Set(
        list
          .flatMap((i) => i.vendorName.split(",").map((v) => v.trim()))
          .filter(Boolean),
      ),
    ).sort();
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
  if (!items || items.requestKey !== requestKey) return <StatusMessage tone="loading">Loading inventory ledger…</StatusMessage>;

  const totalSkus = items.list.length;
  const totalStockValue = items.list.reduce((sum, i) => sum + (i.stockValue ?? 0), 0);
  const lowStockCount = items.list.filter((item) => {
    const min = item.effectiveMin ?? Number(item.minimumStock ?? 0);
    return min > 0 && item.currentBalance <= min;
  }).length;
  const healthyCount = totalSkus - lowStockCount;
  const totalVarianceCost = variance.reduce((sum, v) => sum + Math.max(0, v.varianceCost ?? 0), 0);

  const filteredItems = items.list.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.itemName.toLowerCase().includes(q) ||
      item.vendorName.toLowerCase().includes(q) ||
      item.unitOfMeasure.toLowerCase().includes(q);
    const min = item.effectiveMin ?? Number(item.minimumStock ?? 0);
    const isLow = min > 0 && item.currentBalance <= min;
    const matchesStatus =
      statusFilter === "ALL" || (statusFilter === "LOW" && isLow) || (statusFilter === "HEALTHY" && !isLow);
    const matchesVendor =
      vendorFilter === "ALL" ||
      item.vendorName
        .split(",")
        .map((v) => v.trim())
        .includes(vendorFilter);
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
      header: "Item",
      sortValue: (item) => item.itemName,
      render: (item) => (
        <div>
          <strong style={{ color: "#0f172a" }}>{item.itemName}</strong>
          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>{item.vendorName}</div>
        </div>
      ),
    },
    {
      key: "currentBalance",
      header: "Balance",
      sortValue: (item) => item.currentBalance,
      render: (item) => (
        <span style={{ color: item.currentBalance < 0 ? "#dc2626" : "#0f172a", fontWeight: 700 }}>
          {item.currentBalance} <span style={{ fontWeight: 400, color: "#64748b" }}>{item.unitOfMeasure}</span>
        </span>
      ),
    },
    {
      key: "stockValue",
      header: "Value (₹)",
      sortValue: (item) => item.stockValue ?? 0,
      render: (item) => (
        <span>
          ₹{(item.stockValue ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
          {item.effectiveRate ? (
            <div style={{ fontSize: "0.72rem", color: "#64748b" }}>@ ₹{item.effectiveRate}/{item.unitOfMeasure}</div>
          ) : null}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (item) => {
        const min = item.effectiveMin ?? Number(item.minimumStock ?? 0);
        return min > 0 && item.currentBalance <= min ? 0 : 1;
      },
      render: (item) => {
        const min = item.effectiveMin ?? Number(item.minimumStock ?? 0);
        const isOut = item.currentBalance <= 0 && min > 0;
        const isLow = min > 0 && item.currentBalance <= min;
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "0.18rem 0.55rem",
              borderRadius: "999px",
              fontSize: "0.73rem",
              fontWeight: 700,
              background: isOut ? "#fee2e2" : isLow ? "#fffbeb" : "#ecfdf5",
              color: isOut ? "#b91c1c" : isLow ? "#b45309" : "#047857",
              border: `1px solid ${isOut ? "#fecaca" : isLow ? "#fde68a" : "#a7f3d0"}`,
            }}
          >
            {isOut ? "Out of Stock" : isLow ? `Low (Min ${min})` : "Healthy"}
          </span>
        );
      },
    },
    {
      key: "action",
      header: "Actions",
      align: "right",
      render: (item) => (
        <div style={{ display: "inline-flex", gap: "0.4rem" }}>
          <button
            type="button"
            className="kalki-button kalki-button--secondary"
            onClick={() => void openHistory(item)}
            style={{ padding: "0.3rem 0.6rem", fontSize: "0.78rem", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
            title="View Movement History"
          >
            <History size={13} /> History
          </button>
          <button
            type="button"
            className="kalki-button kalki-button--primary"
            onClick={() => {
              setSubmitError(null);
              setSelectedItem(item);
            }}
            style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
          >
            Adjust
          </button>
        </div>
      ),
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      <InventoryNav active="LEDGER" counts={{ ledger: totalSkus, alerts: alerts.length, variance: variance.length }} />

      {/* Executive KPI Header */}
      <div className="kalki-card kalki-card--p-md">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.85rem" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>Inventory Overview</h1>
            <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Live stock balances, valuation, reorder alerts &amp; food cost variance · <strong>{selected.locationName}</strong>
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link
              href={`/inventory/eod-count${qs}`}
              className="kalki-button kalki-button--primary"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", padding: "0.45rem 0.85rem" }}
            >
              <ClipboardCheck size={15} /> EOD Stock Close
            </Link>
            <Link
              href={`/inventory/mapping${qs}`}
              className="kalki-button kalki-button--secondary"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", padding: "0.45rem 0.85rem" }}
            >
              TM Bill Mapping
            </Link>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.7rem" }}>
          <div onClick={() => { setActiveTab("LEDGER"); setStatusFilter("ALL"); }} style={kpiCardStyle}>
            <div>
              <div style={kpiLabelStyle}>Tracked SKUs</div>
              <div style={kpiValueStyle}>{totalSkus}</div>
              <div style={{ fontSize: "0.73rem", color: "#059669", fontWeight: 600 }}>{healthyCount} healthy</div>
            </div>
            <span style={{ ...kpiIconStyle, background: "#eff6ff", color: "#2563eb" }}><Package size={18} /></span>
          </div>

          <div onClick={() => setActiveTab("LEDGER")} style={kpiCardStyle}>
            <div>
              <div style={kpiLabelStyle}>Stock Value</div>
              <div style={kpiValueStyle}>₹{Math.round(totalStockValue).toLocaleString("en-IN")}</div>
              <div style={{ fontSize: "0.73rem", color: "#64748b" }}>At latest purchase rate</div>
            </div>
            <span style={{ ...kpiIconStyle, background: "#ecfdf5", color: "#059669" }}><IndianRupee size={18} /></span>
          </div>

          <div onClick={() => setActiveTab("ALERTS")} style={kpiCardStyle}>
            <div>
              <div style={kpiLabelStyle}>Reorder Alerts</div>
              <div style={{ ...kpiValueStyle, color: alerts.length > 0 ? "#d97706" : "#0f172a" }}>{alerts.length}</div>
              <div style={{ fontSize: "0.73rem", color: "#d97706", fontWeight: 600 }}>Below min par →</div>
            </div>
            <span style={{ ...kpiIconStyle, background: "#fffbeb", color: "#d97706" }}><AlertTriangle size={18} /></span>
          </div>

          <div onClick={() => setActiveTab("VARIANCE")} style={kpiCardStyle}>
            <div>
              <div style={kpiLabelStyle}>7-Day Over-Use</div>
              <div style={{ ...kpiValueStyle, color: totalVarianceCost > 0 ? "#dc2626" : "#0f172a" }}>
                ₹{Math.round(totalVarianceCost).toLocaleString("en-IN")}
              </div>
              <div style={{ fontSize: "0.73rem", color: "#dc2626", fontWeight: 500 }}>{variance.length} active SKU(s)</div>
            </div>
            <span style={{ ...kpiIconStyle, background: "#fef2f2", color: "#dc2626" }}><TrendingDown size={18} /></span>
          </div>
        </div>
      </div>

      {banner && <StatusMessage tone={banner.tone === "success" ? "success" : "error"}>{banner.text}</StatusMessage>}

      {/* Inline View Switcher */}
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
        {[
          { key: "LEDGER" as const, label: `Stock Ledger (${totalSkus})` },
          { key: "ALERTS" as const, label: `Low-Stock Alerts (${alerts.length})` },
          { key: "VARIANCE" as const, label: `7-Day Variance & Cost (${variance.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            style={{
              padding: "0.42rem 0.9rem",
              borderRadius: "999px",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: "pointer",
              border: activeTab === t.key ? "1px solid #0f172a" : "1px solid #cbd5e1",
              background: activeTab === t.key ? "#0f172a" : "#ffffff",
              color: activeTab === t.key ? "#ffffff" : "#475569",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Record Movement Modal / Panel */}
      {selectedItem && (
        <form
          className="kalki-card kalki-card--p-md"
          onSubmit={(e) => void handleRecordMovement(e)}
          style={{ border: "2px solid #0f172a", position: "relative" }}
        >
          <button
            type="button"
            onClick={() => setSelectedItem(null)}
            style={{ position: "absolute", top: "0.85rem", right: "0.85rem", background: "none", border: "none", cursor: "pointer", color: "#64748b" }}
          >
            <X size={18} />
          </button>
          <h3 style={{ margin: "0 0 0.25rem 0" }}>Adjust Stock — {selectedItem.itemName}</h3>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "#64748b" }}>
            Current balance: <strong>{selectedItem.currentBalance} {selectedItem.unitOfMeasure}</strong>
            {" · "}
            For spoilage/staff meals use{" "}
            <Link href={`/inventory/wastage${qs}`} style={{ color: "#2563eb", textDecoration: "underline" }}>
              Stock Movements → Wastage
            </Link>
            ; for vendor deliveries use Purchasing GRN.
          </p>
          {submitError && <div style={{ marginTop: "0.6rem" }}><StatusMessage tone="error">{submitError}</StatusMessage></div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem", marginTop: "0.85rem" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.82rem", fontWeight: 600 }}>
              Adjustment Type *
              <select className="kalki-select" name="eventType" required disabled={submitting} defaultValue="ADJUSTMENT">
                <option value="ADJUSTMENT">Manual Adjustment (+/−)</option>
                <option value="OPENING_STOCK">Opening Stock (+)</option>
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.82rem", fontWeight: 600 }}>
              Quantity ({selectedItem.unitOfMeasure}) *
              <input className="kalki-input" name="quantityChange" type="number" step="0.001" required disabled={submitting} placeholder="e.g. 5 or -2.5" />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.82rem", fontWeight: 600 }}>
              Recorded By
              <select className="kalki-select" name="recordedByEmployeeId" disabled={submitting}>
                <option value="">Auto (current user)</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>{emp.person.displayName} ({emp.employeeCode})</option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontSize: "0.82rem", fontWeight: 600 }}>
              Notes / Reason
              <input className="kalki-input" name="notes" disabled={submitting} placeholder="Optional reference" />
            </label>
          </div>
          <div style={{ marginTop: "0.9rem", display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
            <button type="button" className="kalki-button kalki-button--secondary" onClick={() => setSelectedItem(null)}>Cancel</button>
            <button type="submit" className="kalki-button kalki-button--primary" disabled={submitting}>
              {submitting ? "Saving…" : "Confirm Adjustment"}
            </button>
          </div>
        </form>
      )}

      {/* Movement History Drawer */}
      {historyItem && (
        <div className="kalki-card kalki-card--p-md" style={{ border: "2px solid #2563eb" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.65rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Ledger Timeline — {historyItem.itemName}</h3>
              <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>Last 100 movements (newest first)</p>
            </div>
            <button type="button" onClick={() => setHistoryItem(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}>
              <X size={18} />
            </button>
          </div>
          {historyLoading ? (
            <StatusMessage tone="loading">Loading ledger history…</StatusMessage>
          ) : historyRows.length === 0 ? (
            <StatusMessage tone="empty">No movements recorded yet for this item.</StatusMessage>
          ) : (
            <div style={{ overflowX: "auto", maxHeight: "340px", overflowY: "auto" }}>
              <table className="kalki-table" style={{ width: "100%", fontSize: "0.82rem" }}>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Event</th>
                    <th>Source</th>
                    <th>Change</th>
                    <th>Balance</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((h) => {
                    const qty = Number(h.quantityChange);
                    return (
                      <tr key={h.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{new Date(h.recordedAt).toLocaleString("en-IN")}</td>
                        <td><span style={{ fontWeight: 600 }}>{h.eventType}</span></td>
                        <td style={{ color: "#64748b" }}>{h.sourceType || "MANUAL"}</td>
                        <td style={{ fontWeight: 700, color: qty >= 0 ? "#059669" : "#dc2626" }}>
                          {qty >= 0 ? <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} /> : <ArrowDownRight size={13} style={{ verticalAlign: "middle" }} />}
                          {qty >= 0 ? `+${qty}` : qty} {h.unitOfMeasure}
                        </td>
                        <td><strong>{Number(h.balanceAfter)}</strong></td>
                        <td style={{ color: "#64748b" }}>{h.notes || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "LEDGER" && (
        <DataTable
          data={filteredItems}
          columns={ledgerColumns}
          rowKey={(item) => item.id}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search item name, vendor, or unit…"
          filters={[
            {
              key: "status",
              label: "Status",
              value: statusFilter,
              onChange: (val) => setStatusFilter(val as "ALL" | "HEALTHY" | "LOW"),
              options: [
                { label: `All (${totalSkus})`, value: "ALL" },
                { label: `Healthy (${healthyCount})`, value: "HEALTHY" },
                { label: `Low Stock (${lowStockCount})`, value: "LOW" },
              ],
            },
            { key: "vendor", label: "Vendor", value: vendorFilter, onChange: setVendorFilter, options: vendorOptions },
            { key: "unit", label: "Unit", value: unitFilter, onChange: setUnitFilter, options: unitOptions },
          ]}
          onResetFilters={() => { setSearchQuery(""); setStatusFilter("ALL"); setVendorFilter("ALL"); setUnitFilter("ALL"); }}
          defaultPageSize={10}
          pageSizeOptions={[10, 25, 50, 100]}
          emptyMessage="No tracked inventory items match your filters."
        />
      )}

      {activeTab === "ALERTS" && (
        <div className="kalki-card kalki-card--p-md">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.85rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Low-Stock &amp; Reorder Alerts ({alerts.length})</h3>
              <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>Subtracts open POs automatically and estimates days of stock left.</p>
            </div>
            {alerts.length > 0 && (
              <button
                type="button"
                className="kalki-button kalki-button--primary"
                disabled={generatingPo}
                onClick={() => void handleGenerateDraftPo()}
                style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem" }}
              >
                <ShoppingCart size={14} /> {generatingPo ? "Creating POs…" : "Generate Draft POs (All)"}
              </button>
            )}
          </div>
          <DataTable
            data={filteredAlerts}
            rowKey={(a) => a.vendorItemId}
            searchQuery={alertSearch}
            onSearchChange={setAlertSearch}
            searchPlaceholder="Search item or vendor…"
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
            onResetFilters={() => { setAlertSearch(""); setAlertSeverityFilter("ALL"); }}
            defaultPageSize={10}
            pageSizeOptions={[10, 25, 50, 100]}
            emptyMessage="All tracked items are currently above minimum stock."
            columns={[
              { key: "itemName", header: "Item", sortValue: (a) => a.itemName, render: (a) => <strong>{a.itemName}</strong> },
              { key: "vendorName", header: "Vendor", sortValue: (a) => a.vendorName, render: (a) => <span style={{ color: "#64748b" }}>{a.vendorName}</span> },
              { key: "balance", header: "Balance / Min", sortValue: (a) => a.currentBalance, render: (a) => `${a.currentBalance} / ${a.minimumStock} ${a.unitOfMeasure}` },
              { key: "days", header: "Cover", sortValue: (a) => a.daysOfStockLeft ?? 999, render: (a) => (a.daysOfStockLeft !== null ? `${a.daysOfStockLeft} days` : "—") },
              {
                key: "suggestedPo",
                header: "Suggested PO",
                sortValue: (a) => a.suggestedOrderQty,
                render: (a) => (
                  <span>
                    <strong>{a.suggestedOrderQty} {a.unitOfMeasure}</strong>
                    {a.estimatedCost !== null ? ` (~₹${a.estimatedCost})` : ""}
                  </span>
                ),
              },
              {
                key: "severity",
                header: "Severity",
                sortValue: (a) => a.severity,
                render: (a) => (
                  <span style={{ color: a.severity === "OUT_OF_STOCK" ? "#b91c1c" : "#b45309", fontWeight: 700, fontSize: "0.75rem" }}>
                    {a.severity === "OUT_OF_STOCK" ? "OUT OF STOCK" : "LOW STOCK"}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      {activeTab === "VARIANCE" && (
        <div className="kalki-card kalki-card--p-md">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.85rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Theoretical vs. Actual Usage Variance (Last 7 Days)</h3>
              <p style={{ margin: 0, fontSize: "0.8rem", color: "#64748b" }}>Compares TM Bill recipe deductions against logged consumption, wastage &amp; EOD shortages.</p>
            </div>
            <Link href={`/inventory/reports${qs}`} className="kalki-button kalki-button--secondary" style={{ textDecoration: "none", fontSize: "0.82rem" }}>
              Full Reports &amp; Charts →
            </Link>
          </div>
          <DataTable
            data={filteredVariance}
            rowKey={(v) => v.vendorItemId}
            searchQuery={varianceSearch}
            onSearchChange={setVarianceSearch}
            searchPlaceholder="Search item…"
            filters={[
              {
                key: "direction",
                label: "Direction",
                value: varianceDirFilter,
                onChange: setVarianceDirFilter,
                options: [
                  { label: "All", value: "ALL" },
                  { label: "Over-used (+)", value: "OVER" },
                  { label: "Under / Matched (≤ 0)", value: "UNDER" },
                ],
              },
            ]}
            onResetFilters={() => { setVarianceSearch(""); setVarianceDirFilter("ALL"); }}
            defaultPageSize={10}
            pageSizeOptions={[10, 25, 50, 100]}
            emptyMessage="No sales deductions or consumption movements in the last 7 days."
            columns={[
              { key: "itemName", header: "Item", sortValue: (v) => v.itemName, render: (v) => <strong>{v.itemName}</strong> },
              { key: "theoretical", header: "Theoretical (POS)", sortValue: (v) => v.theoreticalUsage, render: (v) => `${v.theoreticalUsage} ${v.unitOfMeasure}` },
              { key: "actual", header: "Actual (Ledger)", sortValue: (v) => v.actualUsage, render: (v) => `${v.actualUsage} ${v.unitOfMeasure}` },
              {
                key: "variance",
                header: "Variance Qty",
                sortValue: (v) => v.varianceQty,
                render: (v) => (
                  <span style={{ color: v.varianceQty > 0 ? "#dc2626" : "#059669", fontWeight: 700 }}>
                    {v.varianceQty > 0 ? `+${v.varianceQty}` : v.varianceQty} {v.unitOfMeasure}
                  </span>
                ),
              },
              {
                key: "varianceCost",
                header: "Impact (₹)",
                sortValue: (v) => v.varianceCost ?? 0,
                render: (v) =>
                  v.varianceCost !== undefined ? (
                    <strong style={{ color: v.varianceCost > 0 ? "#dc2626" : "#059669" }}>
                      {v.varianceCost > 0 ? `+₹${v.varianceCost}` : `₹${v.varianceCost}`}
                    </strong>
                  ) : (
                    "—"
                  ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}

const kpiCardStyle: React.CSSProperties = {
  padding: "0.75rem 0.9rem",
  borderRadius: "10px",
  border: "1px solid #e2e8f0",
  background: "#ffffff",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
};

const kpiLabelStyle: React.CSSProperties = {
  fontSize: "0.69rem",
  fontWeight: 700,
  color: "#64748b",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const kpiValueStyle: React.CSSProperties = {
  fontSize: "1.3rem",
  fontWeight: 800,
  color: "#0f172a",
  lineHeight: 1.2,
  marginTop: "0.15rem",
};

const kpiIconStyle: React.CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "8px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};
