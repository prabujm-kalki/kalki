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
  BookmarkPlus,
  ImagePlus,
  LayoutTemplate,
  Trash2,
  History,
  Check,
  CheckCheck,
} from "lucide-react";
import {
  fetchJourneyTriggeredLeads,
  fetchJourneyFollowUpHistory,
  executeJourneyBulkFollowUp,
  saveJourneyCustomPreset,
  deleteJourneyCustomPreset,
} from "@/domains/marketing/marketingAutomationService";
import type {
  CustomFollowUpPreset,
  FollowUpBatchHistoryItem,
  JourneyLeadsResult,
  JourneyTriggeredLead,
} from "@/domains/marketing/inboundAutoReply";
import { useEscapeKey } from "@/hooks/useEscapeKey";

interface JourneyLeadsModalProps {
  automationId: string;
  automationName: string;
  onClose: () => void;
  onActionComplete?: () => void;
}

type LeadFilter =
  | "ALL"
  | "OPEN_24H"
  | "CUSTOMER_REPLIED"
  | "CUSTOMER_NOT_REPLIED"
  | "UNREPLIED"
  | "EXPIRED";
type ActionMode = "RESEND_JOURNEY" | "CUSTOM_FOLLOWUP" | "TEMPLATE";

interface ApprovedTemplateItem {
  id: string;
  name: string;
  language: string;
  status: string;
  bodyText: string | null;
  headerType?: string | null;
  variableCount?: number | null;
}

interface CustomMediaItem {
  type: "image" | "video" | "document";
  mediaId: string;
  filename: string;
}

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

