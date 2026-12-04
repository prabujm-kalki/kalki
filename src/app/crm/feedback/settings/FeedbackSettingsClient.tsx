"use client";

import React, { useState, useTransition } from "react";
import { Save } from "lucide-react";
import { saveFeedbackConfig } from "../actions";

interface Props {
  organizationId: string;
  locationId: string | null;
  initialConfig: {
    cooldownDays: number;
    syncDays?: number;
    maxAttempts: number;
    retryMode: "FIXED_SLOTS" | "ROLLING_DELAY";
    retryDelayMinutes: number;
    fixedRoutineSlots: string[];
    autoExpireAtMidnight: boolean;
    escalationThreshold: number;
    positiveTags: string[];
    negativeTags: string[];
    googleReviewTemplateName: string;
    fallbackFeedbackTemplateName: string;
  };
}

export default function FeedbackSettingsClient({ organizationId, locationId, initialConfig }: Props) {
  const [cooldownDays, setCooldownDays] = useState(initialConfig.cooldownDays);
  const [syncDays, setSyncDays] = useState(initialConfig.syncDays ?? 2);
  const [maxAttempts, setMaxAttempts] = useState(initialConfig.maxAttempts);
  const [retryMode, setRetryMode] = useState<"FIXED_SLOTS" | "ROLLING_DELAY">(initialConfig.retryMode);
  const [retryDelayMinutes, setRetryDelayMinutes] = useState(initialConfig.retryDelayMinutes);
  const [slotsText, setSlotsText] = useState(initialConfig.fixedRoutineSlots.join(", "));
  const [autoExpireAtMidnight, setAutoExpireAtMidnight] = useState(initialConfig.autoExpireAtMidnight);
  const [escalationThreshold, setEscalationThreshold] = useState(initialConfig.escalationThreshold);
  const [positiveTagsText, setPositiveTagsText] = useState(initialConfig.positiveTags.join(", "));
  const [negativeTagsText, setNegativeTagsText] = useState(initialConfig.negativeTags.join(", "));
  const [googleReviewTemplateName, setGoogleReviewTemplateName] = useState(initialConfig.googleReviewTemplateName);
  const [fallbackFeedbackTemplateName, setFallbackFeedbackTemplateName] = useState(
    initialConfig.fallbackFeedbackTemplateName
  );
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    startTransition(async () => {
      try {
        await saveFeedbackConfig({
          organizationId,
          locationId,
          cooldownDays: Number(cooldownDays),
          syncDays: Number(syncDays),
          maxAttempts: Number(maxAttempts),
          retryMode,
          retryDelayMinutes: Number(retryDelayMinutes),
          fixedRoutineSlots: slotsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          autoExpireAtMidnight,
          escalationThreshold: Number(escalationThreshold),
          positiveTags: positiveTagsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          negativeTags: negativeTagsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          googleReviewTemplateName: googleReviewTemplateName.trim() || null,
          fallbackFeedbackTemplateName: fallbackFeedbackTemplateName.trim() || null,
        });
        setMessage("Configuration saved successfully.");
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Failed to save configuration");
      }
    });
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "0.55rem 0.75rem",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    fontSize: "0.9rem",
    marginTop: "0.3rem",
  };

  const labelStyle: React.CSSProperties = {
    display: "block",
    fontSize: "0.85rem",
    fontWeight: 600,
    color: "#334155",
    marginBottom: "0.9rem",
  };

  return (
    <div style={{ maxWidth: "760px", margin: "0 auto", padding: "1.5rem" }}>
      <h1 style={{ fontSize: "1.35rem", fontWeight: 700, color: "#0f172a", marginBottom: "0.25rem" }}>
        Feedback Desk Configuration
      </h1>
      <p style={{ fontSize: "0.85rem", color: "#64748b", marginBottom: "1.25rem" }}>
        {locationId ? "Branch-level override settings" : "Organization-wide default settings"}
      </p>

      {message && (
        <div
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            background: "#ecfdf5",
            color: "#047857",
            fontSize: "0.85rem",
            fontWeight: 600,
            marginBottom: "1rem",
          }}
        >
          {message}
        </div>
      )}

      <form onSubmit={handleSave} className="card" style={{ padding: "1.5rem", borderRadius: "12px", background: "#fff", border: "1px solid #e2e8f0" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
          <label style={labelStyle}>
            Cooldown Period (Days)
            <input
              type="number"
              min={1}
              value={cooldownDays}
              onChange={(e) => setCooldownDays(Number(e.target.value))}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Sync Sales Window (Days)
            <input
              type="number"
              min={1}
              max={30}
              value={syncDays}
              onChange={(e) => setSyncDays(Number(e.target.value))}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Max Call Attempts
            <input
              type="number"
              min={1}
              max={5}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(Number(e.target.value))}
              style={inputStyle}
            />
          </label>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
          <label style={labelStyle}>
            Retry Mode
            <select
              value={retryMode}
              onChange={(e) => setRetryMode(e.target.value as "FIXED_SLOTS" | "ROLLING_DELAY")}
              style={inputStyle}
            >
              <option value="FIXED_SLOTS">Fixed Routine Slots</option>
              <option value="ROLLING_DELAY">Rolling Delay (Minutes)</option>
            </select>
          </label>
          {retryMode === "FIXED_SLOTS" ? (
            <label style={labelStyle}>
              Fixed Routine Slots (HH:MM, comma-separated)
              <input
                type="text"
                value={slotsText}
                onChange={(e) => setSlotsText(e.target.value)}
                style={inputStyle}
              />
            </label>
          ) : (
            <label style={labelStyle}>
              Rolling Delay (Minutes)
              <input
                type="number"
                min={15}
                value={retryDelayMinutes}
                onChange={(e) => setRetryDelayMinutes(Number(e.target.value))}
                style={inputStyle}
              />
            </label>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", alignItems: "center" }}>
          <label style={labelStyle}>
            Escalation Threshold (Stars ≤)
            <input
              type="number"
              min={1}
              max={5}
              value={escalationThreshold}
              onChange={(e) => setEscalationThreshold(Number(e.target.value))}
              style={inputStyle}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", fontWeight: 600, color: "#334155", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={autoExpireAtMidnight}
              onChange={(e) => setAutoExpireAtMidnight(e.target.checked)}
            />
            Auto-expire pending bills at midnight
          </label>
        </div>

        <label style={labelStyle}>
          Positive Quick-Tags (comma-separated)
          <input
            type="text"
            value={positiveTagsText}
            onChange={(e) => setPositiveTagsText(e.target.value)}
            style={inputStyle}
          />
        </label>

        <label style={labelStyle}>
          Negative Quick-Tags (comma-separated)
          <input
            type="text"
            value={negativeTagsText}
            onChange={(e) => setNegativeTagsText(e.target.value)}
            style={inputStyle}
          />
        </label>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
          <label style={labelStyle}>
            Meta WhatsApp Google Review Template
            <input
              type="text"
              value={googleReviewTemplateName}
              onChange={(e) => setGoogleReviewTemplateName(e.target.value)}
              placeholder="e.g. post_dining_google_review"
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            Meta WhatsApp Unreachable Fallback Template
            <input
              type="text"
              value={fallbackFeedbackTemplateName}
              onChange={(e) => setFallbackFeedbackTemplateName(e.target.value)}
              placeholder="e.g. post_dining_feedback_fallback"
              style={inputStyle}
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={isPending}
          style={{
            minHeight: "44px",
            padding: "0 1.25rem",
            borderRadius: "10px",
            border: "none",
            background: "#2563eb",
            color: "#ffffff",
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            cursor: "pointer",
          }}
        >
          <Save size={16} />
          Save Configuration
        </button>
      </form>
    </div>
  );
}
