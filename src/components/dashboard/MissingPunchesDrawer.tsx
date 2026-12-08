"use client";

import React, { useState } from "react";
import {
  X,
  Clock,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Send,
  Loader2,
} from "lucide-react";
import {
  MissingPunchesSummary,
  MissingPunchDay,
  submitBatchRegularizationRequests,
} from "@/domains/attendance/regularizationActions";

interface MissingPunchesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  summary: MissingPunchesSummary | null;
  loading: boolean;
  organizationId: string;
  locationId: string;
  onSubmitted: () => void;
}

const PUNCH_LABELS: Record<string, string> = {
  PUNCH_IN: "Punch IN",
  BREAK_IN: "Break IN",
  BREAK_OUT: "Break OUT",
  PUNCH_OUT: "Punch OUT",
};

function formatDisplayDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function MissingPunchesDrawer({
  isOpen,
  onClose,
  summary,
  loading,
  organizationId,
  locationId,
  onSubmitted,
}: MissingPunchesDrawerProps) {
  // Per-date state: { [date]: { times: { [punchType]: "HH:mm" }, reason: string } }
  const [formState, setFormState] = useState<
    Record<string, { times: Record<string, string>; reason: string }>
  >({});
  const [submittingDate, setSubmittingDate] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<
    Record<string, { type: "success" | "error"; message: string }>
  >({});

  if (!isOpen) return null;

  const getDayState = (day: MissingPunchDay) => {
    if (formState[day.date]) return formState[day.date];
    const times: Record<string, string> = {};
    for (const mp of day.missingPunches) {
      if (!mp.pendingRequestId) {
        times[mp.punchType] = mp.suggestedTime;
      }
    }
    return { times, reason: "" };
  };

  const updateTime = (day: MissingPunchDay, punchType: string, value: string) => {
    const current = getDayState(day);
    setFormState((prev) => ({
      ...prev,
      [day.date]: {
        ...current,
        times: { ...current.times, [punchType]: value },
      },
    }));
  };

  const updateReason = (day: MissingPunchDay, value: string) => {
    const current = getDayState(day);
    setFormState((prev) => ({
      ...prev,
      [day.date]: {
        ...current,
        reason: value,
      },
    }));
  };

  const handleSubmitDay = async (day: MissingPunchDay) => {
    const state = getDayState(day);
    const actionable = day.missingPunches.filter((mp) => !mp.pendingRequestId);
    if (actionable.length === 0) return;

    if (!state.reason.trim()) {
      setFeedback((prev) => ({
        ...prev,
        [day.date]: { type: "error", message: "Please enter a brief reason." },
      }));
      return;
    }

    const items = actionable.map((mp) => {
      const hhmm = state.times[mp.punchType] || mp.suggestedTime;
      return {
        requestedPunchType: mp.punchType,
        requestedTime: `${day.date}T${hhmm}:00`,
      };
    });

    setSubmittingDate(day.date);
    setFeedback((prev) => {
      const next = { ...prev };
      delete next[day.date];
      return next;
    });

    const res = await submitBatchRegularizationRequests({
      date: day.date,
      items,
      reason: state.reason,
      organizationId,
      locationId,
    });

    setSubmittingDate(null);

    if (res.error) {
      setFeedback((prev) => ({
        ...prev,
        [day.date]: { type: "error", message: res.error! },
      }));
    } else {
      setFeedback((prev) => ({
        ...prev,
        [day.date]: {
          type: "success",
          message: `Submitted ${res.count} punch regularization(s) for approval.`,
        },
      }));
      onSubmitted();
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        justifyContent: "flex-end",
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "540px",
          height: "100%",
          backgroundColor: "#ffffff",
          boxShadow: "-8px 0 30px rgba(0, 0, 0, 0.15)",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: "1.25rem 1.5rem",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            backgroundColor: "#f8fafc",
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: "1.125rem",
                fontWeight: 700,
                color: "#0f172a",
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              <Clock size={20} color="#d97706" />
              Regularize Missing Punches
            </h2>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.8rem", color: "#64748b" }}>
              {summary?.lastPayrollEndDate
                ? `Showing unpaired punches after last payroll (${formatDisplayDate(summary.lastPayrollEndDate)})`
                : "Showing unpaired punches from the last 30 days"}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              background: "transparent",
              border: "1px solid #cbd5e1",
              borderRadius: "8px",
              padding: "0.4rem",
              cursor: "pointer",
              color: "#475569",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "1.25rem 1.5rem",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          {loading ? (
            <div
              style={{
                padding: "3rem 1rem",
                textAlign: "center",
                color: "#64748b",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.75rem",
              }}
            >
              <Loader2 size={28} color="#2563eb" />
              <span>Scanning attendance records...</span>
            </div>
          ) : summary && !summary.success ? (
            <div
              style={{
                padding: "2rem 1.5rem",
                textAlign: "center",
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                borderRadius: "12px",
                color: "#991b1b",
              }}
            >
              <AlertTriangle size={32} style={{ marginBottom: "0.5rem" }} />
              <div style={{ fontWeight: 700, fontSize: "1rem" }}>Unable to Load Missing Punches</div>
              <div style={{ fontSize: "0.85rem", marginTop: "0.25rem" }}>
                {summary.error || "An unexpected error occurred."}
              </div>
            </div>
          ) : !summary?.days || summary.days.length === 0 ? (
            <div
              style={{
                padding: "3rem 1.5rem",
                textAlign: "center",
                backgroundColor: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: "12px",
                color: "#166534",
              }}
            >
              <CheckCircle2 size={36} style={{ marginBottom: "0.5rem" }} />
              <div style={{ fontWeight: 700, fontSize: "1rem" }}>All Punches Complete!</div>
              <div style={{ fontSize: "0.85rem", marginTop: "0.25rem" }}>
                You have no missing punches since your last payroll cycle.
              </div>
            </div>
          ) : (
            summary.days.map((day) => {
              const state = getDayState(day);
              const actionable = day.missingPunches.filter((mp) => !mp.pendingRequestId);
              const dayFeedback = feedback[day.date];
              const isSubmitting = submittingDate === day.date;

              return (
                <div
                  key={day.date}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: "12px",
                    padding: "1rem",
                    backgroundColor: "#ffffff",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.75rem",
                  }}
                >
                  {/* Date Header */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      borderBottom: "1px solid #f1f5f9",
                      paddingBottom: "0.5rem",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        fontWeight: 700,
                        fontSize: "0.95rem",
                        color: "#0f172a",
                      }}
                    >
                      <Calendar size={16} color="#2563eb" />
                      {formatDisplayDate(day.date)}
                    </div>
                    <span
                      style={{
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        padding: "0.2rem 0.55rem",
                        borderRadius: "9999px",
                        backgroundColor: actionable.length > 0 ? "#fef3c7" : "#e0f2fe",
                        color: actionable.length > 0 ? "#92400e" : "#0369a1",
                      }}
                    >
                      {actionable.length > 0
                        ? `${actionable.length} Missing`
                        : "Pending Approval"}
                    </span>
                  </div>

                  {/* Existing Recorded Punches */}
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    <strong>Recorded:</strong>{" "}
                    {day.existingPunches
                      .map((p) => `${PUNCH_LABELS[p.punchType] || p.punchType} (${p.time})`)
                      .join(" • ")}
                  </div>

                  {/* Missing Punch Inputs */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    {day.missingPunches.map((mp) => {
                      const isPending = Boolean(mp.pendingRequestId);
                      return (
                        <div
                          key={mp.punchType}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "0.75rem",
                            padding: "0.5rem 0.75rem",
                            borderRadius: "8px",
                            backgroundColor: isPending ? "#f8fafc" : "#fffbeb",
                            border: isPending ? "1px solid #e2e8f0" : "1px solid #fde68a",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "0.85rem",
                              fontWeight: 600,
                              color: isPending ? "#64748b" : "#92400e",
                            }}
                          >
                            {mp.label}
                          </span>
                          {isPending ? (
                            <span style={{ fontSize: "0.8rem", color: "#0369a1", fontWeight: 600 }}>
                              Requested ({mp.pendingRequestedTime}) • Pending
                            </span>
                          ) : (
                            <input
                              type="time"
                              value={state.times[mp.punchType] || mp.suggestedTime}
                              onChange={(e) => updateTime(day, mp.punchType, e.target.value)}
                              style={{
                                padding: "0.35rem 0.5rem",
                                borderRadius: "6px",
                                border: "1px solid #cbd5e1",
                                fontSize: "0.85rem",
                                color: "#0f172a",
                                backgroundColor: "#ffffff",
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Reason + Submit */}
                  {actionable.length > 0 && (
                    <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.25rem" }}>
                      <input
                        type="text"
                        placeholder="Reason (e.g., Forgot to punch out)"
                        value={state.reason}
                        onChange={(e) => updateReason(day, e.target.value)}
                        style={{
                          flex: 1,
                          padding: "0.5rem 0.75rem",
                          borderRadius: "8px",
                          border: "1px solid #cbd5e1",
                          fontSize: "0.85rem",
                          color: "#0f172a",
                        }}
                      />
                      <button
                        onClick={() => handleSubmitDay(day)}
                        disabled={isSubmitting}
                        style={{
                          padding: "0.5rem 0.9rem",
                          borderRadius: "8px",
                          border: "none",
                          backgroundColor: isSubmitting ? "#94a3b8" : "#2563eb",
                          color: "#ffffff",
                          fontWeight: 600,
                          fontSize: "0.85rem",
                          cursor: isSubmitting ? "not-allowed" : "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <Send size={14} />
                        {isSubmitting ? "Sending..." : "Submit"}
                      </button>
                    </div>
                  )}

                  {dayFeedback && (
                    <div
                      style={{
                        fontSize: "0.8rem",
                        padding: "0.45rem 0.75rem",
                        borderRadius: "6px",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        backgroundColor:
                          dayFeedback.type === "error" ? "#fef2f2" : "#f0fdf4",
                        color: dayFeedback.type === "error" ? "#991b1b" : "#166534",
                        border:
                          dayFeedback.type === "error"
                            ? "1px solid #fecaca"
                            : "1px solid #bbf7d0",
                      }}
                    >
                      {dayFeedback.type === "error" ? (
                        <AlertCircle size={14} />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                      {dayFeedback.message}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
