"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useSessionView } from "@/components/AppShell";
import {
  MessageSquare,
  Search,
  Send,
  User,
  RefreshCw,
  Phone,
  Clock,
  CheckCheck,
  Check,
  AlertCircle,
  Paperclip,
  X,
} from "lucide-react";

interface ChatMessage {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  status: string;
  messageType: string;
  content: string;
  mediaUrl?: string | null;
  senderNumber: string;
  recipientNumber: string;
  metaMessageId?: string;
  createdAt: string;
  customerName?: string | null;
  customerPhone?: string | null;
  vendorName?: string | null;
  metadata?: any;
}

interface GroupedThread {
  contactKey: string;
  contactPhone: string;
  contactName: string;
  latestMessage: ChatMessage;
  messageCount: number;
  hasInbound: boolean;
  lastInboundAt?: string | null;
}

const THREADS_PAGE_SIZE = 40;
const MESSAGES_PAGE_SIZE = 50;
const HISTORY_WINDOW_DAYS = 180; // 6 months

interface WhatsAppTemplateItem {
  id: string;
  name: string;
  displayName?: string | null;
  category: string;
  language: string;
  status: string;
  bodyText: string;
  headerText?: string | null;
  footerText?: string | null;
  variableCount: number;
}

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

function getTemplateVarCount(tpl: WhatsAppTemplateItem | null): number {
  if (!tpl) return 0;
  let maxIdx = tpl.variableCount || 0;
  const matches = (tpl.bodyText || "").matchAll(/\{\{(\d+)\}\}/g);
  for (const m of matches) {
    const idx = Number(m[1]);
    if (idx > maxIdx) maxIdx = idx;
  }
  return maxIdx;
}

function renderTemplatePreview(tpl: WhatsAppTemplateItem | null, params: string[]): string {
  if (!tpl) return "";
  return (tpl.bodyText || "").replace(/\{\{(\d+)\}\}/g, (_, numStr) => {
    const idx = Number(numStr) - 1;
    const val = params[idx]?.trim();
    return val ? val : `{{${numStr}}}`;
  });
}

