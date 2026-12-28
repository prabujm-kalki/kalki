"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Search,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Send,
  RotateCcw,
  MessageSquare,
  ShieldAlert,
  Users,
  Sparkles,
  MessageCircle,
  ChevronRight,
} from "lucide-react";
import {
  fetchJourneyTriggeredLeads,
  executeJourneyBulkFollowUp,
} from "@/domains/marketing/marketingAutomationService";
import type {
  JourneyLeadsResult,
  JourneyTriggeredLead,
} from "@/domains/marketing/inboundAutoReply";

interface JourneyLeadsModalProps {
  automationId: string;
  automationName: string;
  onClose: () => void;
  onActionComplete?: () => void;
}

type LeadFilter = "ALL" | "OPEN_24H" | "CUSTOMER_REPLIED" | "UNREPLIED" | "EXPIRED";
type ActionMode = "RESEND_JOURNEY" | "CUSTOM_FOLLOWUP";

interface ChatMessage {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  status: string;
  messageType: string;
  content: string | null;
  mediaUrl?: string | null;
  createdAt: string;
  senderNumber: string;
  recipientNumber: string;
}

const QUICK_FOLLOWUP_PRESETS = [
  "Hi! Just following up — would you like us to help confirm your booking or share more details?",
  "Hello! Our slots are filling up fast. Tap below or reply here if you'd like us to reserve for you!",
  "Hi there! Did you get a chance to check the details? Let us know if you have any questions.",
];

