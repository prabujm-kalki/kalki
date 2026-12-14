"use client";

import React, { useState } from "react";
import {
  X,
  Loader2,
  Clock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle2,
  Calendar,
} from "lucide-react";
import { MyAttendanceDetails } from "@/app/actions/employee-personal-pulse";

interface MyAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: MyAttendanceDetails | null;
  loading: boolean;
  error?: string | null;
  onChangeMonth: (year: number, month: number) => void;
}

const PUNCH_TYPE_META: Record<
  string,
  { label: string; bg: string; color: string; border: string }
> = {
  PUNCH_IN: {
    label: "Punch In",
    bg: "#dcfce7",
    color: "#166534",
    border: "#bbf7d0",
  },
  PUNCH_OUT: {
    label: "Punch Out",
    bg: "#fee2e2",
    color: "#991b1b",
    border: "#fecaca",
  },
  BREAK_START: {
    label: "Break Start",
    bg: "#fef9c3",
    color: "#854d0e",
    border: "#fef08a",
  },
  BREAK_END: {
    label: "Break End",
    bg: "#dbeafe",
    color: "#1e40af",
    border: "#bfdbfe",
  },
};

export function MyAttendanceModal({
  isOpen,
  onClose,
  data,
  loading,
  error,
  onChangeMonth,
}: MyAttendanceModalProps) {
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  if (!isOpen) return null;

  const handlePrevMonth = () => {
    if (!data) return;
    const prevMonth = data.month === 1 ? 12 : data.month - 1;
    const prevYear = data.month === 1 ? data.year - 1 : data.year;
    setExpandedDate(null);
    onChangeMonth(prevYear, prevMonth);
  };

  const handleNextMonth = () => {
    if (!data) return;
    const nextMonth = data.month === 12 ? 1 : data.month + 1;
    const nextYear = data.month === 12 ? data.year + 1 : data.year;
    setExpandedDate(null);
    onChangeMonth(nextYear, nextMonth);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "820px",
          maxHeight: "90vh",
          overflowY: "auto",
          backgroundColor: "#ffffff",
          borderRadius: "14px",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.25)",
          padding: "1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "1.25rem",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e2e8f0",
            paddingBottom: "0.75rem",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Clock size={18} color="#0d9488" />
            <span style={{ fontWeight: 700, fontSize: "1.05rem", color: "#0f172a" }}>
              My Attendance & Punch Details
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {data && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.25rem",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  padding: "0.2rem",
                }}
              >
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  disabled={loading}
                  aria-label="Previous month"
                  style={{
                    background: "transparent",
                    border: "none",
                    borderRadius: "6px",
                    padding: "0.3rem",
                    cursor: loading ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    color: "#334155",
                  }}
                >
                  <ChevronLeft size={16} />
                </button>
                <span
                  style={{
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    color: "#0f172a",
                    minWidth: "115px",
                    textAlign: "center",
                  }}
                >
                  {data.monthLabel}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={loading}
                  aria-label="Next month"
                  style={{
                    background: "transparent",
                    border: "none",
                    borderRadius: "6px",
                    padding: "0.3rem",
                    cursor: loading ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    color: "#334155",
                  }}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                background: "transparent",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                padding: "0.35rem",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#475569",
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "3rem 1rem",
              gap: "0.75rem",
              color: "#64748b",
            }}
          >
            <Loader2 size={28} className="animate-spin" />
            <span style={{ fontSize: "0.9rem" }}>Loading punch details...</span>
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div
            style={{
              padding: "1rem",
              borderRadius: "10px",
              background: "#fee2e2",
              border: "1px solid #fecaca",
              color: "#991b1b",
              fontSize: "0.9rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {/* Content */}
        {!loading && !error && data && (
          <>
            {/* Summary Cards */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: "0.75rem",
              }}
            >
              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "10px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 500 }}>
                  Days Punched
                </div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0f172a", marginTop: "2px" }}>
                  {data.summary.daysPresent}
                </div>
              </div>

              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "10px",
                  background: "#f0fdfa",
                  border: "1px solid #ccfbf1",
                }}
              >
                <div style={{ fontSize: "0.75rem", color: "#0f766e", fontWeight: 500 }}>
                  Total Hours Worked
                </div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#115e59", marginTop: "2px" }}>
                  {data.summary.totalHoursFormatted}
                </div>
              </div>

              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "10px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 500 }}>
                  Avg Hours / Day
                </div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#0f172a", marginTop: "2px" }}>
                  {data.summary.avgHoursFormatted}
                </div>
              </div>

              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "10px",
                  background: data.summary.incompleteDays > 0 ? "#fffbeb" : "#f8fafc",
                  border:
                    data.summary.incompleteDays > 0
                      ? "1px solid #fde68a"
                      : "1px solid #e2e8f0",
                }}
              >
                <div
                  style={{
                    fontSize: "0.75rem",
                    color: data.summary.incompleteDays > 0 ? "#b45309" : "#64748b",
                    fontWeight: 500,
                  }}
                >
                  Incomplete Days
                </div>
                <div
                  style={{
                    fontSize: "1.25rem",
                    fontWeight: 700,
                    color: data.summary.incompleteDays > 0 ? "#92400e" : "#0f172a",
                    marginTop: "2px",
                  }}
                >
                  {data.summary.incompleteDays}
                </div>
              </div>
            </div>

            {/* Empty State */}
            {data.days.length === 0 ? (
              <div
                style={{
                  padding: "2.5rem 1rem",
                  textAlign: "center",
                  color: "#64748b",
                  border: "1px dashed #cbd5e1",
                  borderRadius: "10px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                <Calendar size={28} color="#94a3b8" />
                <div style={{ fontWeight: 600, color: "#334155" }}>
                  No punch records found for {data.monthLabel}
                </div>
                <div style={{ fontSize: "0.82rem" }}>
                  Use the month selector above to view previous months.
                </div>
              </div>
            ) : (
              /* Daily Punch Table */
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.6rem",
                }}
              >
                {data.days.map((day) => {
                  const isExpanded = expandedDate === day.date;
                  const statusBadge =
                    day.status === "COMPLETE"
                      ? { label: "Complete", bg: "#dcfce7", color: "#166534" }
                      : day.status === "ACTIVE"
                      ? { label: "Active Today", bg: "#dbeafe", color: "#1e40af" }
                      : { label: "Incomplete", bg: "#fef3c7", color: "#92400e" };

                  return (
                    <div
                      key={day.date}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: "10px",
                        overflow: "hidden",
                        background: "#ffffff",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDate(isExpanded ? null : day.date)
                        }
                        style={{
                          width: "100%",
                          background: isExpanded ? "#f8fafc" : "#ffffff",
                          border: "none",
                          padding: "0.85rem 1rem",
                          cursor: "pointer",
                          display: "grid",
                          gridTemplateColumns: "1.2fr 1fr 1fr 0.9fr auto auto",
                          alignItems: "center",
                          gap: "0.75rem",
                          textAlign: "left",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "#0f172a" }}>
                            {day.displayDate}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                            {day.punches.length} {day.punches.length === 1 ? "punch" : "punches"}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#64748b" }}>First In</div>
                          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "#0f172a" }}>
                            {day.firstIn || "—"}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#64748b" }}>Last Out</div>
                          <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "#0f172a" }}>
                            {day.lastOut || "—"}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: "0.7rem", color: "#64748b" }}>Duration</div>
                          <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#0f766e" }}>
                            {day.durationFormatted}
                          </div>
                        </div>

                        <span
                          style={{
                            fontSize: "0.72rem",
                            fontWeight: 600,
                            padding: "0.2rem 0.55rem",
                            borderRadius: "999px",
                            background: statusBadge.bg,
                            color: statusBadge.color,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {statusBadge.label}
                        </span>

                        <span style={{ color: "#64748b", display: "flex", alignItems: "center" }}>
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </span>
                      </button>

                      {isExpanded && (
                        <div
                          style={{
                            borderTop: "1px solid #e2e8f0",
                            padding: "0.85rem 1rem",
                            background: "#f8fafc",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.5rem",
                          }}
                        >
                          <div
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 600,
                              color: "#475569",
                              textTransform: "uppercase",
                              letterSpacing: "0.03em",
                            }}
                          >
                            Punch Timeline
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              gap: "0.5rem",
                            }}
                          >
                            {day.punches.map((p) => {
                              const meta = PUNCH_TYPE_META[p.punchType] || {
                                label: p.punchType,
                                bg: "#f1f5f9",
                                color: "#334155",
                                border: "#cbd5e1",
                              };
                              return (
                                <div
                                  key={p.id}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "0.45rem",
                                    padding: "0.4rem 0.65rem",
                                    borderRadius: "8px",
                                    background: "#ffffff",
                                    border: `1px solid ${meta.border}`,
                                    fontSize: "0.8rem",
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: "0.7rem",
                                      fontWeight: 700,
                                      padding: "0.1rem 0.4rem",
                                      borderRadius: "6px",
                                      background: meta.bg,
                                      color: meta.color,
                                    }}
                                  >
                                    {meta.label}
                                  </span>
                                  <span style={{ fontWeight: 600, color: "#0f172a" }}>
                                    {p.time}
                                  </span>
                                  {p.source && (
                                    <span style={{ fontSize: "0.7rem", color: "#64748b" }}>
                                      ({p.source})
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
