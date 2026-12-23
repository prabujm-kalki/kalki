"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Volume2, VolumeX, X, ExternalLink, AlertTriangle, Clock } from "lucide-react";
import { playNotificationTone, stopNotificationTone } from "@/lib/audio";
import { apiGet } from "@/lib/api";

interface TaskNotificationAlert {
  id: string;
  title: string;
  description?: string | null;
  escalationLevel: number;
  isWarning: boolean;
  tone: string;
  toneLabel: string;
  processOwnerName?: string | null;
  actionUrl: string;
  triggeredAt: string;
}

const TONE_IMPORTANCE: Record<string, number> = {
  none: 0,
  silent: 0,
  no_sound: 0,
  default: 1,
  "level-1": 1,
  chime: 2,
  "level-2": 2,
  alert: 3,
  "level-3": 3,
  "level-4": 4,
  urgent: 5,
  "level-5": 5,
};

function formatToneLabel(tone: string): string {
  const normalized = String(tone || "").toLowerCase().trim();
  if (normalized.includes("5") || normalized === "urgent") return "Urgent Siren";
  if (normalized.includes("4")) return "Alarm Horn";
  if (normalized.includes("3") || normalized === "chime") return "Soft Chime";
  if (normalized.includes("2") || normalized === "alert") return "Double Beep";
  return "Classic Bell";
}

