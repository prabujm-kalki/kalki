"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  fetchEodStockCloseData,
  assignEodStockClosePerson,
} from "@/app/purchasing/eod-stock-close/actions";

interface EmployeeOption {
  id: string;
  name: string;
  userId: string | null;
}

interface EodGateAssignmentPanelProps {
  organizationId: string;
  locationId: string;
}

export function EodGateAssignmentPanel({
  organizationId,
  locationId,
}: EodGateAssignmentPanelProps) {
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [selectedSupervisorId, setSelectedSupervisorId] = useState("");
  const [selectedCashFlowId, setSelectedCashFlowId] = useState("");
  const [personStatus, setPersonStatus] = useState<string | null>(null);
  const [supervisorStatus, setSupervisorStatus] = useState<string | null>(null);
  const [savingPerson, setSavingPerson] = useState(false);
  const [savingSupervisor, setSavingSupervisor] = useState(false);
  const [savingCashFlow, setSavingCashFlow] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!organizationId || !locationId) return;
    setLoading(true);
    try {
      const data = await fetchEodStockCloseData({ organizationId, locationId });
      setEmployees(data.employees || []);
      setSelectedPersonId(
        data.savedAssignments?.eod_closing_stock || data.activeTask?.assignedEmployeeId || ""
      );
      setPersonStatus(data.activeTask?.status || null);
      setSelectedSupervisorId(
        data.savedAssignments?.po_placed || data.activeSupervisorTask?.assignedEmployeeId || ""
      );
      setSupervisorStatus(data.activeSupervisorTask?.status || null);
      setSelectedCashFlowId(data.savedAssignments?.supervisor_cash_flow || "");
    } catch (err) {
      console.error("Failed to load EOD gate assignments:", err);
    } finally {
      setLoading(false);
    }
  }, [organizationId, locationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssignGate = async (
    taskType: "eod_closing_stock" | "po_placed" | "supervisor_cash_flow",
    employeeId: string,
    setSaving: React.Dispatch<React.SetStateAction<boolean>>,
    successText: string
  ) => {
    if (!employeeId) return;
    setSaving(true);
    setMessage(null);
    const emp = employees.find((e) => e.id === employeeId);
    try {
      const res = await assignEodStockClosePerson({
        organizationId,
        locationId,
        employeeId,
        userId: emp?.userId ?? null,
        taskType,
      });
      if (res.success) {
        setMessage({ type: "success", text: successText });
        await loadData();
      } else {
        setMessage({ type: "error", text: res.error || "Failed to save assignment." });
      }
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save assignment.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        marginTop: "2rem",
        padding: "1.25rem",
        borderRadius: "10px",
        border: "1px solid #e2e8f0",
        backgroundColor: "#ffffff",
      }}
    >
      <div style={{ marginBottom: "1rem" }}>
        <h3 style={{ fontSize: "1.1rem", margin: "0 0 0.25rem 0", color: "#0f172a" }}>
          EOD Stock Close &amp; PO Gate Assignments
        </h3>
        <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
          Assign the responsible person for EOD Stock Close and the supervisor for Purchase Order placement.
        </p>
      </div>

      {message && (
        <div
          style={{
            marginBottom: "1rem",
            padding: "0.65rem 0.9rem",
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

      {loading ? (
        <div style={{ fontSize: "0.85rem", color: "#64748b" }}>Loading assignments...</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
          {/* Assigned Person (Punch-Out Gate) */}
          <div style={{ padding: "1rem", borderRadius: "8px", border: "1px solid #e2e8f0", backgroundColor: "#f8fafc" }}>
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#0f172a" }}>
              Assigned Person (Punch-Out Gate)
            </div>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "2px", marginBottom: "0.75rem" }}>
              {personStatus === "completed"
                ? "Completed for today — punch-out unlocked."
                : "Cannot punch out until EOD Stock Close is submitted."}
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <select
                value={selectedPersonId}
                onChange={(e) => setSelectedPersonId(e.target.value)}
                style={{
                  flex: "1 1 180px",
                  minHeight: "38px",
                  padding: "0.4rem 0.65rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.875rem",
                  backgroundColor: "#ffffff",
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
                onClick={() =>
                  handleAssignGate(
                    "eod_closing_stock",
                    selectedPersonId,
                    setSavingPerson,
                    "EOD Stock Close person saved (persists daily)."
                  )
                }
                disabled={savingPerson || !selectedPersonId}
                style={{
                  minHeight: "38px",
                  padding: "0.4rem 0.9rem",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#0f172a",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: savingPerson || !selectedPersonId ? "not-allowed" : "pointer",
                  opacity: savingPerson || !selectedPersonId ? 0.6 : 1,
                }}
              >
                {savingPerson ? "Saving..." : "Assign Person"}
              </button>
            </div>
          </div>

          {/* Assigned Supervisor (PO Placed Gate) */}
          <div style={{ padding: "1rem", borderRadius: "8px", border: "1px solid #e2e8f0", backgroundColor: "#f8fafc" }}>
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#0f172a" }}>
              Assigned Supervisor (PO Placed Gate)
            </div>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "2px", marginBottom: "0.75rem" }}>
              {supervisorStatus === "completed"
                ? "Completed for today — punch-out unlocked."
                : "The assigned supervisor cannot punch out until a Purchase Order is placed."}
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <select
                value={selectedSupervisorId}
                onChange={(e) => setSelectedSupervisorId(e.target.value)}
                style={{
                  flex: "1 1 180px",
                  minHeight: "38px",
                  padding: "0.4rem 0.65rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.875rem",
                  backgroundColor: "#ffffff",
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
                onClick={() =>
                  handleAssignGate(
                    "po_placed",
                    selectedSupervisorId,
                    setSavingSupervisor,
                    "PO Placed supervisor saved (persists daily)."
                  )
                }
                disabled={savingSupervisor || !selectedSupervisorId}
                style={{
                  minHeight: "38px",
                  padding: "0.4rem 0.9rem",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#0f172a",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: savingSupervisor || !selectedSupervisorId ? "not-allowed" : "pointer",
                  opacity: savingSupervisor || !selectedSupervisorId ? 0.6 : 1,
                }}
              >
                {savingSupervisor ? "Saving..." : "Assign Supervisor"}
              </button>
            </div>
          </div>

          {/* Assigned Supervisor (Cash Count / Day Close Gate) */}
          <div style={{ padding: "1rem", borderRadius: "8px", border: "1px solid #e2e8f0", backgroundColor: "#f8fafc" }}>
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#0f172a" }}>
              Assigned Supervisor (Cash Count / Day Close Gate)
            </div>
            <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "2px", marginBottom: "0.75rem" }}>
              Cannot punch out until today&apos;s Day Close / Cash Count is closed.
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <select
                value={selectedCashFlowId}
                onChange={(e) => setSelectedCashFlowId(e.target.value)}
                style={{
                  flex: "1 1 180px",
                  minHeight: "38px",
                  padding: "0.4rem 0.65rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.875rem",
                  backgroundColor: "#ffffff",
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
                onClick={() =>
                  handleAssignGate(
                    "supervisor_cash_flow",
                    selectedCashFlowId,
                    setSavingCashFlow,
                    "Cash Count / Day Close supervisor saved (persists daily)."
                  )
                }
                disabled={savingCashFlow || !selectedCashFlowId}
                style={{
                  minHeight: "38px",
                  padding: "0.4rem 0.9rem",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#0f172a",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: savingCashFlow || !selectedCashFlowId ? "not-allowed" : "pointer",
                  opacity: savingCashFlow || !selectedCashFlowId ? 0.6 : 1,
                }}
              >
                {savingCashFlow ? "Saving..." : "Assign Supervisor"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
