"use client";

import { useState, useEffect } from "react";
import {
  LayoutTemplate,
  Plus,
  CheckCircle,
  Smartphone,
  Eye,
  Sparkles,
  Send,
  RefreshCw,
  AlertCircle,
  X,
  Bot,
  Globe,
  Tag,
  MessageSquare,
  HelpCircle,
  Save,
  Trash2,
  Upload,
  FileVideo,
} from "lucide-react";
import Link from "next/link";
import { useSessionView } from "@/components/AppShell";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import "../marketing.css";

interface WhatsAppTemplateItem {
  id: string;
  name: string;
  displayName: string | null;
  category: string;
  language: string;
  status: string;
  bodyText: string;
  headerType: string | null;
  headerText: string | null;
  footerText: string | null;
  variableCount: number;
  metaTemplateId: string | null;
  createdAt: string;
}

const DEFAULT_STARTER_TEMPLATES = [
  {
    id: "default-1",
    name: "hello_world",
    displayName: "Hello World (Meta Default)",
    category: "UTILITY",
    language: "en_US",
    status: "APPROVED",
    bodyText: "Welcome and congratulations! This message confirms that your WhatsApp Business account is active and connected.",
    headerType: "NONE",
    headerText: null,
    footerText: null,
    variableCount: 0,
    metaTemplateId: null,
    createdAt: new Date().toISOString(),
  },
];

