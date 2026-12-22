"use client";

import React, { useState, useTransition, useRef } from "react";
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
  Mic,
  Square,
  Trash2,
} from "lucide-react";
import {
  syncFeedbackQueue,
  claimFeedbackCall,
  releaseFeedbackLock,
  logCallDisposition,
  submitFeedbackRating,
} from "./actions";

interface CustomerInsights {
  totalVisits: number;
  totalBilled: number;
  last3mVisits: number;
  last3mBilled: number;
  favoriteDish: { name: string; count: number } | null;
}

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
  customerInsights?: CustomerInsights;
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
  const [foodRating, setFoodRating] = useState(0);
  const [serviceRating, setServiceRating] = useState(0);
  const [ambienceRating, setAmbienceRating] = useState(0);
  const [foodTags, setFoodTags] = useState<string[]>([]);
  const [serviceTags, setServiceTags] = useState<string[]>([]);
  const [ambienceTags, setAmbienceTags] = useState<string[]>([]);
  const [itemRatings, setItemRatings] = useState<Record<number, number>>({});
  const [discoverySource, setDiscoverySource] = useState<string | null>(null);
  const [voiceNoteUrl, setVoiceNoteUrl] = useState<string | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [isUploadingVoice, setIsUploadingVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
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
        setStatusMsg(`Synced ${res.queued} new bill(s) from the last ${res.syncDays} day(s).`);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Sync failed");
      }
    });
  };

  const openCallModal = (item: QueueItem, directFeedback: boolean) => {
    setStatusMsg(null);
    startTransition(async () => {
      try {
        await claimFeedbackCall(item.id);
        setActiveCall(item);
        setShowRatingForm(directFeedback);
        setFoodRating(0);
        setServiceRating(0);
        setAmbienceRating(0);
        setFoodTags([]);
        setServiceTags([]);
        setAmbienceTags([]);
        setItemRatings({});
        setDiscoverySource(null);
        setVoiceNoteUrl(null);
        setIsRecordingVoice(false);
        setRemarks("");
        if (!directFeedback) {
          window.location.href = `tel:+91${item.customerPhone}`;
        }
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Unable to claim call");
      }
    });
  };

  const handleDial = (item: QueueItem) => openCallModal(item, false);
  const handleDirectFeedback = (item: QueueItem) => openCallModal(item, true);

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
    disposition:
      | "NO_ANSWER"
      | "BUSY"
      | "SWITCHED_OFF"
      | "NOT_REACHABLE"
      | "CALL_WAITING"
      | "CALLBACK_REQUESTED"
      | "WRONG_NUMBER"
      | "DND"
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
    const isDineIn = activeCall.orderCategory === "DINE_IN";
    if (foodRating === 0 || serviceRating === 0 || (isDineIn && ambienceRating === 0)) {
      setStatusMsg("Please select a star rating for Food, Service" + (isDineIn ? ", and Ambience." : "."));
      return;
    }
    const combinedTags = Array.from(new Set([...foodTags, ...serviceTags, ...ambienceTags]));
    const ratedItems = activeCall.items
      .map((line, idx) => ({
        itemName: line.itemName,
        quantity: line.quantity,
        rating: itemRatings[idx] || 0,
      }))
      .filter((r) => r.rating > 0);

    startTransition(async () => {
      try {
        const res = await submitFeedbackRating({
          callId: activeCall.id,
          foodRating,
          serviceRating,
          ambienceRating: isDineIn ? ambienceRating : null,
          tags: combinedTags,
          categoryTags: {
            food: foodTags,
            service: serviceTags,
            ambience: isDineIn ? ambienceTags : [],
            voiceNoteUrl,
            discoverySource,
          },
          itemRatings: ratedItems,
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

  const toggleCategoryTag = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    tag: string
  ) => {
    setter((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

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
            +91 {item.customerPhone} •{" "}
            <span style={{ fontWeight: 600, color: "#0f172a" }}>
              Billed: {item.billDate}
            </span>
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
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <button
              type="button"
              disabled={disabled || isPending}
              onClick={() => handleDirectFeedback(item)}
              style={{
                minHeight: "44px",
                padding: "0 0.875rem",
                borderRadius: "10px",
                border: "1px solid #cbd5e1",
                background: disabled ? "#f1f5f9" : "#ffffff",
                color: disabled ? "#94a3b8" : "#0f172a",
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                cursor: disabled ? "not-allowed" : "pointer",
              }}
            >
              <MessageSquare size={16} />
              Feedback
            </button>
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
          </div>
        )}
      </div>

      {item.customerInsights && item.customerInsights.totalVisits > 0 && (
        <div
          style={{
            marginTop: "0.6rem",
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            alignItems: "center",
          }}
        >
          <span
            style={{
              fontSize: "0.75rem",
              fontWeight: 600,
              color: "#334155",
              background: "#f1f5f9",
              padding: "3px 8px",
              borderRadius: "6px",
            }}
          >
            Total: {item.customerInsights.totalVisits}{" "}
            {item.customerInsights.totalVisits === 1 ? "visit" : "visits"} · ₹
            {item.customerInsights.totalBilled.toLocaleString("en-IN")}
          </span>
          <span
            style={{
              fontSize: "0.75rem",
              fontWeight: 600,
              color: "#0369a1",
              background: "#e0f2fe",
              padding: "3px 8px",
              borderRadius: "6px",
            }}
          >
            3M: {item.customerInsights.last3mVisits}{" "}
            {item.customerInsights.last3mVisits === 1 ? "visit" : "visits"} · ₹
            {item.customerInsights.last3mBilled.toLocaleString("en-IN")}
          </span>
          {item.customerInsights.favoriteDish && (
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: "#9a3412",
                background: "#ffedd5",
                padding: "3px 8px",
                borderRadius: "6px",
              }}
            >
              🍽️ Fav: {item.customerInsights.favoriteDish.name} (×
              {item.customerInsights.favoriteDish.count})
            </span>
          )}
        </div>
      )}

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

  const toggleVoiceRecording = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;

        setIsUploadingVoice(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "voice-note.webm");
          const res = await fetch("/api/crm/feedback/voice-note", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Upload failed");
          setVoiceNoteUrl(data.url);
        } catch (err) {
          setStatusMsg(err instanceof Error ? err.message : "Failed to upload voice note");
        } finally {
          setIsUploadingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setStatusMsg("Microphone access denied or unavailable.");
    }
  };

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
                onClick={() => handleDisposition("CALL_WAITING")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Call Waiting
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
                onClick={() => handleDisposition("WRONG_NUMBER")}
                style={{
                  minHeight: "44px",
                  borderRadius: "10px",
                  border: "1px solid #fed7aa",
                  background: "#fff7ed",
                  color: "#c2410c",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "4px",
                  cursor: "pointer",
                }}
              >
                <XCircle size={15} />
                Wrong Number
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
                DND
              </button>
            </div>
          ) : (
            <div>
              {[
                {
                  label: "Food",
                  value: foodRating,
                  setter: setFoodRating,
                  selected: foodTags,
                  tagSetter: setFoodTags,
                  disabled: false,
                },
                {
                  label: "Service",
                  value: serviceRating,
                  setter: setServiceRating,
                  selected: serviceTags,
                  tagSetter: setServiceTags,
                  disabled: false,
                },
                {
                  label: activeCall.orderCategory === "DINE_IN" ? "Ambience" : "Ambience (N/A)",
                  value: ambienceRating,
                  setter: setAmbienceRating,
                  selected: ambienceTags,
                  tagSetter: setAmbienceTags,
                  disabled: activeCall.orderCategory !== "DINE_IN",
                },
              ].map((pillar) => {
                const isNeg = pillar.value > 0 && pillar.value <= 3;
                const catTags = isNeg ? negativeTags : positiveTags;
                const toggleVoiceRecording = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;

        setIsUploadingVoice(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "voice-note.webm");
          const res = await fetch("/api/crm/feedback/voice-note", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Upload failed");
          setVoiceNoteUrl(data.url);
        } catch (err) {
          setStatusMsg(err instanceof Error ? err.message : "Failed to upload voice note");
        } finally {
          setIsUploadingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setStatusMsg("Microphone access denied or unavailable.");
    }
  };

  return (
                  <div
                    key={pillar.label}
                    style={{
                      marginBottom: "0.75rem",
                      opacity: pillar.disabled ? 0.45 : 1,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{pillar.label}</span>
                      <div style={{ display: "flex", gap: "0.35rem" }}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            disabled={pillar.disabled}
                            onClick={() => {
                              const prevNeg = pillar.value > 0 && pillar.value <= 3;
                              const nextNeg = star <= 3;
                              if (pillar.value > 0 && prevNeg !== nextNeg) {
                                pillar.tagSetter([]);
                              }
                              pillar.setter(star);
                            }}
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

                    {!pillar.disabled && pillar.value > 0 && (
                      <div style={{ marginTop: "0.45rem", paddingLeft: "0.25rem" }}>
                        <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#64748b", marginBottom: "0.3rem" }}>
                          {pillar.label} {isNeg ? "Issues" : "Highlights"}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                          {catTags.map((tag) => {
                            const active = pillar.selected.includes(tag);
                            const toggleVoiceRecording = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;

        setIsUploadingVoice(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "voice-note.webm");
          const res = await fetch("/api/crm/feedback/voice-note", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Upload failed");
          setVoiceNoteUrl(data.url);
        } catch (err) {
          setStatusMsg(err instanceof Error ? err.message : "Failed to upload voice note");
        } finally {
          setIsUploadingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setStatusMsg("Microphone access denied or unavailable.");
    }
  };

  return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => toggleCategoryTag(pillar.tagSetter, tag)}
                                style={{
                                  minHeight: "32px",
                                  padding: "0 0.65rem",
                                  borderRadius: "999px",
                                  border: active ? "none" : "1px solid #cbd5e1",
                                  background: active ? (isNeg ? "#dc2626" : "#16a34a") : "#ffffff",
                                  color: active ? "#ffffff" : "#334155",
                                  fontSize: "0.78rem",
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
                    )}
                  </div>
                );
              })}

              {activeCall.items.length > 0 && (
                <div style={{ marginTop: "0.85rem", paddingTop: "0.75rem", borderTop: "1px solid #e2e8f0" }}>
                  <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#475569", marginBottom: "0.45rem" }}>
                    Item Ratings (Optional)
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {activeCall.items.map((line, idx) => {
                      const currentItemRating = itemRatings[idx] || 0;
                      const toggleVoiceRecording = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;

        setIsUploadingVoice(true);
        try {
          const formData = new FormData();
          formData.append("audio", blob, "voice-note.webm");
          const res = await fetch("/api/crm/feedback/voice-note", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Upload failed");
          setVoiceNoteUrl(data.url);
        } catch (err) {
          setStatusMsg(err instanceof Error ? err.message : "Failed to upload voice note");
        } finally {
          setIsUploadingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
    } catch {
      setStatusMsg("Microphone access denied or unavailable.");
    }
  };

  return (
                        <div
                          key={idx}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.35rem",
                            fontSize: "0.82rem",
                            color: "#334155",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ flex: 1, paddingRight: "0.5rem" }}>
                              {line.itemName} × {line.quantity}
                            </span>
                            <div style={{ display: "flex", gap: "0.25rem", alignItems: "center" }}>
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() =>
                                    setItemRatings((prev) => ({
                                      ...prev,
                                      [idx]: currentItemRating === star ? 0 : star,
                                    }))
                                  }
                                  style={{
                                    minWidth: "28px",
                                    minHeight: "28px",
                                    borderRadius: "6px",
                                    border: "none",
                                    background: star <= currentItemRating ? "#f59e0b" : "#e2e8f0",
                                    color: star <= currentItemRating ? "#ffffff" : "#64748b",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    cursor: "pointer",
                                  }}
                                >
                                  <Star size={13} fill="currentColor" />
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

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

              {isUploadingVoice && (
                <div style={{ fontSize: "0.8rem", color: "#64748b", marginTop: "0.5rem" }}>
                  Uploading voice note...
                </div>
              )}
              {voiceNoteUrl && (
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.5rem" }}>
                  <audio controls src={voiceNoteUrl} style={{ height: "32px", flex: 1 }} />
                  <button
                    type="button"
                    onClick={() => setVoiceNoteUrl(null)}
                    title="Remove voice note"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#ef4444",
                      cursor: "pointer",
                      padding: "4px",
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}

              {(activeCall.customerInsights?.totalVisits ?? 0) <= 1 && (
                <div
                  style={{
                    marginTop: "0.75rem",
                    padding: "0.75rem",
                    borderRadius: "10px",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#1e293b", marginBottom: "0.5rem" }}>
                    First-Time Customer: How did they know about us?
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    {["Instagram", "Highway Board", "Friends", "Other"].map((source) => {
                      const selected = discoverySource === source;
                      return (
                        <label
                          key={source}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "6px 10px",
                            borderRadius: "8px",
                            border: selected ? "1px solid #2563eb" : "1px solid #cbd5e1",
                            background: selected ? "#eff6ff" : "#ffffff",
                            color: selected ? "#1d4ed8" : "#334155",
                            fontSize: "0.8rem",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => setDiscoverySource(selected ? null : source)}
                            style={{ accentColor: "#2563eb" }}
                          />
                          {source}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
                <button
                  type="button"
                  disabled={isUploadingVoice}
                  onClick={toggleVoiceRecording}
                  title={isRecordingVoice ? "Stop Recording" : "Record Voice Note"}
                  style={{
                    minHeight: "46px",
                    padding: "0 1rem",
                    borderRadius: "10px",
                    border: "1px solid #cbd5e1",
                    background: isRecordingVoice ? "#dc2626" : "#ffffff",
                    color: isRecordingVoice ? "#ffffff" : "#334155",
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    cursor: isUploadingVoice ? "wait" : "pointer",
                  }}
                >
                  {isRecordingVoice ? <Square size={15} fill="currentColor" /> : <Mic size={16} />}
                  {isRecordingVoice ? "Stop" : "Record"}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleReleaseLock}
                  style={{
                    minHeight: "46px",
                    padding: "0 1.25rem",
                    borderRadius: "10px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#334155",
                    fontWeight: 600,
                    fontSize: "0.95rem",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleSubmitRating}
                  style={{
                    flex: 1,
                    minHeight: "46px",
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
