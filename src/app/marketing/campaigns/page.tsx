"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSessionView } from "@/components/AppShell";
import {
  launchMarketingCampaign,
  previewCampaignAudienceCount,
} from "@/domains/marketing/campaignService";
import {
  CAMPAIGN_AUDIENCE_OPTIONS,
  CUSTOM_SEGMENT_PREFIX,
  normalizeAudienceType,
  type CampaignAudienceType,
} from "@/domains/marketing/audienceTypes";
import {
  formatSegmentRuleSummary,
  type MarketingSegmentDTO,
} from "@/domains/marketing/segmentTypes";
import {
  buildDefaultBindings,
  extractTemplateSchema,
  resolveParamBindings,
  type TemplateParamBinding,
  type TemplateParamSource,
} from "@/domains/marketing/templateParams";
import {
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  X,
  TrendingUp,
  DollarSign,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Eye,
  Check,
  Zap,
  Search,
  Filter,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Image as ImageIcon,
  Video,
  Upload,
} from "lucide-react";
import CampaignDetailDrawer from "@/components/marketing/CampaignDetailDrawer";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import "../marketing.css";

interface CampaignItem {
  id: string;
  name: string;
  channel: string;
  templateName: string;
  templateLanguage: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  conversions72hCount: number;
  conversions72hRevenue: string;
  conversions7dCount: number;
  conversions7dRevenue: string;
  conversions30dCount: number;
  conversions30dRevenue: string;
  estimatedApiCost: string;
  totalAttributedRevenue: string;
  roiPercentage: string;
  launchedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export default function MarketingCampaignsPage() {
  const { selected } = useSessionView();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [availableTemplates, setAvailableTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  // Filter & Pagination States
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"NEWEST" | "OLDEST" | "REVENUE" | "COST" | "ROI">("NEWEST");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Deletion state
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Modal State for Launch Campaign
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [templateSelectionMode, setTemplateSelectionMode] = useState<"SELECT" | "CUSTOM">("SELECT");
  const [templateName, setTemplateName] = useState("hello_world");
  const [customTemplateName, setCustomTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en_US");
  const [templateVariables, setTemplateVariables] = useState("");
  const [paramBindings, setParamBindings] = useState<TemplateParamBinding[]>([]);
  const [saveAsTemplateDefault, setSaveAsTemplateDefault] = useState(true);
  const [testPhone, setTestPhone] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [waStatus, setWaStatus] = useState<{
    metaStatus?: {
      connected: boolean;
      displayPhoneNumber?: string;
      verifiedName?: string;
      qualityRating?: string;
      messagingLimitTier?: string;
      messagingLimitLabel?: string;
      error?: string;
    };
    wallet?: {
      baselineAmount: number | null;
      baselineUpdatedAt: string | null;
      spendSinceBaseline: number;
      estimatedRemaining: number | null;
      hasPaymentError131042: boolean;
    };
    billingUrl?: string;
  } | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walletAction, setWalletAction] = useState<"TOP_UP" | "SET_BALANCE">("TOP_UP");
  const [walletAmountInput, setWalletAmountInput] = useState("");
  const [savingWallet, setSavingWallet] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [audienceType, setAudienceType] = useState<CampaignAudienceType>("ALL_CUSTOMERS");
  const [customSegments, setCustomSegments] = useState<MarketingSegmentDTO[]>([]);
  const [customPhones, setCustomPhones] = useState("");
  const [excludeRecentlyMessaged, setExcludeRecentlyMessaged] = useState(false);
  const [audiencePreviewCount, setAudiencePreviewCount] = useState<number | null>(null);
  const [loadingAudienceCount, setLoadingAudienceCount] = useState(false);
  const [headerMediaType, setHeaderMediaType] = useState<"NONE" | "IMAGE" | "VIDEO" | "DOCUMENT">("NONE");
  const [headerMediaId, setHeaderMediaId] = useState<string | null>(null);
  const [headerMediaFilename, setHeaderMediaFilename] = useState<string | null>(null);
  const [headerMediaUrl, setHeaderMediaUrl] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaUploadError, setMediaUploadError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchSuccess, setLaunchSuccess] = useState<string | null>(null);

  // Close modal on Escape key press
  useEscapeKey(() => setIsModalOpen(false), isModalOpen);
  // Close detail drawer on Escape key press (when modal is not open)
  useEscapeKey(() => setSelectedCampaignId(null), !!selectedCampaignId && !isModalOpen);

  const fetchCampaigns = async () => {
    if (!selected?.organizationId) return;
    setLoading(true);
    try {
      const locParam = selected.locationId ? `&locationId=${selected.locationId}` : "";
      const res = await fetch(`/api/marketing/campaigns?organizationId=${selected.organizationId}${locParam}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setCampaigns(json.data);
      }
    } catch (e) {
      console.error("[Fetch Campaigns Error]:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCampaign = async (e: React.MouseEvent, campaign: CampaignItem) => {
    e.stopPropagation();
    const confirmed = window.confirm(
      `Are you sure you want to delete campaign "${campaign.name}"?\n\nThis will remove the campaign record and its associated audience log.`
    );
    if (!confirmed) return;

    setDeletingId(campaign.id);
    try {
      const res = await fetch(`/api/marketing/campaigns/${campaign.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        if (selectedCampaignId === campaign.id) {
          setSelectedCampaignId(null);
        }
        await fetchCampaigns();
      } else {
        alert(data.error || "Failed to delete campaign");
      }
    } catch (err: any) {
      alert(err?.message || "Failed to delete campaign");
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleCampaignStatus = async (
    e: React.MouseEvent,
    campaign: CampaignItem,
    action: "PAUSE" | "RESUME"
  ) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/marketing/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchCampaigns();
      } else {
        alert(data.error || `Failed to ${action.toLowerCase()} campaign`);
      }
    } catch (err: any) {
      alert(err?.message || "Failed to update campaign status");
    }
  };

  const handleUploadCampaignMedia = async (file: File) => {
    if (!selected?.organizationId) return;
    setUploadingMedia(true);
    setMediaUploadError(null);
    try {
      const form = new FormData();
      form.append("organizationId", selected.organizationId);
      form.append("file", file);

      const res = await fetch("/api/marketing/campaigns/upload-media", {
        method: "POST",
        body: form,
      });
      const json = await res.json();
      if (json.success && json.mediaId) {
        setHeaderMediaId(json.mediaId);
        setHeaderMediaType(json.headerMediaType);
        setHeaderMediaFilename(json.filename || file.name);
      } else {
        setMediaUploadError(json.error || "Failed to upload media to Meta WhatsApp.");
      }
    } catch (err: any) {
      setMediaUploadError(err?.message || "Network error uploading media.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const fetchAvailableTemplates = async () => {
    if (!selected?.organizationId) return;
    try {
      const res = await fetch(`/api/marketing/templates?organizationId=${selected.organizationId}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 0) {
        setAvailableTemplates(json.data);
        if (!templateName || templateName === "hello_world") {
          const first = json.data[0];
          setTemplateName(first.name);
          setTemplateLanguage(first.language || "en");
          if (first.headerType && ["IMAGE", "VIDEO", "DOCUMENT"].includes(first.headerType)) {
            setHeaderMediaType(first.headerType);
          } else {
            setHeaderMediaType("NONE");
          }
          const schema = extractTemplateSchema(first);
          setParamBindings(buildDefaultBindings(schema, first.defaultParamMapping));
        }
      }
    } catch (e) {
      console.error("[Fetch Templates Error]:", e);
    }
  };

  const fetchWaStatus = async () => {
    if (!selected?.organizationId) return;
    try {
      const res = await fetch(`/api/marketing/whatsapp-status?organizationId=${selected.organizationId}`);
      const json = await res.json();
      if (json.success && json.data) {
        setWaStatus(json.data);
      }
    } catch (e) {
      console.error("[Fetch WA Status Error]:", e);
    }
  };

  const handleSaveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected?.organizationId) return;
    const numeric = Number(walletAmountInput);
    if (!Number.isFinite(numeric) || numeric < 0 || (walletAction === "TOP_UP" && numeric <= 0)) {
      setWalletError("Please enter a valid positive amount.");
      return;
    }

    setSavingWallet(true);
    setWalletError(null);
    try {
      const res = await fetch("/api/marketing/whatsapp-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          action: walletAction,
          amount: numeric,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setWalletModalOpen(false);
        setWalletAmountInput("");
        await fetchWaStatus();
      } else {
        setWalletError(json.error || "Failed to update balance.");
      }
    } catch (err: any) {
      setWalletError(err?.message || "Network error updating balance.");
    } finally {
      setSavingWallet(false);
    }
  };

  const fetchCustomSegments = async () => {
    if (!selected?.organizationId) return;
    try {
      const locParam = selected.locationId ? `&locationId=${selected.locationId}` : "";
      const res = await fetch(
        `/api/marketing/segments?organizationId=${selected.organizationId}${locParam}`
      );
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setCustomSegments(json.data);
      }
    } catch (e) {
      console.error("[Fetch Custom Segments Error]:", e);
    }
  };

  useEffect(() => {
    fetchCampaigns();
    fetchAvailableTemplates();
    fetchWaStatus();
    fetchCustomSegments();
  }, [selected?.organizationId, selected?.locationId]);

  // Consume one-shot deep-link query params (?segment, ?exclude7Days, ?template, ?viewId)
  // and strip them from the URL so refreshing (F5) does not re-open the modal or drawer.
  useEffect(() => {
    const segmentParam = searchParams.get("segment");
    const excludeParam = searchParams.get("exclude7Days");
    const templateParam = searchParams.get("template");
    const viewIdParam = searchParams.get("viewId");

    if (!segmentParam && !excludeParam && !templateParam && !viewIdParam) return;

    if (segmentParam) {
      setAudienceType(normalizeAudienceType(segmentParam));
      setExcludeRecentlyMessaged(excludeParam === "true");
      setIsModalOpen(true);
    }

    if (templateParam) {
      setTemplateName(templateParam);
      setIsModalOpen(true);
    }

    if (viewIdParam) {
      setSelectedCampaignId(viewIdParam);
    }

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("segment");
    nextParams.delete("exclude7Days");
    nextParams.delete("template");
    nextParams.delete("viewId");
    const nextQuery = nextParams.toString();
    router.replace(`${pathname}${nextQuery ? `?${nextQuery}` : ""}`, { scroll: false });
  }, [searchParams, pathname, router]);

  // Live recipient count preview whenever modal audience settings change
  useEffect(() => {
    if (!isModalOpen || !selected?.organizationId) return;
    let cancelled = false;

    const customList =
      audienceType === "CUSTOM_LIST"
        ? customPhones
            .split(/[\n,]+/)
            .map((p) => p.trim())
            .filter(Boolean)
        : undefined;

    setLoadingAudienceCount(true);
    const timer = setTimeout(() => {
      previewCampaignAudienceCount({
        organizationId: selected.organizationId,
        locationId: selected.locationId || null,
        audienceType,
        customNumbers: customList,
        excludeMessagedInDays:
          excludeRecentlyMessaged && audienceType !== "CUSTOM_LIST" ? 7 : null,
      })
        .then((res) => {
          if (!cancelled && res.success) {
            setAudiencePreviewCount(res.count);
          }
        })
        .catch(() => {
          if (!cancelled) setAudiencePreviewCount(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingAudienceCount(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isModalOpen,
    selected?.organizationId,
    selected?.locationId,
    audienceType,
    customPhones,
    excludeRecentlyMessaged,
  ]);

  // Auto-refresh live progress while any campaign is actively dispatching
  useEffect(() => {
    const hasRunning = campaigns.some((c) => c.status === "RUNNING");
    if (!hasRunning || !selected?.organizationId) return;

    const timer = setInterval(async () => {
      try {
        const locParam = selected.locationId ? `&locationId=${selected.locationId}` : "";
        const res = await fetch(`/api/marketing/campaigns?organizationId=${selected.organizationId}${locParam}`);
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setCampaigns(json.data);
        }
      } catch {
        // silent background poll
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [campaigns, selected?.organizationId, selected?.locationId]);

  // Aggregate Executive ROI Header Metrics
  const totalMarketingSpend = campaigns.reduce(
    (acc, c) => acc + Number(c.estimatedApiCost || 0),
    0
  );

  const totalAttributedRevenue = campaigns.reduce(
    (acc, c) => acc + Number(c.totalAttributedRevenue || 0),
    0
  );

  const blendedRoi =
    totalMarketingSpend > 0
      ? (((totalAttributedRevenue - totalMarketingSpend) / totalMarketingSpend) * 100).toFixed(2)
      : "0.00";

  const selectedTemplate =
    templateSelectionMode === "SELECT"
      ? availableTemplates.find((t) => t.name === templateName && t.language === templateLanguage) ||
        availableTemplates.find((t) => t.name === templateName) ||
        null
      : null;

  const selectedTemplateSchema = selectedTemplate ? extractTemplateSchema(selectedTemplate) : null;

  const handleSendTestMessage = async () => {
    const effectiveTemplate = (
      templateSelectionMode === "CUSTOM" ? customTemplateName : templateName
    ).trim();

    if (!selected?.organizationId || !effectiveTemplate) return;
    if (!testPhone.trim() || testPhone.trim().replace(/\D/g, "").length < 10) {
      setTestFeedback({ ok: false, message: "Enter a valid 10+ digit test phone number." });
      return;
    }

    setSendingTest(true);
    setTestFeedback(null);
    try {
      const customVars = templateVariables
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);

      const res = await fetch("/api/marketing/campaigns/send-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId || null,
          testPhone: testPhone.trim(),
          templateName: effectiveTemplate,
          templateLanguage,
          paramMappings:
            selectedTemplateSchema && selectedTemplateSchema.slots.length > 0
              ? paramBindings
              : undefined,
          templateParams: templateSelectionMode === "CUSTOM" ? customVars : undefined,
          headerMediaType: headerMediaType !== "NONE" ? headerMediaType : null,
          headerMediaId: headerMediaType !== "NONE" ? headerMediaId : null,
          headerMediaUrl:
            headerMediaType !== "NONE" && headerMediaUrl.trim() ? headerMediaUrl.trim() : null,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setTestFeedback({ ok: true, message: json.message || "Test message sent!" });
      } else {
        setTestFeedback({ ok: false, message: json.error || "Failed to send test message." });
      }
    } catch (err: any) {
      setTestFeedback({ ok: false, message: err?.message || "Network error sending test." });
    } finally {
      setSendingTest(false);
    }
  };

  // Handle Form Submission invoking Server Action
  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveTemplate = (
      templateSelectionMode === "CUSTOM" ? customTemplateName : templateName
    ).trim();

    if (!name.trim() || !effectiveTemplate || !selected?.organizationId) return;

    setLaunching(true);
    setLaunchError(null);
    setLaunchSuccess(null);

    const phones = customPhones
      .split(/[\n,]/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 10);

    const slotCount = selectedTemplateSchema?.slots.length ?? 0;
    const customVars = templateVariables
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);

    if (selectedTemplateSchema && slotCount > 0) {
      for (const slot of selectedTemplateSchema.slots) {
        const b = paramBindings.find(
          (item) =>
            item.component === slot.component &&
            item.slot === slot.slot &&
            (slot.component !== "BUTTON" || item.buttonIndex === slot.buttonIndex)
        );
        if (!b || (b.source === "static" && !b.value?.trim())) {
          setLaunchError(`Please provide a value or CRM mapping for ${slot.label}.`);
          setLaunching(false);
          return;
        }
      }
    }

    const effectiveMediaType = headerMediaType !== "NONE" ? headerMediaType : null;
    if (effectiveMediaType && !headerMediaId && !headerMediaUrl.trim()) {
      setLaunchError(`Please upload a ${effectiveMediaType.toLowerCase()} file or provide a public HTTPS URL for the template header.`);
      setLaunching(false);
      return;
    }

    const legacyPreviewParams =
      selectedTemplateSchema && slotCount > 0
        ? resolveParamBindings(paramBindings, {
            customerName: "{{name}}",
            locationName: selected.locationName || undefined,
          }).bodyParams
        : customVars;

    try {
      if (saveAsTemplateDefault && selectedTemplate?.id && selectedTemplateSchema && slotCount > 0) {
        void fetch("/api/marketing/templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: selected.organizationId,
            action: "SAVE_PARAM_MAPPING",
            templateId: selectedTemplate.id,
            defaultParamMapping: paramBindings,
          }),
        });
      }

      const result = await launchMarketingCampaign({
        organizationId: selected.organizationId,
        locationId: selected.locationId || null,
        name: name.trim(),
        templateName: effectiveTemplate,
        templateLanguage,
        channel: "WHATSAPP",
        audienceType,
        customNumbers: audienceType === "CUSTOM_LIST" ? phones : undefined,
        excludeMessagedInDays:
          excludeRecentlyMessaged && audienceType !== "CUSTOM_LIST" ? 7 : null,
        templateParams: legacyPreviewParams.length > 0 ? legacyPreviewParams : undefined,
        paramMappings:
          selectedTemplateSchema && slotCount > 0 ? paramBindings : undefined,
        headerMediaType: effectiveMediaType,
        headerMediaId: effectiveMediaType ? headerMediaId : null,
        headerMediaUrl: effectiveMediaType && headerMediaUrl.trim() ? headerMediaUrl.trim() : null,
      });

      if (result.success) {
        setLaunchSuccess(
          `Campaign queued for ${result.totalRecipients || 0} recipients! Dispatching in background batches.`
        );
        setTimeout(() => {
          setIsModalOpen(false);
          setName("");
          setCustomPhones("");
          setHeaderMediaType("NONE");
          setHeaderMediaId(null);
          setHeaderMediaFilename(null);
          setHeaderMediaUrl("");
          if (selectedTemplateSchema) {
            setParamBindings(buildDefaultBindings(selectedTemplateSchema, selectedTemplate?.defaultParamMapping));
          } else {
            setParamBindings([]);
          }
          setTemplateVariables("");
          setTestFeedback(null);
          setMediaUploadError(null);
          setLaunchSuccess(null);
          fetchCampaigns();
          fetchWaStatus();
        }, 1200);
      } else {
        setLaunchError(result.error || "Failed to launch campaign.");
      }
    } catch (err: any) {
      setLaunchError(err?.message || "Execution exception occurred during dispatch.");
    } finally {
      setLaunching(false);
    }
  };

  const formatCurrency = (val: number | string) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(num);
  };

  // Filter, Search, and Sort Logic
  const filteredCampaigns = campaigns.filter((camp) => {
    // 1. Text Search (matches name, template, or channel)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = camp.name?.toLowerCase().includes(q);
      const matchTemplate = camp.templateName?.toLowerCase().includes(q);
      const matchStatus = camp.status?.toLowerCase().includes(q);
      if (!matchName && !matchTemplate && !matchStatus) return false;
    }

    // 2. Status Filter
    if (statusFilter !== "ALL" && camp.status !== statusFilter) {
      return false;
    }

    // 3. Date / Time Filter
    if (dateFilter !== "ALL" && camp.createdAt) {
      const campDate = new Date(camp.createdAt);
      const now = new Date();
      if (dateFilter === "TODAY") {
        if (
          campDate.getDate() !== now.getDate() ||
          campDate.getMonth() !== now.getMonth() ||
          campDate.getFullYear() !== now.getFullYear()
        ) {
          return false;
        }
      } else if (dateFilter === "LAST_7D") {
        const diffDays = (now.getTime() - campDate.getTime()) / (1000 * 3600 * 24);
        if (diffDays > 7) return false;
      } else if (dateFilter === "LAST_30D") {
        const diffDays = (now.getTime() - campDate.getTime()) / (1000 * 3600 * 24);
        if (diffDays > 30) return false;
      }
    }

    return true;
  });

  // Sorting
  const sortedCampaigns = [...filteredCampaigns].sort((a, b) => {
    if (sortBy === "NEWEST") {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sortBy === "OLDEST") {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    if (sortBy === "REVENUE") {
      return Number(b.totalAttributedRevenue || 0) - Number(a.totalAttributedRevenue || 0);
    }
    if (sortBy === "COST") {
      return Number(b.estimatedApiCost || 0) - Number(a.estimatedApiCost || 0);
    }
    if (sortBy === "ROI") {
      return Number(b.roiPercentage || 0) - Number(a.roiPercentage || 0);
    }
    return 0;
  });

  // Pagination (10 per page)
  const totalPages = Math.ceil(sortedCampaigns.length / pageSize) || 1;
  const validCurrentPage = Math.min(Math.max(currentPage, 1), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const paginatedCampaigns = sortedCampaigns.slice(startIndex, startIndex + pageSize);

  // Helper for pagination page numbers [1, 2, 3...]
  const pageNumbers: number[] = [];
  for (let i = 1; i <= totalPages; i++) {
    pageNumbers.push(i);
  }

  return (
    <div className="marketing-container">
      {/* 1. Header & Actions */}
      <div className="marketing-header">
        <div>
          <h1 className="marketing-header-title">Executive Campaign Dashboard</h1>
          <p className="marketing-header-subtitle">
            Closed-loop multi-channel attribution and POS conversion ROI modeling.
          </p>
        </div>
        <div className="marketing-header-actions">
          <button
            onClick={fetchCampaigns}
            className="kalki-btn-secondary"
            title="Refresh Ledger"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={() => setIsModalOpen(true)}
            className="kalki-btn-primary"
          >
            <Plus size={16} />
            Launch Campaign
          </button>
        </div>
      </div>

      {/* 2. Global ROI Header (Compact Kalki BUI Horizontal KPI Strip) */}
      <div className="marketing-kpi-grid">
        {/* KPI 1: Total Marketing Spend */}
        <div className="marketing-kpi-card">
          <div className="marketing-kpi-icon-wrap marketing-kpi-icon-spend">
            <DollarSign size={17} />
          </div>
          <div className="marketing-kpi-card-body">
            <span className="marketing-kpi-title">Total Marketing Spend</span>
            <div className="marketing-kpi-value-row">
              <span className="marketing-kpi-value">{formatCurrency(totalMarketingSpend)}</span>
            </div>
            <div className="marketing-kpi-meta" title="Aggregated Meta WhatsApp API template fees">
              <span>Meta WhatsApp API fees</span>
            </div>
          </div>
        </div>

        {/* KPI 2: Total Attributed Revenue */}
        <div className="marketing-kpi-card">
          <div className="marketing-kpi-icon-wrap marketing-kpi-icon-revenue">
            <TrendingUp size={17} />
          </div>
          <div className="marketing-kpi-card-body">
            <span className="marketing-kpi-title">Total Attributed Revenue</span>
            <div className="marketing-kpi-value-row">
              <span className="marketing-kpi-value">{formatCurrency(totalAttributedRevenue)}</span>
            </div>
            <div className="marketing-kpi-meta">
              <span style={{ color: "#16a34a", fontWeight: 600 }}>Closed-Loop POS</span>
              <span>· 72h / 7d / 30d</span>
            </div>
          </div>
        </div>

        {/* KPI 3: Blended ROI % */}
        <div className="marketing-kpi-card">
          <div className="marketing-kpi-icon-wrap marketing-kpi-icon-roi">
            <ArrowUpRight size={17} />
          </div>
          <div className="marketing-kpi-card-body">
            <span className="marketing-kpi-title">Blended Marketing ROI</span>
            <div className="marketing-kpi-value-row">
              <span
                className="marketing-kpi-value"
                style={{ color: Number(blendedRoi) >= 0 ? "#7c3aed" : "#ef4444" }}
              >
                {Number(blendedRoi) > 0 ? `+${blendedRoi}%` : `${blendedRoi}%`}
              </span>
            </div>
            <div className="marketing-kpi-meta">
              <span>Net return on WhatsApp broadcasts</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2B. Meta Account Tier, Quality & Prepaid Wallet Tracker (Compact Strip) */}
      {waStatus && (
        <div
          className="card"
          style={{
            marginBottom: "0.75rem",
            padding: "0.55rem 0.95rem",
            borderRadius: "0.6rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            border: waStatus.wallet?.hasPaymentError131042
              ? "1px solid #fca5a5"
              : "1px solid #e2e8f0",
            background: waStatus.wallet?.hasPaymentError131042 ? "#fef2f2" : "#ffffff",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                Meta Limit:
              </span>
              <span style={{ fontSize: "0.88rem", fontWeight: 800, color: "#0f172a" }}>
                {waStatus.metaStatus?.connected
                  ? waStatus.metaStatus.messagingLimitLabel || "Connected"
                  : "Not Connected"}
              </span>
              {waStatus.metaStatus?.qualityRating && (
                <span
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    padding: "0.1rem 0.42rem",
                    borderRadius: "999px",
                    background:
                      waStatus.metaStatus.qualityRating === "GREEN"
                        ? "#dcfce7"
                        : waStatus.metaStatus.qualityRating === "YELLOW"
                        ? "#fef3c7"
                        : "#fee2e2",
                    color:
                      waStatus.metaStatus.qualityRating === "GREEN"
                        ? "#15803d"
                        : waStatus.metaStatus.qualityRating === "YELLOW"
                        ? "#b45309"
                        : "#b91c1c",
                  }}
                >
                  Quality: {waStatus.metaStatus.qualityRating}
                </span>
              )}
              {waStatus.metaStatus?.displayPhoneNumber && (
                <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                  · {waStatus.metaStatus.verifiedName ? `${waStatus.metaStatus.verifiedName} · ` : ""}
                  {waStatus.metaStatus.displayPhoneNumber}
                </span>
              )}
            </div>

            <div
              style={{
                borderLeft: "1px solid #e2e8f0",
                paddingLeft: "1rem",
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                flexWrap: "wrap",
              }}
              title="Auto-deducts est. ₹0.86/msg after you enter your Meta top-up"
            >
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                Est. Wallet:
              </span>
              <span style={{ fontSize: "0.88rem", fontWeight: 800, color: "#0f172a" }}>
                {waStatus.wallet?.estimatedRemaining !== null &&
                waStatus.wallet?.estimatedRemaining !== undefined
                  ? formatCurrency(waStatus.wallet.estimatedRemaining)
                  : "Not set"}
              </span>
              {waStatus.wallet?.baselineAmount !== null && waStatus.wallet?.baselineAmount !== undefined && (
                <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                  (Spent {formatCurrency(waStatus.wallet.spendSinceBaseline)} · ~₹0.86/msg)
                </span>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            {waStatus.wallet?.hasPaymentError131042 && (
              <span
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  color: "#b91c1c",
                  background: "#fee2e2",
                  padding: "0.28rem 0.55rem",
                  borderRadius: "6px",
                }}
              >
                Low/Empty Meta Balance (Error #131042)
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setWalletAction(waStatus.wallet?.baselineAmount !== null ? "TOP_UP" : "SET_BALANCE");
                setWalletError(null);
                setWalletModalOpen((v) => !v);
              }}
              style={{
                padding: "0.35rem 0.7rem",
                fontSize: "0.76rem",
                fontWeight: 600,
                background: "#f8fafc",
                color: "#0f172a",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
                cursor: "pointer",
              }}
            >
              {waStatus.wallet?.baselineAmount !== null ? "+ Top-Up / Set Balance" : "Set Wallet Balance"}
            </button>
            <a
              href={waStatus.billingUrl || "https://business.facebook.com/billing_hub/accounts"}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: "0.35rem 0.7rem",
                fontSize: "0.76rem",
                fontWeight: 600,
                background: "#16a34a",
                color: "#ffffff",
                borderRadius: "6px",
                textDecoration: "none",
              }}
            >
              Open Meta Billing ↗
            </a>
          </div>

          {walletModalOpen && (
            <form
              onSubmit={handleSaveWallet}
              style={{
                width: "100%",
                paddingTop: "0.6rem",
                borderTop: "1px solid #e2e8f0",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "0.55rem",
              }}
            >
              <select
                value={walletAction}
                onChange={(e) => setWalletAction(e.target.value as "TOP_UP" | "SET_BALANCE")}
                className="kalki-form-select"
                style={{ width: "210px" }}
              >
                <option value="TOP_UP">Add Recharge / Top-Up (+₹)</option>
                <option value="SET_BALANCE">Set Exact Meta Balance (=₹)</option>
              </select>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={walletAmountInput}
                onChange={(e) => setWalletAmountInput(e.target.value)}
                placeholder="Enter amount in ₹ (e.g. 1000)"
                className="kalki-form-input"
                style={{ width: "220px" }}
              />
              <button
                type="submit"
                disabled={savingWallet}
                style={{
                  padding: "0.45rem 0.9rem",
                  background: "#0f172a",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "6px",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  cursor: savingWallet ? "not-allowed" : "pointer",
                }}
              >
                {savingWallet ? "Saving..." : "Save"}
              </button>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                style={{
                  padding: "0.45rem 0.7rem",
                  background: "transparent",
                  color: "#64748b",
                  border: "1px solid #cbd5e1",
                  borderRadius: "6px",
                  fontSize: "0.78rem",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              {walletError && (
                <span style={{ fontSize: "0.76rem", color: "#dc2626", fontWeight: 600 }}>
                  {walletError}
                </span>
              )}
            </form>
          )}
        </div>
      )}

      {/* 3. Campaign Attribution Ledger (Data Table & Mobile Cards) */}
      <div className="marketing-ledger-card">
        <div className="marketing-ledger-header">
          <h2 className="marketing-ledger-title">
            <Megaphone size={16} color="#16a34a" />
            Campaign Attribution Ledger ({sortedCampaigns.length})
          </h2>

          {/* Unified Search & Filter Toolbar */}
          <div className="marketing-filter-bar">
            <div className="marketing-filter-group">
              {/* Search by Campaign Name / Template */}
              <div className="marketing-search-input-wrap">
                <Search size={14} className="marketing-search-icon" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search by name, template..."
                  className="marketing-search-input"
                />
              </div>

              {/* Date / Time Filter */}
              <select
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="marketing-filter-select"
                title="Filter by date range"
              >
                <option value="ALL">All Time</option>
                <option value="TODAY">Today</option>
                <option value="LAST_7D">Last 7 Days</option>
                <option value="LAST_30D">Last 30 Days</option>
              </select>

              {/* Status / Result Filter */}
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="marketing-filter-select"
                title="Filter by campaign status"
              >
                <option value="ALL">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="RUNNING">Running</option>
                <option value="DRAFT">Draft</option>
              </select>

              {/* Sort Filter (Amount, ROI, Date) */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="marketing-filter-select"
                title="Sort campaigns"
              >
                <option value="NEWEST">Sort: Newest First</option>
                <option value="OLDEST">Sort: Oldest First</option>
                <option value="REVENUE">Sort: Highest Revenue (₹)</option>
                <option value="COST">Sort: Highest Cost (₹)</option>
                <option value="ROI">Sort: Highest ROI (%)</option>
              </select>
            </div>

            {(searchQuery || statusFilter !== "ALL" || dateFilter !== "ALL") && (
              <button
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("ALL");
                  setDateFilter("ALL");
                  setCurrentPage(1);
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#64748b",
                  fontSize: "0.76rem",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {sortedCampaigns.length === 0 ? (
          <div className="marketing-empty-state">
            <Megaphone size={40} className="marketing-empty-icon" />
            <div className="marketing-empty-title">
              {campaigns.length === 0 ? "No campaigns launched yet" : "No matching campaigns found"}
            </div>
            <p className="marketing-empty-desc">
              {campaigns.length === 0
                ? "Broadcast pre-approved Meta WhatsApp templates to your customer base to track closed-loop POS sales ROI."
                : "Try adjusting your search query, date range, or status filter to view campaigns."}
            </p>
            {campaigns.length === 0 && (
              <button
                onClick={() => setIsModalOpen(true)}
                className="kalki-btn-primary"
              >
                <Plus size={16} />
                Launch First Campaign
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="marketing-table-container">
              <table className="marketing-table">
                <thead>
                  <tr>
                    <th>Campaign Details</th>
                    <th>Delivery Funnel</th>
                    <th>Conversion Funnel (72h / 7d / 30d)</th>
                    <th>Total Attributed</th>
                    <th>Cost & ROI</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCampaigns.map((camp) => (
                    <tr
                      key={camp.id}
                      onClick={() => setSelectedCampaignId(camp.id)}
                      className="clickable-row"
                      title="Click to view detailed recipient ledger & conversion analytics"
                    >
                      {/* Campaign Details */}
                      <td>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <strong style={{ color: "#0f172a", fontSize: "0.92rem", display: "block" }}>
                            {camp.name}
                          </strong>
                          <span style={{ fontSize: "0.72rem", color: "#16a34a", fontWeight: 600 }}>
                            View details →
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.25rem" }}>
                          <span
                            className={`kalki-badge ${
                              camp.status === "COMPLETED"
                                ? "kalki-badge-completed"
                                : camp.status === "RUNNING"
                                ? "kalki-badge-running"
                                : "kalki-badge-draft"
                            }`}
                          >
                            {camp.status}
                          </span>
                          <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                            {camp.launchedAt
                              ? new Date(camp.launchedAt).toLocaleDateString()
                              : camp.createdAt
                              ? new Date(camp.createdAt).toLocaleDateString()
                              : "Draft"}
                          </span>
                        </div>
                      </td>

                      {/* Delivery Funnel */}
                      <td>
                        <div className="funnel-chips">
                          <span className="funnel-chip funnel-sent" title="Sent Count">
                            <Send size={11} /> {camp.sentCount}
                          </span>
                          <span className="funnel-divider">→</span>
                          <span className="funnel-chip funnel-delivered" title="Delivered Count">
                            <Check size={11} /> {camp.deliveredCount}
                          </span>
                          <span className="funnel-divider">→</span>
                          <span className="funnel-chip funnel-read" title="Read Count">
                            <Eye size={11} /> {camp.readCount}
                          </span>
                        </div>
                        {camp.failedCount > 0 && (
                          <span style={{ fontSize: "0.72rem", color: "#ef4444", fontWeight: 600, display: "block", marginTop: "0.25rem" }}>
                            {camp.failedCount} Failed
                          </span>
                        )}
                        {(camp.status === "RUNNING" || camp.status === "PAUSED") && camp.totalRecipients > 0 && (
                          <div style={{ marginTop: "0.35rem" }}>
                            <div style={{ fontSize: "0.72rem", color: "#475569", marginBottom: "0.2rem" }}>
                              Progress: {camp.sentCount + camp.failedCount} / {camp.totalRecipients}
                            </div>
                            <div style={{ width: "140px", height: "5px", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
                              <div
                                style={{
                                  width: `${Math.min(100, Math.round(((camp.sentCount + camp.failedCount) / camp.totalRecipients) * 100))}%`,
                                  height: "100%",
                                  background: camp.status === "PAUSED" ? "#f59e0b" : "#16a34a",
                                  transition: "width 0.3s ease",
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Conversion Funnel */}
                      <td>
                        <div className="conversion-windows">
                          <div className="conversion-window-item">
                            <span className="window-label">72 Hours:</span>
                            <span className="window-rev window-72h">
                              {formatCurrency(camp.conversions72hRevenue)} ({camp.conversions72hCount})
                            </span>
                          </div>
                          <div className="conversion-window-item">
                            <span className="window-label">7 Days:</span>
                            <span className="window-rev">
                              {formatCurrency(camp.conversions7dRevenue)} ({camp.conversions7dCount})
                            </span>
                          </div>
                          <div className="conversion-window-item">
                            <span className="window-label">30 Days:</span>
                            <span className="window-rev">
                              {formatCurrency(camp.conversions30dRevenue)} ({camp.conversions30dCount})
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Total Attributed Revenue */}
                      <td>
                        <div style={{ fontWeight: 800, color: "#0f172a", fontSize: "1rem" }}>
                          {formatCurrency(camp.totalAttributedRevenue)}
                        </div>
                      </td>

                      {/* Cost & ROI */}
                      <td>
                        <div style={{ fontSize: "0.825rem", color: "#64748b" }}>
                          Cost: <strong style={{ color: "#334155" }}>{formatCurrency(camp.estimatedApiCost)}</strong>
                        </div>
                        <div
                          style={{
                            fontWeight: 800,
                            fontSize: "0.95rem",
                            marginTop: "0.2rem",
                            color: Number(camp.roiPercentage || 0) > 0 ? "#16a34a" : "#64748b",
                          }}
                        >
                          {Number(camp.roiPercentage || 0) > 0 ? `+${camp.roiPercentage}% ROI` : `${camp.roiPercentage || 0}% ROI`}
                        </div>
                      </td>

                      {/* Actions (Pause/Resume & Delete Campaign) */}
                      <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                          {camp.status === "RUNNING" && (
                            <button
                              type="button"
                              onClick={(e) => handleToggleCampaignStatus(e, camp, "PAUSE")}
                              className="marketing-btn-delete-row"
                              style={{ color: "#d97706", borderColor: "#fde68a" }}
                              title="Pause Campaign"
                            >
                              <Pause size={14} />
                            </button>
                          )}
                          {camp.status === "PAUSED" && (
                            <button
                              type="button"
                              onClick={(e) => handleToggleCampaignStatus(e, camp, "RESUME")}
                              className="marketing-btn-delete-row"
                              style={{ color: "#16a34a", borderColor: "#bbf7d0" }}
                              title="Resume Campaign"
                            >
                              <Play size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleDeleteCampaign(e, camp)}
                            disabled={deletingId === camp.id}
                            className="marketing-btn-delete-row"
                            title="Delete Campaign"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Stack (@media max-width: 768px) */}
            <div className="marketing-mobile-cards">
              {paginatedCampaigns.map((camp) => (
                <div
                  key={camp.id}
                  onClick={() => setSelectedCampaignId(camp.id)}
                  className="marketing-card-item clickable-recent-item"
                  style={{ cursor: "pointer" }}
                  title="Click to view full campaign & audience ledger"
                >
                  <div className="marketing-card-item-top">
                    <div>
                      <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>{camp.name}</strong>
                      <span style={{ fontSize: "0.75rem", color: "#64748b", display: "block" }}>
                        {camp.launchedAt ? new Date(camp.launchedAt).toLocaleDateString() : "Draft"}
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <span
                        className={`kalki-badge ${
                          camp.status === "COMPLETED"
                            ? "kalki-badge-completed"
                            : camp.status === "RUNNING"
                            ? "kalki-badge-running"
                            : "kalki-badge-draft"
                        }`}
                      >
                        {camp.status}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteCampaign(e, camp)}
                        disabled={deletingId === camp.id}
                        className="marketing-btn-delete-row"
                        title="Delete Campaign"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "0.6rem" }}>
                    <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#64748b", marginBottom: "0.3rem" }}>
                      DELIVERY FUNNEL
                    </div>
                    <div className="funnel-chips">
                      <span className="funnel-chip funnel-sent">Sent: {camp.sentCount}</span>
                      <span className="funnel-divider">→</span>
                      <span className="funnel-chip funnel-delivered">Delivered: {camp.deliveredCount}</span>
                      <span className="funnel-divider">→</span>
                      <span className="funnel-chip funnel-read">Read: {camp.readCount}</span>
                    </div>
                  </div>

                  <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "0.6rem" }}>
                    <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#64748b", marginBottom: "0.3rem" }}>
                      ATTRIBUTED REVENUE
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: "1.1rem", fontWeight: 800, color: "#0f172a" }}>
                        {formatCurrency(camp.totalAttributedRevenue)}
                      </span>
                      <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "#16a34a" }}>
                        {camp.roiPercentage || 0}% ROI
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination Controls (1, 2, 3...) */}
            <div className="marketing-pagination-bar">
              <div className="marketing-pagination-info">
                Showing {sortedCampaigns.length > 0 ? startIndex + 1 : 0} to{" "}
                {Math.min(startIndex + pageSize, sortedCampaigns.length)} of {sortedCampaigns.length} campaigns
              </div>
              <div className="marketing-pagination-controls">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={validCurrentPage === 1}
                  className="marketing-page-btn"
                  title="Previous Page"
                >
                  <ChevronLeft size={14} />
                </button>
                {pageNumbers.map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setCurrentPage(num)}
                    className={`marketing-page-btn ${num === validCurrentPage ? "active" : ""}`}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                  disabled={validCurrentPage === totalPages}
                  className="marketing-page-btn"
                  title="Next Page"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}

      </div>

      {/* 4. Launch Campaign Modal */}
      {isModalOpen && (
        <div className="kalki-modal-overlay" onClick={() => setIsModalOpen(false)}>
          <div className="kalki-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="kalki-modal-header">
              <h3 className="kalki-modal-title">
                <Megaphone size={20} color="#16a34a" />
                Launch WhatsApp Marketing Campaign
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="kalki-modal-close-btn"
                title="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleLaunchCampaign} className="kalki-modal-form">
              <div className="kalki-modal-body">
                {/* Campaign Name */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Campaign Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Diwali Mega Sale 2026 Blast"
                    className="kalki-form-input"
                  />
                </div>

                {/* Template Selection */}
                <div className="kalki-form-group">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                    <label className="kalki-form-label" style={{ margin: 0 }}>Pre-Approved Meta Template *</label>
                    <button
                      type="button"
                      onClick={() => setTemplateSelectionMode((m) => (m === "SELECT" ? "CUSTOM" : "SELECT"))}
                      style={{
                        background: "none",
                        border: "none",
                        color: "#16a34a",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      {templateSelectionMode === "SELECT" ? "+ Enter Custom Template Name" : "← Pick from Pre-defined"}
                    </button>
                  </div>

                  {templateSelectionMode === "SELECT" ? (
                    <select
                      value={templateName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTemplateName(val);
                        const match = availableTemplates.find((t) => t.name === val);
                        if (match && match.language) {
                          setTemplateLanguage(match.language);
                        }
                        if (match?.headerType && ["IMAGE", "VIDEO", "DOCUMENT"].includes(match.headerType)) {
                          setHeaderMediaType(match.headerType);
                        } else {
                          setHeaderMediaType("NONE");
                        }
                        if (match) {
                          const schema = extractTemplateSchema(match);
                          setParamBindings(buildDefaultBindings(schema, match.defaultParamMapping));
                        } else {
                          setParamBindings([]);
                        }
                        setTestFeedback(null);
                        setLaunchError(null);
                      }}
                      className="kalki-form-select"
                    >
                      {availableTemplates.length > 0 ? (
                        availableTemplates.map((t) => (
                          <option key={`${t.name}-${t.language}`} value={t.name}>
                            {t.displayName || t.name} ({t.language}) • {t.headerType && t.headerType !== "NONE" ? `${t.headerType} • ` : ""}{t.category || "APPROVED"}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="hello_world">hello_world (en_US) • Meta Default</option>
                          <option value="diwali_offer_special">diwali_offer_special (Marketing)</option>
                        </>
                      )}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={customTemplateName}
                      onChange={(e) => setCustomTemplateName(e.target.value)}
                      placeholder="e.g. deepavali_offer, diwali_blast (exact name in Meta)"
                      className="kalki-form-input"
                    />
                  )}
                  <span className="kalki-form-hint">
                    Template name must exactly match the approved name in your Meta WhatsApp Manager.
                  </span>
                </div>

                {/* Template Language */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label">Template Language *</label>
                  <select
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                    className="kalki-form-select"
                  >
                    <option value="en_US">en_US (English - US)</option>
                    <option value="en">en (English)</option>
                    <option value="en_GB">en_GB (English - UK)</option>
                    <option value="ta">ta (Tamil)</option>
                    <option value="hi">hi (Hindi)</option>
                  </select>
                  <span className="kalki-form-hint">
                    Must match the language configured during Meta approval (most custom templates in India use &apos;en&apos; or &apos;en_GB&apos;).
                  </span>
                </div>

                {/* Optional Poster / Video Media Header */}
                <div className="kalki-form-group">
                  <label className="kalki-form-label" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                    <ImageIcon size={14} color="#16a34a" />
                    Poster / Video Header (Optional)
                  </label>
                  <select
                    value={headerMediaType}
                    onChange={(e) => {
                      const next = e.target.value as any;
                      setHeaderMediaType(next);
                      if (next === "NONE") {
                        setHeaderMediaId(null);
                        setHeaderMediaFilename(null);
                        setHeaderMediaUrl("");
                        setMediaUploadError(null);
                      }
                    }}
                    className="kalki-form-select"
                    style={{ marginBottom: "0.5rem" }}
                  >
                    <option value="NONE">None (Text-only template)</option>
                    <option value="IMAGE">Poster / Image Header (JPG, PNG, WEBP — max 5 MB)</option>
                    <option value="VIDEO">Video Header (MP4, 3GP — max 16 MB)</option>
                    <option value="DOCUMENT">PDF Document Header (PDF — max 100 MB)</option>
                  </select>

                  {headerMediaType !== "NONE" && (
                    <div
                      style={{
                        border: "1px dashed #cbd5e1",
                        borderRadius: "8px",
                        padding: "0.75rem",
                        background: "#f8fafc",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            padding: "0.45rem 0.85rem",
                            background: "#ffffff",
                            border: "1px solid #cbd5e1",
                            borderRadius: "6px",
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            color: "#0f172a",
                            cursor: uploadingMedia ? "not-allowed" : "pointer",
                          }}
                        >
                          {headerMediaType === "VIDEO" ? <Video size={14} /> : <Upload size={14} />}
                          {uploadingMedia ? "Uploading to Meta..." : `Upload ${headerMediaType.toLowerCase()}`}
                          <input
                            type="file"
                            hidden
                            disabled={uploadingMedia}
                            accept={
                              headerMediaType === "IMAGE"
                                ? "image/jpeg,image/png,image/webp"
                                : headerMediaType === "VIDEO"
                                ? "video/mp4,video/3gpp"
                                : "application/pdf"
                            }
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadCampaignMedia(file);
                            }}
                          />
                        </label>

                        {headerMediaId && (
                          <span style={{ fontSize: "0.78rem", color: "#16a34a", fontWeight: 600 }}>
                            ✓ Uploaded: {headerMediaFilename || headerMediaId}
                          </span>
                        )}
                      </div>

                      <div style={{ marginTop: "0.5rem" }}>
                        <input
                          type="url"
                          value={headerMediaUrl}
                          onChange={(e) => setHeaderMediaUrl(e.target.value)}
                          placeholder="Or paste public HTTPS media URL (optional if uploaded above)"
                          className="kalki-form-input"
                          style={{ fontSize: "0.8rem" }}
                        />
                      </div>

                      {mediaUploadError && (
                        <div style={{ color: "#dc2626", fontSize: "0.78rem", marginTop: "0.4rem" }}>
                          {mediaUploadError}
                        </div>
                      )}

                      <span className="kalki-form-hint" style={{ display: "block", marginTop: "0.35rem" }}>
                        Your selected Meta template must be approved with a matching {headerMediaType} header. Media is uploaded once and reused across all recipients.
                      </span>
                    </div>
                  )}
                </div>

                {/* Template Body Preview */}
                {selectedTemplateSchema && selectedTemplateSchema.bodyText && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: "8px",
                      padding: "0.75rem 0.9rem",
                      marginBottom: "1rem",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "0.35rem",
                        gap: "0.5rem",
                      }}
                    >
                      <span style={{ fontSize: "0.74rem", fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                        Template Message Preview
                      </span>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 600,
                          color: selectedTemplateSchema.slots.length > 0 ? "#b45309" : "#15803d",
                          background: selectedTemplateSchema.slots.length > 0 ? "#fef3c7" : "#dcfce7",
                          padding: "0.15rem 0.5rem",
                          borderRadius: "999px",
                        }}
                      >
                        {selectedTemplateSchema.slots.length > 0
                          ? `Requires ${selectedTemplateSchema.slots.length} parameter${selectedTemplateSchema.slots.length > 1 ? "s" : ""}`
                          : "No parameters needed"}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "#1e293b", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                      {(() => {
                        const resolvedPreview = resolveParamBindings(paramBindings, {
                          customerName: "Prabhu",
                          customerPhone: "9840433215",
                          locationName: selected?.locationName || "Main Store",
                        });
                        let preview = selectedTemplateSchema.bodyText;
                        resolvedPreview.bodyParams.forEach((val, idx) => {
                          preview = preview.replaceAll(`{{${idx + 1}}}`, val ? `[${val}]` : `{{${idx + 1}}}`);
                        });
                        return preview;
                      })()}
                    </div>
                  </div>
                )}

                {/* Structured Template Parameter Bindings */}
                <div className="kalki-form-group">
                  {selectedTemplateSchema && selectedTemplateSchema.slots.length > 0 ? (
                    <>
                      <label className="kalki-form-label">
                        Template Parameter Bindings * ({selectedTemplateSchema.slots.length} required)
                      </label>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                        {selectedTemplateSchema.slots.map((slot) => {
                          const current = paramBindings.find(
                            (b) =>
                              b.component === slot.component &&
                              b.slot === slot.slot &&
                              (slot.component !== "BUTTON" || b.buttonIndex === slot.buttonIndex)
                          ) || {
                            slot: slot.slot,
                            component: slot.component,
                            buttonIndex: slot.buttonIndex,
                            buttonSubType: slot.buttonSubType,
                            source: "static" as TemplateParamSource,
                            value: "",
                            fallback: "",
                          };

                          const updateBinding = (patch: Partial<TemplateParamBinding>) => {
                            setParamBindings((prev) => {
                              const idx = prev.findIndex(
                                (b) =>
                                  b.component === slot.component &&
                                  b.slot === slot.slot &&
                                  (slot.component !== "BUTTON" || b.buttonIndex === slot.buttonIndex)
                              );
                              const nextItem = { ...current, ...patch };
                              if (idx >= 0) {
                                const copy = [...prev];
                                copy[idx] = nextItem;
                                return copy;
                              }
                              return [...prev, nextItem];
                            });
                          };

                          return (
                            <div
                              key={`${slot.component}-${slot.buttonIndex ?? 0}-${slot.slot}`}
                              style={{
                                display: "grid",
                                gridTemplateColumns: "95px 155px 1fr",
                                gap: "0.45rem",
                                alignItems: "center",
                              }}
                            >
                              <span
                                style={{
                                  fontSize: "0.74rem",
                                  fontWeight: 700,
                                  color: "#0f172a",
                                  background: "#f1f5f9",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: "6px",
                                  padding: "0.45rem 0.4rem",
                                  textAlign: "center",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={slot.label}
                              >
                                {slot.label}
                              </span>

                              <select
                                value={current.source}
                                onChange={(e) =>
                                  updateBinding({ source: e.target.value as TemplateParamSource })
                                }
                                className="kalki-form-select"
                                style={{ fontSize: "0.8rem", padding: "0.42rem 0.5rem" }}
                              >
                                <option value="customer.name">Customer Full Name</option>
                                <option value="customer.firstName">Customer First Name</option>
                                <option value="customer.phone">Customer Phone</option>
                                <option value="location.name">Location / Store Name</option>
                                <option value="static">Custom Static Text</option>
                              </select>

                              {current.source === "static" ? (
                                <input
                                  type="text"
                                  required
                                  value={current.value || ""}
                                  onChange={(e) => updateBinding({ value: e.target.value })}
                                  placeholder={`Value for ${slot.label} (e.g. 20% OFF)`}
                                  className="kalki-form-input"
                                />
                              ) : (
                                <input
                                  type="text"
                                  value={current.fallback || ""}
                                  onChange={(e) => updateBinding({ fallback: e.target.value })}
                                  placeholder="Fallback if missing (e.g. Valued Customer)"
                                  className="kalki-form-input"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <label
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          marginTop: "0.55rem",
                          fontSize: "0.78rem",
                          color: "#334155",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={saveAsTemplateDefault}
                          onChange={(e) => setSaveAsTemplateDefault(e.target.checked)}
                        />
                        Save these parameter bindings as the default for this template (also used by automations)
                      </label>
                    </>
                  ) : selectedTemplateSchema ? (
                    <>
                      <label className="kalki-form-label">Template Parameters</label>
                      <div style={{ fontSize: "0.82rem", color: "#64748b", padding: "0.45rem 0" }}>
                        This template has no variable placeholders — no parameters needed.
                      </div>
                    </>
                  ) : (
                    <>
                      <label className="kalki-form-label">Template Parameters (Optional)</label>
                      <input
                        type="text"
                        value={templateVariables}
                        onChange={(e) => setTemplateVariables(e.target.value)}
                        placeholder="e.g. {{name}}, 20% OFF (comma separated if template contains {{1}}, {{2}})"
                        className="kalki-form-input"
                      />
                      <span className="kalki-form-hint">
                        Leave blank if your template does not have variable placeholders.
                      </span>
                    </>
                  )}
                </div>

                {/* Pre-Flight Send Test Message */}
                <div
                  style={{
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    borderRadius: "8px",
                    padding: "0.75rem 0.9rem",
                    marginBottom: "1rem",
                  }}
                >
                  <label
                    className="kalki-form-label"
                    style={{ color: "#166534", marginBottom: "0.35rem", display: "block" }}
                  >
                    Pre-Flight Test (Recommended before bulk launch)
                  </label>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                    <input
                      type="text"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      placeholder="Enter your 10-digit WhatsApp number"
                      className="kalki-form-input"
                      style={{ flex: 1, background: "#ffffff" }}
                    />
                    <button
                      type="button"
                      disabled={sendingTest}
                      onClick={() => void handleSendTestMessage()}
                      style={{
                        padding: "0.5rem 0.9rem",
                        background: "#16a34a",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: "6px",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        cursor: sendingTest ? "not-allowed" : "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {sendingTest ? "Sending..." : "Send Test"}
                    </button>
                  </div>
                  {testFeedback && (
                    <div
                      style={{
                        marginTop: "0.45rem",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: testFeedback.ok ? "#15803d" : "#dc2626",
                      }}
                    >
                      {testFeedback.message}
                    </div>
                  )}
                </div>

                {/* Target Audience */}
                <div className="kalki-form-group">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                    <label className="kalki-form-label" style={{ marginBottom: 0 }}>
                      Audience Selection *
                    </label>
                    <span
                      style={{
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        padding: "0.15rem 0.55rem",
                        borderRadius: "9999px",
                        backgroundColor:
                          audiencePreviewCount === 0 ? "#fef2f2" : "#f0fdf4",
                        color:
                          audiencePreviewCount === 0 ? "#b91c1c" : "#15803d",
                        border: `1px solid ${audiencePreviewCount === 0 ? "#fecaca" : "#bbf7d0"}`,
                      }}
                    >
                      {loadingAudienceCount
                        ? "Counting recipients..."
                        : audiencePreviewCount !== null
                        ? `${audiencePreviewCount} reachable recipient${audiencePreviewCount === 1 ? "" : "s"}`
                        : "Ready"}
                    </span>
                  </div>
                  <select
                    value={audienceType}
                    onChange={(e) => setAudienceType(e.target.value as CampaignAudienceType)}
                    className="kalki-form-select"
                  >
                    <optgroup label="Built-in Audiences">
                      {CAMPAIGN_AUDIENCE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                    {customSegments.length > 0 && (
                      <optgroup label="Custom Saved Segments">
                        {customSegments.map((seg) => (
                          <option
                            key={seg.id}
                            value={`${CUSTOM_SEGMENT_PREFIX}${seg.id}`}
                          >
                            {seg.name} ({formatSegmentRuleSummary(seg.rules)})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {audienceType !== "CUSTOM_LIST" && (
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        marginTop: "0.55rem",
                        fontSize: "0.8rem",
                        color: "#475569",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={excludeRecentlyMessaged}
                        onChange={(e) => setExcludeRecentlyMessaged(e.target.checked)}
                      />
                      <span>
                        Exclude customers already messaged in the last 7 days (respects WhatsApp opt-outs)
                      </span>
                    </label>
                  )}
                </div>

                {/* Custom Phone Numbers Textarea */}
                {audienceType === "CUSTOM_LIST" && (
                  <div className="kalki-form-group">
                    <label className="kalki-form-label">Recipient Phone Numbers *</label>
                    <textarea
                      rows={3}
                      required
                      value={customPhones}
                      onChange={(e) => setCustomPhones(e.target.value)}
                      placeholder="9790014356, 9842771993, 9876543210 (comma or newline separated)"
                      className="kalki-form-textarea"
                    />
                    <span className="kalki-form-hint">
                      Enter 10-digit mobile numbers with or without country codes.
                    </span>
                  </div>
                )}

                {/* Feedback Alerts */}
                {launchError && (
                  <div className="kalki-alert-error">
                    <AlertCircle size={16} />
                    <span>{launchError}</span>
                  </div>
                )}

                {launchSuccess && (
                  <div className="kalki-alert-success">
                    <CheckCircle2 size={16} />
                    <span>{launchSuccess}</span>
                  </div>
                )}
              </div>

              <div className="kalki-modal-footer">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="kalki-btn-secondary"
                  disabled={launching}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={launching}
                  className="kalki-btn-primary"
                >
                  <Send size={15} />
                  {launching ? "Dispatching..." : "Launch Campaign"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Slide-Over Campaign Record Details Drawer */}
      <CampaignDetailDrawer
        campaignId={selectedCampaignId}
        onClose={() => setSelectedCampaignId(null)}
        organizationId={selected?.organizationId}
        locationId={selected?.locationId || undefined}
      />
    </div>
  );
}