function formatRemainingTime(ms: number): string {
  if (ms <= 0) return "Expired";
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export default function JourneyLeadsModal({
  automationId,
  automationName,
  onClose,
  onActionComplete,
}: JourneyLeadsModalProps) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<JourneyLeadsResult | null>(null);
  const [filter, setFilter] = useState<LeadFilter>("ALL");
  const [search, setSearch] = useState("");
  const [selectedPhones, setSelectedPhones] = useState<Set<string>>(new Set());

  const [actionMode, setActionMode] = useState<ActionMode>("RESEND_JOURNEY");
  const [customText, setCustomText] = useState("");
  const [customButtonsInput, setCustomButtonsInput] = useState("");
  const [includeJourneyMedia, setIncludeJourneyMedia] = useState(false);

  const [sending, setSending] = useState(false);
  const [resultBanner, setResultBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Conversation History Drawer state
  const [activeChatLead, setActiveChatLead] = useState<JourneyTriggeredLead | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingOlderChat, setLoadingOlderChat] = useState(false);
  const [chatHasMore, setChatHasMore] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const [quickReplyText, setQuickReplyText] = useState("");
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [quickReplyError, setQuickReplyError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const loadLeads = async () => {
    setLoading(true);
    const res = await fetchJourneyTriggeredLeads(automationId, 180);
    setData(res);
    setLoading(false);
  };

  useEffect(() => {
    loadLeads();
  }, [automationId]);

  const leads = data?.leads || [];

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (filter === "OPEN_24H" && !lead.windowOpen) return false;
      if (filter === "EXPIRED" && lead.windowOpen) return false;
      if (filter === "UNREPLIED" && lead.repliedAfterTrigger) return false;
      if (filter === "CUSTOMER_REPLIED" && !lead.customerRepliedAfterTrigger) return false;
      if (!q) return true;
      return (
        lead.displayName.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        lead.latestMatchedText.toLowerCase().includes(q) ||
        (lead.latestInboundAfterTriggerText || "").toLowerCase().includes(q) ||
        (lead.searchableConversationText || "").includes(q)
      );
    });
  }, [leads, filter, search]);

  const loadLeadMessages = async (phone: string, appendOlder = false) => {
    const orgId = data?.automation?.organizationId;
    if (!orgId || !phone) return;
    if (appendOlder) setLoadingOlderChat(true);
    else setChatLoading(true);

    try {
      const offset = appendOlder ? chatMessages.length : 0;
      const params = new URLSearchParams({
        organizationId: orgId,
        phone,
        days: "180",
        limit: "100",
        offset: String(offset),
      });
      const res = await fetch(`/api/settings/whatsapp/communications?${params.toString()}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const chrono: ChatMessage[] = [...json.data].reverse();
        if (appendOlder) {
          setChatMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            const older = chrono.filter((m) => !seen.has(m.id));
            return [...older, ...prev].sort(
              (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            );
          });
        } else {
          setChatMessages(chrono);
          setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "auto" }), 50);
        }
        setChatHasMore(Boolean(json.hasMore));
      }
    } catch (err) {
      console.error("[JourneyLeadsModal] Failed to load chat history:", err);
    } finally {
      setChatLoading(false);
      setLoadingOlderChat(false);
    }
  };

  const openLeadChat = (lead: JourneyTriggeredLead) => {
    setActiveChatLead(lead);
    setChatMessages([]);
    setChatHasMore(false);
    setChatSearch(search.trim());
    setQuickReplyText("");
    setQuickReplyError(null);
    void loadLeadMessages(lead.phone, false);
  };

  const handleSendQuickReply = async () => {
    const orgId = data?.automation?.organizationId;
    const text = quickReplyText.trim();
    if (!orgId || !activeChatLead || !text || sendingQuickReply) return;

    setSendingQuickReply(true);
    setQuickReplyError(null);
    try {
      const res = await fetch("/api/settings/whatsapp/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: orgId,
          to: activeChatLead.phone,
          text,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setQuickReplyError(json.error || "Failed to send message.");
      } else {
        setQuickReplyText("");
        await loadLeadMessages(activeChatLead.phone, false);
        await loadLeads();
      }
    } catch (err: any) {
      setQuickReplyError(err?.message || "Failed to send message.");
    } finally {
      setSendingQuickReply(false);
    }
  };

  const selectedStats = useMemo(() => {
    const byPhone = new Map<string, JourneyTriggeredLead>();
    for (const l of leads) byPhone.set(l.phone, l);

    let total = 0;
    let openEligible = 0;
    let expired = 0;
    let optedOut = 0;

    selectedPhones.forEach((p) => {
      const lead = byPhone.get(p);
      if (!lead) return;
      total++;
      if (!lead.windowOpen) expired++;
      else if (lead.optedOut) optedOut++;
      else openEligible++;
    });

    return { total, openEligible, expired, optedOut };
  }, [leads, selectedPhones]);

  const togglePhone = (phone: string) => {
    setSelectedPhones((prev) => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone);
      else next.add(phone);
      return next;
    });
  };

  const selectAllOpenInView = () => {
    const next = new Set(selectedPhones);
    for (const lead of filteredLeads) {
      if (lead.windowOpen && !lead.optedOut) {
        next.add(lead.phone);
      }
    }
    setSelectedPhones(next);
  };

  const selectAllInView = () => {
    const next = new Set(selectedPhones);
    for (const lead of filteredLeads) {
      next.add(lead.phone);
    }
    setSelectedPhones(next);
  };

  const clearSelection = () => {
    setSelectedPhones(new Set());
  };

  const handleSend = async () => {
    if (selectedPhones.size === 0) return;
    if (actionMode === "CUSTOM_FOLLOWUP" && !customText.trim() && !includeJourneyMedia) {
      setResultBanner({ type: "error", text: "Please enter a follow-up message to send." });
      return;
    }

    setSending(true);
    setResultBanner(null);

    const parsedButtons = customButtonsInput
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, 3);

    const res = await executeJourneyBulkFollowUp({
      automationId,
      recipientPhones: Array.from(selectedPhones),
      mode: actionMode,
      customText: actionMode === "CUSTOM_FOLLOWUP" ? customText : undefined,
      customButtons: actionMode === "CUSTOM_FOLLOWUP" ? parsedButtons : undefined,
      includeJourneyMedia: actionMode === "CUSTOM_FOLLOWUP" ? includeJourneyMedia : false,
    });

    setSending(false);

    if (!res.success) {
      setResultBanner({ type: "error", text: res.error || "Failed to send messages." });
      return;
    }

    const parts = [`Sent to ${res.sentCount} lead(s)`];
    if (res.skippedExpired > 0) parts.push(`${res.skippedExpired} expired (>24h) skipped`);
    if (res.skippedOptedOut > 0) parts.push(`${res.skippedOptedOut} DND opted-out skipped`);
    if (res.failedCount > 0) parts.push(`${res.failedCount} failed`);

    setResultBanner({
      type: res.sentCount > 0 ? "success" : "error",
      text: parts.join(" • "),
    });

    await loadLeads();
    if (onActionComplete) onActionComplete();
  };

  const summary = data?.summary;
  const automation = data?.automation;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.25rem",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "0.9rem",
          width: "100%",
          maxWidth: activeChatLead ? "1320px" : "1080px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 24px 48px rgba(15, 23, 42, 0.22)",
          border: "1px solid #e2e8f0",
          overflow: "hidden",
          transition: "max-width 0.18s ease",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "1.1rem 1.4rem",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "1rem",
            backgroundColor: "#f8fafc",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
              <Users size={20} color="#16a34a" />
              <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "#0f172a" }}>
                {automation?.name || automationName}
              </h2>
              <span
                style={{
                  padding: "0.15rem 0.55rem",
                  borderRadius: "1rem",
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  backgroundColor: "#f0fdf4",
                  color: "#15803d",
                  border: "1px solid #bbf7d0",
                }}
              >
                {summary ? `${summary.totalLeads} unique leads • ${summary.totalTriggers} triggers` : "Loading..."}
              </span>
            </div>
            {automation && (
              <p style={{ margin: "0.35rem 0 0 0", fontSize: "0.8rem", color: "#64748b" }}>
                Filtered by keywords:{" "}
                <strong style={{ color: "#0f172a" }}>{automation.keywords.join(", ")}</strong> (
                {automation.matchMode}) • Free replies apply to leads with an active 24-hour Meta customer window.
              </p>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <button
              type="button"
              onClick={loadLeads}
              disabled={loading}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.4rem 0.7rem",
                borderRadius: "0.4rem",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: loading ? "not-allowed" : "pointer",
              }}
            >
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: "none",
                border: "1px solid #e2e8f0",
                borderRadius: "0.4rem",
                padding: "0.4rem",
                cursor: "pointer",
                color: "#64748b",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
          {/* Left Pane: Leads Filter, List & Bulk Actions */}
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Summary Filter Cards */}
        <div
          style={{
            padding: "0.85rem 1.4rem",
            borderBottom: "1px solid #e2e8f0",
            display: "grid",
            gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
            gap: "0.65rem",
            backgroundColor: "#ffffff",
          }}
        >
          {[
            {
              key: "ALL" as LeadFilter,
              label: "All Matched Leads",
              count: summary?.totalLeads ?? 0,
              color: "#0f172a",
              bg: "#f8fafc",
              border: "#cbd5e1",
            },
            {
              key: "OPEN_24H" as LeadFilter,
              label: "24h Window Open (Free)",
              count: summary?.open24hCount ?? 0,
              color: "#15803d",
              bg: "#f0fdf4",
              border: "#86efac",
            },
            {
              key: "CUSTOMER_REPLIED" as LeadFilter,
              label: "Customer Replied",
              count: summary?.customerRepliedCount ?? 0,
              color: "#0284c7",
              bg: "#f0f9ff",
              border: "#7dd3fc",
            },
            {
              key: "UNREPLIED" as LeadFilter,
              label: "Pending Follow-Up",
              count: summary?.unrepliedCount ?? 0,
              color: "#b45309",
              bg: "#fffbeb",
              border: "#fcd34d",
            },
            {
              key: "EXPIRED" as LeadFilter,
              label: "Window Expired (>24h)",
              count: summary?.expiredCount ?? 0,
              color: "#64748b",
              bg: "#f8fafc",
              border: "#cbd5e1",
            },
          ].map((card) => {
            const active = filter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setFilter(card.key)}
                style={{
                  textAlign: "left",
                  padding: "0.65rem 0.85rem",
                  borderRadius: "0.55rem",
                  border: `1.5px solid ${active ? card.color : card.border}`,
                  backgroundColor: active ? card.bg : "#ffffff",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.15rem",
                }}
              >
                <span style={{ fontSize: "0.73rem", fontWeight: 600, color: "#64748b" }}>
                  {card.label}
                </span>
                <span style={{ fontSize: "1.2rem", fontWeight: 800, color: card.color }}>
                  {card.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Quick Select Toolbar */}
        <div
          style={{
            padding: "0.75rem 1.4rem",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            backgroundColor: "#f8fafc",
          }}
        >
          <div style={{ position: "relative", flex: "1 1 260px", maxWidth: "360px" }}>
            <Search
              size={15}
              color="#94a3b8"
              style={{ position: "absolute", left: "0.65rem", top: "50%", transform: "translateY(-50%)" }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, keyword, or message (e.g. refund, count)..."
              style={{
                width: "100%",
                padding: "0.45rem 0.75rem 0.45rem 2.1rem",
                borderRadius: "0.4rem",
                border: "1px solid #cbd5e1",
                fontSize: "0.82rem",
                outline: "none",
                backgroundColor: "#ffffff",
              }}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={selectAllOpenInView}
              style={{
                padding: "0.4rem 0.75rem",
                borderRadius: "0.4rem",
                border: "1px solid #86efac",
                backgroundColor: "#f0fdf4",
                color: "#15803d",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Select All 24h Open
            </button>
            <button
              type="button"
              onClick={selectAllInView}
              style={{
                padding: "0.4rem 0.75rem",
                borderRadius: "0.4rem",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Select All Shown ({filteredLeads.length})
            </button>
            {selectedPhones.size > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                style={{
                  padding: "0.4rem 0.65rem",
                  borderRadius: "0.4rem",
                  border: "1px solid #fecaca",
                  backgroundColor: "#fef2f2",
                  color: "#dc2626",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Clear ({selectedPhones.size})
              </button>
            )}
          </div>
        </div>

        {/* Leads List */}
        <div style={{ flex: 1, overflowY: "auto", padding: "0.75rem 1.4rem" }}>
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#64748b", fontSize: "0.9rem" }}>
              Loading matched leads from WhatsApp logs...
            </div>
          ) : data && !data.success ? (
            <div style={{ padding: "2rem", textAlign: "center", color: "#dc2626", fontSize: "0.9rem" }}>
              {data.error || "Unable to load leads."}
            </div>
          ) : filteredLeads.length === 0 ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#64748b", fontSize: "0.88rem" }}>
              No leads match the current filter.
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", color: "#64748b", textAlign: "left" }}>
                  <th style={{ padding: "0.55rem 0.4rem", width: "36px" }}></th>
                  <th style={{ padding: "0.55rem 0.5rem" }}>Lead / Contact</th>
                  <th style={{ padding: "0.55rem 0.5rem" }}>Matched Message</th>
                  <th style={{ padding: "0.55rem 0.5rem" }}>24h Window</th>
                  <th style={{ padding: "0.55rem 0.5rem" }}>Follow-Up &amp; Reply</th>
                  <th style={{ padding: "0.55rem 0.5rem", width: "100px", textAlign: "right" }}>History</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeads.map((lead) => {
                  const checked = selectedPhones.has(lead.phone);
                  const isChatActive = activeChatLead?.contactKey === lead.contactKey;
                  return (
                    <tr
                      key={lead.contactKey}
                      onClick={() => togglePhone(lead.phone)}
                      style={{
                        borderBottom: "1px solid #f1f5f9",
                        backgroundColor: isChatActive ? "#eff6ff" : checked ? "#f0fdf4" : "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <td style={{ padding: "0.65rem 0.4rem" }} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePhone(lead.phone)}
                          style={{ width: "16px", height: "16px", cursor: "pointer", accentColor: "#16a34a" }}
                        />
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        <div style={{ fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                          <span>{lead.displayName}</span>
                          {lead.optedOut && (
                            <span
                              style={{
                                fontSize: "0.68rem",
                                padding: "0.1rem 0.4rem",
                                borderRadius: "0.25rem",
                                backgroundColor: "#fef2f2",
                                color: "#dc2626",
                                border: "1px solid #fecaca",
                                fontWeight: 700,
                              }}
                            >
                              DND
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#64748b" }}>{lead.phone}</div>
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <span
                            style={{
                              backgroundColor: "#f1f5f9",
                              color: "#0f172a",
                              padding: "0.15rem 0.45rem",
                              borderRadius: "0.3rem",
                              fontWeight: 600,
                              fontSize: "0.76rem",
                            }}
                          >
                            {lead.latestMatchedText || "Matched"}
                          </span>
                          {lead.triggerCount > 1 && (
                            <span style={{ fontSize: "0.72rem", color: "#0284c7", fontWeight: 700 }}>
                              ×{lead.triggerCount}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.73rem", color: "#64748b", marginTop: "0.2rem" }}>
                          {formatDateTime(lead.latestMatchAt)}
                        </div>
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        {lead.windowOpen ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              padding: "0.2rem 0.55rem",
                              borderRadius: "1rem",
                              backgroundColor: "#dcfce7",
                              color: "#15803d",
                              fontWeight: 700,
                              fontSize: "0.74rem",
                            }}
                          >
                            <Clock size={12} />
                            <span>{formatRemainingTime(lead.remainingMs)} • FREE</span>
                          </span>
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              padding: "0.2rem 0.55rem",
                              borderRadius: "1rem",
                              backgroundColor: "#f1f5f9",
                              color: "#64748b",
                              fontWeight: 600,
                              fontSize: "0.74rem",
                            }}
                            title="More than 24h since customer's last message. Meta requires an approved Template."
                          >
                            <AlertCircle size={12} />
                            <span>Expired (&gt;24h)</span>
                          </span>
                        )}
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        {lead.repliedAfterTrigger ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              color: "#16a34a",
                              fontWeight: 600,
                              fontSize: "0.76rem",
                            }}
                          >
                            <CheckCircle2 size={14} />
                            <span>Outbound Sent</span>
                          </span>
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              color: "#d97706",
                              fontWeight: 700,
                              fontSize: "0.76rem",
                            }}
                          >
                            <MessageSquare size={14} />
                            <span>Pending Reply</span>
                          </span>
                        )}
                        {lead.customerRepliedAfterTrigger && (
                          <div
                            style={{
                              fontSize: "0.72rem",
                              color: "#0369a1",
                              fontWeight: 600,
                              marginTop: "0.2rem",
                              backgroundColor: "#f0f9ff",
                              border: "1px solid #bae6fd",
                              borderRadius: "0.3rem",
                              padding: "0.18rem 0.45rem",
                              maxWidth: "230px",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={lead.latestInboundAfterTriggerText || "Customer replied after trigger"}
                          >
                            Reply: {lead.latestInboundAfterTriggerText || "Customer replied"}
                          </div>
                        )}
                      </td>
                      <td
                        style={{ padding: "0.65rem 0.5rem", textAlign: "right" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openLeadChat(lead)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.3rem",
                            padding: "0.32rem 0.6rem",
                            borderRadius: "0.4rem",
                            border: isChatActive ? "1px solid #0284c7" : "1px solid #cbd5e1",
                            backgroundColor: isChatActive ? "#0284c7" : "#ffffff",
                            color: isChatActive ? "#ffffff" : "#0f172a",
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                          title="View full WhatsApp conversation history for this lead"
                        >
                          <MessageCircle size={13} />
                          <span>Chat</span>
                          <ChevronRight size={12} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Sticky Follow-Up Action Panel */}
        <div
          style={{
            borderTop: "1px solid #cbd5e1",
            backgroundColor: "#f8fafc",
            padding: "0.95rem 1.4rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
          }}
        >
          {resultBanner && (
            <div
              style={{
                padding: "0.55rem 0.85rem",
                borderRadius: "0.45rem",
                backgroundColor: resultBanner.type === "success" ? "#dcfce7" : "#fee2e2",
                color: resultBanner.type === "success" ? "#166534" : "#991b1b",
                border: `1px solid ${resultBanner.type === "success" ? "#86efac" : "#fca5a5"}`,
                fontSize: "0.82rem",
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
              }}
            >
              {resultBanner.type === "success" ? <CheckCircle2 size={16} /> : <ShieldAlert size={16} />}
              <span>{resultBanner.text}</span>
            </div>
          )}

          {/* Mode Tabs + Selection Summary */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <button
                type="button"
                onClick={() => setActionMode("RESEND_JOURNEY")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.45rem 0.85rem",
                  borderRadius: "0.45rem",
                  border: `1.5px solid ${actionMode === "RESEND_JOURNEY" ? "#16a34a" : "#cbd5e1"}`,
                  backgroundColor: actionMode === "RESEND_JOURNEY" ? "#f0fdf4" : "#ffffff",
                  color: actionMode === "RESEND_JOURNEY" ? "#15803d" : "#475569",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <RotateCcw size={14} />
                <span>Resend Journey Auto-Reply</span>
              </button>
              <button
                type="button"
                onClick={() => setActionMode("CUSTOM_FOLLOWUP")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.45rem 0.85rem",
                  borderRadius: "0.45rem",
                  border: `1.5px solid ${actionMode === "CUSTOM_FOLLOWUP" ? "#0284c7" : "#cbd5e1"}`,
                  backgroundColor: actionMode === "CUSTOM_FOLLOWUP" ? "#f0f9ff" : "#ffffff",
                  color: actionMode === "CUSTOM_FOLLOWUP" ? "#0369a1" : "#475569",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <Sparkles size={14} />
                <span>Send Free 24h Follow-Up</span>
              </button>
            </div>

            <div style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 600 }}>
              {selectedStats.total === 0 ? (
                <span>Select leads above to resend or follow up</span>
              ) : (
                <span>
                  Selected: <strong style={{ color: "#0f172a" }}>{selectedStats.total}</strong> (
                  <strong style={{ color: "#15803d" }}>{selectedStats.openEligible} in 24h free window</strong>
                  {selectedStats.expired > 0 && (
                    <span style={{ color: "#d97706" }}> • {selectedStats.expired} expired will skip</span>
                  )}
                  {selectedStats.optedOut > 0 && (
                    <span style={{ color: "#dc2626" }}> • {selectedStats.optedOut} DND will skip</span>
                  )}
                  )
                </span>
              )}
            </div>
          </div>

          {actionMode === "RESEND_JOURNEY" ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "1rem",
                flexWrap: "wrap",
                backgroundColor: "#ffffff",
                padding: "0.7rem 0.9rem",
                borderRadius: "0.5rem",
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ fontSize: "0.8rem", color: "#475569", flex: 1 }}>
                Re-sends <strong style={{ color: "#0f172a" }}>{automation?.name || automationName}</strong>{" "}
                ({automation?.mediaCount || 0} poster(s)
                {automation?.replyButtons?.length ? `, buttons: ${automation.replyButtons.join(" | ")}` : ""})
                for free to selected leads whose 24-hour window is open.
              </div>
              <button
                type="button"
                disabled={sending || selectedStats.openEligible === 0}
                onClick={handleSend}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.55rem 1.1rem",
                  borderRadius: "0.45rem",
                  border: "none",
                  backgroundColor: selectedStats.openEligible === 0 ? "#cbd5e1" : "#16a34a",
                  color: "#ffffff",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  cursor: sending || selectedStats.openEligible === 0 ? "not-allowed" : "pointer",
                }}
              >
                <Send size={14} />
                <span>
                  {sending
                    ? "Sending..."
                    : `Resend to ${selectedStats.openEligible} Open Lead${selectedStats.openEligible === 1 ? "" : "s"}`}
                </span>
              </button>
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.55rem",
                backgroundColor: "#ffffff",
                padding: "0.75rem 0.9rem",
                borderRadius: "0.5rem",
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.73rem", color: "#64748b", fontWeight: 600 }}>Quick Presets:</span>
                {QUICK_FOLLOWUP_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCustomText(preset)}
                    style={{
                      padding: "0.2rem 0.55rem",
                      borderRadius: "1rem",
                      border: "1px solid #bae6fd",
                      backgroundColor: "#f0f9ff",
                      color: "#0369a1",
                      fontSize: "0.72rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Preset {idx + 1}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-end", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                  <textarea
                    rows={2}
                    value={customText}
                    onChange={(e) => setCustomText(e.target.value)}
                    placeholder="Write a free-form WhatsApp follow-up message (sent free inside 24h window)..."
                    style={{
                      width: "100%",
                      padding: "0.5rem 0.7rem",
                      borderRadius: "0.4rem",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.82rem",
                      resize: "vertical",
                      outline: "none",
                      fontFamily: "inherit",
                    }}
                  />
                  <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={customButtonsInput}
                      onChange={(e) => setCustomButtonsInput(e.target.value)}
                      placeholder="Optional Quick Reply buttons (comma-separated, max 3 e.g. Book Now, Call Me)"
                      style={{
                        flex: 1,
                        minWidth: "240px",
                        padding: "0.38rem 0.65rem",
                        borderRadius: "0.38rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.76rem",
                        outline: "none",
                      }}
                    />
                    {(automation?.mediaCount || 0) > 0 && (
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          fontSize: "0.76rem",
                          color: "#334155",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={includeJourneyMedia}
                          onChange={(e) => setIncludeJourneyMedia(e.target.checked)}
                        />
                        <span>Attach journey posters ({automation?.mediaCount})</span>
                      </label>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={sending || selectedStats.openEligible === 0}
                  onClick={handleSend}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    padding: "0.6rem 1.15rem",
                    borderRadius: "0.45rem",
                    border: "none",
                    backgroundColor: selectedStats.openEligible === 0 ? "#cbd5e1" : "#0284c7",
                    color: "#ffffff",
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    cursor: sending || selectedStats.openEligible === 0 ? "not-allowed" : "pointer",
                    height: "fit-content",
                  }}
                >
                  <Send size={14} />
                  <span>
                    {sending
                      ? "Sending..."
                      : `Send Free Follow-Up (${selectedStats.openEligible})`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
          </div>

          {/* Right Pane: Conversation History Drawer */}
          {activeChatLead && (
            <div
              style={{
                width: "430px",
                flexShrink: 0,
                borderLeft: "1px solid #cbd5e1",
                display: "flex",
                flexDirection: "column",
                backgroundColor: "#f8fafc",
                minHeight: 0,
              }}
            >
              {/* Chat Header */}
              <div
                style={{
                  padding: "0.85rem 1rem",
                  borderBottom: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.5rem",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "#0f172a", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                    <MessageCircle size={16} color="#0284c7" />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {activeChatLead.displayName}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "#64748b", marginTop: "0.1rem" }}>
                    {activeChatLead.phone} •{" "}
                    {activeChatLead.windowOpen ? (
                      <span style={{ color: "#15803d", fontWeight: 600 }}>24h Open</span>
                    ) : (
                      <span style={{ color: "#64748b" }}>24h Expired</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveChatLead(null)}
                  style={{
                    background: "none",
                    border: "1px solid #e2e8f0",
                    borderRadius: "0.35rem",
                    padding: "0.28rem",
                    cursor: "pointer",
                    color: "#64748b",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  title="Close conversation panel"
                >
                  <X size={15} />
                </button>
              </div>

              {/* In-Chat Search */}
              <div
                style={{
                  padding: "0.55rem 0.85rem",
                  borderBottom: "1px solid #e2e8f0",
                  backgroundColor: "#f8fafc",
                }}
              >
                <div style={{ position: "relative" }}>
                  <Search
                    size={14}
                    color="#94a3b8"
                    style={{ position: "absolute", left: "0.6rem", top: "50%", transform: "translateY(-50%)" }}
                  />
                  <input
                    type="text"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Find in this chat (e.g. refund, count)..."
                    style={{
                      width: "100%",
                      padding: "0.38rem 0.65rem 0.38rem 1.9rem",
                      borderRadius: "0.35rem",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.78rem",
                      outline: "none",
                      backgroundColor: "#ffffff",
                    }}
                  />
                </div>
              </div>

              {/* Messages List */}
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  padding: "0.85rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.55rem",
                  backgroundColor: "#f1f5f9",
                }}
              >
                {chatHasMore && (
                  <button
                    type="button"
                    disabled={loadingOlderChat}
                    onClick={() => loadLeadMessages(activeChatLead.phone, true)}
                    style={{
                      alignSelf: "center",
                      padding: "0.3rem 0.75rem",
                      borderRadius: "1rem",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#334155",
                      fontSize: "0.73rem",
                      fontWeight: 600,
                      cursor: loadingOlderChat ? "not-allowed" : "pointer",
                      marginBottom: "0.25rem",
                    }}
                  >
                    {loadingOlderChat ? "Loading older..." : "Load older messages"}
                  </button>
                )}

                {chatLoading ? (
                  <div style={{ padding: "2rem 1rem", textAlign: "center", color: "#64748b", fontSize: "0.82rem" }}>
                    Loading conversation history...
                  </div>
                ) : chatMessages.length === 0 ? (
                  <div style={{ padding: "2rem 1rem", textAlign: "center", color: "#64748b", fontSize: "0.82rem" }}>
                    No messages found for this number.
                  </div>
                ) : (
                  chatMessages.map((msg) => {
                    const isOutbound = msg.direction === "OUTBOUND";
                    const text = msg.content || (msg.mediaUrl ? `[${msg.messageType || "Media"}]` : "");
                    const needle = chatSearch.trim().toLowerCase();
                    const isMatch = Boolean(needle && text.toLowerCase().includes(needle));
                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: isOutbound ? "flex-end" : "flex-start",
                          maxWidth: "86%",
                          backgroundColor: isMatch
                            ? "#fef08a"
                            : isOutbound
                            ? "#dcfce7"
                            : "#ffffff",
                          border: isMatch
                            ? "1.5px solid #eab308"
                            : isOutbound
                            ? "1px solid #bbf7d0"
                            : "1px solid #e2e8f0",
                          borderRadius: "0.6rem",
                          padding: "0.5rem 0.7rem",
                          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "#0f172a",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            lineHeight: 1.4,
                          }}
                        >
                          {text}
                        </div>
                        <div
                          style={{
                            fontSize: "0.67rem",
                            color: "#64748b",
                            marginTop: "0.25rem",
                            textAlign: isOutbound ? "right" : "left",
                          }}
                        >
                          {isOutbound ? "You" : activeChatLead.displayName} • {formatDateTime(msg.createdAt)}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Quick Reply Footer */}
              <div
                style={{
                  padding: "0.7rem 0.85rem",
                  borderTop: "1px solid #e2e8f0",
                  backgroundColor: "#ffffff",
                }}
              >
                {quickReplyError && (
                  <div style={{ fontSize: "0.73rem", color: "#dc2626", marginBottom: "0.4rem" }}>
                    {quickReplyError}
                  </div>
                )}
                {activeChatLead.windowOpen && !activeChatLead.optedOut ? (
                  <div style={{ display: "flex", gap: "0.45rem" }}>
                    <input
                      type="text"
                      value={quickReplyText}
                      onChange={(e) => setQuickReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendQuickReply();
                        }
                      }}
                      placeholder="Reply in 24h free window..."
                      style={{
                        flex: 1,
                        padding: "0.45rem 0.65rem",
                        borderRadius: "0.4rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.8rem",
                        outline: "none",
                      }}
                    />
                    <button
                      type="button"
                      disabled={sendingQuickReply || !quickReplyText.trim()}
                      onClick={handleSendQuickReply}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.3rem",
                        padding: "0.45rem 0.75rem",
                        borderRadius: "0.4rem",
                        border: "none",
                        backgroundColor:
                          sendingQuickReply || !quickReplyText.trim() ? "#cbd5e1" : "#16a34a",
                        color: "#ffffff",
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        cursor:
                          sendingQuickReply || !quickReplyText.trim() ? "not-allowed" : "pointer",
                      }}
                    >
                      <Send size={13} />
                      <span>{sendingQuickReply ? "..." : "Send"}</span>
                    </button>
                  </div>
                ) : (
                  <div style={{ fontSize: "0.74rem", color: "#64748b", textAlign: "center" }}>
                    {activeChatLead.optedOut
                      ? "Customer opted out (DND). Outbound messages disabled."
                      : "24h free reply window expired. Use an approved Template in Two-Way Inbox."}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