const STARTER_CUSTOM_PRESETS: Array<{ title: string; text: string; buttons?: string[] }> = [
  {
    title: "Early Bird 10% Offer",
    text: "Hi {{name}}! Special Early Bird Offer: Get 10% OFF when you book with us today. Reply here or tap below to claim your offer!",
    buttons: ["Claim 10% Offer", "Book Now"],
  },
  {
    title: "Booking Follow-Up",
    text: "Hi {{name}}! Just following up — would you like us to help confirm your booking or share more details?",
  },
  {
    title: "Slots Filling Fast",
    text: "Hello {{name}}! Our slots are filling up fast. Tap below or reply here if you'd like us to reserve for you!",
  },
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
  const [modalTab, setModalTab] = useState<"LEADS" | "HISTORY">("LEADS");
  const [historyBatches, setHistoryBatches] = useState<FollowUpBatchHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [filter, setFilter] = useState<LeadFilter>("ALL");
  const [search, setSearch] = useState("");
  const [selectedPhones, setSelectedPhones] = useState<Set<string>>(new Set());

  const [actionMode, setActionMode] = useState<ActionMode>("RESEND_JOURNEY");
  const [customText, setCustomText] = useState("");
  const [customButtonsInput, setCustomButtonsInput] = useState("");
  const [includeJourneyMedia, setIncludeJourneyMedia] = useState(false);
  const [customMediaItems, setCustomMediaItems] = useState<CustomMediaItem[]>([]);
  const [uploadingCustomMedia, setUploadingCustomMedia] = useState(false);
  const [savedPresets, setSavedPresets] = useState<CustomFollowUpPreset[]>([]);
  const [showSavePresetInput, setShowSavePresetInput] = useState(false);
  const [newPresetTitle, setNewPresetTitle] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  // Template mode state (for all selected leads including >24h expired)
  const [approvedTemplates, setApprovedTemplates] = useState<ApprovedTemplateItem[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateParamsInput, setTemplateParamsInput] = useState("");
  const customTextareaRef = useRef<HTMLTextAreaElement>(null);
  const customMediaInputRef = useRef<HTMLInputElement>(null);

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

  // Close the chat history drawer first on Escape, then close the modal itself
  useEscapeKey(() => setActiveChatLead(null), Boolean(activeChatLead));
  useEscapeKey(onClose, !activeChatLead);

  const loadLeads = async () => {
    setLoading(true);
    const res = await fetchJourneyTriggeredLeads(automationId, 180);
    setData(res);
    setSavedPresets("automation" in res ? res.automation?.customFollowUpPresets || [] : []);
    setLoading(false);
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    const res = await fetchJourneyFollowUpHistory(automationId);
    if (res.success) {
      setHistoryBatches(res.batches);
      if (res.batches.length > 0 && !res.batches.some((b) => b.id === selectedBatchId)) {
        setSelectedBatchId(res.batches[0].id);
      }
    }
    setHistoryLoading(false);
  };

  useEffect(() => {
    loadLeads();
  }, [automationId]);

  useEffect(() => {
    if (modalTab === "HISTORY") {
      void loadHistory();
    }
  }, [modalTab, automationId]);

  useEffect(() => {
    const orgId = data?.automation?.organizationId;
    if (actionMode !== "TEMPLATE" || !orgId || approvedTemplates.length > 0) return;
    let cancelled = false;
    setLoadingTemplates(true);
    fetch(`/api/marketing/templates?organizationId=${orgId}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const list: ApprovedTemplateItem[] = Array.isArray(json.data)
          ? json.data.filter((t: any) => String(t.status || "").toUpperCase() === "APPROVED")
          : [];
        setApprovedTemplates(list);
        if (list.length > 0 && !selectedTemplateId) {
          setSelectedTemplateId(list[0].id);
        }
      })
      .catch((err) => {
        console.error("[JourneyLeadsModal] Failed to load templates:", err);
      })
      .finally(() => {
        if (!cancelled) setLoadingTemplates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [actionMode, data?.automation?.organizationId, approvedTemplates.length, selectedTemplateId]);

  const leads = data?.leads || [];

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (filter === "OPEN_24H" && !lead.windowOpen) return false;
      if (filter === "EXPIRED" && lead.windowOpen) return false;
      if (filter === "UNREPLIED" && lead.repliedAfterTrigger) return false;
      if (filter === "CUSTOMER_REPLIED" && !lead.customerRepliedAfterTrigger) return false;
      if (filter === "CUSTOMER_NOT_REPLIED" && lead.customerRepliedAfterTrigger) return false;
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

  const selectedTemplate = useMemo(
    () => approvedTemplates.find((t) => t.id === selectedTemplateId) || null,
    [approvedTemplates, selectedTemplateId]
  );

  const insertNameToken = () => {
    const el = customTextareaRef.current;
    if (!el) {
      setCustomText((prev) => (prev ? `${prev} {{name}}` : "{{name}}"));
      return;
    }
    const start = el.selectionStart ?? customText.length;
    const end = el.selectionEnd ?? customText.length;
    const next = customText.slice(0, start) + "{{name}}" + customText.slice(end);
    setCustomText(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + 8, start + 8);
    }, 0);
  };

  const handleUploadCustomMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const orgId = data?.automation?.organizationId;
    if (!files || files.length === 0 || !orgId) return;

    setUploadingCustomMedia(true);
    setResultBanner(null);
    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("organizationId", orgId);
        const res = await fetch("/api/marketing/campaigns/upload-media", {
          method: "POST",
          body: formData,
        });
        const json = await res.json();
        if (!res.ok || !json.mediaId) {
          setResultBanner({
            type: "error",
            text: json.error || `Failed to upload ${file.name}`,
          });
        } else {
          const mediaType: "image" | "video" | "document" = file.type.startsWith("video/")
            ? "video"
            : file.type.startsWith("image/")
            ? "image"
            : "document";
          setCustomMediaItems((prev) => [
            ...prev,
            { type: mediaType, mediaId: json.mediaId, filename: file.name },
          ]);
        }
      }
    } catch (err: any) {
      setResultBanner({ type: "error", text: err?.message || "Failed to upload media." });
    } finally {
      setUploadingCustomMedia(false);
      if (customMediaInputRef.current) customMediaInputRef.current.value = "";
    }
  };

  const handleSavePreset = async () => {
    if (!newPresetTitle.trim() || !customText.trim() || savingPreset) return;
    setSavingPreset(true);
    const parsedButtons = customButtonsInput
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, 3);
    const res = await saveJourneyCustomPreset({
      automationId,
      title: newPresetTitle.trim(),
      text: customText.trim(),
      buttons: parsedButtons,
    });
    setSavingPreset(false);
    if (res.success && Array.isArray(res.presets)) {
      setSavedPresets(res.presets);
      setNewPresetTitle("");
      setShowSavePresetInput(false);
      setResultBanner({ type: "success", text: "Custom message preset saved." });
    } else {
      setResultBanner({ type: "error", text: res.error || "Failed to save preset." });
    }
  };

  const handleDeletePreset = async (presetId: string) => {
    const res = await deleteJourneyCustomPreset({ automationId, presetId });
    if (res.success && Array.isArray(res.presets)) {
      setSavedPresets(res.presets);
    }
  };

  const handleSend = async () => {
    if (selectedPhones.size === 0) return;
    if (
      actionMode === "CUSTOM_FOLLOWUP" &&
      !customText.trim() &&
      !includeJourneyMedia &&
      customMediaItems.length === 0
    ) {
      setResultBanner({
        type: "error",
        text: "Please enter a custom message or attach a poster to send.",
      });
      return;
    }
    if (actionMode === "TEMPLATE" && !selectedTemplate) {
      setResultBanner({
        type: "error",
        text: "Please select an approved WhatsApp template.",
      });
      return;
    }

    setSending(true);
    setResultBanner(null);

    const parsedButtons = customButtonsInput
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, 3);

    const parsedTemplateParams = templateParamsInput
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const recipientNames: Record<string, string> = {};
    for (const l of leads) {
      if (selectedPhones.has(l.phone)) {
        recipientNames[l.phone] = l.displayName;
        const key = l.phone.replace(/\D/g, "").slice(-10);
        if (key) recipientNames[key] = l.displayName;
      }
    }

    const res = await executeJourneyBulkFollowUp({
      automationId,
      recipientPhones: Array.from(selectedPhones),
      recipientNames,
      mode: actionMode,
      customText: actionMode === "CUSTOM_FOLLOWUP" ? customText : undefined,
      customButtons: actionMode === "CUSTOM_FOLLOWUP" ? parsedButtons : undefined,
      includeJourneyMedia: actionMode === "CUSTOM_FOLLOWUP" ? includeJourneyMedia : false,
      customMediaItems: actionMode === "CUSTOM_FOLLOWUP" ? customMediaItems : undefined,
      templateName: actionMode === "TEMPLATE" ? selectedTemplate?.name : undefined,
      templateLanguage: actionMode === "TEMPLATE" ? selectedTemplate?.language : undefined,
      templateParams: actionMode === "TEMPLATE" ? parsedTemplateParams : undefined,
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
              onClick={() => {
                void loadLeads();
                if (modalTab === "HISTORY") void loadHistory();
              }}
              disabled={loading || historyLoading}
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

        {/* Top Modal Tabs: Leads & Send vs Sent History & Tracking */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            padding: "0.5rem 1.4rem",
            borderBottom: "1px solid #e2e8f0",
            backgroundColor: "#ffffff",
          }}
        >
          <button
            type="button"
            onClick={() => setModalTab("LEADS")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.38rem 0.8rem",
              borderRadius: "0.4rem",
              border: `1.5px solid ${modalTab === "LEADS" ? "#16a34a" : "#e2e8f0"}`,
              backgroundColor: modalTab === "LEADS" ? "#f0fdf4" : "#f8fafc",
              color: modalTab === "LEADS" ? "#15803d" : "#475569",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Users size={14} />
            <span>Leads & Send</span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab("HISTORY")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.38rem 0.8rem",
              borderRadius: "0.4rem",
              border: `1.5px solid ${modalTab === "HISTORY" ? "#0284c7" : "#e2e8f0"}`,
              backgroundColor: modalTab === "HISTORY" ? "#f0f9ff" : "#f8fafc",
              color: modalTab === "HISTORY" ? "#0369a1" : "#475569",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <History size={14} />
            <span>
              Sent History & Tracking
              {((automation as any)?.followUpBatchCount || historyBatches.length) > 0
                ? ` (${Math.max(
                    (automation as any)?.followUpBatchCount || 0,
                    historyBatches.length
                  )})`
                : ""}
            </span>
          </button>
        </div>

        {/* Main Split Body */}
        <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
          {/* Left Pane: Leads Filter, List & Bulk Actions OR Sent History */}
          {modalTab === "LEADS" ? (
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Summary Filter Cards */}
        <div
          style={{
            padding: "0.85rem 1.4rem",
            borderBottom: "1px solid #e2e8f0",
            display: "grid",
            gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
            gap: "0.55rem",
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
              key: "CUSTOMER_NOT_REPLIED" as LeadFilter,
              label: "Customer Not Replied",
              count: leads.filter((l) => !l.customerRepliedAfterTrigger).length,
              color: "#9333ea",
              bg: "#faf5ff",
              border: "#d8b4fe",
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
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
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
                <span>Send Custom Message (Free 24h)</span>
              </button>
              <button
                type="button"
                onClick={() => setActionMode("TEMPLATE")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.45rem 0.85rem",
                  borderRadius: "0.45rem",
                  border: `1.5px solid ${actionMode === "TEMPLATE" ? "#7c3aed" : "#cbd5e1"}`,
                  backgroundColor: actionMode === "TEMPLATE" ? "#f5f3ff" : "#ffffff",
                  color: actionMode === "TEMPLATE" ? "#6d28d9" : "#475569",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <LayoutTemplate size={14} />
                <span>Send Template (All Selected)</span>
              </button>
            </div>

            <div style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 600 }}>
              {selectedStats.total === 0 ? (
                <span>Select leads above to resend, message, or send a template</span>
              ) : actionMode === "TEMPLATE" ? (
                <span>
                  Selected: <strong style={{ color: "#0f172a" }}>{selectedStats.total}</strong> (
                  <strong style={{ color: "#6d28d9" }}>
                    {selectedStats.openEligible + selectedStats.expired} eligible for template
                  </strong>
                  {selectedStats.optedOut > 0 && (
                    <span style={{ color: "#dc2626" }}> • {selectedStats.optedOut} DND will skip</span>
                  )}
                  )
                </span>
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
          ) : actionMode === "CUSTOM_FOLLOWUP" ? (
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
              {/* Presets + Personalization Row */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.73rem", color: "#64748b", fontWeight: 600 }}>
                    Presets:
                  </span>
                  {STARTER_CUSTOM_PRESETS.map((preset, idx) => (
                    <button
                      key={`starter-${idx}`}
                      type="button"
                      onClick={() => {
                        setCustomText(preset.text);
                        setCustomButtonsInput(preset.buttons?.join(", ") || "");
                      }}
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
                      {preset.title}
                    </button>
                  ))}
                  {savedPresets.map((preset) => (
                    <span
                      key={preset.id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        padding: "0.18rem 0.45rem 0.18rem 0.55rem",
                        borderRadius: "1rem",
                        border: "1px solid #a7f3d0",
                        backgroundColor: "#ecfdf5",
                        color: "#047857",
                        fontSize: "0.72rem",
                        fontWeight: 600,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCustomText(preset.text);
                          setCustomButtonsInput(preset.buttons?.join(", ") || "");
                        }}
                        style={{
                          background: "none",
                          border: "none",
                          color: "inherit",
                          font: "inherit",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      >
                        {preset.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset.id)}
                        title="Delete saved preset"
                        style={{
                          background: "none",
                          border: "none",
                          color: "#059669",
                          cursor: "pointer",
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </span>
                  ))}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={insertNameToken}
                    style={{
                      padding: "0.2rem 0.55rem",
                      borderRadius: "0.35rem",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#f8fafc",
                      color: "#334155",
                      fontSize: "0.72rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    + Insert {"{{name}}"}
                  </button>
                  {customText.trim() && !showSavePresetInput && (
                    <button
                      type="button"
                      onClick={() => setShowSavePresetInput(true)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        padding: "0.2rem 0.55rem",
                        borderRadius: "0.35rem",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        color: "#0369a1",
                        fontSize: "0.72rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <BookmarkPlus size={12} />
                      <span>Save as Preset</span>
                    </button>
                  )}
                </div>
              </div>

              {showSavePresetInput && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    backgroundColor: "#f8fafc",
                    padding: "0.4rem 0.6rem",
                    borderRadius: "0.4rem",
                    border: "1px solid #cbd5e1",
                  }}
                >
                  <input
                    type="text"
                    value={newPresetTitle}
                    onChange={(e) => setNewPresetTitle(e.target.value)}
                    placeholder="Preset name (e.g. Early Bird 10% Offer)"
                    style={{
                      flex: 1,
                      padding: "0.3rem 0.55rem",
                      borderRadius: "0.35rem",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.76rem",
                      outline: "none",
                    }}
                  />
                  <button
                    type="button"
                    disabled={savingPreset || !newPresetTitle.trim()}
                    onClick={handleSavePreset}
                    style={{
                      padding: "0.3rem 0.7rem",
                      borderRadius: "0.35rem",
                      border: "none",
                      backgroundColor: "#0284c7",
                      color: "#ffffff",
                      fontSize: "0.74rem",
                      fontWeight: 700,
                      cursor: savingPreset || !newPresetTitle.trim() ? "not-allowed" : "pointer",
                    }}
                  >
                    {savingPreset ? "Saving..." : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSavePresetInput(false);
                      setNewPresetTitle("");
                    }}
                    style={{
                      padding: "0.3rem 0.55rem",
                      borderRadius: "0.35rem",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#64748b",
                      fontSize: "0.74rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-end", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                  <textarea
                    ref={customTextareaRef}
                    rows={2}
                    value={customText}
                    onChange={(e) => setCustomText(e.target.value)}
                    placeholder="Write your customized message (e.g. Hi {{name}}! Early Bird Offer: 10% OFF today...) — sent free inside 24h window"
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
                  <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={customButtonsInput}
                      onChange={(e) => setCustomButtonsInput(e.target.value)}
                      placeholder="Optional Quick Reply buttons (comma-separated, max 3 e.g. Claim 10% Offer, Book Now)"
                      style={{
                        flex: 1,
                        minWidth: "220px",
                        padding: "0.38rem 0.65rem",
                        borderRadius: "0.38rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.76rem",
                        outline: "none",
                      }}
                    />
                    <input
                      ref={customMediaInputRef}
                      type="file"
                      accept="image/*,video/*,application/pdf"
                      multiple
                      onChange={handleUploadCustomMedia}
                      style={{ display: "none" }}
                    />
                    <button
                      type="button"
                      disabled={uploadingCustomMedia}
                      onClick={() => customMediaInputRef.current?.click()}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.3rem",
                        padding: "0.36rem 0.65rem",
                        borderRadius: "0.38rem",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#f8fafc",
                        color: "#334155",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        cursor: uploadingCustomMedia ? "not-allowed" : "pointer",
                      }}
                    >
                      <ImagePlus size={13} />
                      <span>{uploadingCustomMedia ? "Uploading..." : "Attach Offer Poster"}</span>
                    </button>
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
                        <span>Journey posters ({automation?.mediaCount})</span>
                      </label>
                    )}
                  </div>
                  {customMediaItems.length > 0 && (
                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      {customMediaItems.map((m, idx) => (
                        <span
                          key={`${m.mediaId}-${idx}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.3rem",
                            padding: "0.18rem 0.5rem",
                            borderRadius: "0.35rem",
                            backgroundColor: "#f0f9ff",
                            border: "1px solid #bae6fd",
                            color: "#0369a1",
                            fontSize: "0.72rem",
                            fontWeight: 600,
                          }}
                        >
                          <span>{m.filename}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCustomMediaItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            style={{
                              background: "none",
                              border: "none",
                              color: "#0369a1",
                              cursor: "pointer",
                              padding: 0,
                              fontWeight: 700,
                            }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {selectedStats.expired > 0 && (
                    <div style={{ fontSize: "0.72rem", color: "#b45309" }}>
                      Note: {selectedStats.expired} selected lead(s) have an expired 24h window and will be skipped for free-form messages. Use{" "}
                      <button
                        type="button"
                        onClick={() => setActionMode("TEMPLATE")}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#6d28d9",
                          fontWeight: 700,
                          textDecoration: "underline",
                          cursor: "pointer",
                          padding: 0,
                          fontSize: "inherit",
                        }}
                      >
                        Send Template (All Selected)
                      </button>{" "}
                      to reach expired leads too.
                    </div>
                  )}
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
                      : `Send Custom Message (${selectedStats.openEligible})`}
                  </span>
                </button>
              </div>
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
              {loadingTemplates ? (
                <div style={{ fontSize: "0.8rem", color: "#64748b" }}>
                  Loading approved Meta WhatsApp templates...
                </div>
              ) : approvedTemplates.length === 0 ? (
                <div style={{ fontSize: "0.8rem", color: "#64748b" }}>
                  No approved WhatsApp templates found. Sync or create templates in{" "}
                  <strong style={{ color: "#0f172a" }}>Marketing → Template Studio</strong> to message leads outside the 24h window.
                </div>
              ) : (
                <div style={{ display: "flex", gap: "0.65rem", alignItems: "flex-end", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        style={{
                          flex: "1 1 220px",
                          padding: "0.42rem 0.65rem",
                          borderRadius: "0.4rem",
                          border: "1px solid #cbd5e1",
                          fontSize: "0.8rem",
                          backgroundColor: "#ffffff",
                          outline: "none",
                        }}
                      >
                        {approvedTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.language})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={templateParamsInput}
                        onChange={(e) => setTemplateParamsInput(e.target.value)}
                        placeholder="Template variables (comma-separated, e.g. {{name}}, 10% OFF)"
                        style={{
                          flex: "1 1 240px",
                          padding: "0.42rem 0.65rem",
                          borderRadius: "0.4rem",
                          border: "1px solid #cbd5e1",
                          fontSize: "0.78rem",
                          outline: "none",
                        }}
                      />
                    </div>
                    {selectedTemplate?.bodyText && (
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "#475569",
                          backgroundColor: "#f8fafc",
                          padding: "0.45rem 0.65rem",
                          borderRadius: "0.38rem",
                          border: "1px solid #e2e8f0",
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {selectedTemplate.bodyText}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      sending ||
                      !selectedTemplate ||
                      selectedStats.openEligible + selectedStats.expired === 0
                    }
                    onClick={handleSend}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      padding: "0.6rem 1.15rem",
                      borderRadius: "0.45rem",
                      border: "none",
                      backgroundColor:
                        !selectedTemplate ||
                        selectedStats.openEligible + selectedStats.expired === 0
                          ? "#cbd5e1"
                          : "#7c3aed",
                      color: "#ffffff",
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      cursor:
                        sending ||
                        !selectedTemplate ||
                        selectedStats.openEligible + selectedStats.expired === 0
                          ? "not-allowed"
                          : "pointer",
                      height: "fit-content",
                    }}
                  >
                    <Send size={14} />
                    <span>
                      {sending
                        ? "Sending..."
                        : `Send Template (${selectedStats.openEligible + selectedStats.expired})`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
          </div>
          ) : (
            /* Sent History & Delivery Tracking View */
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                backgroundColor: "#f8fafc",
              }}
            >
              {historyLoading ? (
                <div style={{ padding: "3rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                  Loading sent history and live Meta delivery statuses...
                </div>
              ) : historyBatches.length === 0 ? (
                <div style={{ padding: "3rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                  No bulk follow-ups or custom messages have been sent from this journey yet.
                </div>
              ) : (
                <div style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
                  {/* Batch List Sidebar */}
                  <div
                    style={{
                      width: "330px",
                      flexShrink: 0,
                      borderRight: "1px solid #e2e8f0",
                      overflowY: "auto",
                      backgroundColor: "#ffffff",
                      padding: "0.75rem",
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.55rem",
                    }}
                  >
                    {historyBatches.map((b) => {
                      const active = b.id === selectedBatchId;
                      const modeLabel =
                        b.mode === "CUSTOM_FOLLOWUP"
                          ? "Custom Message"
                          : b.mode === "TEMPLATE"
                          ? "Template"
                          : "Resend Auto-Reply";
                      const modeColor =
                        b.mode === "CUSTOM_FOLLOWUP"
                          ? "#0369a1"
                          : b.mode === "TEMPLATE"
                          ? "#6d28d9"
                          : "#15803d";
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setSelectedBatchId(b.id)}
                          style={{
                            textAlign: "left",
                            padding: "0.65rem 0.75rem",
                            borderRadius: "0.5rem",
                            border: `1.5px solid ${active ? "#0284c7" : "#e2e8f0"}`,
                            backgroundColor: active ? "#f0f9ff" : "#ffffff",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.35rem",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                            <span style={{ fontSize: "0.7rem", fontWeight: 700, color: modeColor }}>
                              {modeLabel}
                            </span>
                            <span style={{ fontSize: "0.68rem", color: "#64748b" }}>
                              {formatDateTime(b.createdAt)}
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: "0.77rem",
                              color: "#0f172a",
                              fontWeight: 600,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {b.previewText}
                          </div>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", fontSize: "0.69rem", fontWeight: 700 }}>
                            <span style={{ color: "#334155" }}>Sent: {b.summary.total}</span>
                            <span style={{ color: "#15803d" }}>• Deliv: {b.summary.delivered}</span>
                            <span style={{ color: "#0284c7" }}>• Read: {b.summary.read}</span>
                            <span style={{ color: "#7c3aed" }}>• Replied: {b.summary.replied}</span>
                            {b.summary.failed > 0 && (
                              <span style={{ color: "#dc2626" }}>• Failed: {b.summary.failed}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Batch Detail Table */}
                  {(() => {
                    const batch = historyBatches.find((b) => b.id === selectedBatchId) || historyBatches[0];
                    if (!batch) return null;
                    const readNotRepliedPhones = batch.recipients
                      .filter((r) => r.deliveryStatus === "READ" && !r.replied)
                      .map((r) => r.phone);
                    const failedPhones = batch.recipients
                      .filter((r) => r.deliveryStatus === "FAILED")
                      .map((r) => r.phone);

                    return (
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
                        {/* Batch Funnel Summary + Follow-Up Actions */}
                        <div
                          style={{
                            padding: "0.85rem 1.1rem",
                            borderBottom: "1px solid #e2e8f0",
                            backgroundColor: "#ffffff",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "0.75rem",
                          }}
                        >
                          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", fontSize: "0.78rem", fontWeight: 700 }}>
                            <span style={{ color: "#0f172a" }}>Total: {batch.summary.total}</span>
                            <span style={{ color: "#15803d" }}>Delivered: {batch.summary.delivered}</span>
                            <span style={{ color: "#0284c7" }}>Read: {batch.summary.read}</span>
                            <span style={{ color: "#7c3aed" }}>Replied: {batch.summary.replied}</span>
                            <span style={{ color: "#b45309" }}>Read, No Reply: {batch.summary.readNotReplied}</span>
                            {batch.summary.failed > 0 && (
                              <span style={{ color: "#dc2626" }}>Failed: {batch.summary.failed}</span>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                            {readNotRepliedPhones.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPhones(new Set(readNotRepliedPhones));
                                  setModalTab("LEADS");
                                  setActionMode("CUSTOM_FOLLOWUP");
                                }}
                                style={{
                                  padding: "0.35rem 0.7rem",
                                  borderRadius: "0.4rem",
                                  border: "1px solid #bae6fd",
                                  backgroundColor: "#f0f9ff",
                                  color: "#0369a1",
                                  fontSize: "0.74rem",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                Follow up Read, No Reply ({readNotRepliedPhones.length})
                              </button>
                            )}
                            {failedPhones.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPhones(new Set(failedPhones));
                                  setModalTab("LEADS");
                                }}
                                style={{
                                  padding: "0.35rem 0.7rem",
                                  borderRadius: "0.4rem",
                                  border: "1px solid #fecaca",
                                  backgroundColor: "#fef2f2",
                                  color: "#b91c1c",
                                  fontSize: "0.74rem",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                Select Failed ({failedPhones.length})
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Recipients Table */}
                        <div style={{ flex: 1, overflowY: "auto", padding: "0.75rem 1.1rem" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #cbd5e1", color: "#64748b", textAlign: "left" }}>
                                <th style={{ padding: "0.45rem 0.5rem" }}>Customer</th>
                                <th style={{ padding: "0.45rem 0.5rem" }}>Delivery Status</th>
                                <th style={{ padding: "0.45rem 0.5rem" }}>Customer Reply</th>
                              </tr>
                            </thead>
                            <tbody>
                              {batch.recipients.map((rec, idx) => (
                                <tr
                                  key={`${rec.phone}-${idx}`}
                                  style={{ borderBottom: "1px solid #e2e8f0", backgroundColor: "#ffffff" }}
                                >
                                  <td style={{ padding: "0.55rem 0.5rem" }}>
                                    <div style={{ fontWeight: 700, color: "#0f172a" }}>{rec.name}</div>
                                    <div style={{ fontSize: "0.71rem", color: "#64748b" }}>{rec.phone}</div>
                                  </td>
                                  <td style={{ padding: "0.55rem 0.5rem" }}>
                                    {rec.deliveryStatus === "READ" ? (
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#0284c7", fontWeight: 700 }}>
                                        <CheckCheck size={14} /> Read
                                      </span>
                                    ) : rec.deliveryStatus === "DELIVERED" ? (
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#15803d", fontWeight: 700 }}>
                                        <CheckCheck size={14} /> Delivered
                                      </span>
                                    ) : rec.deliveryStatus === "FAILED" ? (
                                      <div>
                                        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#dc2626", fontWeight: 700 }}>
                                          <AlertCircle size={14} /> Failed
                                        </span>
                                        {rec.errorMessage && (
                                          <div style={{ fontSize: "0.69rem", color: "#b91c1c", marginTop: "0.1rem" }}>
                                            {rec.errorMessage}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "#64748b", fontWeight: 600 }}>
                                        <Check size={14} /> Sent
                                      </span>
                                    )}
                                  </td>
                                  <td style={{ padding: "0.55rem 0.5rem" }}>
                                    {rec.replied ? (
                                      <div>
                                        <div style={{ color: "#0f172a", fontWeight: 600 }}>
                                          {rec.replyText}
                                        </div>
                                        {rec.repliedAt && (
                                          <div style={{ fontSize: "0.69rem", color: "#64748b" }}>
                                            {formatDateTime(rec.repliedAt)}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span style={{ color: "#94a3b8" }}>No reply yet</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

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
                            display: "flex",
                            alignItems: "center",
                            justifyContent: isOutbound ? "flex-end" : "flex-start",
                            gap: "0.25rem",
                          }}
                        >
                          <span>
                            {isOutbound ? "You" : activeChatLead.displayName} • {formatDateTime(msg.createdAt)}
                          </span>
                          {isOutbound && msg.status && (
                            <span
                              style={{
                                fontWeight: 700,
                                color:
                                  msg.status.toUpperCase() === "READ"
                                    ? "#0284c7"
                                    : msg.status.toUpperCase() === "DELIVERED"
                                    ? "#15803d"
                                    : msg.status.toUpperCase() === "FAILED"
                                    ? "#dc2626"
                                    : "#64748b",
                              }}
                            >
                              • {msg.status.toUpperCase()}
                            </span>
                          )}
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
