"use client";

import React, { useState } from "react";
import { X, Sparkles, Flame, Clock, ShieldCheck } from "lucide-react";

export interface TamilCalendarDayClient {
  gregorianDate: string;
  tamilMonth: string;
  tamilDay: number;
  tamilYear: string;
  thithi: string;
  paksham: string;
  nakshatram: string;
  nallaNeram: { morning: string; evening: string };
  gowriNallaNeram: { morning: string; evening: string };
  rahuKalam: string;
  yamagandam: string;
  kuligai: string;
  isKariNaal: boolean;
  isMuhurtham: boolean;
  muhurthamType: string | null;
  isManualOverride: boolean;
  isFestival: boolean;
  festivalNameEn: string | null;
  festivalNameTa: string | null;
  demandScore: number;
  demandTier: "PEAK" | "HIGH" | "MEDIUM" | "NORMAL" | string;
  demandReasons: string[];
}

interface Props {
  day: TamilCalendarDayClient | null;
  onClose: () => void;
  onUpdated: (updated: TamilCalendarDayClient) => void;
}

export function TamilDateDetailDrawer({ day, onClose, onUpdated }: Props) {
  const [saving, setSaving] = useState(false);

  if (!day) return null;

  const handleToggleMuhurtham = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/tamil-calendar/${day.gregorianDate}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isMuhurtham: !day.isMuhurtham,
          muhurthamType: !day.isMuhurtham
            ? (day.paksham as "valarpirai" | "theipirai")
            : null,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        onUpdated(json.data);
      } else {
        alert("Failed to update Muhurtham: " + (json.error || "Unknown error"));
      }
    } catch (err) {
      alert("Network error while updating Muhurtham");
    } finally {
      setSaving(false);
    }
  };

  const tierColors: Record<string, { bg: string; text: string; border: string }> = {
    PEAK: { bg: "#fef3c7", text: "#92400e", border: "#f59e0b" },
    HIGH: { bg: "#ffedd5", text: "#9a3412", border: "#f97316" },
    MEDIUM: { bg: "#e0f2fe", text: "#075985", border: "#38bdf8" },
    NORMAL: { bg: "#f1f5f9", text: "#475569", border: "#cbd5e1" },
  };
  const tierStyle = tierColors[day.demandTier] || tierColors.NORMAL;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.45)",
        display: "flex",
        justifyContent: "flex-end",
        zIndex: 1100,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "440px",
          maxWidth: "95vw",
          height: "100%",
          background: "#ffffff",
          boxShadow: "-8px 0 30px rgba(0, 0, 0, 0.15)",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "1.25rem 1.5rem",
            borderBottom: "1px solid var(--kalki-border, #e2e8f0)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <div style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 600 }}>
              {day.gregorianDate} • {day.tamilYear}
            </div>
            <h3 style={{ margin: "0.2rem 0 0 0", fontSize: "1.15rem", fontWeight: 700 }}>
              {day.tamilMonth} {day.tamilDay}
            </h3>
          </div>
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "0.25rem",
              color: "#64748b",
            }}
            aria-label="Close drawer"
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: "1.25rem 1.5rem", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* Demand Forecast */}
          <div
            style={{
              padding: "1rem",
              borderRadius: "8px",
              background: tierStyle.bg,
              border: `1px solid ${tierStyle.border}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontWeight: 700, color: tierStyle.text }}>
                <Flame size={16} /> Demand Forecast: {day.demandTier}
              </span>
              <span style={{ fontWeight: 700, fontSize: "1rem", color: tierStyle.text }}>
                {day.demandScore} / 100
              </span>
            </div>
            {day.demandReasons && day.demandReasons.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.5rem" }}>
                {day.demandReasons.map((reason, idx) => (
                  <span
                    key={idx}
                    style={{
                      fontSize: "0.75rem",
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(255,255,255,0.75)",
                      color: tierStyle.text,
                      fontWeight: 500,
                    }}
                  >
                    {reason}
                  </span>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: "0.8rem", color: tierStyle.text }}>Standard demand day</div>
            )}
          </div>

          {/* Panchangam Details */}
          <div className="card" style={{ padding: "1rem" }}>
            <h4 style={{ margin: "0 0 0.75rem 0", fontSize: "0.9rem", fontWeight: 700 }}>
              Panchangam (Erode, TN)
            </h4>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem", fontSize: "0.85rem" }}>
              <div>
                <div style={{ color: "#64748b", fontSize: "0.75rem" }}>Thithi</div>
                <div style={{ fontWeight: 600 }}>{day.thithi}</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: "0.75rem" }}>Paksham</div>
                <div style={{ fontWeight: 600, textTransform: "capitalize" }}>{day.paksham}</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: "0.75rem" }}>Nakshatram</div>
                <div style={{ fontWeight: 600 }}>{day.nakshatram}</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: "0.75rem" }}>Kari Naal</div>
                <div style={{ fontWeight: 600, color: day.isKariNaal ? "#dc2626" : "#16a34a" }}>
                  {day.isKariNaal ? "Yes (Inauspicious)" : "No"}
                </div>
              </div>
            </div>
            {day.isFestival && day.festivalNameEn && (
              <div
                style={{
                  marginTop: "0.75rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "6px",
                  background: "#fdf4ff",
                  border: "1px solid #f0abfc",
                  color: "#86198f",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                }}
              >
                Festival: {day.festivalNameEn}
              </div>
            )}
          </div>

          {/* Timings */}
          <div className="card" style={{ padding: "1rem" }}>
            <h4 style={{ margin: "0 0 0.75rem 0", fontSize: "0.9rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <Clock size={15} /> Auspicious & Inauspicious Timings
            </h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", fontSize: "0.83rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Nalla Neram</span>
                <span style={{ fontWeight: 600 }}>{day.nallaNeram?.morning} | {day.nallaNeram?.evening}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Gowri Nalla Neram</span>
                <span style={{ fontWeight: 600 }}>{day.gowriNallaNeram?.morning} | {day.gowriNallaNeram?.evening}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Rahu Kalam</span>
                <span style={{ fontWeight: 600, color: "#b91c1c" }}>{day.rahuKalam}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Yamagandam</span>
                <span style={{ fontWeight: 600, color: "#b91c1c" }}>{day.yamagandam}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748b" }}>Kuligai</span>
                <span style={{ fontWeight: 600 }}>{day.kuligai}</span>
              </div>
            </div>
          </div>

          {/* Admin Muhurtham Override */}
          <div
            style={{
              padding: "1rem",
              borderRadius: "8px",
              border: "1px solid var(--kalki-border, #e2e8f0)",
              background: "#f8fafc",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.88rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <Sparkles size={15} color="#d97706" /> Muhurtham Status
              </div>
              <div style={{ fontSize: "0.75rem", color: "#64748b", marginTop: "0.15rem" }}>
                {day.isManualOverride ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#0369a1" }}>
                    <ShieldCheck size={12} /> Manual Admin Override Active
                  </span>
                ) : (
                  "Auto-detected from Panchangam rules"
                )}
              </div>
            </div>
            <button
              type="button"
              className={`kalki-button ${day.isMuhurtham ? "kalki-button--primary" : "kalki-button--secondary"}`}
              onClick={handleToggleMuhurtham}
              disabled={saving}
              style={{ padding: "0.45rem 0.9rem", fontSize: "0.8rem" }}
            >
              {saving ? "Saving..." : day.isMuhurtham ? "Muhurtham: ON" : "Muhurtham: OFF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