function buildTaskActionUrl(
  rawActionUrl: string | null | undefined,
  organizationId: string,
  locationId?: string | null
): string {
  const base = rawActionUrl && rawActionUrl.trim() ? rawActionUrl.trim() : "/tasks";
  const params = new URLSearchParams();
  if (!base.includes("organizationId=")) {
    params.set("organizationId", organizationId);
  }
  if (locationId && locationId !== "ALL" && !base.includes("locationId=")) {
    params.set("locationId", locationId);
  }
  const qs = params.toString();
  if (!qs) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${qs}`;
}

export function NotificationPoller({
  organizationId,
  locationId,
}: {
  organizationId: string;
  locationId?: string | null;
}) {
  const lastUpdateRef = useRef<number>(Date.now());
  const notifiedVersionsRef = useRef<Map<string, string>>(new Map());
  const [alerts, setAlerts] = useState<TaskNotificationAlert[]>([]);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);

  useEffect(() => {
    if (!organizationId) return;

    // Reset last update tracker whenever location changes so past tasks from another branch don't chime
    lastUpdateRef.current = Date.now();
    notifiedVersionsRef.current.clear();

    const interval = setInterval(async () => {
      try {
        const queryParams = new URLSearchParams({ organizationId });
        if (locationId && locationId !== "ALL") {
          queryParams.set("locationId", locationId);
        }

        const payload = await apiGet<{ tasks: any[] }>(`/api/tasks?${queryParams.toString()}`);
        const tasks = payload.tasks || [];

        let shouldPlayTone: string | null = null;
        let maxImportance = 0;
        const triggeredAlerts: TaskNotificationAlert[] = [];

        for (const task of tasks) {
          if (!task || task.status !== "pending") continue;

          // Routine/Task initial alerts (level 0) should only sound for the direct assignee
          const isAssignedToUser = Boolean(task.isAssignedToCurrentUser);
          const level = task.escalationLevel || 0;
          const isWarning = Boolean(task.contextData?.isWarning);

          // If the task is at Level 0 (normal trigger/start) and NOT assigned to the logged-in user, skip audio tone
          if (level === 0 && !isWarning && !isAssignedToUser) {
            continue;
          }

          const updatedStamp = String(task.updatedAt || task.createdAt || "");
          const taskUpdatedTime = new Date(updatedStamp).getTime();
          if (Number.isNaN(taskUpdatedTime) || taskUpdatedTime <= lastUpdateRef.current) {
            continue;
          }

          const versionKey = `${updatedStamp}:${level}:${isWarning ? "w" : "n"}`;
          if (notifiedVersionsRef.current.get(task.id) === versionKey) {
            continue;
          }

          // This task was just created or updated (escalated)
          const config = task.triggerConfig || {};

          let tone = "default";
          if (isWarning) {
            // Warning only plays for assignee
            if (!isAssignedToUser) continue;
            tone = "chime";
          } else if (level === 0) {
            tone = config.reminderTone || "default";
          } else {
            const escTones = config.escalationTones || [];
            tone = escTones[level - 1] || "alert";
          }

          const normalizedTone = String(tone || "").toLowerCase().trim();
          const importance = TONE_IMPORTANCE[normalizedTone] ?? 1;
          if (importance === 0) {
            // Explicitly silenced; do not play sound or show sound alert
            continue;
          }

          notifiedVersionsRef.current.set(task.id, versionKey);

          if (importance > maxImportance) {
            maxImportance = importance;
            shouldPlayTone = tone;
          }

          triggeredAlerts.push({
            id: task.id,
            title: task.title || "Task Alert",
            description: task.description || null,
            escalationLevel: level,
            isWarning,
            tone,
            toneLabel: formatToneLabel(tone),
            processOwnerName: task.processOwnerName || null,
            actionUrl: buildTaskActionUrl(task.actionUrl, organizationId, locationId),
            triggeredAt: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          });
        }

        if (shouldPlayTone && triggeredAlerts.length > 0) {
          setIsSoundPlaying(true);
          playNotificationTone(shouldPlayTone, undefined, () => {
            setIsSoundPlaying(false);
          });

          setAlerts((prev) => {
            const triggeredIds = new Set(triggeredAlerts.map((a) => a.id));
            const remaining = prev.filter((a) => !triggeredIds.has(a.id));
            return [...triggeredAlerts, ...remaining].slice(0, 8);
          });
        }

        lastUpdateRef.current = Date.now();
      } catch (err) {
        console.error("Poller error", err);
      }
    }, 10000); // Poll every 10 seconds

    return () => {
      clearInterval(interval);
      stopNotificationTone();
    };
  }, [organizationId, locationId]);

  const handleStopSound = () => {
    stopNotificationTone();
    setIsSoundPlaying(false);
  };

  const dismissAlert = (id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  const dismissAll = () => {
    handleStopSound();
    setAlerts([]);
  };

  if (alerts.length === 0 && !isSoundPlaying) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        top: "20px",
        right: "20px",
        zIndex: 10000,
        width: "380px",
        maxWidth: "calc(100vw - 32px)",
        backgroundColor: "#ffffff",
        borderRadius: "12px",
        border: "1px solid #fecaca",
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "10px 14px",
          backgroundColor: isSoundPlaying ? "#fef2f2" : "#f8fafc",
          borderBottom: "1px solid #e2e8f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {isSoundPlaying ? (
            <Volume2 size={16} color="#dc2626" />
          ) : (
            <Bell size={16} color="#475569" />
          )}
          <span
            style={{
              fontSize: "13px",
              fontWeight: 700,
              color: isSoundPlaying ? "#991b1b" : "#1e293b",
            }}
          >
            {isSoundPlaying ? "Task Alert Sound Playing" : "Recent Task Alerts"}
          </span>
          {alerts.length > 0 && (
            <span
              style={{
                fontSize: "11px",
                fontWeight: 600,
                padding: "1px 7px",
                borderRadius: "9999px",
                backgroundColor: "#fee2e2",
                color: "#b91c1c",
              }}
            >
              {alerts.length}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {isSoundPlaying && (
            <button
              type="button"
              onClick={handleStopSound}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "4px 8px",
                fontSize: "11px",
                fontWeight: 600,
                color: "#ffffff",
                backgroundColor: "#dc2626",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              <VolumeX size={12} />
              Stop Sound
            </button>
          )}
          {alerts.length > 0 && (
            <button
              type="button"
              onClick={dismissAll}
              style={{
                padding: "4px 8px",
                fontSize: "11px",
                fontWeight: 600,
                color: "#475569",
                backgroundColor: "transparent",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Alert List */}
      <div
        style={{
          maxHeight: "340px",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {alerts.map((alert, idx) => {
          const badgeStyle = alert.isWarning
            ? { bg: "#fef3c7", color: "#b45309", label: "WARNING" }
            : alert.escalationLevel > 0
            ? { bg: "#fee2e2", color: "#b91c1c", label: `ESCALATED · L${alert.escalationLevel}` }
            : { bg: "#dbeafe", color: "#1d4ed8", label: "NEW TASK" };

          return (
            <div
              key={alert.id}
              style={{
                padding: "12px 14px",
                borderBottom: idx < alerts.length - 1 ? "1px solid #f1f5f9" : "none",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                backgroundColor: idx === 0 ? "#ffffff" : "#fafafa",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "10px",
                      fontWeight: 700,
                      letterSpacing: "0.03em",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      backgroundColor: badgeStyle.bg,
                      color: badgeStyle.color,
                    }}
                  >
                    {alert.escalationLevel > 0 && <AlertTriangle size={10} />}
                    {badgeStyle.label}
                  </span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "3px",
                      fontSize: "11px",
                      color: "#64748b",
                    }}
                  >
                    <Clock size={11} />
                    {alert.triggeredAt}
                  </span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>
                    · {alert.toneLabel}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  aria-label="Dismiss alert"
                  style={{
                    background: "none",
                    border: "none",
                    color: "#94a3b8",
                    cursor: "pointer",
                    padding: "2px",
                    display: "inline-flex",
                  }}
                >
                  <X size={14} />
                </button>
              </div>

              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#0f172a",
                  lineHeight: 1.35,
                }}
              >
                {alert.title}
              </div>

              {alert.description && (
                <div
                  style={{
                    fontSize: "12px",
                    color: "#475569",
                    lineHeight: 1.4,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {alert.description}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  marginTop: "2px",
                }}
              >
                <span style={{ fontSize: "11px", color: "#64748b" }}>
                  {alert.processOwnerName ? `Owner: ${alert.processOwnerName}` : ""}
                </span>
                <Link
                  href={alert.actionUrl}
                  onClick={handleStopSound}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#2563eb",
                    textDecoration: "none",
                  }}
                >
                  Open Task
                  <ExternalLink size={12} />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
