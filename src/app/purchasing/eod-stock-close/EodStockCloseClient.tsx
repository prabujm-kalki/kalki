"use client";

import React, { useEffect, useState } from "react";
import {
  fetchEodStockCloseData,
  assignEodStockClosePerson,
  submitEodStockCloseAction,
} from "./actions";

type ItemRow = {
  id: string;
  name: string;
  unit: string | null;
  secondaryUnit?: string | null;
  prepUnit?: string | null;
  prepUnitConversion?: number | null;
};
type ScheduleGroup = {
  scheduleId: string;
  reminderTime: string;
  frequencyRule: string;
  items: ItemRow[];
};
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
  const [scheduleGroups, setScheduleGroups] = useState<ScheduleGroup[]>([]);
  const [submittingScheduleId, setSubmittingScheduleId] = useState<string | null>(null);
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
  const [prepValues, setPrepValues] = useState<Record<string, string>>({});
  const [scheduleDriven, setScheduleDriven] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchEodStockCloseData({ organizationId, locationId });
      setScheduleGroups(data.scheduleGroups || []);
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

  const handleSubmitSchedule = async (group: ScheduleGroup) => {
    setSubmittingScheduleId(group.scheduleId);
    setMessage(null);

    try {
      const entries = group.items.map((item) => {
        const primary = Number(stockValues[item.id] ?? 0) || 0;
        const prep = Number(prepValues[item.id] ?? 0) || 0;
        const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 1;
        const total = item.prepUnit ? primary + prep / conv : primary;
        return {
          itemId: item.id,
          closingStock: Number(total.toFixed(3)),
        };
      });

      const res = await submitEodStockCloseAction({
        organizationId,
        locationId,
        taskId: activeTask?.id,
        entries,
      });

      setMessage({
        type: "success",
        text: `Submitted ${entries.length} items! Punch-out unlocked and ${res.fedQueueCount} PO Queue task(s) updated.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to submit EOD Stock Close",
      });
    } finally {
      setSubmittingScheduleId(null);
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

      {/* Schedule-wise Closing Stock Entry */}
      <div className="card" style={{ padding: "1.25rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "#0f172a" }}>
            Closing Stock Count ({scheduleGroups.reduce((sum, g) => sum + g.items.length, 0)} items across {scheduleGroups.length} schedule{scheduleGroups.length === 1 ? "" : "s"})
          </h2>
        </div>

        {scheduleGroups.length === 0 ? (
          <div style={{ padding: "1.5rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
            {scheduleDriven
              ? "No scheduled PO items have triggered yet for today."
              : "No active PO schedules configured for this location."}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {scheduleGroups.map((group, idx) => (
              <div
                key={group.scheduleId}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    padding: "0.6rem 0.85rem",
                    backgroundColor: "#f8fafc",
                    borderBottom: "1px solid #e2e8f0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "#0f172a" }}>
                      Schedule #{idx + 1}
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      {group.frequencyRule} {group.reminderTime ? `@ ${group.reminderTime}` : ""} • {group.items.length} {group.items.length === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSubmitSchedule(group)}
                    disabled={submittingScheduleId === group.scheduleId || group.items.length === 0}
                    style={{
                      padding: "0.4rem 0.9rem",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: "#2563eb",
                      color: "#ffffff",
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      cursor: submittingScheduleId === group.scheduleId || group.items.length === 0 ? "not-allowed" : "pointer",
                      opacity: submittingScheduleId === group.scheduleId || group.items.length === 0 ? 0.6 : 1,
                    }}
                  >
                    {submittingScheduleId === group.scheduleId ? "Submitting..." : "Submit Stock"}
                  </button>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#475569" }}>
                        <th style={{ padding: "0.5rem 0.85rem" }}>Item</th>
                        <th style={{ padding: "0.5rem 0.85rem", width: "160px" }}>Unit</th>
                        <th style={{ padding: "0.5rem 0.85rem", width: "150px" }}>Closing Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.length === 0 ? (
                        <tr>
                          <td colSpan={3} style={{ padding: "1rem", textAlign: "center", color: "#64748b" }}>
                            No items linked to this schedule.
                          </td>
                        </tr>
                      ) : (
                        group.items.map((item) => (
                          <tr key={`${group.scheduleId}-${item.id}`} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "0.5rem 0.85rem", fontWeight: 500, color: "#0f172a" }}>
                              {item.name}
                            </td>
                            <td style={{ padding: "0.5rem 0.85rem", color: "#64748b" }}>
                              {item.secondaryUnit
                                ? `${item.unit || "-"} / ${item.secondaryUnit}`
                                : item.unit || "-"}
                            </td>
                            <td style={{ padding: "0.5rem 0.85rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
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
                                    width: "85px",
                                    padding: "0.3rem 0.5rem",
                                    borderRadius: "6px",
                                    border: "1px solid #cbd5e1",
                                    fontSize: "0.85rem",
                                  }}
                                />
                                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>{item.unit || ""}</span>
                                {item.prepUnit && (
                                  <>
                                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>+</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={prepValues[item.id] ?? ""}
                                      onChange={(e) =>
                                        setPrepValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                      placeholder="0"
                                      style={{
                                        width: "85px",
                                        padding: "0.3rem 0.5rem",
                                        borderRadius: "6px",
                                        border: "1px solid #cbd5e1",
                                        fontSize: "0.85rem",
                                      }}
                                    />
                                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>{item.prepUnit}</span>
                                    {(() => {
                                      const p = Number(stockValues[item.id] ?? 0) || 0;
                                      const pr = Number(prepValues[item.id] ?? 0) || 0;
                                      const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 1;
                                      const tot = p + pr / conv;
                                      return pr > 0 ? (
                                        <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#0f172a" }}>
                                          = {Number(tot.toFixed(3))} {item.unit}
                                        </span>
                                      ) : null;
                                    })()}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
