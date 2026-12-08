"use client";

import React, { useEffect, useState } from "react";
import { Calendar, RefreshCw, Save, CheckCircle2 } from "lucide-react";

interface DemandConfig {
  valarpiraiMuhurthamWeight: number;
  theipiraiMuhurthamWeight: number;
  weekendWeight: number;
  peakTamilMonthWeight: number;
  lowTamilMonthPenalty: number;
  festivalWeight: number;
  peakThreshold: number;
  highThreshold: number;
  mediumThreshold: number;
}

export function TamilCalendarSettingsClient() {
  const [config, setConfig] = useState<DemandConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/tamil-calendar/config")
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setConfig(json.data);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/tamil-calendar/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valarpiraiMuhurthamWeight: Number(config.valarpiraiMuhurthamWeight),
          theipiraiMuhurthamWeight: Number(config.theipiraiMuhurthamWeight),
          weekendWeight: Number(config.weekendWeight),
          peakTamilMonthWeight: Number(config.peakTamilMonthWeight),
          lowTamilMonthPenalty: Number(config.lowTamilMonthPenalty),
          festivalWeight: Number(config.festivalWeight),
          peakThreshold: Number(config.peakThreshold),
          highThreshold: Number(config.highThreshold),
          mediumThreshold: Number(config.mediumThreshold),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setConfig(json.data);
        setSaveMessage("Demand scoring weights saved.");
      } else {
        alert("Failed to save config");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSync10Years = async () => {
    setSyncing(true);
    setSyncMessage("Generating & syncing 2026–2036 Panchangam for Erode, TN...");
    try {
      const res = await fetch("/api/tamil-calendar/sync-range", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startYear: 2026, endYear: 2036 }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        setSyncMessage(
          `Sync complete: ${json.data.upserted} days updated, ${json.data.skippedManualOverrides} manual overrides preserved.`
        );
      } else {
        setSyncMessage("Sync failed: " + (json.error || "Unknown error"));
      }
    } catch {
      setSyncMessage("Network error during sync.");
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return <div className="card" style={{ padding: "1.5rem" }}>Loading Tamil Calendar &amp; Demand Engine...</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", maxWidth: "900px" }}>
      <div className="card" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Calendar size={20} color="#d97706" /> Tamil Calendar &amp; Demand Engine
            </h2>
            <p style={{ margin: "0.35rem 0 0 0", fontSize: "0.85rem", color: "#64748b" }}>
              Local Panchangam engine configured for Erode, Tamil Nadu (11.3410° N, 77.7172° E, IST +05:30).
            </p>
          </div>
          <button
            type="button"
            className="kalki-button kalki-button--primary"
            onClick={handleSync10Years}
            disabled={syncing}
            style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
          >
            <RefreshCw size={16} />
            {syncing ? "Syncing 2026–2036..." : "Generate / Sync 10 Years (2026–2036)"}
          </button>
        </div>
        {syncMessage && (
          <div
            style={{
              marginTop: "1rem",
              padding: "0.75rem 1rem",
              borderRadius: "6px",
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              color: "#166534",
              fontSize: "0.85rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <CheckCircle2 size={16} />
            {syncMessage}
          </div>
        )}
      </div>

      {config && (
        <form onSubmit={handleSaveConfig} className="card" style={{ padding: "1.5rem" }}>
          <h3 style={{ margin: "0 0 1rem 0", fontSize: "1rem", fontWeight: 700 }}>
            Demand Scoring Weights &amp; Tier Thresholds
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Valarpirai Muhurtham Weight
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.valarpiraiMuhurthamWeight}
                onChange={(e) => setConfig({ ...config, valarpiraiMuhurthamWeight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Theipirai Muhurtham Weight
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.theipiraiMuhurthamWeight}
                onChange={(e) => setConfig({ ...config, theipiraiMuhurthamWeight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Weekend (Sat/Sun) Weight
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.weekendWeight}
                onChange={(e) => setConfig({ ...config, weekendWeight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Peak Tamil Month Weight
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.peakTamilMonthWeight}
                onChange={(e) => setConfig({ ...config, peakTamilMonthWeight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Low Tamil Month Penalty
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.lowTamilMonthPenalty}
                onChange={(e) => setConfig({ ...config, lowTamilMonthPenalty: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                Festival Weight
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.festivalWeight}
                onChange={(e) => setConfig({ ...config, festivalWeight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                PEAK Tier Threshold (&gt;=)
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.peakThreshold}
                onChange={(e) => setConfig({ ...config, peakThreshold: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                HIGH Tier Threshold (&gt;=)
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.highThreshold}
                onChange={(e) => setConfig({ ...config, highThreshold: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.35rem" }}>
                MEDIUM Tier Threshold (&gt;=)
              </label>
              <input
                type="number"
                className="kalki-input"
                value={config.mediumThreshold}
                onChange={(e) => setConfig({ ...config, mediumThreshold: Number(e.target.value) })}
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1.25rem" }}>
            <span style={{ fontSize: "0.85rem", color: "#16a34a", fontWeight: 500 }}>
              {saveMessage || ""}
            </span>
            <button
              type="submit"
              className="kalki-button kalki-button--primary"
              disabled={saving}
              style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
            >
              <Save size={16} />
              {saving ? "Saving..." : "Save Weights"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
