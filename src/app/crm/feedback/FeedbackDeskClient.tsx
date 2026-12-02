"use client";

import React, { useState, useTransition } from "react";
import {
  Phone,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Star,
  Clock,
  CheckCircle2,
  XCircle,
  MessageSquare,
} from "lucide-react";
import {
  syncFeedbackQueue,
  claimFeedbackCall,
  releaseFeedbackLock,
  logCallDisposition,
  submitFeedbackRating,
} from "./actions";

interface QueueItem {
  id: string;
  customerName: string;
  customerPhone: string;
  billDate: string;
  billNumber: string;
  orderCategory: string;
  billAmount: string;
  status: string;
  attemptCount: number;
  lastDisposition: string | null;
  nextAttemptAt: Date | string | null;
  foodRating: number | null;
  serviceRating: number | null;
  ambienceRating: number | null;
  items: { itemName: string; quantity: string }[];
}

interface QueueData {
  round1: QueueItem[];
  round2Ready: QueueItem[];
  round2Waiting: QueueItem[];
  closed: QueueItem[];
}

interface Props {
  organizationId: string;
  locationId: string;
  initialQueue: QueueData;
  positiveTags: string[];
  negativeTags: string[];
  maxAttempts: number;
}

export default function FeedbackDeskClient({
  organizationId,
  locationId,
  initialQueue,
  positiveTags,
  negativeTags,
  maxAttempts,
}: Props) {
  const [activeTab, setActiveTab] = useState<"ROUND1" | "ROUND2" | "CLOSED">("ROUND1");
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [waitingExpanded, setWaitingExpanded] = useState(false);
  const [activeCall, setActiveCall] = useState<QueueItem | null>(null);
  const [showRatingForm, setShowRatingForm] = useState(false);
  const [foodRating, setFoodRating] = useState(5);
  const [serviceRating, setServiceRating] = useState(5);
  const [ambienceRating, setAmbienceRating] = useState(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [remarks, setRemarks] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const toggleItems = (id: string) => {
    setExpandedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSync = () => {
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await syncFeedbackQueue(organizationId, locationId);
        setStatusMsg(`Synced ${res.queued} new bill(s) since Dec 1, 2026.`);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Sync failed");
      }
    });
  };

  const handleDial = (item: QueueItem) => {
    setStatusMsg(null);
    startTransition(async () => {
      try {
        await claimFeedbackCall(item.id);
        setActiveCall(item);
        setShowRatingForm(false);
        setFoodRating(5);
        setServiceRating(5);
        setAmbienceRating(5);
        setSelectedTags([]);
        setRemarks("");
        window.location.href = `tel:+91${item.customerPhone}`;
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Unable to claim call");
      }
    });
  };

  const handleReleaseLock = () => {
    if (!activeCall) return;
    const id = activeCall.id;
    startTransition(async () => {
      await releaseFeedbackLock(id);
      setActiveCall(null);
      setShowRatingForm(false);
    });
  };

  const handleDisposition = (
    disposition: "NO_ANSWER" | "BUSY" | "SWITCHED_OFF" | "NOT_REACHABLE" | "CALLBACK_REQUESTED" | "DND"
  ) => {
    if (!activeCall) return;
    startTransition(async () => {
      try {
        await logCallDisposition({ callId: activeCall.id, disposition });
        setActiveCall(null);
        setStatusMsg(`Logged ${disposition.replace(/_/g, " ")} for ${activeCall.customerName}.`);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Failed to log disposition");
      }
    });
  };

  const handleSubmitRating = () => {
    if (!activeCall) return;
    startTransition(async () => {
      try {
        const res = await submitFeedbackRating({
          callId: activeCall.id,
          foodRating,
          serviceRating,
          ambienceRating: activeCall.orderCategory === "DINE_IN" ? ambienceRating : null,
          tags: selectedTags,
          remarks,
        });
        setActiveCall(null);
        setShowRatingForm(false);
        setStatusMsg(
          res.escalated
            ? "Rating saved & High-Priority Recovery Alert sent to Branch Manager."
            : "Feedback saved successfully."
        );
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Failed to submit rating");
      }
    });
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const isNegative =
    foodRating <= 3 ||
    serviceRating <= 3 ||
    (activeCall?.orderCategory === "DINE_IN" && ambienceRating <= 3);
  const availableTags = isNegative ? negativeTags : positiveTags;

  const renderCard = (item: QueueItem, disabled = false) => (
    <div
      key={item.id}
      className="card"
      style={{
        padding: "1rem",
        marginBottom: "0.75rem",
        border: "1px solid #e2e8f0",
        borderRadius: "12px",
        background: "#ffffff",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: "1rem", color: "#0f172a" }}>{item.customerName}</div>
          <div style={{ fontSize: "0.85rem", color: "#475569", marginTop: "2px" }}>
            +91 {item.customerPhone} • #{item.billNumber}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem", flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: "0.75rem",
                padding: "2px 8px",
                borderRadius: "999px",
                background: "#f1f5f9",
                color: "#334155",
                fontWeight: 600,
              }}
            >
              {item.orderCategory}
            </span>
            <span
              style={{
                fontSize: "0.75rem",
                padding: "2px 8px",
                borderRadius: "999px",
                background: "#ecfdf5",
                color: "#047857",
                fontWeight: 600,
              }}
            >
              ₹{Number(item.billAmount).toLocaleString("en-IN")}
            </span>
            {item.attemptCount > 0 && (
              <span
                style={{
                  fontSize: "0.75rem",
                  padding: "2px 8px",
                  borderRadius: "999px",
                  background: "#fef3c7",
                  color: "#92400e",
                  fontWeight: 600,
                }}
              >
                Attempt {item.attemptCount}/{maxAttempts}
                {item.lastDisposition ? ` • ${item.lastDisposition.replace(/_/g, " ")}` : ""}
              </span>
            )}
          </div>
        </div>

        {activeTab !== "CLOSED" && (
          <button
            type="button"
            disabled={disabled || isPending}
            onClick={() => handleDial(item)}
            style={{
              minHeight: "44px",
              minWidth: "88px",
              padding: "0 1rem",
              borderRadius: "10px",
              border: "none",
              background: disabled ? "#cbd5e1" : "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            <Phone size={16} />
            Call
          </button>
        )}
      </div>

      {item.items.length > 0 && (
        <div style={{ marginTop: "0.75rem", borderTop: "1px solid #f1f5f9", paddingTop: "0.5rem" }}>
          <button
            type="button"
            onClick={() => toggleItems(item.id)}
            style={{
              background: "none",
              border: "none",
              padding: "4px 0",
              color: "#475569",
              fontSize: "0.82rem",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: "4px",
              cursor: "pointer",
            }}
          >
            {expandedItems[item.id] ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            Items Ordered ({item.items.length})
          </button>
          {expandedItems[item.id] && (
            <ul style={{ margin: "0.4rem 0 0 1rem", padding: 0, fontSize: "0.82rem", color: "#334155" }}>
              {item.items.map((line, idx) => (
                <li key={idx}>
                  {line.itemName} × {line.quantity}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ maxWidth: "640px", margin: "0 auto", padding: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
        <div>
          <h1 style={{ fontSize: "1.25rem", fontWeight: 700, margin: 0, color: "#0f172a" }}>
            Post-Dining Feedback Desk
          </h1>
          <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "2px 0 0" }}>
            Proactive outbound calling queue
          </p>
        </div>
        <button
          type="button"
          onClick={handleSync}
          disabled={isPending}
          style={{
            minHeight: "44px",
            padding: "0 0.9rem",
            borderRadius: "10px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#0f172a",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "6px",
            cursor: "pointer",
          }}
        >
          <RefreshCw size={16} />
          Sync Bills
        </button>
      </div>

      {statusMsg && (
        <div
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "10px",
            background: "#eff6ff",
            color: "#1e40af",
            fontSize: "0.85rem",
            marginBottom: "1rem",
            fontWeight: 500,
          }}
        >
          {statusMsg}
        </div>
      )}

      {/* 3-Tab Bar */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem", marginBottom: "1rem" }}>
        {[
          { key: "ROUND1" as const, label: `Round 1 (${initialQueue.round1.length})` },
          {
            key: "ROUND2" as const,
            label: `Round 2 (${initialQueue.round2Ready.length + initialQueue.round2Waiting.length})`,
          },
          { key: "CLOSED" as const, label: `Closed (${initialQueue.closed.length})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            style={{
              minHeight: "44px",
              borderRadius: "10px",
              border: activeTab === tab.key ? "none" : "1px solid #e2e8f0",
              background: activeTab === tab.key ? "#0f172a" : "#ffffff",
              color: activeTab === tab.key ? "#ffffff" : "#475569",
              fontWeight: 600,
              fontSize: "0.85rem",
              cursor: "pointer",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Call Disposition & Rating Sheet */}
      {activeCall && (
        <div
          style={{
            padding: "1rem",
            borderRadius: "12px",
            border: "2px solid #2563eb",
            background: "#f8fafc",
            marginBottom: "1rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
            <div style={{ fontWeight: 700, color: "#0f172a" }}>
              Active Call: {activeCall.customerName}
            </div>
            <button
              type="button"
              onClick={handleReleaseLock}
              style={{
                background: "none",
                border: "none",
                color: "#64748b",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Cancel / Release Lock
            </button>
          </div>

          {!showRatingForm ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <button
                type="button"
                onClick={() => setShowRatingForm(true)}
                style={{
                  gridColumn: "1 / -1",
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "none",
                  background: "#16a34a",
                  color: "#ffffff",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <CheckCircle2 size={18} />
                Connected – Record Feedback
              </button>
              <button
                type="button"
                onClick={() => handleDisposition("NO_ANSWER")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Not Answered
              </button>
              <button
                type="button"
                onClick={() => handleDisposition("SWITCHED_OFF")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Switched Off / Busy
              </button>
              <button
                type="button"
                onClick={() => handleDisposition("CALLBACK_REQUESTED")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "4px",
                  cursor: "pointer",
                }}
              >
                <Clock size={15} />
                Call Back Later
              </button>
              <button
                type="button"
                onClick={() => handleDisposition("DND")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #fecaca",
                  background: "#fef2f2",
                  color: "#b91c1c",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "4px",
                  cursor: "pointer",
                }}
              >
                <XCircle size={15} />
                Wrong No / DND
              </button>
            </div>
          ) : (
            <div>
              {[
                { label: "Food", value: foodRating, setter: setFoodRating, disabled: false },
                { label: "Service", value: serviceRating, setter: setServiceRating, disabled: false },
                {
                  label: activeCall.orderCategory === "DINE_IN" ? "Ambience" : "Ambience (N/A)",
                  value: ambienceRating,
                  setter: setAmbienceRating,
                  disabled: activeCall.orderCategory !== "DINE_IN",
                },
              ].map((pillar) => (
                <div
                  key={pillar.label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.6rem",
                    opacity: pillar.disabled ? 0.45 : 1,
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{pillar.label}</span>
                  <div style={{ display: "flex", gap: "0.35rem" }}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        disabled={pillar.disabled}
                        onClick={() => pillar.setter(star)}
                        style={{
                          minWidth: "38px",
                          minHeight: "38px",
                          borderRadius: "8px",
                          border: "none",
                          background: star <= pillar.value && !pillar.disabled ? "#f59e0b" : "#e2e8f0",
                          color: star <= pillar.value && !pillar.disabled ? "#ffffff" : "#64748b",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: pillar.disabled ? "not-allowed" : "pointer",
                        }}
                      >
                        <Star size={16} fill="currentColor" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div style={{ marginTop: "0.75rem" }}>
                <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#475569", marginBottom: "0.4rem" }}>
                  Quick Tags ({isNegative ? "Issues" : "Highlights"})
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                  {availableTags.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        style={{
                          minHeight: "36px",
                          padding: "0 0.75rem",
                          borderRadius: "999px",
                          border: active ? "none" : "1px solid #cbd5e1",
                          background: active ? (isNegative ? "#dc2626" : "#16a34a") : "#ffffff",
                          color: active ? "#ffffff" : "#334155",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional guest remarks or dish feedback..."
                rows={2}
                style={{
                  width: "100%",
                  marginTop: "0.75rem",
                  padding: "0.6rem",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.85rem",
                }}
              />

              <button
                type="button"
                disabled={isPending}
                onClick={handleSubmitRating}
                style={{
                  width: "100%",
                  minHeight: "46px",
                  marginTop: "0.75rem",
                  borderRadius: "10px",
                  border: "none",
                  background: "#2563eb",
                  color: "#ffffff",
                  fontWeight: 700,
                  fontSize: "0.95rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <MessageSquare size={18} />
                Submit Feedback
              </button>
            </div>
          )}
        </div>
      )}

      {/* Queue Lists */}
      {activeTab === "ROUND1" && (
        <div>
          {initialQueue.round1.length === 0 ? (
            <p style={{ textAlign: "center", color: "#64748b", padding: "2rem 0" }}>
              No fresh calls in Round 1. Tap Sync Bills to pull invoices since Dec 1, 2026.
            </p>
          ) : (
            initialQueue.round1.map((item) => renderCard(item))
          )}
        </div>
      )}

      {activeTab === "ROUND2" && (
        <div>
          <h3 style={{ fontSize: "0.85rem", fontWeight: 700, color: "#0f172a", marginBottom: "0.5rem" }}>
            Ready Now ({initialQueue.round2Ready.length})
          </h3>
          {initialQueue.round2Ready.length === 0 ? (
            <p style={{ fontSize: "0.85rem", color: "#64748b", marginBottom: "1rem" }}>
              No retries ready right now.
            </p>
          ) : (
            initialQueue.round2Ready.map((item) => renderCard(item))
          )}

          {initialQueue.round2Waiting.length > 0 && (
            <div style={{ marginTop: "1rem" }}>
              <button
                type="button"
                onClick={() => setWaitingExpanded((v) => !v)}
                style={{
                  width: "100%",
                  minHeight: "44px",
                  padding: "0 0.75rem",
                  borderRadius: "10px",
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                  fontWeight: 600,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  cursor: "pointer",
                }}
              >
                <span>Waiting / Cool-off ({initialQueue.round2Waiting.length})</span>
                {waitingExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {waitingExpanded && (
                <div style={{ marginTop: "0.5rem" }}>
                  {initialQueue.round2Waiting.map((item) => renderCard(item, true))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === "CLOSED" && (
        <div>
          {initialQueue.closed.length === 0 ? (
            <p style={{ textAlign: "center", color: "#64748b", padding: "2rem 0" }}>
              No closed calls yet today.
            </p>
          ) : (
            initialQueue.closed.map((item) => renderCard(item, true))
          )}
        </div>
      )}
    </div>
  );
}
