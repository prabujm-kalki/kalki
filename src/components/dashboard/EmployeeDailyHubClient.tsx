"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  EmployeeDashboardPulse,
  fetchMyLatestPayslip,
  MyLatestPayslip,
  fetchMyAttendanceDetails,
  MyAttendanceDetails,
} from "@/app/actions/employee-personal-pulse";
import { MyPayslipModal } from "./MyPayslipModal";
import { MyAttendanceModal } from "./MyAttendanceModal";
import {
  getMissingPunchesSinceLastPayroll,
  MissingPunchesSummary,
} from "@/domains/attendance/regularizationActions";
import { MissingPunchesDrawer } from "./MissingPunchesDrawer";
import { 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Calendar, 
  User, 
  CheckSquare, 
  ArrowRight,
  Camera,
  Coffee,
  ChevronRight,
  ShieldCheck,
  Building2,
  Briefcase,
  Banknote
} from "lucide-react";

interface EmployeeDailyHubClientProps {
  pulse: EmployeeDashboardPulse;
  organizationId: string;
  locationId: string;
  isExecutive?: boolean;
  onSwitchToExecutive?: () => void;
}

export function EmployeeDailyHubClient({
  pulse,
  organizationId,
  locationId,
  isExecutive,
  onSwitchToExecutive,
}: EmployeeDailyHubClientProps) {
  const { employee, attendanceToday, leaveSummary, assignedTasks } = pulse;
  const qs = `?organizationId=${organizationId}&locationId=${locationId}`;

  const [missingSummary, setMissingSummary] = useState<MissingPunchesSummary | null>(null);
  const [missingLoading, setMissingLoading] = useState(true);
  const [isMissingDrawerOpen, setIsMissingDrawerOpen] = useState(false);

  const [isPayslipOpen, setIsPayslipOpen] = useState(false);
  const [payslipLoading, setPayslipLoading] = useState(false);
  const [payslipData, setPayslipData] = useState<MyLatestPayslip | null>(null);
  const [payslipError, setPayslipError] = useState<string | null>(null);

  const [isAttendanceOpen, setIsAttendanceOpen] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceData, setAttendanceData] = useState<MyAttendanceDetails | null>(null);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  const loadAttendance = async (year?: number, month?: number) => {
    setAttendanceLoading(true);
    setAttendanceError(null);
    const res = await fetchMyAttendanceDetails(organizationId, year, month);
    if (!res.success) {
      setAttendanceError(res.error || "Failed to load attendance details");
      setAttendanceData(null);
    } else {
      setAttendanceData(res.data ?? null);
    }
    setAttendanceLoading(false);
  };

  const handleOpenAttendance = async () => {
    setIsAttendanceOpen(true);
    await loadAttendance();
  };

  const handleOpenPayslip = async () => {
    setIsPayslipOpen(true);
    setPayslipLoading(true);
    setPayslipError(null);
    const res = await fetchMyLatestPayslip(organizationId);
    if (!res.success) {
      setPayslipError(res.error || "Failed to load payslip");
      setPayslipData(null);
    } else {
      setPayslipData(res.payslip ?? null);
    }
    setPayslipLoading(false);
  };

  const loadMissingPunches = useCallback(async () => {
    setMissingLoading(true);
    const res = await getMissingPunchesSinceLastPayroll(organizationId, locationId);
    setMissingSummary(res);
    setMissingLoading(false);
  }, [organizationId, locationId]);

  useEffect(() => {
    loadMissingPunches();
  }, [loadMissingPunches]);

  const punchStatusConfig = {
    PUNCHED_IN: {
      label: "Currently Checked In",
      color: "#166534",
      bg: "#dcfce7",
      border: "#bbf7d0",
      icon: CheckCircle2,
    },
    ON_BREAK: {
      label: "On Break",
      color: "#854d0e",
      bg: "#fef9c3",
      border: "#fef08a",
      icon: Coffee,
    },
    PUNCHED_OUT: {
      label: "Shift Concluded (Checked Out)",
      color: "#475569",
      bg: "#f1f5f9",
      border: "#e2e8f0",
      icon: Clock,
    },
    NOT_PUNCHED: {
      label: "Not Checked In Today",
      color: "#991b1b",
      bg: "#fee2e2",
      border: "#fecaca",
      icon: AlertCircle,
    },
  }[attendanceToday.status];

  const StatusIcon = punchStatusConfig.icon;

  return (
    <div style={{ maxWidth: "1100px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Top Priority: Today's Assigned Tasks & Shift Routines */}
      <div
        className="card"
        style={{
          padding: "1.25rem",
          borderRadius: "14px",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
          background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 50%, #ffedd5 100%)",
          border: "2px solid #f59e0b",
          boxShadow: "0 6px 20px rgba(245, 158, 11, 0.18)"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid rgba(245, 158, 11, 0.25)", paddingBottom: "0.75rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <div style={{
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              background: "linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
              boxShadow: "0 2px 6px rgba(234, 88, 12, 0.3)"
            }}>
              <CheckSquare size={18} />
            </div>
            <h2 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 800, color: "#78350f" }}>
              My Assigned Tasks & Shift Routines
            </h2>
            <span style={{
              background: assignedTasks.length > 0 ? "#7c3aed" : "#10b981",
              color: "#ffffff",
              fontSize: "0.78rem",
              fontWeight: 700,
              padding: "0.18rem 0.6rem",
              borderRadius: "9999px"
            }}>
              {assignedTasks.length}
            </span>
          </div>
          <Link
            href={`/tasks${qs}`}
            style={{
              fontSize: "0.82rem",
              color: "#b45309",
              fontWeight: 700,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              gap: "0.25rem"
            }}
          >
            All Tasks →
          </Link>
        </div>

        {assignedTasks.length === 0 ? (
          <div style={{ padding: "1.5rem 1rem", textAlign: "center", color: "#92400e" }}>
            <CheckCircle2 size={32} style={{ margin: "0 auto 0.5rem", color: "#10b981" }} />
            <div style={{ fontWeight: 700, color: "#78350f", fontSize: "0.95rem" }}>All caught up!</div>
            <div style={{ fontSize: "0.82rem", color: "#92400e", marginTop: "2px" }}>
              You have no pending routine tasks or checklists assigned for today.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            {assignedTasks.map((task) => {
              const isOverdue = task.status === "OVERDUE";
              const isEscalated = (task.status as string) === "ESCALATED";
              const isUpcoming = (task.status as string) === "UPCOMING";
              const isCompleted = task.status === "COMPLETED";
              const isReceiveTask = task.id.startsWith("po-receive-");

              const cardBg = isReceiveTask
                ? "#eff6ff"
                : isOverdue
                  ? "#fff5f5"
                  : isEscalated
                    ? "#fff7ed"
                    : isUpcoming
                      ? "#f8fafc"
                      : isCompleted
                        ? "#f8fafc"
                        : "#f0fdf4";
              const cardBorder = isReceiveTask
                ? "#93c5fd"
                : isOverdue
                  ? "#fca5a5"
                  : isEscalated
                    ? "#fdba74"
                    : isUpcoming
                      ? "#cbd5e1"
                      : isCompleted
                        ? "#e2e8f0"
                        : "#86efac";
              const accentColor = isReceiveTask
                ? "#2563eb"
                : isOverdue
                  ? "#ef4444"
                  : isEscalated
                    ? "#ea580c"
                    : isUpcoming
                      ? "#94a3b8"
                      : isCompleted
                        ? "#64748b"
                        : "#16a34a";
              const subTextColor = isReceiveTask
                ? "#1e40af"
                : isOverdue
                  ? "#dc2626"
                  : isEscalated
                    ? "#c2410c"
                    : isUpcoming
                      ? "#64748b"
                      : isCompleted
                        ? "#64748b"
                        : "#15803d";

              return (
                <div
                  key={task.id}
                  style={{
                    padding: "0.85rem 1rem",
                    borderRadius: "10px",
                    border: `1px solid ${cardBorder}`,
                    borderLeft: `4px solid ${accentColor}`,
                    background: cardBg,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "1rem",
                    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.04)",
                    opacity: isUpcoming ? 0.85 : 1,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                    <div style={{
                      width: "10px",
                      height: "10px",
                      borderRadius: "50%",
                      background: accentColor,
                    }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.94rem", color: isUpcoming ? "#475569" : "#0f172a" }}>
                        {task.title}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: subTextColor, fontWeight: 600, marginTop: "2px" }}>
                        {isOverdue
                          ? `Overdue (${task.dueText || "Past due"})`
                          : isEscalated
                            ? `Escalated (${task.dueText || "Due soon"})`
                            : isUpcoming
                              ? task.dueText || "Upcoming"
                              : isCompleted
                                ? `Completed (${task.dueText || "Today"})`
                                : `Due Now: ${task.dueText || "Today"}`}
                        {task.priority === "HIGH" ? " • High Priority" : ""}
                      </div>
                    </div>
                  </div>

                  {isUpcoming ? (
                    <span
                      style={{
                        background: "#e2e8f0",
                        color: "#475569",
                        padding: "0.45rem 0.9rem",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        cursor: "not-allowed",
                        userSelect: "none",
                      }}
                    >
                      {task.actionLabel || "Upcoming"}
                    </span>
                  ) : (
                    <Link
                      href={task.actionUrl || `/tasks${qs}`}
                      style={{
                        background: isReceiveTask
                          ? "linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)"
                          : isOverdue
                            ? "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)"
                            : isEscalated
                              ? "linear-gradient(135deg, #f97316 0%, #ea580c 100%)"
                              : isCompleted
                                ? "#64748b"
                                : "linear-gradient(135deg, #16a34a 0%, #15803d 100%)",
                        color: "#ffffff",
                        padding: "0.45rem 0.9rem",
                        borderRadius: "8px",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        textDecoration: "none",
                        whiteSpace: "nowrap",
                        boxShadow: isReceiveTask
                          ? "0 2px 6px rgba(37, 99, 235, 0.25)"
                          : isOverdue
                            ? "0 2px 6px rgba(239, 68, 68, 0.25)"
                            : "0 2px 6px rgba(22, 163, 74, 0.25)"
                      }}
                    >
                      {task.actionLabel || "Start Task"}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top Welcome Header */}
      <div style={{
        background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
        color: "#ffffff",
        padding: "1.25rem 1.5rem",
        borderRadius: "14px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: "1rem",
        boxShadow: "0 4px 14px rgba(0,0,0,0.08)"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          {/* Avatar */}
          <div style={{
            width: "52px",
            height: "52px",
            borderRadius: "50%",
            background: "#3b82f6",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
            fontWeight: 700,
            fontSize: "1.25rem",
            overflow: "hidden",
            flexShrink: 0,
            border: "2px solid rgba(255,255,255,0.2)"
          }}>
            {employee.photoUrl ? (
              <img src={employee.photoUrl} alt={employee.displayName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              employee.displayName.charAt(0).toUpperCase()
            )}
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <h1 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 700 }}>
                Hi, {employee.displayName}
              </h1>
              <span style={{
                background: "rgba(59, 130, 246, 0.2)",
                color: "#60a5fa",
                fontSize: "0.72rem",
                padding: "2px 8px",
                borderRadius: "10px",
                fontWeight: 600
              }}>
                {employee.employeeCode}
              </span>
            </div>
            <div style={{ fontSize: "0.85rem", color: "#94a3b8", marginTop: "2px" }}>
              {employee.jobTitle || "Operations Staff"} • Personal Workspace
            </div>
          </div>
        </div>

        {/* Action Toggle (If executive is previewing this hub) */}
        {isExecutive && onSwitchToExecutive && (
          <button
            onClick={onSwitchToExecutive}
            style={{
              background: "rgba(255,255,255,0.1)",
              border: "1px solid rgba(255,255,255,0.2)",
              color: "#e2e8f0",
              padding: "0.5rem 1rem",
              borderRadius: "8px",
              cursor: "pointer",
              fontSize: "0.85rem",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: "0.5rem"
            }}
          >
            <Building2 size={16} />
            Switch to Executive Cockpit
          </button>
        )}
      </div>

      {/* Grid: 2 Columns on Desktop, 1 on Mobile */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem" }}>
        
        {/* Card 1: Attendance & Shift Status */}
        <div className="card" style={{ padding: "1.25rem", borderRadius: "14px", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #f1f5f9", paddingBottom: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Clock size={18} style={{ color: "#3b82f6" }} />
              <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>Today&apos;s Attendance</h2>
            </div>
            <Link
              href={`/attendance/selfie-punch${qs}`}
              style={{
                fontSize: "0.8rem",
                color: "#2563eb",
                fontWeight: 600,
                textDecoration: "none",
                display: "flex",
                alignItems: "center",
                gap: "0.25rem"
              }}
            >
              <Camera size={14} /> Punch Terminal →
            </Link>
          </div>

          {/* Current Punch Status Box */}
          <div style={{
            padding: "1rem",
            borderRadius: "10px",
            background: punchStatusConfig.bg,
            border: `1px solid ${punchStatusConfig.border}`,
            color: punchStatusConfig.color,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <StatusIcon size={24} />
              <div>
                <div style={{ fontWeight: 700, fontSize: "1rem" }}>{punchStatusConfig.label}</div>
                <div style={{ fontSize: "0.78rem", opacity: 0.85 }}>
                  {attendanceToday.firstPunchIn ? `Checked In: ${attendanceToday.firstPunchIn}` : "No punch recorded yet"}
                  {attendanceToday.lastPunchOut ? ` • Checked Out: ${attendanceToday.lastPunchOut}` : ""}
                </div>
              </div>
            </div>

            <Link
              href={`/attendance/selfie-punch${qs}`}
              style={{
                background: "#0f172a",
                color: "#ffffff",
                padding: "0.45rem 0.9rem",
                borderRadius: "6px",
                fontSize: "0.8rem",
                fontWeight: 600,
                textDecoration: "none",
                whiteSpace: "nowrap"
              }}
            >
              Punch Now
            </Link>
          </div>

          {/* Today Punch Log Timeline */}
          <div>
            <div style={{ fontSize: "0.75rem", textTransform: "uppercase", color: "#64748b", fontWeight: 600, marginBottom: "0.5rem" }}>
              Today&apos;s Punch History ({attendanceToday.totalPunchesCount})
            </div>
            {attendanceToday.punches.length === 0 ? (
              <div style={{ fontSize: "0.82rem", color: "#94a3b8", fontStyle: "italic" }}>
                No punches recorded today. Tap &quot;Punch Now&quot; to check in.
              </div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                {attendanceToday.punches.map((p, idx) => (
                  <span
                    key={idx}
                    style={{
                      padding: "0.25rem 0.6rem",
                      borderRadius: "6px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      fontSize: "0.75rem",
                      fontWeight: 500,
                      color: "#334155"
                    }}
                  >
                    <strong>{p.punchType.replace("_", " ")}:</strong> {p.time}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Quick Link: Missing Punches Regularization */}
          <button
            type="button"
            onClick={() => setIsMissingDrawerOpen(true)}
            style={{
              width: "100%",
              padding: "0.75rem 1rem",
              borderRadius: "10px",
              border:
                (missingSummary?.totalMissingCount || 0) > 0
                  ? "1px solid #fcd34d"
                  : "1px solid #e2e8f0",
              background:
                (missingSummary?.totalMissingCount || 0) > 0
                  ? "#fffbeb"
                  : "#f8fafc",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer",
              marginTop: "0.25rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <AlertCircle
                size={16}
                color={
                  (missingSummary?.totalMissingCount || 0) > 0
                    ? "#d97706"
                    : "#64748b"
                }
              />
              <span
                style={{
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  color:
                    (missingSummary?.totalMissingCount || 0) > 0
                      ? "#92400e"
                      : "#334155",
                }}
              >
                Regularize Missing Punches
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
              {missingLoading ? (
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Checking...</span>
              ) : (missingSummary?.totalMissingCount || 0) > 0 ? (
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    padding: "0.15rem 0.55rem",
                    borderRadius: "9999px",
                    background: "#f59e0b",
                    color: "#ffffff",
                  }}
                >
                  {missingSummary!.totalMissingCount} Missing
                </span>
              ) : (
                <span style={{ fontSize: "0.75rem", color: "#16a34a", fontWeight: 600 }}>
                  All Clear
                </span>
              )}
              <ChevronRight size={16} color="#64748b" />
            </div>
          </button>
        </div>

        {/* Card 2: Leave & Balance Snapshot */}
        <div className="card" style={{ padding: "1.25rem", borderRadius: "14px", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #f1f5f9", paddingBottom: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Calendar size={18} style={{ color: "#10b981" }} />
              <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>Leave Balances</h2>
            </div>
            <Link
              href={`/attendance/my-time${qs}`}
              style={{
                fontSize: "0.8rem",
                color: "#2563eb",
                fontWeight: 600,
                textDecoration: "none",
                display: "flex",
                alignItems: "center",
                gap: "0.25rem"
              }}
            >
              My Time →
            </Link>
          </div>

          {/* Compact Balance Pills */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "0.65rem" }}>
            {leaveSummary.map((b, idx) => {
              const isUncapped = b.allowZeroBalance || b.isPaid === false;
              const val = parseFloat(b.closingBalance || "0");
              return (
                <div
                  key={idx}
                  style={{
                    padding: "0.75rem",
                    borderRadius: "10px",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.25rem"
                  }}
                >
                  <div style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {b.leaveTypeName}
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 700, color: isUncapped ? "#475569" : "#0f172a" }}>
                    {isUncapped ? "LOP" : `${val.toFixed(1)} d`}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ display: "flex", gap: "0.5rem", marginTop: "auto" }}>
            <Link
              href={`/attendance/my-time${qs}`}
              style={{
                flex: 1,
                textAlign: "center",
                padding: "0.5rem",
                borderRadius: "8px",
                background: "#f1f5f9",
                color: "#0f172a",
                fontWeight: 600,
                fontSize: "0.82rem",
                textDecoration: "none"
              }}
            >
              Apply Leave
            </Link>
            <Link
              href={`/attendance/my-time${qs}`}
              style={{
                flex: 1,
                textAlign: "center",
                padding: "0.5rem",
                borderRadius: "8px",
                background: "#f1f5f9",
                color: "#0f172a",
                fontWeight: 600,
                fontSize: "0.82rem",
                textDecoration: "none"
              }}
            >
              Missing Punch
            </Link>
          </div>
        </div>

      </div>

      {/* Quick Link: View Last Payslip */}
      <button
        type="button"
        onClick={handleOpenPayslip}
        style={{
          width: "100%",
          textAlign: "left",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0.9rem 1.25rem",
          borderRadius: "12px",
          background: "var(--kalki-card-bg, #ffffff)",
          border: "1px solid var(--kalki-border, #e2e8f0)",
          color: "var(--kalki-text, #0f172a)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
          <div style={{
            width: "38px",
            height: "38px",
            borderRadius: "10px",
            background: "rgba(37, 99, 235, 0.1)",
            color: "#2563eb",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <Banknote size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>My Last Payslip</div>
            <div style={{ fontSize: "0.8rem", color: "var(--kalki-text-secondary, #64748b)" }}>
              View your latest payslip, days worked, and salary breakup
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, fontSize: "0.85rem", color: "#2563eb" }}>
          View Payslip <ChevronRight size={18} />
        </div>
      </button>

      {/* Quick Link: View Attendance & Punch Details */}
      <button
        type="button"
        onClick={handleOpenAttendance}
        style={{
          width: "100%",
          textAlign: "left",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0.9rem 1.25rem",
          borderRadius: "12px",
          background: "var(--kalki-card-bg, #ffffff)",
          border: "1px solid var(--kalki-border, #e2e8f0)",
          color: "var(--kalki-text, #0f172a)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
          <div style={{
            width: "38px",
            height: "38px",
            borderRadius: "10px",
            background: "rgba(13, 148, 136, 0.1)",
            color: "#0d9488",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <Clock size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>My Attendance</div>
            <div style={{ fontSize: "0.8rem", color: "var(--kalki-text-secondary, #64748b)" }}>
              View detailed daily punch logs, working hours, and check-in/out history
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, fontSize: "0.85rem", color: "#0d9488" }}>
          View Attendance <ChevronRight size={18} />
        </div>
      </button>

      {/* Cashier Pending Disbursements Alert */}
      {pulse.pendingDisbursementsCount !== undefined && pulse.pendingDisbursementsCount > 0 && (
        <Link
          href={`/finance/purchases-payables/advance-disbursements${qs}`}
          style={{
            textDecoration: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "1rem 1.25rem",
            borderRadius: "12px",
            background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)",
            border: "1px solid #fde68a",
            color: "#92400e",
            boxShadow: "0 2px 6px rgba(180, 83, 9, 0.08)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
            <div style={{
              width: "40px",
              height: "40px",
              borderRadius: "10px",
              background: "#f59e0b",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}>
              <Banknote size={22} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#78350f" }}>
                Pending Disbursements ({pulse.pendingDisbursementsCount})
              </div>
              <div style={{ fontSize: "0.8rem", color: "#92400e" }}>
                {pulse.pendingDisbursementsCount === 1
                  ? "1 approved salary advance is waiting for disbursement."
                  : `${pulse.pendingDisbursementsCount} approved salary advances are waiting for disbursement.`}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontWeight: 600, fontSize: "0.85rem", color: "#b45309" }}>
            Open Queue <ChevronRight size={18} />
          </div>
        </Link>
      )}

      {/* Employee Ongoing Advance Installments */}
      {pulse.ongoingInstallments && pulse.ongoingInstallments.length > 0 && (
        <div className="card" style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700, fontSize: "0.95rem", color: "#0f172a" }}>
              <Banknote size={18} color="#2563eb" />
              Active Advance Installments ({pulse.ongoingInstallments.length})
            </div>
            <Link href={`/people${qs}`} style={{ fontSize: "0.8rem", color: "#2563eb", textDecoration: "none", fontWeight: 600 }}>
              View Details →
            </Link>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.75rem" }}>
            {pulse.ongoingInstallments.map((inst) => (
              <div
                key={inst.id}
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "10px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.35rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontWeight: 600, fontSize: "0.875rem", color: "#0f172a" }}>
                    {inst.advanceTypeName}
                  </span>
                  <span style={{
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    background: "#dbeafe",
                    color: "#1d4ed8",
                    padding: "0.15rem 0.5rem",
                    borderRadius: "999px",
                  }}>
                    {inst.paidCount}/{inst.totalCount} Paid
                  </span>
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569" }}>
                  Remaining: <strong>₹{inst.remainingAmount.toLocaleString("en-IN")}</strong> of ₹{inst.totalAmount.toLocaleString("en-IN")}
                </div>
                {inst.nextDueDate && (
                  <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                    Next deduction: ₹{inst.nextDeductionAmount.toLocaleString("en-IN")} on {new Date(inst.nextDueDate).toLocaleDateString("en-IN")}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <MissingPunchesDrawer
        isOpen={isMissingDrawerOpen}
        onClose={() => setIsMissingDrawerOpen(false)}
        summary={missingSummary}
        loading={missingLoading}
        organizationId={organizationId}
        locationId={locationId}
        onSubmitted={loadMissingPunches}
      />

      <MyPayslipModal
        isOpen={isPayslipOpen}
        onClose={() => setIsPayslipOpen(false)}
        payslip={payslipData}
        loading={payslipLoading}
        error={payslipError}
      />

      <MyAttendanceModal
        isOpen={isAttendanceOpen}
        onClose={() => setIsAttendanceOpen(false)}
        data={attendanceData}
        loading={attendanceLoading}
        error={attendanceError}
        onChangeMonth={(year, month) => loadAttendance(year, month)}
      />
    </div>
  );
}
