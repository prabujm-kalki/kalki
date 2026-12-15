"use client";

import React, { useEffect, useState } from "react";
import {
  fetchEodStockCloseData,
  assignEodStockClosePerson,
  submitEodStockCloseAction,
} from "./actions";

type ItemRow = { id: string; name: string; unit: string | null; categoryName?: string };
type EmployeeRow = { id: string; name: string; userId: string | null };

export function EodStockCloseClient({
  organizationId,
  locationId,
}: {
  organizationId: string;
  locationId: string;
}) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [selectedSupervisorId, setSelectedSupervisorId] = useState<string>("");
  const [assigningSup, setAssigningSup] = useState(false);
  const [activeTask, setActiveTask] = useState<{
    id: string;
    status: string;
    assignedEmployeeId: string | null;
    completedAt: string | null;
  } | null>(null);
  const [activeSupervisorTask, setActiveSupervisorTask] = useState<{
    id: string;
    status: string;
    assignedEmployeeId: string | null;
    completedAt: string | null;
  } | null>(null);
  const [stockValues, setStockValues] = useState<Record<string, string>>({});
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [scheduleDriven, setScheduleDriven] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchEodStockCloseData({ organizationId, locationId });
      setItems(data.items);
      setScheduleDriven(Boolean(data.scheduleDriven));
      setEmployees(data.employees);
      setActiveTask(data.activeTask);
      setActiveSupervisorTask(data.activeSupervisorTask || null);
      if (data.activeTask?.assignedEmployeeId) {
        setSelectedEmployeeId(data.activeTask.assignedEmployeeId);
      }
      if (data.activeSupervisorTask?.assignedEmployeeId) {
        setSelectedSupervisorId(data.activeSupervisorTask.assignedEmployeeId);
      }
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load EOD Stock Close data",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (organizationId && locationId) {
      loadData();
    }
  }, [organizationId, locationId]);

  const handleAssign = async () => {
    if (!selectedEmployeeId) return;
    const emp = employees.find((e) => e.id === selectedEmployeeId);
    if (!emp) return;

    setAssigning(true);
    setMessage(null);
    try {
      const res = await assignEodStockClosePerson({
        organizationId,
        locationId,
        employeeId: emp.id,
        userId: emp.userId,
      });
      if (!res.success) {
        setMessage({ type: "error", text: res.error || "Failed to assign person" });
        return;
      }
      setMessage({
        type: "success",
        text: `Assigned EOD Stock Close to ${emp.name}. Punch-out is gated until they submit.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to assign person",
      });
    } finally {
      setAssigning(false);
    }
  };

  const handleAssignSupervisor = async () => {
    if (!selectedSupervisorId) return;
    const emp = employees.find((e) => e.id === selectedSupervisorId);
    if (!emp) return;

    setAssigningSup(true);
    setMessage(null);
    try {
      await assignEodStockClosePerson({
        organizationId,
        locationId,
        employeeId: emp.id,
        userId: emp.userId,
        taskType: "po_placed",
      });
      setMessage({
        type: "success",
        text: `Assigned Supervisor PO Placed task to ${emp.name}. Their punch-out is gated until a PO is placed.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to assign supervisor",
      });
    } finally {
      setAssigningSup(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const entries = items.map((item) => ({
        itemId: item.id,
        closingStock: Number(stockValues[item.id] ?? 0),
      }));

      const res = await submitEodStockCloseAction({
        organizationId,
        locationId,
        taskId: activeTask?.id,
        entries,
      });

      setMessage({
        type: "success",
        text: `EOD Stock Close submitted! Punch-out unlocked and ${res.fedQueueCount} PO Queue task(s) updated.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to submit EOD Stock Close",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="card" style={{ padding: "1.5rem", color: "#64748b" }}>
        Loading EOD Stock Close...
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {message && (
        <div
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            fontSize: "0.85rem",
            fontWeight: 500,
            backgroundColor: message.type === "success" ? "#ecfdf5" : "#fef2f2",
            color: message.type === "success" ? "#065f46" : "#991b1b",
            border: `1px solid ${message.type === "success" ? "#a7f3d0" : "#fecaca"}`,
          }}
        >
          {message.text}
        </div>
      )}

      {/* Person Assignment Card */}
      <div
        className="card"
        style={{
          padding: "1rem 1.25rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
        }}
      >
        <div>
          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#0f172a" }}>
            Assigned Person (Punch-Out Gate)
          </div>
          <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
            {activeTask?.status === "completed"
              ? "Completed for today — punch-out unlocked."
              : "The assigned person cannot punch out until EOD Stock Close is submitted."}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <select
            value={selectedEmployeeId}
            onChange={(e) => setSelectedEmployeeId(e.target.value)}
            style={{
              padding: "0.45rem 0.75rem",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              fontSize: "0.85rem",
              minWidth: "200px",
            }}
          >
            <option value="">Select Employee...</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAssign}
            disabled={assigning || !selectedEmployeeId}
            style={{
              padding: "0.45rem 0.9rem",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#0f172a",
              color: "#ffffff",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: assigning || !selectedEmployeeId ? "not-allowed" : "pointer",
              opacity: assigning || !selectedEmployeeId ? 0.6 : 1,
            }}
          >
            {assigning ? "Assigning..." : "Assign Person"}
          </button>
        </div>
      </div>

      {/* Supervisor PO Placed Assignment Card */}
      <div
        className="card"
        style={{
          padding: "1rem 1.25rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
        }}
      >
        <div>
          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#0f172a" }}>
            Assigned Supervisor (PO Placed Gate)
          </div>
          <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
            {activeSupervisorTask?.status === "completed"
              ? "PO placed for today — supervisor punch-out unlocked."
              : "The assigned supervisor cannot punch out until a Purchase Order is placed."}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <select
            value={selectedSupervisorId}
            onChange={(e) => setSelectedSupervisorId(e.target.value)}
            style={{
              padding: "0.45rem 0.75rem",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              fontSize: "0.85rem",
              minWidth: "200px",
            }}
          >
            <option value="">Select Supervisor...</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAssignSupervisor}
            disabled={assigningSup || !selectedSupervisorId}
            style={{
              padding: "0.45rem 0.9rem",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#0f172a",
              color: "#ffffff",
              fontSize: "0.82rem",
              fontWeight: 600,
              cursor: assigningSup || !selectedSupervisorId ? "not-allowed" : "pointer",
              opacity: assigningSup || !selectedSupervisorId ? 0.6 : 1,
            }}
          >
            {assigningSup ? "Assigning..." : "Assign Supervisor"}
          </button>
        </div>
      </div>

      {/* Closing Stock Entry Form */}
      <form onSubmit={handleSubmit} className="card" style={{ padding: "1.25rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "#0f172a" }}>
            Closing Stock Count ({items.length} items)
          </h2>
          <button
            type="submit"
            disabled={submitting || items.length === 0}
            style={{
              padding: "0.5rem 1.1rem",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontSize: "0.85rem",
              fontWeight: 600,
              cursor: submitting || items.length === 0 ? "not-allowed" : "pointer",
              opacity: submitting || items.length === 0 ? 0.6 : 1,
            }}
          >
            {submitting ? "Submitting..." : "Submit EOD Stock Close"}
          </button>
        </div>

        {/* Category Filter Pills */}
        {items.length > 0 && (() => {
          const categories = Array.from(new Set(items.map((i) => i.categoryName || "Uncategorized"))).sort();
          return (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginBottom: "1rem" }}>
              <button
                type="button"
                onClick={() => setSelectedCategory("ALL")}
                style={{
                  padding: "0.3rem 0.75rem",
                  borderRadius: "999px",
                  border: "1px solid",
                  borderColor: selectedCategory === "ALL" ? "#0f172a" : "#cbd5e1",
                  backgroundColor: selectedCategory === "ALL" ? "#0f172a" : "#ffffff",
                  color: selectedCategory === "ALL" ? "#ffffff" : "#475569",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                All ({items.length})
              </button>
              {categories.map((cat) => {
                const count = items.filter((i) => (i.categoryName || "Uncategorized") === cat).length;
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    style={{
                      padding: "0.3rem 0.75rem",
                      borderRadius: "999px",
                      border: "1px solid",
                      borderColor: active ? "#0f172a" : "#cbd5e1",
                      backgroundColor: active ? "#0f172a" : "#ffffff",
                      color: active ? "#ffffff" : "#475569",
                      fontSize: "0.78rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>
          );
        })()}

        {items.length === 0 ? (
          <div style={{ padding: "1.5rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
            {scheduleDriven
              ? "No scheduled PO items have triggered yet for today."
              : "No items found for this location."}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {Object.entries(
              items.reduce<Record<string, ItemRow[]>>((acc, item) => {
                const cat = item.categoryName || "Uncategorized";
                if (selectedCategory !== "ALL" && cat !== selectedCategory) return acc;
                if (!acc[cat]) acc[cat] = [];
                acc[cat].push(item);
                return acc;
              }, {})
            )
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([category, catItems]) => (
                <div
                  key={category}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      padding: "0.55rem 0.85rem",
                      backgroundColor: "#f8fafc",
                      borderBottom: "1px solid #e2e8f0",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "#0f172a" }}>
                      {category}
                    </span>
                    <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#64748b" }}>
                      {catItems.length} {catItems.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#475569" }}>
                          <th style={{ padding: "0.5rem 0.85rem" }}>Item</th>
                          <th style={{ padding: "0.5rem 0.85rem", width: "100px" }}>Unit</th>
                          <th style={{ padding: "0.5rem 0.85rem", width: "150px" }}>Closing Stock</th>
                        </tr>
                      </thead>
                      <tbody>
                        {catItems.map((item) => (
                          <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "0.5rem 0.85rem", fontWeight: 500, color: "#0f172a" }}>
                              {item.name}
                            </td>
                            <td style={{ padding: "0.5rem 0.85rem", color: "#64748b" }}>
                              {item.unit || "-"}
                            </td>
                            <td style={{ padding: "0.5rem 0.85rem" }}>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={stockValues[item.id] ?? ""}
                                onChange={(e) =>
                                  setStockValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                placeholder="0"
                                style={{
                                  width: "120px",
                                  padding: "0.3rem 0.5rem",
                                  borderRadius: "6px",
                                  border: "1px solid #cbd5e1",
                                  fontSize: "0.85rem",
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
          </div>
        )}
      </form>
    </div>
  );
}