export default function MarketingTemplateStudioPage() {
  const { selected } = useSessionView();
  const [templates, setTemplates] = useState<WhatsAppTemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTemplateName, setSelectedTemplateName] = useState<string>("hello_world");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Create Template Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newCategory, setNewCategory] = useState<"MARKETING" | "UTILITY">("MARKETING");
  const [newLanguage, setNewLanguage] = useState("en");
  const [newHeaderType, setNewHeaderType] = useState<"NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT">("NONE");
  const [newHeaderText, setNewHeaderText] = useState("");
  const [newHeaderHandle, setNewHeaderHandle] = useState("");
  const [sampleFileName, setSampleFileName] = useState<string | null>(null);
  const [uploadingSample, setUploadingSample] = useState(false);
  const [sampleUploadError, setSampleUploadError] = useState<string | null>(null);
  const [newBodyText, setNewBodyText] = useState("");
  const [newFooterText, setNewFooterText] = useState("");
  const [newExamples, setNewExamples] = useState("");
  const [newQuickReplyButtons, setNewQuickReplyButtons] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Delete Template Modal State
  const [deleteTarget, setDeleteTarget] = useState<WhatsAppTemplateItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [canRemoveLocally, setCanRemoveLocally] = useState(false);

  // Close modals on Escape key press
  useEscapeKey(() => setIsCreateModalOpen(false), isCreateModalOpen);
  useEscapeKey(() => {
    if (!deleting) setDeleteTarget(null);
  }, Boolean(deleteTarget));

  const fetchTemplates = async () => {
    if (!selected?.organizationId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/marketing/templates?organizationId=${selected.organizationId}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 0) {
        setTemplates(json.data);
        if (!json.data.some((t: any) => t.name === selectedTemplateName)) {
          setSelectedTemplateName(json.data[0].name);
        }
      } else {
        setTemplates(DEFAULT_STARTER_TEMPLATES);
      }
    } catch (e) {
      console.error(e);
      setTemplates(DEFAULT_STARTER_TEMPLATES);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, [selected?.organizationId]);

  // Handle Sync from Meta
  const handleSyncFromMeta = async () => {
    if (!selected?.organizationId) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/marketing/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SYNC_FROM_META",
          organizationId: selected.organizationId,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSyncMessage({
          type: "success",
          text: json.message || "Templates successfully synchronized from Meta!",
        });
        fetchTemplates();
      } else {
        setSyncMessage({
          type: "error",
          text: json.error || "Failed to sync templates from Meta.",
        });
      }
    } catch (err: any) {
      setSyncMessage({
        type: "error",
        text: err?.message || "Network error syncing with Meta API.",
      });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMessage(null), 8000);
    }
  };

  // Handle Sample Media Upload for Meta Template Approval
  const handleSampleMediaUpload = async (file: File | null) => {
    if (!file || !selected?.organizationId) return;
    setUploadingSample(true);
    setSampleUploadError(null);
    setCreateError(null);
    try {
      const formData = new FormData();
      formData.append("organizationId", selected.organizationId);
      formData.append("headerType", newHeaderType);
      formData.append("file", file);

      const res = await fetch("/api/marketing/templates/upload-sample", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSampleUploadError(json.error || "Failed to upload sample media to Meta.");
        setNewHeaderHandle("");
        setSampleFileName(null);
      } else {
        setNewHeaderHandle(json.headerHandle);
        setSampleFileName(json.filename || file.name);
      }
    } catch (err: any) {
      setSampleUploadError(err?.message || "Network error uploading sample media.");
      setNewHeaderHandle("");
      setSampleFileName(null);
    } finally {
      setUploadingSample(false);
    }
  };

  // Handle Submit Template for Meta Approval
  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newBodyText.trim() || !selected?.organizationId) return;

    setSubmitting(true);
    setCreateError(null);
    setCreateSuccess(null);

    const examplesArray = newExamples
      .split(",")
      .map((ex) => ex.trim())
      .filter(Boolean);

    try {
      const res = await fetch("/api/marketing/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_META_TEMPLATE",
          organizationId: selected.organizationId,
          name: newName.trim(),
          displayName: newDisplayName.trim() || undefined,
          category: newCategory,
          language: newLanguage,
          headerType: newHeaderType,
          headerText: newHeaderType === "TEXT" ? newHeaderText.trim() || undefined : undefined,
          headerHandle:
            newHeaderType === "IMAGE" || newHeaderType === "VIDEO" || newHeaderType === "DOCUMENT"
              ? newHeaderHandle || undefined
              : undefined,
          bodyText: newBodyText.trim(),
          footerText: newFooterText.trim() || undefined,
          exampleVariables: examplesArray,
          quickReplyButtons: newQuickReplyButtons.map((b) => b.trim()).filter(Boolean),
        }),
      });

      const json = await res.json();
      if (json.success) {
        setCreateSuccess("Template submitted successfully! Approval usually takes 2-5 minutes.");
        setTimeout(() => {
          setIsCreateModalOpen(false);
          setNewName("");
          setNewDisplayName("");
          setNewHeaderText("");
          setNewHeaderHandle("");
          setSampleFileName(null);
          setSampleUploadError(null);
          setNewBodyText("");
          setNewFooterText("");
          setNewExamples("");
          setNewQuickReplyButtons([]);
          setCreateSuccess(null);
          fetchTemplates();
        }, 1500);
      } else {
        setCreateError(json.error || "Failed to submit template to Meta.");
      }
    } catch (err: any) {
      setCreateError(err?.message || "Network exception during submission.");
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Save Template Directly to Local Catalog
  const handleSaveLocalTemplate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selected?.organizationId) return;
    if (!newName.trim() || !newBodyText.trim()) {
      setCreateError("Template Slug Name and Body Message Content are required.");
      return;
    }

    setSubmitting(true);
    setCreateError(null);
    setCreateSuccess(null);

    try {
      const res = await fetch("/api/marketing/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE_LOCAL",
          organizationId: selected.organizationId,
          name: newName.trim(),
          displayName: newDisplayName.trim() || undefined,
          category: newCategory,
          language: newLanguage,
          headerType: newHeaderType,
          headerText: newHeaderType === "TEXT" ? newHeaderText.trim() || undefined : undefined,
          headerHandle:
            newHeaderType === "IMAGE" || newHeaderType === "VIDEO" || newHeaderType === "DOCUMENT"
              ? newHeaderHandle || undefined
              : undefined,
          bodyText: newBodyText.trim(),
          footerText: newFooterText.trim() || undefined,
          quickReplyButtons: newQuickReplyButtons.map((b) => b.trim()).filter(Boolean),
          status: "APPROVED",
        }),
      });

      const json = await res.json();
      if (json.success) {
        setCreateSuccess("Template saved successfully to your catalog!");
        setTimeout(() => {
          setIsCreateModalOpen(false);
          setNewName("");
          setNewDisplayName("");
          setNewHeaderText("");
          setNewHeaderHandle("");
          setSampleFileName(null);
          setSampleUploadError(null);
          setNewBodyText("");
          setNewFooterText("");
          setNewExamples("");
          setNewQuickReplyButtons([]);
          setCreateSuccess(null);
          fetchTemplates();
        }, 1200);
      } else {
        setCreateError(json.error || "Failed to save template to catalog.");
      }
    } catch (err: any) {
      setCreateError(err?.message || "Network exception during save.");
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Delete Template (from Meta + Local DB, or Local DB only)
  const handleDeleteTemplate = async (localOnly = false) => {
    if (!deleteTarget || !selected?.organizationId) return;
    setDeleting(true);
    setDeleteError(null);
    setCanRemoveLocally(false);

    try {
      const res = await fetch("/api/marketing/templates", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: deleteTarget.id,
          organizationId: selected.organizationId,
          localOnly,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSyncMessage({
          type: "success",
          text: json.message || "Template deleted successfully.",
        });
        setDeleteTarget(null);
        await fetchTemplates();
        setTimeout(() => setSyncMessage(null), 8000);
      } else {
        setDeleteError(json.error || "Failed to delete template.");
        setCanRemoveLocally(Boolean(json.canRemoveLocally));
      }
    } catch (err: any) {
      setDeleteError(err?.message || "Network error while deleting template.");
    } finally {
      setDeleting(false);
    }
  };

  const active =
    templates.find((t) => t.name === selectedTemplateName) ||
    templates[0] ||
    DEFAULT_STARTER_TEMPLATES[0];

  const query = selected
    ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}`
    : "";

  return (
    <div style={{ maxWidth: "1280px", margin: "0 auto" }}>
      {/* Top Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "1.5rem",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
            WhatsApp Template Studio & Meta Approval Hub
          </h1>
          <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.875rem", color: "#64748b" }}>
            Design, submit, and auto-sync official WhatsApp Cloud API templates without opening Meta Business Manager.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          {/* 1-Click Sync from Meta */}
          <button
            onClick={handleSyncFromMeta}
            disabled={syncing}
            style={{
              padding: "0.5rem 0.95rem",
              borderRadius: "0.5rem",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#334155",
              fontSize: "0.85rem",
              fontWeight: 600,
              cursor: syncing ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              transition: "all 0.15s ease",
            }}
            title="Import all approved templates directly from your WhatsApp Business Account"
          >
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing Meta..." : "Sync from Meta"}
          </button>

          {/* Create & Submit Template */}
          <button
            onClick={() => setIsCreateModalOpen(true)}
            style={{
              padding: "0.5rem 1rem",
              borderRadius: "0.5rem",
              backgroundColor: "#16a34a",
              color: "#ffffff",
              fontSize: "0.85rem",
              fontWeight: 600,
              border: "none",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              boxShadow: "0 2px 4px rgba(22, 163, 74, 0.2)",
            }}
          >
            <Plus size={16} />
            Create Template
          </button>
        </div>
      </div>

      {/* Sync Status Banner */}
      {syncMessage && (
        <div
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "0.5rem",
            marginBottom: "1.25rem",
            fontSize: "0.85rem",
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            backgroundColor: syncMessage.type === "success" ? "#dcfce7" : "#fee2e2",
            color: syncMessage.type === "success" ? "#15803d" : "#b91c1c",
            border: `1px solid ${syncMessage.type === "success" ? "#bbf7d0" : "#fecaca"}`,
          }}
        >
          {syncMessage.type === "success" ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          <span>{syncMessage.text}</span>
        </div>
      )}

      {/* Main 2-Column Catalog & Smartphone Live Preview */}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "1.5rem" }}>
        {/* Left: Template Catalog */}
        <div
          style={{
            backgroundColor: "#ffffff",
            borderRadius: "0.75rem",
            border: "1px solid #e2e8f0",
            padding: "1.25rem",
            boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a" }}>
              Registered Templates ({templates.length})
            </h3>
            <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
              Active in Kalki BOS Broadcast Engine
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {templates.map((tpl) => {
              const isSelected = tpl.name === active.name;
              return (
                <div
                  key={`${tpl.name}-${tpl.language}`}
                  onClick={() => setSelectedTemplateName(tpl.name)}
                  style={{
                    padding: "1rem",
                    borderRadius: "0.5rem",
                    border: `1px solid ${isSelected ? "#16a34a" : "#e2e8f0"}`,
                    backgroundColor: isSelected ? "#f0fdf4" : "#f8fafc",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <code style={{ fontSize: "0.85rem", fontWeight: 700, color: isSelected ? "#15803d" : "#0f172a" }}>
                        {tpl.name}
                      </code>
                      <span
                        style={{
                          fontSize: "0.7rem",
                          color: "#64748b",
                          backgroundColor: "#ffffff",
                          padding: "0.1rem 0.4rem",
                          borderRadius: "0.25rem",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        {tpl.language}
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <span
                        style={{
                          padding: "0.15rem 0.45rem",
                          borderRadius: "0.25rem",
                          fontSize: "0.7rem",
                          fontWeight: 700,
                          backgroundColor:
                            tpl.status === "APPROVED"
                              ? "#dcfce7"
                              : tpl.status === "PENDING"
                              ? "#fef3c7"
                              : "#fee2e2",
                          color:
                            tpl.status === "APPROVED"
                              ? "#15803d"
                              : tpl.status === "PENDING"
                              ? "#b45309"
                              : "#b91c1c",
                        }}
                      >
                        {tpl.status}
                      </span>

                      {tpl.id !== "default-1" && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteError(null);
                            setCanRemoveLocally(false);
                            setDeleteTarget(tpl);
                          }}
                          title={`Delete ${tpl.name}`}
                          aria-label={`Delete template ${tpl.name}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: "0.25rem",
                            borderRadius: "0.35rem",
                            border: "1px solid transparent",
                            backgroundColor: "transparent",
                            color: "#94a3b8",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.color = "#dc2626";
                            e.currentTarget.style.backgroundColor = "#fee2e2";
                            e.currentTarget.style.borderColor = "#fecaca";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.color = "#94a3b8";
                            e.currentTarget.style.backgroundColor = "transparent";
                            e.currentTarget.style.borderColor = "transparent";
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <p
                    style={{
                      margin: "0 0 0.5rem 0",
                      fontSize: "0.8rem",
                      color: "#475569",
                      lineHeight: "1.4",
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {tpl.bodyText}
                  </p>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontSize: "0.72rem", color: "#64748b" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                      <Tag size={11} /> {tpl.category}
                    </span>
                    <span>•</span>
                    <span>Variables: {tpl.variableCount}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Smartphone Live Simulation Preview */}
        <div
          style={{
            backgroundColor: "#ffffff",
            borderRadius: "0.75rem",
            border: "1px solid #e2e8f0",
            padding: "1.25rem",
            boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem", width: "100%" }}>
            <Smartphone size={18} color="#16a34a" />
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "#0f172a" }}>
              Customer WhatsApp Device Preview
            </h3>
          </div>

          {/* Smartphone Frame */}
          <div
            style={{
              width: "290px",
              minHeight: "450px",
              backgroundColor: "#ece5dd",
              borderRadius: "2rem",
              border: "8px solid #1e293b",
              boxShadow: "0 10px 25px rgba(0,0,0,0.15)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Phone Top Notch */}
            <div style={{ backgroundColor: "#075e54", padding: "0.75rem 1rem", color: "#ffffff", display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <div style={{ width: "24px", height: "24px", borderRadius: "50%", backgroundColor: "#25d366", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "10px", fontWeight: "bold" }}>
                K
              </div>
              <div>
                <div style={{ fontSize: "0.8rem", fontWeight: 600 }}>Kalki BOS</div>
                <div style={{ fontSize: "0.6rem", opacity: 0.8 }}>Official Business Account</div>
              </div>
            </div>

            {/* Chat Body */}
            <div style={{ flex: 1, padding: "1rem", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
              <div
                style={{
                  backgroundColor: "#ffffff",
                  borderRadius: "0.5rem 0.5rem 0.5rem 0",
                  padding: "0.85rem",
                  fontSize: "0.825rem",
                  color: "#1e293b",
                  boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
                  lineHeight: "1.45",
                }}
              >
                {active.headerText && (
                  <div style={{ fontWeight: 700, fontSize: "0.85rem", marginBottom: "0.35rem", color: "#0f172a" }}>
                    {active.headerText}
                  </div>
                )}

                <div style={{ whiteSpace: "pre-wrap" }}>
                  {active.bodyText}
                </div>

                {active.footerText && (
                  <div style={{ fontSize: "0.68rem", color: "#94a3b8", marginTop: "0.4rem" }}>
                    {active.footerText}
                  </div>
                )}

                <div style={{ textAlign: "right", fontSize: "0.65rem", color: "#94a3b8", marginTop: "0.3rem" }}>
                  12:00 PM ✓✓
                </div>
              </div>

              {/* Quick Reply / CTA Buttons Preview */}
              {(() => {
                const buttonsComp = Array.isArray(active.components)
                  ? active.components.find((c: any) => String(c?.type || "").toUpperCase() === "BUTTONS")
                  : null;
                const btns = Array.isArray(buttonsComp?.buttons) ? buttonsComp.buttons : [];
                if (btns.length === 0) return null;
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", marginTop: "0.4rem" }}>
                    {btns.map((btn: any, idx: number) => (
                      <div
                        key={idx}
                        style={{
                          backgroundColor: "#ffffff",
                          borderRadius: "0.45rem",
                          padding: "0.5rem 0.75rem",
                          textAlign: "center",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          color: "#0284c7",
                          boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
                        }}
                      >
                        ↩ {btn?.text || "Button"}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Quick Action: Launch Broadcast with this Template */}
          <Link
            href={`/marketing/campaigns${query}&template=${active.name}`}
            style={{
              marginTop: "1.25rem",
              width: "290px",
              padding: "0.65rem 1rem",
              borderRadius: "0.5rem",
              backgroundColor: "#16a34a",
              color: "#ffffff",
              fontSize: "0.85rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.4rem",
              boxShadow: "0 2px 4px rgba(22, 163, 74, 0.25)",
              transition: "all 0.15s ease",
            }}
          >
            <Send size={14} />
            Broadcast with This Template →
          </Link>
        </div>
      </div>

      {/* =========================================================================
          CREATE & SUBMIT TEMPLATE MODAL (Direct to Meta)
          ========================================================================= */}
      {isCreateModalOpen && (
        <div className="kalki-modal-overlay" onClick={() => setIsCreateModalOpen(false)}>
          <div className="kalki-modal-content" style={{ maxWidth: "600px" }} onClick={(e) => e.stopPropagation()}>
            <div className="kalki-modal-header">
              <h3 className="kalki-modal-title">
                <Sparkles size={20} color="#16a34a" />
                Create WhatsApp Message Template
              </h3>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="kalki-modal-close-btn"
                title="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateTemplate} className="kalki-modal-form">
              <div className="kalki-modal-body">
                {/* Row: Template Name & Category */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div className="kalki-form-group">
                    <label className="kalki-form-label">Template Slug Name *</label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. pongal_special_blast"
                      className="kalki-form-input"
                    />
                    <span className="kalki-form-hint">Lowercase letters, numbers, underscores only.</span>
                  </div>

                  <div className="kalki-form-group">
                    <label className="kalki-form-label">Category *</label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as any)}
                      className="kalki-form-select"
                    >
                      <option value="MARKETING">Marketing (Discounts, Offers, Promotions)</option>
                      <option value="UTILITY">Utility (Receipts, Invoices, Alerts)</option>
                    </select>
                  </div>
                </div>

                {/* Language Selector */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Language *</label>
                  <select
                    value={newLanguage}
                    onChange={(e) => setNewLanguage(e.target.value)}
                    className="kalki-form-select"
                  >
                    <option value="en">en (English)</option>
                    <option value="en_US">en_US (English - US)</option>
                    <option value="en_GB">en_GB (English - UK)</option>
                    <option value="ta">ta (Tamil)</option>
                    <option value="hi">hi (Hindi)</option>
                  </select>
                </div>

                {/* Header Type & Optional Header Text */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Header Type</label>
                  <select
                    value={newHeaderType}
                    onChange={(e) => {
                      setNewHeaderType(e.target.value as any);
                      setNewHeaderHandle("");
                      setSampleFileName(null);
                      setSampleUploadError(null);
                    }}
                    className="kalki-form-select"
                  >
                    <option value="NONE">None</option>
                    <option value="TEXT">Text Header</option>
                    <option value="IMAGE">Poster / Image Header</option>
                    <option value="VIDEO">Video Header</option>
                    <option value="DOCUMENT">PDF Document Header</option>
                  </select>
                  {(newHeaderType === "IMAGE" || newHeaderType === "VIDEO" || newHeaderType === "DOCUMENT") && (
                    <div
                      style={{
                        marginTop: "0.55rem",
                        padding: "0.75rem",
                        borderRadius: "0.5rem",
                        border: "1px dashed #cbd5e1",
                        backgroundColor: "#f8fafc",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.5rem",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                          <FileVideo size={16} color="#0284c7" />
                          <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "#1e293b" }}>
                            Sample {newHeaderType === "IMAGE" ? "Image (JPG/PNG)" : newHeaderType === "VIDEO" ? "Video (MP4/3GP)" : "PDF Document"} for Meta Approval
                          </span>
                        </div>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.35rem",
                            padding: "0.38rem 0.7rem",
                            borderRadius: "0.4rem",
                            backgroundColor: uploadingSample ? "#e2e8f0" : "#0284c7",
                            color: uploadingSample ? "#64748b" : "#ffffff",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            cursor: uploadingSample ? "not-allowed" : "pointer",
                          }}
                        >
                          <Upload size={14} />
                          {uploadingSample
                            ? "Uploading to Meta..."
                            : sampleFileName
                            ? "Replace File"
                            : `Upload ${newHeaderType.toLowerCase()}`}
                          <input
                            type="file"
                            accept={
                              newHeaderType === "IMAGE"
                                ? "image/jpeg,image/png,image/webp"
                                : newHeaderType === "VIDEO"
                                ? "video/mp4,video/3gpp"
                                : "application/pdf"
                            }
                            disabled={uploadingSample}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              void handleSampleMediaUpload(file);
                              e.target.value = "";
                            }}
                            style={{ display: "none" }}
                          />
                        </label>
                      </div>

                      {sampleFileName && newHeaderHandle && (
                        <div
                          style={{
                            marginTop: "0.45rem",
                            display: "flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            fontSize: "0.78rem",
                            color: "#15803d",
                            fontWeight: 600,
                          }}
                        >
                          <CheckCircle size={14} />
                          <span>Uploaded: {sampleFileName} (ready for Meta approval)</span>
                        </div>
                      )}

                      {sampleUploadError && (
                        <div
                          style={{
                            marginTop: "0.45rem",
                            display: "flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            fontSize: "0.78rem",
                            color: "#b91c1c",
                          }}
                        >
                          <AlertCircle size={14} />
                          <span>{sampleUploadError}</span>
                        </div>
                      )}

                      <span className="kalki-form-hint" style={{ display: "block", marginTop: "0.35rem" }}>
                        Meta requires a sample {newHeaderType.toLowerCase()} (max {newHeaderType === "IMAGE" ? "5 MB" : newHeaderType === "VIDEO" ? "16 MB" : "100 MB"}) for template review. If already approved in Meta, you can skip uploading and click &quot;Save to Catalog&quot;.
                      </span>
                    </div>
                  )}
                </div>

                {newHeaderType === "TEXT" && (
                  <div className="kalki-form-group">
                    <label className="kalki-form-label">Header Title</label>
                    <input
                      type="text"
                      value={newHeaderText}
                      onChange={(e) => setNewHeaderText(e.target.value)}
                      placeholder="e.g. Exclusive Festive Celebration!"
                      className="kalki-form-input"
                    />
                  </div>
                )}

                {/* Body Message */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Body Message Content *</label>
                  <textarea
                    required
                    rows={4}
                    value={newBodyText}
                    onChange={(e) => setNewBodyText(e.target.value)}
                    placeholder="Hello {{1}}, celebrate with Kalki! Enjoy an exclusive {{2}} discount on your next visit."
                    className="kalki-form-textarea"
                  />
                  <span className="kalki-form-hint">
                    Use &#123;&#123;1&#125;&#125;, &#123;&#123;2&#125;&#125; for variable placeholders.
                  </span>
                </div>

                {/* Example Values for Meta */}
                {newBodyText.includes("{{") && (
                  <div className="kalki-form-group">
                    <label className="kalki-form-label">Sample Values for Variables *</label>
                    <input
                      type="text"
                      required
                      value={newExamples}
                      onChange={(e) => setNewExamples(e.target.value)}
                      placeholder="e.g. Prabhu, 20% OFF (comma-separated for {{1}}, {{2}})"
                      className="kalki-form-input"
                    />
                    <span className="kalki-form-hint">
                      Meta review requires sample values to test the message.
                    </span>
                  </div>
                )}

                {/* Footer Text */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Footer Note (Optional)</label>
                  <input
                    type="text"
                    value={newFooterText}
                    onChange={(e) => setNewFooterText(e.target.value)}
                    placeholder="e.g. Reply STOP to unsubscribe"
                    className="kalki-form-input"
                  />
                </div>

                {/* Quick Reply Buttons */}
                <div className="kalki-form-group">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: "0.35rem",
                    }}
                  >
                    <label className="kalki-form-label" style={{ marginBottom: 0 }}>
                      Quick Reply Buttons (Optional, max 3)
                    </label>
                    <button
                      type="button"
                      disabled={newQuickReplyButtons.length >= 3}
                      onClick={() => setNewQuickReplyButtons((prev) => [...prev, ""])}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        padding: "0.28rem 0.6rem",
                        borderRadius: "0.4rem",
                        border: "1px solid #cbd5e1",
                        backgroundColor: newQuickReplyButtons.length >= 3 ? "#f1f5f9" : "#ffffff",
                        color: newQuickReplyButtons.length >= 3 ? "#94a3b8" : "#0284c7",
                        fontSize: "0.76rem",
                        fontWeight: 600,
                        cursor: newQuickReplyButtons.length >= 3 ? "not-allowed" : "pointer",
                      }}
                    >
                      <Plus size={13} />
                      Add Button
                    </button>
                  </div>

                  {newQuickReplyButtons.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                      {newQuickReplyButtons.map((btnText, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.45rem",
                          }}
                        >
                          <input
                            type="text"
                            maxLength={25}
                            value={btnText}
                            onChange={(e) => {
                              const val = e.target.value;
                              setNewQuickReplyButtons((prev) =>
                                prev.map((item, i) => (i === idx ? val : item))
                              );
                            }}
                            placeholder={
                              idx === 0
                                ? "e.g. Tell Me More 😊"
                                : idx === 1
                                ? "e.g. See 55+ Dishes Menu"
                                : "e.g. Count Me In! 🎉"
                            }
                            className="kalki-form-input"
                            style={{ flex: 1 }}
                          />
                          <span
                            style={{
                              fontSize: "0.72rem",
                              color: btnText.length >= 25 ? "#b45309" : "#64748b",
                              minWidth: "34px",
                              textAlign: "right",
                            }}
                          >
                            {btnText.length}/25
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setNewQuickReplyButtons((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Remove button"
                            style={{
                              padding: "0.38rem",
                              borderRadius: "0.4rem",
                              border: "1px solid #fecaca",
                              backgroundColor: "#fef2f2",
                              color: "#dc2626",
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <span className="kalki-form-hint">
                    Customers tapping a Quick Reply button send that text into your Inbox and open the 24-hour free chat window.
                  </span>
                </div>

                {createError && (
                  <div className="kalki-alert-error">
                    <AlertCircle size={16} />
                    <span>{createError}</span>
                  </div>
                )}

                {createSuccess && (
                  <div className="kalki-alert-success">
                    <CheckCircle size={16} />
                    <span>{createSuccess}</span>
                  </div>
                )}
              </div>

              <div className="kalki-modal-footer">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="kalki-btn-secondary"
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveLocalTemplate}
                  disabled={submitting}
                  style={{
                    padding: "0.55rem 0.95rem",
                    borderRadius: "0.5rem",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#334155",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: submitting ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.4rem",
                    transition: "all 0.15s ease",
                  }}
                  title="Save directly into Kalki BOS Template Library without waiting for Meta review"
                >
                  <Save size={15} color="#0284c7" />
                  Save to Catalog
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="kalki-btn-primary"
                  title="Submit to Meta Cloud API for official approval"
                >
                  <Send size={15} />
                  {submitting ? "Submitting to Meta..." : "Submit for Meta Approval"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          DELETE TEMPLATE CONFIRMATION MODAL
          ========================================================================= */}
      {deleteTarget && (
        <div
          className="kalki-modal-overlay"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div
            className="kalki-modal-content"
            style={{ maxWidth: "460px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="kalki-modal-header">
              <h3 className="kalki-modal-title" style={{ color: "#b91c1c" }}>
                <Trash2 size={18} color="#dc2626" />
                Delete WhatsApp Template
              </h3>
              <button
                onClick={() => {
                  if (!deleting) setDeleteTarget(null);
                }}
                className="kalki-modal-close-btn"
                title="Close"
                disabled={deleting}
              >
                <X size={20} />
              </button>
            </div>

            <div className="kalki-modal-body">
              <p style={{ margin: "0 0 0.75rem 0", fontSize: "0.875rem", color: "#334155", lineHeight: 1.5 }}>
                Are you sure you want to delete{" "}
                <code
                  style={{
                    fontWeight: 700,
                    backgroundColor: "#f1f5f9",
                    padding: "0.1rem 0.35rem",
                    borderRadius: "0.25rem",
                    color: "#0f172a",
                  }}
                >
                  {deleteTarget.name}
                </code>{" "}
                ({deleteTarget.language}) — status{" "}
                <strong>{deleteTarget.status}</strong>?
              </p>

              {deleteTarget.metaTemplateId ? (
                <div
                  style={{
                    padding: "0.75rem",
                    borderRadius: "0.5rem",
                    backgroundColor: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    fontSize: "0.8rem",
                    lineHeight: 1.45,
                    marginBottom: "0.75rem",
                  }}
                >
                  This will permanently delete the template from both{" "}
                  <strong>Meta WhatsApp</strong> and <strong>Kalki BOS</strong>.
                  Meta enforces a <strong>30-day cooldown</strong> before you can
                  reuse the same template name.
                </div>
              ) : (
                <div
                  style={{
                    padding: "0.75rem",
                    borderRadius: "0.5rem",
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    color: "#475569",
                    fontSize: "0.8rem",
                    lineHeight: 1.45,
                    marginBottom: "0.75rem",
                  }}
                >
                  This template is stored locally in Kalki BOS and will be
                  removed from your template catalog.
                </div>
              )}

              {deleteError && (
                <div className="kalki-alert-error">
                  <AlertCircle size={16} />
                  <span>{deleteError}</span>
                </div>
              )}
            </div>

            <div className="kalki-modal-footer">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="kalki-btn-secondary"
                disabled={deleting}
              >
                Cancel
              </button>

              {canRemoveLocally && (
                <button
                  type="button"
                  onClick={() => handleDeleteTemplate(true)}
                  disabled={deleting}
                  style={{
                    padding: "0.55rem 0.95rem",
                    borderRadius: "0.5rem",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#334155",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: deleting ? "not-allowed" : "pointer",
                  }}
                >
                  {deleting ? "Removing..." : "Remove from Kalki BOS Only"}
                </button>
              )}

              <button
                type="button"
                onClick={() => handleDeleteTemplate(false)}
                disabled={deleting}
                style={{
                  padding: "0.55rem 1rem",
                  borderRadius: "0.5rem",
                  border: "none",
                  backgroundColor: "#dc2626",
                  color: "#ffffff",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  cursor: deleting ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                }}
              >
                <Trash2 size={14} />
                {deleting
                  ? "Deleting..."
                  : deleteTarget.metaTemplateId
                  ? "Delete from Meta & Kalki BOS"
                  : "Delete Template"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