export default function MarketingInboxPage() {
  const { selected } = useSessionView();
  const [threads, setThreads] = useState<GroupedThread[]>([]);
  const [threadsHasMore, setThreadsHasMore] = useState(false);
  const [loadingMoreThreads, setLoadingMoreThreads] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [threadFilter, setThreadFilter] = useState<"all" | "inbound">("all");
  const [selectedContactKey, setSelectedContactKey] = useState<string | null>(null);

  const [activeMessages, setActiveMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [messagesHasMore, setMessagesHasMore] = useState(false);

  const [replyText, setReplyText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<WhatsAppTemplateItem[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const [forceTemplateMode, setForceTemplateMode] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shouldScrollToBottomRef = useRef<boolean>(true);
  const activeContactPhoneRef = useRef<string | null>(null);

  // Debounce search input for server-side 6-month search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchTemplates = async () => {
    if (!selected?.organizationId) return;
    setTemplatesLoading(true);
    try {
      const res = await fetch(`/api/marketing/templates?organizationId=${selected.organizationId}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const approved = json.data.filter((t: WhatsAppTemplateItem) => (t.status || "").toUpperCase() === "APPROVED");
        setTemplates(approved);
        if (approved.length > 0 && !selectedTemplateId) {
          setSelectedTemplateId(approved[0].id);
        }
      }
    } catch (e) {
      console.error("[Fetch Templates Error]:", e);
    } finally {
      setTemplatesLoading(false);
    }
  };

  const buildThreadsUrl = (offset: number) => {
    const params = new URLSearchParams({
      organizationId: selected!.organizationId,
      mode: "threads",
      days: String(HISTORY_WINDOW_DAYS),
      limit: String(THREADS_PAGE_SIZE),
      offset: String(offset),
      filter: threadFilter,
    });
    if (debouncedSearch) params.set("search", debouncedSearch);
    return `/api/settings/whatsapp/communications?${params.toString()}`;
  };

  const fetchThreads = async (mode: "reset" | "more" | "poll" = "reset") => {
    if (!selected?.organizationId) return;
    if (mode === "more") setLoadingMoreThreads(true);
    try {
      const offset = mode === "more" ? threads.length : 0;
      const res = await fetch(buildThreadsUrl(offset));
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const incoming: GroupedThread[] = json.data;
        setNowMs(Date.now());
        if (mode === "reset") {
          setThreads(incoming);
          setThreadsHasMore(Boolean(json.hasMore));
        } else if (mode === "more") {
          setThreads((prev) => {
            const map = new Map(prev.map((t) => [t.contactKey, t]));
            for (const item of incoming) map.set(item.contactKey, item);
            return Array.from(map.values()).sort(
              (a, b) =>
                new Date(b.latestMessage.createdAt).getTime() -
                new Date(a.latestMessage.createdAt).getTime()
            );
          });
          setThreadsHasMore(Boolean(json.hasMore));
        } else {
          // Poll: merge updated top page without wiping scrolled pages
          setThreads((prev) => {
            const map = new Map(prev.map((t) => [t.contactKey, t]));
            for (const item of incoming) map.set(item.contactKey, item);
            return Array.from(map.values()).sort(
              (a, b) =>
                new Date(b.latestMessage.createdAt).getTime() -
                new Date(a.latestMessage.createdAt).getTime()
            );
          });
        }
      }
    } catch (e) {
      console.error("[Fetch Threads Error]:", e);
    } finally {
      setLoading(false);
      setLoadingMoreThreads(false);
    }
  };

  const fetchActiveMessages = async (
    phone: string,
    opts: { appendOlder?: boolean; silent?: boolean } = {}
  ) => {
    if (!selected?.organizationId || !phone) return;
    const { appendOlder = false, silent = false } = opts;

    if (appendOlder) {
      setLoadingOlderMessages(true);
      shouldScrollToBottomRef.current = false;
    } else if (!silent) {
      setMessagesLoading(true);
      shouldScrollToBottomRef.current = true;
    }

    try {
      const offset = appendOlder ? activeMessages.filter((m) => !m.id.startsWith("temp-")).length : 0;
      const params = new URLSearchParams({
        organizationId: selected.organizationId,
        phone,
        days: String(HISTORY_WINDOW_DAYS),
        limit: String(MESSAGES_PAGE_SIZE),
        offset: String(offset),
      });
      const res = await fetch(`/api/settings/whatsapp/communications?${params.toString()}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const fetchedChrono = [...json.data].reverse();
        if (appendOlder) {
          setActiveMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.id));
            const olderUnique = fetchedChrono.filter((m) => !existingIds.has(m.id));
            return [...olderUnique, ...prev].sort(
              (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            );
          });
          setMessagesHasMore(Boolean(json.hasMore));
        } else if (silent) {
          // Preserve older loaded pages while updating latest messages
          setActiveMessages((prev) => {
            const byId = new Map(prev.filter((m) => !m.id.startsWith("temp-")).map((m) => [m.id, m]));
            for (const m of fetchedChrono) byId.set(m.id, m);
            const merged = Array.from(byId.values()).sort(
              (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            );
            if (merged.length > prev.length) {
              shouldScrollToBottomRef.current = true;
            }
            return merged;
          });
        } else {
          setActiveMessages(fetchedChrono);
          setMessagesHasMore(Boolean(json.hasMore));
        }
      }
    } catch (e) {
      console.error("[Fetch Thread Messages Error]:", e);
    } finally {
      setMessagesLoading(false);
      setLoadingOlderMessages(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, [selected?.organizationId]);

  useEffect(() => {
    setLoading(true);
    fetchThreads("reset");
  }, [selected?.organizationId, debouncedSearch, threadFilter]);

  useEffect(() => {
    const interval = setInterval(() => {
      fetchThreads("poll");
      if (activeContactPhoneRef.current) {
        fetchActiveMessages(activeContactPhoneRef.current, { silent: true });
      }
    }, 6000);
    const clockInterval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      clearInterval(interval);
      clearInterval(clockInterval);
    };
  }, [selected?.organizationId, debouncedSearch, threadFilter]);

  // Handle URL query params or initial selection
  useEffect(() => {
    if (threads.length === 0) return;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const targetPhone = params.get("phone");
      if (targetPhone) {
        const clean = targetPhone.replace(/\D/g, "").slice(-10);
        const match = threads.find((t) => t.contactKey.includes(clean));
        if (match) {
          setSelectedContactKey(match.contactKey);
          return;
        }
      }
    }
    if (!selectedContactKey || !threads.some((t) => t.contactKey === selectedContactKey)) {
      setSelectedContactKey(threads[0].contactKey);
    }
  }, [threads, selectedContactKey]);

  // Active Thread
  const activeThread = useMemo(() => {
    if (!selectedContactKey) return threads[0] || null;
    return threads.find((t) => t.contactKey === selectedContactKey) || threads[0] || null;
  }, [threads, selectedContactKey]);

  // Fetch full history for selected thread
  useEffect(() => {
    const phone = activeThread?.contactPhone || null;
    activeContactPhoneRef.current = phone;
    if (!phone) {
      setActiveMessages([]);
      setMessagesHasMore(false);
      return;
    }
    fetchActiveMessages(phone, { appendOlder: false, silent: false });
  }, [activeThread?.contactKey, selected?.organizationId]);

  // 24-hour WhatsApp Customer Service Window status for activeThread
  const windowInfo = useMemo(() => {
    if (!activeThread?.lastInboundAt) {
      return { isOpen: false, remainingLabel: null, reason: "No inbound reply received yet" };
    }
    const elapsed = nowMs - new Date(activeThread.lastInboundAt).getTime();
    if (elapsed >= WINDOW_24H_MS) {
      return { isOpen: false, remainingLabel: null, reason: "Last customer reply was over 24 hours ago" };
    }
    const remainingMs = Math.max(0, WINDOW_24H_MS - elapsed);
    const hrs = Math.floor(remainingMs / (60 * 60 * 1000));
    const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
    return {
      isOpen: true,
      remainingLabel: `${hrs}h ${mins}m left`,
      reason: null,
    };
  }, [activeThread?.lastInboundAt, nowMs]);

  const selectedTemplate = useMemo(() => {
    return templates.find((t) => t.id === selectedTemplateId) || templates[0] || null;
  }, [templates, selectedTemplateId]);

  const templateVarCount = useMemo(() => getTemplateVarCount(selectedTemplate), [selectedTemplate]);

  useEffect(() => {
    setForceTemplateMode(false);
    setSendError(null);
    setSendSuccess(null);
  }, [selectedContactKey]);

  useEffect(() => {
    setTemplateParams((prev) => Array.from({ length: templateVarCount }, (_, i) => prev[i] || ""));
  }, [selectedTemplate?.id, templateVarCount]);

  // Scroll to bottom when switching threads or new messages arrive (not when loading older messages)
  useEffect(() => {
    if (activeMessages.length && shouldScrollToBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeMessages.length, selectedContactKey]);

  // Handle Reply Submission
  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || (!replyText.trim() && !selectedFile) || !selected?.organizationId) return;

    const messageText = replyText.trim();
    const attachment = selectedFile;
    const destinationPhone = activeThread.contactPhone;

    setSending(true);
    setSendSuccess(null);
    setSendError(null);

    // Optimistic UI update
    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      direction: "OUTBOUND",
      status: "SENT",
      messageType: attachment
        ? attachment.type.startsWith("image/")
          ? "image"
          : attachment.type.startsWith("audio/")
          ? "audio"
          : attachment.type.startsWith("video/")
          ? "video"
          : "document"
        : "text",
      content: messageText || (attachment ? attachment.name : ""),
      senderNumber: "Kalki",
      recipientNumber: destinationPhone,
      createdAt: new Date().toISOString(),
    };
    shouldScrollToBottomRef.current = true;
    setActiveMessages((prev) => [...prev, optimisticMsg]);
    setReplyText("");
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";

    try {
      let res: Response;
      if (attachment) {
        const formData = new FormData();
        formData.append("organizationId", selected.organizationId);
        formData.append("to", destinationPhone);
        if (messageText) formData.append("text", messageText);
        formData.append("file", attachment);
        res = await fetch("/api/settings/whatsapp/communications", {
          method: "POST",
          body: formData,
        });
      } else {
        res = await fetch("/api/settings/whatsapp/communications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: selected.organizationId,
            to: destinationPhone,
            text: messageText,
          }),
        });
      }

      const json = await res.json();
      if (json.success) {
        setSendSuccess(attachment ? "Attachment sent!" : "Reply sent!");
        setTimeout(() => setSendSuccess(null), 3000);
        fetchThreads("poll");
        fetchActiveMessages(destinationPhone, { silent: true });
      } else {
        setSendError(json.error || "Failed to deliver WhatsApp message.");
      }
    } catch (err: any) {
      setSendError(err?.message || "Network exception sending reply.");
    } finally {
      setSending(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  // Handle Approved Template Submission (when 24h window is closed or user chooses template)
  const handleSendTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !selectedTemplate || !selected?.organizationId) return;

    const destinationPhone = activeThread.contactPhone;
    const paramsToSend = templateParams.slice(0, templateVarCount).map((p) => p.trim());
    if (templateVarCount > 0 && paramsToSend.some((p) => !p)) {
      setSendError(`Please fill in all ${templateVarCount} template variable(s).`);
      return;
    }

    setSending(true);
    setSendSuccess(null);
    setSendError(null);

    const previewText = renderTemplatePreview(selectedTemplate, paramsToSend);
    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      direction: "OUTBOUND",
      status: "SENT",
      messageType: "template",
      content: `[Template: ${selectedTemplate.name}] ${previewText}`,
      senderNumber: "Kalki",
      recipientNumber: destinationPhone,
      createdAt: new Date().toISOString(),
    };
    shouldScrollToBottomRef.current = true;
    setActiveMessages((prev) => [...prev, optimisticMsg]);

    try {
      const res = await fetch("/api/settings/whatsapp/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          to: destinationPhone,
          templateName: selectedTemplate.name,
          templateLanguage: selectedTemplate.language,
          templateParams: paramsToSend,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSendSuccess(`Template "${selectedTemplate.displayName || selectedTemplate.name}" sent!`);
        setTimeout(() => setSendSuccess(null), 4000);
        setTemplateParams(Array.from({ length: templateVarCount }, () => ""));
        setForceTemplateMode(false);
        fetchThreads("poll");
        fetchActiveMessages(destinationPhone, { silent: true });
      } else {
        setSendError(json.error || "Failed to send WhatsApp template.");
      }
    } catch (err: any) {
      setSendError(err?.message || "Network exception sending template.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      style={{
        maxWidth: "1380px",
        margin: "0 auto",
        height: "100%",
        minHeight: "360px",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "0.85rem",
          flexShrink: 0,
        }}
      >
        <div>
          <h1 style={{ fontSize: "1.4rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
            Two-Way WhatsApp Inbox
          </h1>
          <p style={{ margin: "0.2rem 0 0 0", fontSize: "0.825rem", color: "#64748b" }}>
            Real-time chat desk for customer service, order inquiries, and broadcast replies.
          </p>
        </div>
        <button
          onClick={() => {
            fetchThreads("reset");
            if (activeThread?.contactPhone) {
              fetchActiveMessages(activeThread.contactPhone, { silent: false });
            }
          }}
          style={{
            padding: "0.45rem 0.85rem",
            borderRadius: "0.5rem",
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            color: "#475569",
            fontSize: "0.825rem",
            fontWeight: 600,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "0.4rem",
            transition: "all 0.15s ease",
          }}
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          Refresh Inbox
        </button>
      </div>

      {/* Main Split View Container */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          backgroundColor: "#ffffff",
          borderRadius: "0.875rem",
          border: "1px solid #e2e8f0",
          boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.05)",
          display: "grid",
          gridTemplateColumns: "340px 1fr",
          overflow: "hidden",
        }}
      >
        {/* =========================================================================
            LEFT COLUMN: Grouped Contact Threads List
           ========================================================================= */}
        <div
          style={{
            borderRight: "1px solid #e2e8f0",
            display: "flex",
            flexDirection: "column",
            backgroundColor: "#f8fafc",
            minHeight: 0,
            height: "100%",
          }}
        >
          {/* Search Bar & Filter Tabs */}
          <div style={{ padding: "0.75rem 1rem", borderBottom: "1px solid #e2e8f0", flexShrink: 0, display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "#94a3b8",
                }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 6-month history..."
                style={{
                  width: "100%",
                  padding: "0.45rem 0.75rem 0.45rem 2rem",
                  borderRadius: "0.5rem",
                  border: "1px solid #cbd5e1",
                  fontSize: "0.825rem",
                  outline: "none",
                  boxSizing: "border-box",
                  backgroundColor: "#ffffff",
                }}
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
              <div style={{ display: "flex", gap: "0.35rem" }}>
                {(["all", "inbound"] as const).map((tab) => {
                  const active = threadFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setThreadFilter(tab)}
                      style={{
                        padding: "0.24rem 0.6rem",
                        borderRadius: "999px",
                        border: `1px solid ${active ? "#0284c7" : "#cbd5e1"}`,
                        backgroundColor: active ? "#e0f2fe" : "#ffffff",
                        color: active ? "#0369a1" : "#475569",
                        fontSize: "0.72rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {tab === "all" ? "All Chats" : "Customer Replies"}
                    </button>
                  );
                })}
              </div>
              <span style={{ fontSize: "0.68rem", color: "#94a3b8", fontWeight: 500 }}>
                Last 6 months
              </span>
            </div>
          </div>

          {/* Contact Threads List Items */}
          <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
            {loading && threads.length === 0 ? (
              <div style={{ padding: "2.5rem 1rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                Loading conversations...
              </div>
            ) : threads.length === 0 ? (
              <div style={{ padding: "2.5rem 1rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                No conversations found.
              </div>
            ) : (
              <>
                {threads.map((thread) => {
                  const isSelected = activeThread?.contactKey === thread.contactKey;
                  const latest = thread.latestMessage;
                  const isLatestInbound = latest.direction === "INBOUND";

                  return (
                    <div
                      key={thread.contactKey}
                      onClick={() => {
                        setSelectedContactKey(thread.contactKey);
                        setSendError(null);
                        setSendSuccess(null);
                      }}
                      style={{
                        padding: "0.85rem 1rem",
                        borderBottom: "1px solid #f1f5f9",
                        backgroundColor: isSelected ? "#e0f2fe" : "#ffffff",
                        borderLeft: isSelected ? "3px solid #0284c7" : "3px solid transparent",
                        cursor: "pointer",
                        transition: "background-color 0.12s ease",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "0.25rem",
                        }}
                      >
                        <span
                          style={{
                            fontWeight: isSelected ? 700 : 600,
                            fontSize: "0.875rem",
                            color: "#0f172a",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            maxWidth: "190px",
                          }}
                        >
                          {thread.contactName}
                        </span>
                        <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>
                          {new Date(latest.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                        <span
                          style={{
                            fontSize: "0.65rem",
                            fontWeight: 700,
                            padding: "0.1rem 0.35rem",
                            borderRadius: "0.25rem",
                            backgroundColor: isLatestInbound ? "#22c55e" : "#3b82f6",
                            color: "#ffffff",
                            flexShrink: 0,
                          }}
                        >
                          {isLatestInbound ? "IN" : "OUT"}
                        </span>
                        <p
                          style={{
                            margin: 0,
                            fontSize: "0.775rem",
                            color: "#64748b",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            flex: 1,
                          }}
                        >
                          {latest.content || "<Empty / Media>"}
                        </p>
                      </div>
                    </div>
                  );
                })}
                {threadsHasMore && (
                  <div style={{ padding: "0.75rem 1rem", textAlign: "center", borderTop: "1px solid #f1f5f9" }}>
                    <button
                      type="button"
                      disabled={loadingMoreThreads}
                      onClick={() => fetchThreads("more")}
                      style={{
                        width: "100%",
                        padding: "0.45rem 0.75rem",
                        borderRadius: "0.45rem",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        color: "#334155",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        cursor: loadingMoreThreads ? "wait" : "pointer",
                      }}
                    >
                      {loadingMoreThreads ? "Loading..." : "Load more conversations"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* =========================================================================
            RIGHT COLUMN: Full Active Conversation History & Pinned Reply Bar
           ========================================================================= */}
        {activeThread ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              height: "100%",
              minHeight: 0,
              backgroundColor: "#ffffff",
              overflow: "hidden",
            }}
          >
            {/* Thread Header */}
            <div
              style={{
                padding: "0.85rem 1.25rem",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                backgroundColor: "#f8fafc",
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    backgroundColor: "#e2e8f0",
                    color: "#0f172a",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: "0.9rem",
                  }}
                >
                  {activeThread.contactName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "#0f172a" }}>
                    {activeThread.contactName}
                  </h3>
                  <div style={{ fontSize: "0.75rem", color: "#64748b", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <Phone size={11} />
                    <span>+{activeThread.contactPhone.replace(/\D/g, "")}</span>
                    <span>• {Math.max(activeThread.messageCount, activeMessages.length)} messages</span>
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <span
                  style={{
                    fontSize: "0.7rem",
                    fontWeight: 600,
                    padding: "0.22rem 0.6rem",
                    borderRadius: "1rem",
                    backgroundColor: windowInfo.isOpen ? "#dcfce7" : "#fef3c7",
                    color: windowInfo.isOpen ? "#15803d" : "#92400e",
                    border: `1px solid ${windowInfo.isOpen ? "#bbf7d0" : "#fde68a"}`,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                  }}
                >
                  <Clock size={11} />
                  {windowInfo.isOpen
                    ? `24h Window Open • Free (${windowInfo.remainingLabel})`
                    : "24h Window Closed • Template Required"}
                </span>
              </div>
            </div>

            {/* Chat Body (Full Message Stream) */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                padding: "1.25rem 1.5rem",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "0.75rem",
                backgroundColor: "#fcfdfe",
              }}
            >
              {messagesHasMore && (
                <div style={{ display: "flex", justifyContent: "center", marginBottom: "0.25rem" }}>
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={() =>
                      activeThread?.contactPhone &&
                      fetchActiveMessages(activeThread.contactPhone, { appendOlder: true })
                    }
                    style={{
                      padding: "0.35rem 0.85rem",
                      borderRadius: "999px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#334155",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      cursor: loadingOlderMessages ? "wait" : "pointer",
                    }}
                  >
                    {loadingOlderMessages ? "Loading older messages..." : "Load older messages"}
                  </button>
                </div>
              )}

              {messagesLoading && activeMessages.length === 0 ? (
                <div style={{ padding: "2rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                  Loading conversation history...
                </div>
              ) : (
                activeMessages.map((msg, index) => {
                const isInbound = msg.direction === "INBOUND";
                const isFailed = !isInbound && (msg.status || "").toUpperCase() === "FAILED";
                const deliveryErr = msg.metadata?.delivery_error;
                const failReason = isFailed
                  ? deliveryErr?.error_data?.details ||
                    deliveryErr?.message ||
                    deliveryErr?.title ||
                    "Delivery failed (rejected by Meta)"
                  : null;

                return (
                  <div
                    key={msg.id || index}
                    style={{
                      alignSelf: isInbound ? "flex-start" : "flex-end",
                      maxWidth: "70%",
                      backgroundColor: isInbound
                        ? "#f0fdf4"
                        : isFailed
                        ? "#fef2f2"
                        : "#eff6ff",
                      border: `1px solid ${
                        isInbound ? "#bbf7d0" : isFailed ? "#fecaca" : "#bfdbfe"
                      }`,
                      borderRadius: isInbound ? "1rem 1rem 1rem 0.25rem" : "1rem 1rem 0.25rem 1rem",
                      padding: "0.75rem 1rem",
                      boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.25rem",
                    }}
                  >
                    {/* Message Bubble Content */}
                    {msg.mediaUrl && selected?.organizationId && (() => {
                      const mediaSrc = msg.mediaUrl.startsWith("http")
                        ? msg.mediaUrl
                        : `/api/settings/whatsapp/media/${encodeURIComponent(msg.mediaUrl)}?organizationId=${encodeURIComponent(selected.organizationId)}`;

                      if (msg.messageType === "image" || msg.messageType === "sticker") {
                        return (
                          <img
                            src={mediaSrc}
                            alt={msg.content || "WhatsApp media"}
                            onClick={() => window.open(mediaSrc, "_blank")}
                            style={{
                              maxWidth: "100%",
                              maxHeight: "280px",
                              borderRadius: "0.5rem",
                              objectFit: "contain",
                              cursor: "pointer",
                              marginBottom: "0.25rem",
                            }}
                          />
                        );
                      }
                      if (msg.messageType === "audio") {
                        return (
                          <audio
                            controls
                            preload="metadata"
                            src={mediaSrc}
                            style={{ maxWidth: "260px", height: "36px", marginBottom: "0.2rem" }}
                          />
                        );
                      }
                      if (msg.messageType === "video") {
                        return (
                          <video
                            controls
                            preload="metadata"
                            src={mediaSrc}
                            style={{
                              maxWidth: "100%",
                              maxHeight: "260px",
                              borderRadius: "0.5rem",
                              marginBottom: "0.25rem",
                            }}
                          />
                        );
                      }
                      if (msg.messageType === "document") {
                        return (
                          <a
                            href={mediaSrc}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontSize: "0.825rem",
                              color: "#1d4ed8",
                              textDecoration: "underline",
                              fontWeight: 500,
                              marginBottom: "0.15rem",
                            }}
                          >
                            📄 {msg.content || "Download Document"}
                          </a>
                        );
                      }
                      return null;
                    })()}
                    {!(
                      msg.mediaUrl &&
                      ((msg.messageType === "image" && msg.content === "[Image]") ||
                        (msg.messageType === "sticker" && msg.content === "[Sticker]") ||
                        (msg.messageType === "audio" && msg.content === "[Audio/Voice Note]") ||
                        (msg.messageType === "video" && msg.content === "[Video]") ||
                        msg.messageType === "document")
                    ) && (
                      <div
                        style={{
                          fontSize: "0.875rem",
                          color: "#1e293b",
                          lineHeight: "1.45",
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        {msg.content}
                      </div>
                    )}

                    {/* Metadata & Status */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: "0.35rem",
                        fontSize: "0.685rem",
                        color: "#94a3b8",
                        marginTop: "0.15rem",
                      }}
                    >
                      <span>
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {!isInbound && (
                        <span
                          title={failReason || msg.status}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.2rem",
                            color: isFailed ? "#dc2626" : undefined,
                            fontWeight: isFailed ? 600 : undefined,
                          }}
                        >
                          {isFailed ? (
                            <>
                              <AlertCircle size={13} color="#dc2626" />
                              <span>Failed</span>
                            </>
                          ) : msg.status === "READ" ? (
                            <CheckCheck size={13} color="#2563eb" />
                          ) : msg.status === "DELIVERED" ? (
                            <CheckCheck size={13} color="#64748b" />
                          ) : (
                            <Check size={13} color="#64748b" />
                          )}
                        </span>
                      )}
                    </div>
                    {failReason && (
                      <div
                        style={{
                          marginTop: "0.2rem",
                          padding: "0.3rem 0.5rem",
                          borderRadius: "0.35rem",
                          backgroundColor: "#fee2e2",
                          color: "#991b1b",
                          fontSize: "0.71rem",
                          lineHeight: 1.35,
                        }}
                      >
                        ⚠ {failReason}
                      </div>
                    )}
                  </div>
                );
              })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Pinned Reply Form */}
            <form
              onSubmit={!windowInfo.isOpen || forceTemplateMode ? handleSendTemplate : handleSendReply}
              style={{
                flexShrink: 0,
                padding: "0.85rem 1.25rem",
                borderTop: "1px solid #e2e8f0",
                backgroundColor: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: "0.5rem",
              }}
            >
              {/* 24h Window Status Banner */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  padding: "0.35rem 0.65rem",
                  borderRadius: "0.4rem",
                  backgroundColor: windowInfo.isOpen ? "#f0fdf4" : "#fffbeb",
                  border: `1px solid ${windowInfo.isOpen ? "#bbf7d0" : "#fde68a"}`,
                  fontSize: "0.75rem",
                  color: windowInfo.isOpen ? "#166534" : "#92400e",
                }}
              >
                <span>
                  {windowInfo.isOpen
                    ? `✓ 24h customer window open (${windowInfo.remainingLabel}) — free-form replies are free of cost.`
                    : `⚠ 24h window closed (${windowInfo.reason}). Select an approved template to start or re-open the chat.`}
                </span>
                {windowInfo.isOpen && (
                  <button
                    type="button"
                    onClick={() => setForceTemplateMode((v) => !v)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#1d4ed8",
                      fontWeight: 600,
                      fontSize: "0.74rem",
                      cursor: "pointer",
                      padding: 0,
                      flexShrink: 0,
                      textDecoration: "underline",
                    }}
                  >
                    {forceTemplateMode ? "Back to Free-form" : "Use Template"}
                  </button>
                )}
              </div>

              {sendSuccess && (
                <div
                  style={{
                    padding: "0.35rem 0.65rem",
                    borderRadius: "0.375rem",
                    backgroundColor: "#dcfce7",
                    color: "#15803d",
                    fontSize: "0.75rem",
                    fontWeight: 500,
                  }}
                >
                  ✓ {sendSuccess}
                </div>
              )}
              {sendError && (
                <div
                  style={{
                    padding: "0.35rem 0.65rem",
                    borderRadius: "0.375rem",
                    backgroundColor: "#fee2e2",
                    color: "#991b1b",
                    fontSize: "0.75rem",
                    fontWeight: 500,
                  }}
                >
                  ⚠ {sendError}
                </div>
              )}

              {!windowInfo.isOpen || forceTemplateMode ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {templatesLoading ? (
                    <div style={{ fontSize: "0.8rem", color: "#64748b", padding: "0.25rem 0" }}>
                      Loading approved WhatsApp templates...
                    </div>
                  ) : templates.length === 0 ? (
                    <div
                      style={{
                        padding: "0.6rem 0.8rem",
                        borderRadius: "0.5rem",
                        backgroundColor: "#ffffff",
                        border: "1px solid #e2e8f0",
                        fontSize: "0.8rem",
                        color: "#475569",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span>No approved WhatsApp templates found. Sync or create one in Template Studio.</span>
                      <a
                        href="/marketing/templates"
                        style={{ color: "#2563eb", fontWeight: 600, textDecoration: "underline" }}
                      >
                        Open Template Studio
                      </a>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", gap: "0.65rem", alignItems: "center" }}>
                        <select
                          value={selectedTemplate?.id || ""}
                          onChange={(e) => setSelectedTemplateId(e.target.value)}
                          disabled={sending}
                          style={{
                            flex: 1,
                            padding: "0.55rem 0.75rem",
                            borderRadius: "0.5rem",
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#ffffff",
                            color: "#0f172a",
                            fontSize: "0.84rem",
                            fontWeight: 500,
                            outline: "none",
                          }}
                        >
                          {templates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.displayName || tpl.name} ({tpl.category} • {tpl.language})
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={sending || !selectedTemplate}
                          style={{
                            padding: "0.58rem 1.15rem",
                            borderRadius: "0.5rem",
                            border: "none",
                            backgroundColor: sending || !selectedTemplate ? "#94a3b8" : "#2563eb",
                            color: "#ffffff",
                            fontWeight: 600,
                            fontSize: "0.84rem",
                            cursor: sending || !selectedTemplate ? "not-allowed" : "pointer",
                            display: "flex",
                            alignItems: "center",
                            gap: "0.45rem",
                            flexShrink: 0,
                          }}
                        >
                          <Send size={14} />
                          {sending ? "Sending..." : "Send Template"}
                        </button>
                      </div>

                      {templateVarCount > 0 && (
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                            gap: "0.45rem",
                          }}
                        >
                          {Array.from({ length: templateVarCount }).map((_, idx) => (
                            <input
                              key={idx}
                              type="text"
                              required
                              value={templateParams[idx] || ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTemplateParams((prev) => {
                                  const next = [...prev];
                                  next[idx] = val;
                                  return next;
                                });
                              }}
                              placeholder={`Variable {{${idx + 1}}}`}
                              disabled={sending}
                              style={{
                                padding: "0.45rem 0.65rem",
                                borderRadius: "0.4rem",
                                border: "1px solid #cbd5e1",
                                backgroundColor: "#ffffff",
                                color: "#0f172a",
                                fontSize: "0.8rem",
                                outline: "none",
                              }}
                            />
                          ))}
                        </div>
                      )}

                      {selectedTemplate && (
                        <div
                          style={{
                            padding: "0.5rem 0.75rem",
                            borderRadius: "0.45rem",
                            backgroundColor: "#ffffff",
                            border: "1px solid #e2e8f0",
                            fontSize: "0.78rem",
                            color: "#334155",
                            whiteSpace: "pre-wrap",
                            lineHeight: 1.4,
                            maxHeight: "90px",
                            overflowY: "auto",
                          }}
                        >
                          <span style={{ fontWeight: 600, color: "#64748b", marginRight: "0.35rem" }}>
                            Preview:
                          </span>
                          {renderTemplatePreview(selectedTemplate, templateParams)}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
                  {selectedFile && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        padding: "0.4rem 0.7rem",
                        borderRadius: "0.4rem",
                        backgroundColor: "#eff6ff",
                        border: "1px solid #bfdbfe",
                        fontSize: "0.78rem",
                        color: "#1e40af",
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        📎 {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        title="Remove attachment"
                        style={{
                          background: "none",
                          border: "none",
                          cursor: "pointer",
                          color: "#64748b",
                          display: "flex",
                          alignItems: "center",
                          padding: 0,
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: "0.65rem", alignItems: "center" }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,audio/*,video/*"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setSelectedFile(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach image, audio, video, or document"
                      style={{
                        padding: "0.65rem 0.75rem",
                        borderRadius: "0.5rem",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        color: selectedFile ? "#2563eb" : "#475569",
                        cursor: sending ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Paperclip size={16} />
                    </button>
                    <input
                      ref={inputRef}
                      type="text"
                      required={!selectedFile}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        selectedFile
                          ? `Add a caption for ${selectedFile.name} (optional)...`
                          : `Type a reply to ${activeThread.contactName} (+${activeThread.contactPhone.replace(/\D/g, "")})...`
                      }
                      disabled={sending}
                      style={{
                        flex: 1,
                        padding: "0.65rem 0.95rem",
                        borderRadius: "0.5rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.875rem",
                        outline: "none",
                        backgroundColor: "#ffffff",
                        color: "#0f172a",
                        boxSizing: "border-box",
                      }}
                    />
                    <button
                      type="submit"
                      disabled={sending || (!replyText.trim() && !selectedFile)}
                      style={{
                        padding: "0.65rem 1.25rem",
                        borderRadius: "0.5rem",
                        border: "none",
                        backgroundColor:
                          sending || (!replyText.trim() && !selectedFile) ? "#94a3b8" : "#16a34a",
                        color: "#ffffff",
                        fontWeight: 600,
                        fontSize: "0.875rem",
                        cursor:
                          sending || (!replyText.trim() && !selectedFile) ? "not-allowed" : "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        flexShrink: 0,
                        transition: "all 0.15s ease",
                      }}
                    >
                      <Send size={15} />
                      {sending ? "Sending..." : "Reply"}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#94a3b8",
              fontSize: "0.9rem",
            }}
          >
            Select a conversation on the left to view messages and reply.
          </div>
        )}
      </div>
    </div>
  );
}
