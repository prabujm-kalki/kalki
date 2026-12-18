"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTaskId = searchParams.get("taskId");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [scheduleGroups, setScheduleGroups] = useState<ScheduleGroup[]>([]);
  const [submittingScheduleId, setSubmittingScheduleId] = useState<string | null>(null);
  const [submittedScheduleIds, setSubmittedScheduleIds] = useState<string[]>([]);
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
      const data = await fetchEodStockCloseData({
        organizationId,
        locationId,
        vendorId: searchParams.get("vendorId"),
      });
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
        const total = item.prepUnit ? primary + prep * conv : primary;
        return {
          itemId: item.id,
          closingStock: Number(total.toFixed(3)),
        };
      });

      const res = await submitEodStockCloseAction({
        organizationId,
        locationId,
        taskId: activeTask?.id || urlTaskId || undefined,
        entries,
      });

      if (!activeSupervisorTask) {
        const supEmpId = selectedSupervisorEmployeeId || employees[0]?.id || "";
        if (supEmpId) {
          await assignEodResponsiblePerson({
            organizationId,
            locationId,
            employeeId: supEmpId,
            taskType: "po_placed",
          });
        }
      }

      const isSamePerson = Boolean(
        activeTask?.assignedUserId &&
        activeSupervisorTask?.assignedUserId &&
        activeTask.assignedUserId === activeSupervisorTask.assignedUserId
      );

      if (isSamePerson) {
        router.push(`/purchasing/purchase-orders/create?organizationId=${organizationId}&locationId=${locationId}`);
        return;
      }

      setSubmittedScheduleIds((prev) =>
        prev.includes(group.scheduleId) ? prev : [...prev, group.scheduleId]
      );
      setMessage({
        type: "success",
        text: `${entries.length} ${entries.length === 1 ? "item" : "items"} stock submitted successfully.`,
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
            {scheduleGroups.map((group, idx) => {
              const isTaskCompleted =
                activeTask?.status === "completed" || Boolean(activeTask?.completedAt);
              const isGroupSubmitted =
                isTaskCompleted || submittedScheduleIds.includes(group.scheduleId);
              const isButtonDisabled =
                isGroupSubmitted ||
                submittingScheduleId === group.scheduleId ||
                group.items.length === 0;

              return (
              <div
                key={group.scheduleId}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  overflow: "hidden",
                  opacity: isGroupSubmitted ? 0.65 : 1,
                  backgroundColor: isGroupSubmitted ? "#f8fafc" : "#ffffff",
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
                    disabled={isButtonDisabled}
                    style={{
                      padding: "0.4rem 0.9rem",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: isGroupSubmitted ? "#94a3b8" : "#2563eb",
                      color: "#ffffff",
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      cursor: isButtonDisabled ? "not-allowed" : "pointer",
                      opacity: isButtonDisabled ? 0.7 : 1,
                    }}
                  >
                    {isGroupSubmitted
                      ? "Submitted"
                      : submittingScheduleId === group.scheduleId
                        ? "Submitting..."
                        : "Submit Stock"}
                  </button>
                </div>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  {group.items.length === 0 ? (
                    <div style={{ padding: "1rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                      No items linked to this schedule.
                    </div>
                  ) : (
                    group.items.map((item) => (
                      <div
                        key={`${group.scheduleId}-${item.id}`}
                        style={{
                          padding: "0.75rem 0.85rem",
                          borderBottom: "1px solid #f1f5f9",
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.5rem",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                          <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "#0f172a" }}>
                            {item.name}
                          </span>
                          <span
                            style={{
                              fontSize: "0.72rem",
                              fontWeight: 600,
                              color: "#475569",
                              backgroundColor: "#f1f5f9",
                              padding: "2px 8px",
                              borderRadius: "999px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {item.secondaryUnit
                              ? `${item.unit || "-"} / ${item.secondaryUnit}`
                              : item.unit || "-"}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            disabled={isGroupSubmitted}
                            value={stockValues[item.id] ?? ""}
                            onChange={(e) =>
                              setStockValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="0"
                            style={{
                              width: "95px",
                              minHeight: "42px",
                              padding: "0.4rem 0.6rem",
                              borderRadius: "8px",
                              border: "1px solid #cbd5e1",
                              fontSize: "16px",
                              fontWeight: 600,
                              backgroundColor: isGroupSubmitted ? "#f1f5f9" : "#ffffff",
                              color: isGroupSubmitted ? "#64748b" : "#0f172a",
                              cursor: isGroupSubmitted ? "not-allowed" : "text",
                            }}
                          />
                          <span style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 500 }}>
                            {item.unit || ""}
                          </span>
                          {item.prepUnit && (
                            <>
                              <span style={{ fontSize: "0.85rem", color: "#94a3b8" }}>+</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                disabled={isGroupSubmitted}
                                value={prepValues[item.id] ?? ""}
                                onChange={(e) =>
                                  setPrepValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                placeholder="0"
                                style={{
                                  width: "95px",
                                  minHeight: "42px",
                                  padding: "0.4rem 0.6rem",
                                  borderRadius: "8px",
                                  border: "1px solid #cbd5e1",
                                  fontSize: "16px",
                                  fontWeight: 600,
                                  backgroundColor: isGroupSubmitted ? "#f1f5f9" : "#ffffff",
                                  color: isGroupSubmitted ? "#64748b" : "#0f172a",
                                  cursor: isGroupSubmitted ? "not-allowed" : "text",
                                }}
                              />
                              <span style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 500 }}>
                                {item.prepUnit}
                              </span>
                              {(() => {
                                const p = Number(stockValues[item.id] ?? 0) || 0;
                                const pr = Number(prepValues[item.id] ?? 0) || 0;
                                const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 1;
                                const tot = p + pr * conv;
                                return pr > 0 ? (
                                  <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#0f172a", backgroundColor: "#e2e8f0", padding: "3px 8px", borderRadius: "6px" }}>
                                    = {Number(tot.toFixed(3))} {item.unit}
                                  </span>
                                ) : null;
                              })()}
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                {group.items.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      alignItems: "center",
                      padding: "0.75rem 1rem",
                      backgroundColor: "#f8fafc",
                      borderTop: "1px solid #e2e8f0",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleSubmitSchedule(group)}
                      disabled={isButtonDisabled}
                      style={{
                        padding: "0.4rem 0.9rem",
                        borderRadius: "6px",
                        border: "none",
                        backgroundColor: isGroupSubmitted ? "#94a3b8" : "#2563eb",
                        color: "#ffffff",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        cursor: isButtonDisabled ? "not-allowed" : "pointer",
                        opacity: isButtonDisabled ? 0.7 : 1,
                      }}
                    >
                      {isGroupSubmitted
                        ? "Submitted"
                        : submittingScheduleId === group.scheduleId
                          ? "Submitting..."
                          : "Submit Stock"}
                    </button>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
