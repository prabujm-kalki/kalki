"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  Calendar,
  ChevronDown,
  FileText,
  ShoppingCart,
  Truck,
  Clock,
  Wallet,
  TrendingUp,
  AlertCircle,
  Eye,
  RefreshCw,
  Bell,
  ChevronRight,
  MoreVertical,
  MessageCircle,
  PackageCheck,
  Zap,
  X,
  Check,
  CheckCircle2
} from "lucide-react";
import { QuickPurchaseModal } from "@/components/purchasing/QuickPurchaseModal";
import { POTimelineModal } from "@/components/purchasing/POTimelineModal";
import { TaskTimelineModal } from "@/components/purchasing/TaskTimelineModal";
import { useSessionView } from "@/components/AppShell";
import { ActionRequiredBanner } from "@/components/ui/ActionRequiredBanner";
import { ShiftEndAuditQueue } from "@/components/purchasing/ShiftEndAuditQueue";
import {
  fetchPurchaseDashboardData,
  PendingTaskItem,
  PurchaseKPIData,
  RecentPurchaseItem,
  PendingDeliveryItem,
  TopVendorItem,
  TopPurchasedItem,
  LowStockAlertItem,
  MonthlyTrendItem,
  CategoryBreakdownItem
} from "../dashboard-actions";
import { buildPoWhatsappMessage, formatIndianCurrency, openWhatsAppUrl, resolveWhatsappPreferences } from "@/lib/whatsapp-po";

export default function PurchaseDashboardPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingTasks, setPendingTasks] = useState<PendingTaskItem[]>([]);
  const [kpiData, setKpiData] = useState<PurchaseKPIData>({
    totalMonthlySpend: 0,
    spendVsLastMonthPercent: 0,
    totalOrdersCount: 0,
    ordersThisMonthCount: 0,
    goodsReceivedCount: 0,
    pendingReceiptsCount: 0,
    pendingBillsAmount: 0,
    pendingBillsCount: 0,
    overdueCount: 0,
    activeVendorCount: 0
  });
  const [purchases, setPurchases] = useState<RecentPurchaseItem[]>([]);
  const [pendingDeliveries, setPendingDeliveries] = useState<PendingDeliveryItem[]>([]);
  const [topVendors, setTopVendors] = useState<TopVendorItem[]>([]);
  const [topItems, setTopItems] = useState<TopPurchasedItem[]>([]);
  const [lowStockItems, setLowStockItems] = useState<LowStockAlertItem[]>([]);
  const [monthlyTrends, setMonthlyTrends] = useState<MonthlyTrendItem[]>([]);
  const [categoryBreakdown, setCategoryBreakdown] = useState<CategoryBreakdownItem[]>([]);
  const [totalCategorySpend, setTotalCategorySpend] = useState<number>(0);
  const [spotAuditList, setSpotAuditList] = useState<any[]>([]);
  const [trendRange, setTrendRange] = useState<"3M" | "6M" | "12M">("6M");
  const [categoryPeriod, setCategoryPeriod] = useState<string>("this_month");
  const [recentPoPage, setRecentPoPage] = useState<number>(1);
  const { selected, session } = useSessionView();

  const RECENT_PO_PAGE_SIZE = 5;
  const totalRecentPoPages = Math.max(1, Math.ceil(purchases.length / RECENT_PO_PAGE_SIZE));
  const safeRecentPoPage = Math.min(recentPoPage, totalRecentPoPages);
  const paginatedPurchases = purchases.slice(
    (safeRecentPoPage - 1) * RECENT_PO_PAGE_SIZE,
    safeRecentPoPage * RECENT_PO_PAGE_SIZE
  );

  useEffect(() => {
    if (!session || !selected) return;
    const perms = selected.permissions || [];
    const canViewDashboard =
      session.isOwner ||
      perms.includes("*") ||
      perms.includes("purchasing.dashboard:read");
    if (!canViewDashboard) {
      const qs = new URLSearchParams();
      if (selected.organizationId) qs.set("organizationId", selected.organizationId);
      if (selected.locationId) qs.set("locationId", selected.locationId);
      window.location.replace(`/purchasing/eod-stock-close?${qs.toString()}`);
    }
  }, [session, selected]);
  const [isQuickPurchaseOpen, setIsQuickPurchaseOpen] = useState<boolean>(false);
  const [rangePreset, setRangePreset] = useState<string>("this_month");
  const [customFrom, setCustomFrom] = useState<string>("");
  const [customTo, setCustomTo] = useState<string>("");
  const [isDateMenuOpen, setIsDateMenuOpen] = useState<boolean>(false);

  // Modal states for Recent Activity Feed features
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [timelinePoId, setTimelinePoId] = useState<string | null>(null);
  const [timelineTaskId, setTimelineTaskId] = useState<string | null>(null);
  const [receivingPo, setReceivingPo] = useState<RecentPurchaseItem | null>(null);
  const [receiveLines, setReceiveLines] = useState<any[]>([]);
  const [loadingReceiveLines, setLoadingReceiveLines] = useState<boolean>(false);
  const [submittingReceive, setSubmittingReceive] = useState<boolean>(false);
  const [processOwnerProof, setProcessOwnerProof] = useState<File | null>(null);

  // Review & Approval Modal State
  const [reviewingPo, setReviewingPo] = useState<{ id: string; poNumber?: string; publicToken?: string | null; vendorName?: string } | null>(null);
  const [reviewLines, setReviewLines] = useState<any[]>([]);
  const [loadingLines, setLoadingLines] = useState<boolean>(false);
  const [submittingApproval, setSubmittingApproval] = useState<boolean>(false);
  const [whatsAppModal, setWhatsAppModal] = useState<{
    poNumber: string;
    totalAmount: number | string | null;
    vendorName: string;
    vendorPhone: string;
    whatsappUrl: string;
    poId: string;
  } | null>(null);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewToken) setPreviewToken(null);
        if (timelinePoId) setTimelinePoId(null);
        if (timelineTaskId) setTimelineTaskId(null);
        if (receivingPo) setReceivingPo(null);
        if (reviewingPo) setReviewingPo(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewToken, timelinePoId, timelineTaskId, receivingPo, reviewingPo]);

  const openApprovalModal = async (poId: string, title?: string, publicToken?: string | null) => {
    setReviewingPo({ id: poId, poNumber: title, publicToken });
    setLoadingLines(true);
    try {
      // First try receive-details which returns authoritative lines with item names
      const res = await fetch(`/api/purchase-orders/${poId}/receive-details`);
      if (res.ok) {
        const data = await res.json();
        const lines = data.lines || [];
        setReviewLines(lines.map((l: any) => ({
          ...l,
          editQuantity: l.orderedQuantity != null ? String(l.orderedQuantity) : "1",
          unitRate: l.unitRate != null ? String(l.unitRate) : "0",
        })));
        if (data.vendorName) {
          setReviewingPo({ id: poId, poNumber: data.po?.poNumber || title, publicToken: data.po?.publicToken || publicToken, vendorName: data.vendorName });
        }
      } else if (publicToken) {
        // Fallback to public token
        const pubRes = await fetch(`/api/public/po?token=${publicToken}`);
        if (pubRes.ok) {
          const data = await pubRes.json();
          const lines = data.lines || [];
          setReviewLines(lines.map((l: any) => ({
            ...l,
            editQuantity: l.orderedQuantity != null ? String(l.orderedQuantity) : "1",
            unitRate: l.unitRate != null ? String(l.unitRate) : "0",
          })));
        } else {
          alert("Unable to fetch PO line items.");
        }
      } else {
        alert("Failed to load PO details for review.");
      }
    } catch (err: any) {
      console.error("Error opening approval modal:", err);
      alert("Error loading PO items.");
    } finally {
      setLoadingLines(false);
    }
  };

  const handleApproveAction = async (action: "accept" | "reject") => {
    if (!reviewingPo) return;
    setSubmittingApproval(true);
    try {
      const apiLines = reviewLines.map((l) => ({
        itemId: l.itemId,
        orderedQuantity: l.editQuantity,
        unitRate: l.unitRate,
      }));

      const res = await fetch(`/api/purchase-orders/${reviewingPo.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: apiLines, action }),
      });

      if (res.ok) {
        const resData = await res.json().catch(() => ({}));
        const approvedPo = resData.po;
        const currentVendor = resData.vendor;
        const vendorPhoneRaw = currentVendor?.contactDetails?.phone || currentVendor?.contactDetails?.whatsapp || currentVendor?.contactDetails?.mobile || "";
        const phoneDigits = vendorPhoneRaw.replace(/\D/g, "");

        setReviewingPo(null);
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          if (url.searchParams.has("reviewPoId")) {
            url.searchParams.delete("reviewPoId");
            window.history.replaceState({}, "", url.toString());
          }
        }

        if (action === "accept" && approvedPo?.publicToken) {
          const resolvedPolicy = resolveWhatsappPreferences({
            orgDispatchMode: resData.whatsappDispatchMode,
            orgContentFormat: resData.whatsappContentFormat,
            vendorPreference: currentVendor?.poWhatsappPreference,
            vendorDeliveryMethod: currentVendor?.poDeliveryMethod,
          });

          if (!resolvedPolicy.isGloballyDisabled && phoneDigits) {
            const poNumber = approvedPo.poNumber || `PO-${approvedPo.id.slice(0, 8).toUpperCase()}`;

            if (resolvedPolicy.dispatchMode === "API_AUTOMATED") {
              fetch(`/api/purchase-orders/${approvedPo.id}/send-whatsapp`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
              })
                .then(r => r.json())
                .then(apiRes => {
                  if (apiRes.success) {
                    console.log(`[WhatsApp Automation] Dispatched PO #${poNumber} via Meta API`);
                  } else {
                    console.warn(`[WhatsApp Automation] API dispatch issue:`, apiRes.error);
                  }
                })
                .catch(err => console.error("[WhatsApp Automation] Network error:", err));
            } else if (resolvedPolicy.dispatchMode === "WEB_LINK_POPUP") {
              const { whatsappUrl } = buildPoWhatsappMessage({
                poNumber,
                totalAmount: approvedPo.totalAmount,
                publicToken: approvedPo.publicToken,
                lines: resData.lines || reviewLines,
                vendorPhone: phoneDigits,
                poWhatsappPreference: resolvedPolicy.contentFormat,
                whatsappPoTemplate: resData.whatsappPoTemplate || null,
              });

              setWhatsAppModal({
                poNumber,
                totalAmount: approvedPo.totalAmount,
                vendorName: currentVendor?.name || reviewingPo.vendorName || "the vendor",
                vendorPhone: vendorPhoneRaw || "Vendor",
                whatsappUrl,
                poId: approvedPo.id,
              });
            }
          }
        }

        // Refresh dashboard data quietly without disrupting modal display
        loadData();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || `Failed to ${action} PO.`);
      }
    } catch (err: any) {
      console.error(`Error during PO ${action}:`, err);
      alert(`An error occurred while trying to ${action} PO.`);
    } finally {
      setSubmittingApproval(false);
    }
  };

  const handleConfirmSendWhatsAppModal = async () => {
    if (!whatsAppModal) return;
    try {
      await fetch(`/api/purchase-orders/${whatsAppModal.poId}/mark-sent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
    } catch (e) {
      console.error("Failed to mark as sent", e);
    }
    openWhatsAppUrl(whatsAppModal.whatsappUrl);
    setWhatsAppModal(null);
    loadData();
  };

  const closeReceiveModal = () => {
    setReceivingPo(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("receivePoId")) {
        url.searchParams.delete("receivePoId");
        window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
      }
    }
  };

  const openReceiveModal = async (po: RecentPurchaseItem) => {
    setReceivingPo(po);
    setLoadingReceiveLines(true);
    setProcessOwnerProof(null);
    try {
      // First try receive-details endpoint
      const res = await fetch(`/api/purchase-orders/${po.id}/receive-details`);
      let linesData: any[] = [];
      if (res.ok) {
        const data = await res.json();
        linesData = data.lines || [];
      } else if (po.publicToken) {
        const pubRes = await fetch(`/api/public/po?token=${po.publicToken}`);
        if (pubRes.ok) {
          const data = await pubRes.json();
          linesData = data.lines || [];
        } else {
          alert("Failed to load PO details for receiving");
        }
      } else {
        alert("Failed to load PO items");
      }

      setReceiveLines(
        linesData
          .filter((l: any) => Number(l.orderedQuantity || 0) > 0)
          .map((l: any) => ({
            ...l,
            orderedQuantity: l.orderedQuantity,
            receivedQuantity: l.orderedQuantity,
            acknowledged: false,
            actionTaken: null as "OK" | "ZERO" | "MODIFIED" | null,
            isZero: false,
          }))
      );
    } catch (err) {
      console.error("Error loading lines for receive modal:", err);
      alert("Error loading PO lines");
    } finally {
      setLoadingReceiveLines(false);
    }
  };

  const handleReceiveQtyChange = (idx: number, value: string) => {
    setReceiveLines((prev) => {
      const updated = [...prev];
      const target = { ...updated[idx] };
      const isZero = Number(value) === 0;
      const isFull = Number(value) === Number(target.orderedQuantity);
      target.receivedQuantity = value;
      target.isZero = isZero;
      target.acknowledged = true;
      target.actionTaken = isFull ? "OK" : isZero ? "ZERO" : "MODIFIED";
      updated[idx] = target;
      return updated;
    });
  };

  const handleReceiveSetOk = (idx: number) => {
    setReceiveLines((prev) => {
      const updated = [...prev];
      const target = { ...updated[idx] };
      target.receivedQuantity = target.orderedQuantity;
      target.isZero = false;
      target.acknowledged = true;
      target.actionTaken = "OK";
      updated[idx] = target;
      return updated;
    });
  };

  const handleReceiveSetZero = (idx: number) => {
    setReceiveLines((prev) => {
      const updated = [...prev];
      const target = { ...updated[idx] };
      target.receivedQuantity = "0";
      target.isZero = true;
      target.acknowledged = true;
      target.actionTaken = "ZERO";
      updated[idx] = target;
      return updated;
    });
  };

  const handleReceiveSetAllOk = () => {
    setReceiveLines((prev) =>
      prev.map((l) => ({
        ...l,
        receivedQuantity: l.orderedQuantity,
        isZero: false,
        acknowledged: true,
        actionTaken: "OK",
      }))
    );
  };

  const handleSubmitQuickReceive = async () => {
    if (!receivingPo) return;
    const allChecked = receiveLines.length > 0 && receiveLines.every((l) => l.acknowledged);
    if (!allChecked) {
      alert("Please verify all items (click 'All OK' or update quantity) before submitting.");
      return;
    }

    setSubmittingReceive(true);
    try {
      const payloadLines = receiveLines.map((l: any) => ({
        id: l.id,
        orderedQuantity: l.orderedQuantity,
        receivedQuantity: l.receivedQuantity !== undefined && l.receivedQuantity !== null ? l.receivedQuantity : l.orderedQuantity,
      }));

      const formData = new FormData();
      formData.append("receivedLines", JSON.stringify(payloadLines));
      if (processOwnerProof) {
        formData.append("processOwnerProof", processOwnerProof);
      }

      const res = await fetch(`/api/purchase-orders/${receivingPo.id}/receive`, {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        closeReceiveModal();
        await loadData();
      } else {
        const data = await res.json().catch(() => ({}));
        alert("Failed to receive PO: " + (data.error || "Unknown error"));
      }
    } catch (err) {
      console.error(err);
      alert("Error receiving PO");
    } finally {
      setSubmittingReceive(false);
    }
  };

  // Helper to compute date bounds based on preset (in local calendar date, not UTC)
  const getDateBounds = useCallback((preset: string, from?: string, to?: string) => {
    const today = new Date();
    const formatDate = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };

    switch (preset) {
      case "today": {
        const d = formatDate(today);
        return { startDate: d, endDate: d, label: "Today" };
      }
      case "yesterday": {
        const y = new Date(today);
        y.setDate(y.getDate() - 1);
        const d = formatDate(y);
        return { startDate: d, endDate: d, label: "Yesterday" };
      }
      case "this_week": {
        const day = today.getDay();
        const diffToMon = day === 0 ? 6 : day - 1;
        const mon = new Date(today);
        mon.setDate(today.getDate() - diffToMon);
        return { startDate: formatDate(mon), endDate: formatDate(today), label: "This Week" };
      }
      case "last_week": {
        const day = today.getDay();
        const diffToMon = day === 0 ? 6 : day - 1;
        const thisMon = new Date(today);
        thisMon.setDate(today.getDate() - diffToMon);
        const lastSun = new Date(thisMon);
        lastSun.setDate(thisMon.getDate() - 1);
        const lastMon = new Date(lastSun);
        lastMon.setDate(lastSun.getDate() - 6);
        return { startDate: formatDate(lastMon), endDate: formatDate(lastSun), label: "Last Week" };
      }
      case "last_7_days": {
        const d = new Date(today);
        d.setDate(d.getDate() - 7);
        return { startDate: formatDate(d), endDate: formatDate(today), label: "Last 7 Days" };
      }
      case "last_15_days": {
        const d = new Date(today);
        d.setDate(d.getDate() - 15);
        return { startDate: formatDate(d), endDate: formatDate(today), label: "Last 15 Days" };
      }
      case "this_month": {
        const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
        return { startDate: formatDate(firstDay), endDate: formatDate(today), label: "This Month" };
      }
      case "last_month": {
        const firstDay = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const lastDay = new Date(today.getFullYear(), today.getMonth(), 0);
        return { startDate: formatDate(firstDay), endDate: formatDate(lastDay), label: "Last Month" };
      }
      case "last_3_months": {
        const d = new Date(today);
        d.setMonth(d.getMonth() - 3);
        return { startDate: formatDate(d), endDate: formatDate(today), label: "Last 3 Months" };
      }
      case "last_6_months": {
        const d = new Date(today);
        d.setMonth(d.getMonth() - 6);
        return { startDate: formatDate(d), endDate: formatDate(today), label: "Last 6 Months" };
      }
      case "last_1_year": {
        const d = new Date(today);
        d.setFullYear(d.getFullYear() - 1);
        return { startDate: formatDate(d), endDate: formatDate(today), label: "Last 1 Year" };
      }
      case "custom": {
        const start = from || formatDate(today);
        const end = to || formatDate(today);
        return { startDate: start, endDate: end, label: `${start} to ${end}` };
      }
      default: {
        const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
        return { startDate: formatDate(firstDay), endDate: formatDate(today), label: "This Month" };
      }
    }
  }, []);

  const currentRangeBounds = React.useMemo(() => {
    return getDateBounds(rangePreset, customFrom, customTo);
  }, [getDateBounds, rangePreset, customFrom, customTo]);

  const queryTenant = React.useMemo(() => {
    if (!selected?.organizationId) return "";
    return `&organizationId=${selected.organizationId}${selected.locationId && selected.locationId !== "ALL" ? `&locationId=${selected.locationId}` : ""}`;
  }, [selected?.organizationId, selected?.locationId]);

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const bounds = getDateBounds(rangePreset, customFrom, customTo);
      const catBounds = getDateBounds(categoryPeriod);
      const res = await fetchPurchaseDashboardData({
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        categoryStartDate: catBounds.startDate,
        categoryEndDate: catBounds.endDate,
        trendRange,
        organizationId: selected?.organizationId,
        locationId: selected?.locationId,
      });
      if (res.success && res.data) {
        setPendingTasks(res.data.pendingTasks);
        setKpiData(res.data.kpiData);
        setPurchases(res.data.recentPurchases);
        setPendingDeliveries(res.data.pendingDeliveries);
        setTopVendors(res.data.topVendors);
        setTopItems(res.data.topItems);
        setLowStockItems(res.data.lowStockItems);
        setMonthlyTrends(res.data.monthlyTrends);
        setCategoryBreakdown(res.data.categoryBreakdown);
        setTotalCategorySpend(res.data.totalCategorySpend);
        setSpotAuditList(res.data.spotAudits || []);

        // Check if navigated with view=audit or #shift-end-audit
        const params = new URLSearchParams(window.location.search);
        const view = params.get("view");
        if (view === "audit" || window.location.hash === "#shift-end-audit") {
          setTimeout(() => {
            const el = document.getElementById("shift-end-audit");
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }, 150);
        }

        // Check if navigated with reviewPoId
        const reviewPoId = params.get("reviewPoId");
        if (reviewPoId && res.data.recentPurchases) {
          const targetPo = res.data.recentPurchases.find((p: RecentPurchaseItem) => p.id === reviewPoId);
          if (targetPo) {
            openApprovalModal(targetPo.id, targetPo.poNumber, targetPo.publicToken);
          }
        }

        // Check if navigated with receivePoId
        const receivePoId = params.get("receivePoId");
        if (receivePoId && res.data.recentPurchases) {
          const targetPo = res.data.recentPurchases.find((p: RecentPurchaseItem) => p.id === receivePoId);
          if (targetPo) {
            openReceiveModal(targetPo);
          } else {
            // Load by minimal stub so receive-details can still fetch it
            openReceiveModal({
              id: receivePoId,
              poNumber: "Purchase Order",
              vendorName: "Vendor",
              amount: 0,
              date: new Date().toISOString(),
              status: "RECEIVE",
              rawStatus: "pending_receipt",
              itemsCount: 0,
            });
          }
        }
      } else {
        setError(res.error || "Failed to load purchasing dashboard data");
      }
    } catch (err: any) {
      setError(err?.message || "An unexpected network error occurred");
    } finally {
      setLoading(false);
    }
  }, [getDateBounds, rangePreset, customFrom, customTo, categoryPeriod, trendRange, selected?.organizationId, selected?.locationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSkipRoutineTask = async (taskId: string, vendorName: string) => {
    if (!window.confirm(`Skip routine task for ${vendorName}? This will remove it from the active queue without creating a PO.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/tasks/${taskId}/skip`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Skipped from Purchasing Dashboard" }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data?.error || "Failed to skip routine task.");
        return;
      }
      await loadData();
    } catch (err: any) {
      alert(err?.message || "Failed to skip routine task.");
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0
    }).format(val);
  };

  const getStatusCapsule = (status: string, escalationLevel?: number) => {
    const s = status.toUpperCase();
    if (s === "COMPLETED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#dcfce7",
          color: "#16a34a",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Closed / Invoiced
        </span>
      );
    }
    if (s === "AUDITED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#f3e8ff",
          color: "#7e22ce",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Audited
        </span>
      );
    }
    if (s === "AWAITING AUDIT") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fef3c7",
          color: "#b45309",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Awaiting Audit
        </span>
      );
    }
    if (s === "RECEIVED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#e0e7ff",
          color: "#4338ca",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Received
        </span>
      );
    }
    if (s === "DELAYED" || s === "OVERDUE") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fee2e2",
          color: "#dc2626",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Delayed
        </span>
      );
    }
    if (s === "IN TRANSIT") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fef3c7",
          color: "#d97706",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          In Transit
        </span>
      );
    }
    if (s === "AWAITING") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fef3c7",
          color: "#d97706",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Awaiting
        </span>
      );
    }
    if (s === "PARTIALLY RECEIVED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#ffedd5",
          color: "#ea580c",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Partially Received
        </span>
      );
    }
    if (s === "REJECTED" || s === "CANCELLED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fee2e2",
          color: "#dc2626",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          {s === "CANCELLED" ? "Cancelled" : "Rejected"}
        </span>
      );
    }
    if (s === "RECEIVE" || s === "SENT") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#dbeafe",
          color: "#1d4ed8",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Receive
        </span>
      );
    }
    if (s === "MAX ESCALATED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fee2e2",
          color: "#dc2626",
          border: "1px solid #fecaca",
          fontSize: "11px",
          fontWeight: 700,
          display: "inline-flex",
          alignItems: "center",
          gap: "5px"
        }}>
          <span style={{
            width: "6px",
            height: "6px",
            borderRadius: "50%",
            backgroundColor: "#dc2626",
            display: "inline-block"
          }} />
          Max Escalated
        </span>
      );
    }
    if (s === "ESCALATED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#ffedd5",
          color: "#ea580c",
          border: "1px solid #fed7aa",
          fontSize: "11px",
          fontWeight: 700,
          display: "inline-flex",
          alignItems: "center",
          gap: "5px"
        }}>
          <span style={{
            width: "6px",
            height: "6px",
            borderRadius: "50%",
            backgroundColor: "#ea580c",
            display: "inline-block"
          }} />
          {escalationLevel ? `Escalated (L${escalationLevel})` : "Escalated"}
        </span>
      );
    }
    if (s === "CYCLE STARTED" || s === "ASSESSMENT PENDING") {
      const isPending = s === "ASSESSMENT PENDING";
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: isPending ? "#fef3c7" : "#eff6ff",
          color: isPending ? "#b45309" : "#1d4ed8",
          border: `1px solid ${isPending ? "#fde68a" : "#bfdbfe"}`,
          fontSize: "11px",
          fontWeight: 700,
          display: "inline-flex",
          alignItems: "center",
          gap: "5px"
        }}>
          <span style={{
            width: "6px",
            height: "6px",
            borderRadius: "50%",
            backgroundColor: isPending ? "#d97706" : "#2563eb",
            display: "inline-block"
          }} />
          {isPending ? "PO Pending" : "Cycle Started"}
        </span>
      );
    }
    if (s === "PENDING APPROVAL") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#fef3c7",
          color: "#b45309",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Pending Approval
        </span>
      );
    }
    if (s === "APPROVED") {
      return (
        <span style={{
          padding: "3px 10px",
          borderRadius: "99px",
          backgroundColor: "#f0fdf4",
          color: "#15803d",
          fontSize: "11px",
          fontWeight: 600,
          display: "inline-block"
        }}>
          Approved
        </span>
      );
    }
    return (
      <span style={{
        padding: "3px 10px",
        borderRadius: "99px",
        backgroundColor: "#f1f5f9",
        color: "#64748b",
        fontSize: "11px",
        fontWeight: 600,
        display: "inline-block"
      }}>
        {status}
      </span>
    );
  };

  // Compute Conic Gradient from live Category Breakdown
  const conicGradientString = React.useMemo(() => {
    if (!categoryBreakdown || categoryBreakdown.length === 0) {
      return "conic-gradient(#e2e8f0 0% 100%)";
    }
    let currentPct = 0;
    const parts = categoryBreakdown.map((cat) => {
      const start = currentPct;
      const end = currentPct + (cat.percentage || 0);
      currentPct = end;
      return `${cat.color} ${start}% ${end}%`;
    });
    // Ensure 100% completion
    if (currentPct < 100 && parts.length > 0) {
      const last = categoryBreakdown[categoryBreakdown.length - 1];
      parts[parts.length - 1] = `${last.color} ${currentPct - (last.percentage || 0)}% 100%`;
    }
    return `conic-gradient(${parts.join(", ")})`;
  }, [categoryBreakdown]);

  // Compute dynamic scale and coords for SVG Monthly Trend
  const maxTrendSpend = React.useMemo(() => {
    const maxVal = Math.max(...monthlyTrends.map(m => m.total), 10000);
    return Math.ceil(maxVal / 10000) * 10000;
  }, [monthlyTrends]);

  const handleSendWhatsApp = async (po: RecentPurchaseItem) => {
    const resolvedPolicy = resolveWhatsappPreferences({
      orgDispatchMode: po.whatsappDispatchMode,
      orgContentFormat: po.whatsappContentFormat,
      vendorPreference: po.poWhatsappPreference,
      vendorDeliveryMethod: po.poDeliveryMethod,
    });

    if (resolvedPolicy.isGloballyDisabled || resolvedPolicy.dispatchMode === "NO_WHATSAPP") {
      alert("WhatsApp dispatch is currently disabled for this organization/vendor.");
      return;
    }

    if (resolvedPolicy.dispatchMode === "API_AUTOMATED") {
      try {
        const sendRes = await fetch(`/api/purchase-orders/${po.id}/send-whatsapp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        const d = await sendRes.json();
        if (d.success) {
          alert(`PO #${po.poNumber} sent successfully via WhatsApp API.`);
          loadData();
        } else {
          alert(d.error || "Failed to dispatch via WhatsApp API.");
        }
      } catch (err: any) {
        alert(err?.message || "Failed to dispatch via WhatsApp API.");
      }
      return;
    }

    let lines: any[] | null = null;
    try {
      if (po.publicToken) {
        const poRes = await fetch(`/api/public/po?token=${po.publicToken}`);
        if (poRes.ok) {
          const poData = await poRes.json();
          if (poData.lines && poData.lines.length > 0) {
            lines = poData.lines;
          }
        }
      }
    } catch (err) {
      console.error("Error fetching PO lines for WhatsApp message:", err);
    }

    const { whatsappUrl } = buildPoWhatsappMessage({
      poNumber: po.poNumber,
      totalAmount: po.amount,
      publicToken: po.publicToken || po.id,
      lines: lines,
      vendorPhone: po.vendorPhone,
      poWhatsappPreference: resolvedPolicy.contentFormat,
      whatsappPoTemplate: po.whatsappPoTemplate
    });

    try {
      await fetch(`/api/purchase-orders/${po.id}/mark-sent`, { method: "POST" });
    } catch (e) {
      console.error("Failed to mark PO as sent:", e);
    }

    openWhatsAppUrl(whatsappUrl);
    loadData();
  };

  return (
    <>
      {/* 1. Scoped Style Block */}
      <style>{`
        .dashboard-root {
          background-color: #f8fafc;
          min-height: 100vh;
          padding: 10px 16px 24px 16px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          box-sizing: border-box;
          width: 100%;
        }
        .premium-card {
          background-color: #ffffff;
          border: 1px solid #edf2f7;
          border-radius: 10px;
          box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.04), 0 1px 2px 0 rgba(0, 0, 0, 0.02);
          padding: 14px 16px;
          box-sizing: border-box;
        }
        .kpi-card-clickable {
          cursor: pointer;
          text-decoration: none !important;
          color: inherit;
          display: flex;
          padding: 10px 12px !important;
          transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
          position: relative;
        }
        .kpi-card-clickable,
        .kpi-card-clickable:hover,
        .kpi-card-clickable:focus,
        .kpi-card-clickable:active,
        .kpi-card-clickable * {
          text-decoration: none !important;
        }
        .kpi-card-clickable:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 16px -2px rgba(0, 0, 0, 0.08), 0 2px 4px -1px rgba(0, 0, 0, 0.04);
          border-color: #cbd5e1;
        }
        .kpi-card-clickable:active {
          transform: translateY(0);
        }
        .dashboard-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
          flex-wrap: wrap;
        }
        .kpi-grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 10px;
          margin-bottom: 12px;
          width: 100%;
        }
        .analytics-grid {
          display: grid;
          grid-template-columns: 58% 42%;
          gap: 12px;
          margin-bottom: 12px;
          width: 100%;
        }
        .tables-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 540px), 1fr));
          gap: 12px;
          margin-bottom: 14px;
          width: 100%;
        }
        .performance-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          margin-bottom: 14px;
          width: 100%;
        }
        .kpi-value {
          font-size: 18px;
          font-weight: 700;
          color: #0f172a;
          margin: 1px 0;
          line-height: 1.2;
          letter-spacing: -0.01em;
          white-space: nowrap;
        }
        .kpi-label {
          font-size: 11px;
          font-weight: 600;
          color: #64748b;
          text-transform: none;
          white-space: nowrap;
        }
        .table-header {
          background-color: #f8fafc;
          padding: 8px 10px;
          font-size: 11px;
          font-weight: 600;
          color: #64748b;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          text-align: left;
          border-bottom: 1px solid #e2e8f0;
          white-space: nowrap;
        }
        .table-cell {
          padding: 8px 10px;
          border-bottom: 1px solid #f1f5f9;
          color: #1e293b;
          font-size: 13px;
          vertical-align: middle;
        }
        .desktop-only-feed::-webkit-scrollbar,
        .table-scroll-container::-webkit-scrollbar {
          height: 6px;
        }
        .desktop-only-feed::-webkit-scrollbar-thumb,
        .table-scroll-container::-webkit-scrollbar-thumb {
          background-color: #cbd5e1;
          border-radius: 3px;
        }
        .mobile-only-feed {
          display: none;
        }
        .desktop-only-feed {
          display: block;
        }

        /* Medium screens & tablets (<= 1024px): stack gracefully */
        @media (max-width: 1024px) {
          .analytics-grid {
            grid-template-columns: 1fr !important;
            gap: 12px !important;
          }
          .tables-grid {
            grid-template-columns: 1fr !important;
            gap: 12px !important;
          }
          .performance-grid {
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)) !important;
            gap: 12px !important;
          }
        }

        /* Responsive Mobile & APK Viewport Optimizations */
        @media (max-width: 768px) {
          .dashboard-root { 
            padding: 12px 12px 80px 12px; 
            max-width: 100vw;
            overflow-x: hidden;
          }
          .dashboard-header { 
            flex-direction: column; 
            align-items: stretch; 
            gap: 12px;
          }
          .dashboard-header > div:first-child h1 {
            font-size: 20px !important;
          }
          .dashboard-header-actions {
            display: grid !important;
            grid-template-columns: 1fr auto auto;
            width: 100%;
            gap: 8px;
          }
          .dashboard-header-actions .date-trigger-btn {
            width: 100%;
            justify-content: space-between;
            min-height: 42px;
          }
          .dashboard-header-actions .quick-po-btn {
            min-height: 42px;
            padding: 8px 12px !important;
            white-space: nowrap;
          }
          .dashboard-header-actions .refresh-btn {
            min-height: 42px;
            min-width: 42px;
          }

          /* KPI Horizontal Snap-Scroll Strip for mobile touch */
          .kpi-grid { 
            display: flex !important;
            overflow-x: auto !important;
            scroll-snap-type: x mandatory;
            -webkit-overflow-scrolling: touch;
            gap: 10px !important;
            padding-bottom: 8px;
            margin-bottom: 14px !important;
          }
          .kpi-grid::-webkit-scrollbar {
            display: none;
          }
          .kpi-grid > .kpi-card-clickable {
            flex: 0 0 78% !important;
            min-width: 240px;
            scroll-snap-align: start;
            padding: 14px 16px !important;
          }

          /* Mobile Analytics: Clean Vertical Stack */
          .analytics-grid { 
            display: flex !important;
            flex-direction: column !important;
            gap: 12px !important;
            margin-bottom: 14px !important;
          }
          .analytics-grid > div {
            width: 100% !important;
          }

          .tables-grid { 
            grid-template-columns: 1fr !important; 
            gap: 14px !important;
          }
          .desktop-only-feed { display: none !important; }
          .mobile-only-feed { display: flex !important; flex-direction: column; gap: 10px; }
          
          .performance-grid { 
            grid-template-columns: 1fr !important; 
            gap: 14px !important;
          }
          .performance-grid > div:nth-child(1),
          .performance-grid > div:nth-child(2) { 
            display: flex !important; 
          }

          /* Mobile Card Action Buttons with Large Touch Area */
          .mobile-action-btn {
            min-height: 38px !important;
            padding: 6px 12px !important;
            font-size: 12px !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            border-radius: 6px !important;
            font-weight: 600 !important;
          }
        }
      `}</style>

      {/* 2. Main Dashboard Root */}
      <div className="dashboard-root">
        {/* Header */}
        <header className="dashboard-header">
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: 700, color: "#1e293b", margin: "0 0 4px 0", letterSpacing: "-0.01em" }}>
              Purchase Dashboard
            </h1>
            <p style={{ fontSize: "13px", color: "#64748b", margin: 0 }}>
              Overview of your restaurant purchases, receipts and supplier performance
            </p>
          </div>

          <div className="dashboard-header-actions" style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            {/* Date Range Selector Dropdown */}
            <div style={{ position: "relative" }}>
              <button
                type="button"
                className="date-trigger-btn"
                onClick={() => setIsDateMenuOpen((prev) => !prev)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "7px",
                  padding: "7px 14px",
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "#334155",
                  boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
                  cursor: "pointer"
                }}
              >
                <Calendar size={14} style={{ color: "#64748b" }} />
                <span>{currentRangeBounds.label}</span>
                <ChevronDown size={13} style={{ color: "#94a3b8" }} />
              </button>

              {isDateMenuOpen && (
                <div style={{
                  position: "absolute",
                  top: "100%",
                  right: 0,
                  marginTop: "6px",
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  boxShadow: "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)",
                  width: "240px",
                  maxWidth: "90vw",
                  zIndex: 50,
                  padding: "8px"
                }}>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", padding: "4px 8px 8px 8px" }}>
                    Select Range
                  </div>
                  {[
                    { key: "today", label: "Today" },
                    { key: "yesterday", label: "Yesterday" },
                    { key: "last_7_days", label: "Last 7 Days" },
                    { key: "last_15_days", label: "Last 15 Days" },
                    { key: "this_month", label: "This Month" },
                    { key: "last_month", label: "Last Month" },
                    { key: "last_3_months", label: "Last 3 Months" },
                    { key: "last_6_months", label: "Last 6 Months" },
                    { key: "last_1_year", label: "Last 1 Year" },
                    { key: "custom", label: "Custom Range" },
                  ].map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => {
                        setRangePreset(option.key);
                        if (option.key !== "custom") {
                          setIsDateMenuOpen(false);
                        }
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "8px 10px",
                        fontSize: "13px",
                        textAlign: "left",
                        borderRadius: "5px",
                        border: "none",
                        backgroundColor: rangePreset === option.key ? "#f1f5f9" : "transparent",
                        color: rangePreset === option.key ? "#0f172a" : "#475569",
                        fontWeight: rangePreset === option.key ? 600 : 400,
                        cursor: "pointer"
                      }}
                    >
                      <span>{option.label}</span>
                      {rangePreset === option.key && <span style={{ color: "#7c3a27", fontSize: "10px" }}>✓</span>}
                    </button>
                  ))}

                  {rangePreset === "custom" && (
                    <div style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px solid #f1f5f9", display: "flex", flexDirection: "column", gap: "6px" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                        <span style={{ fontSize: "10px", color: "#64748b" }}>From:</span>
                        <input
                          type="date"
                          value={customFrom}
                          onChange={(e) => setCustomFrom(e.target.value)}
                          style={{ padding: "6px 8px", fontSize: "13px", border: "1px solid #cbd5e1", borderRadius: "4px" }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                        <span style={{ fontSize: "10px", color: "#64748b" }}>To:</span>
                        <input
                          type="date"
                          value={customTo}
                          onChange={(e) => setCustomTo(e.target.value)}
                          style={{ padding: "6px 8px", fontSize: "13px", border: "1px solid #cbd5e1", borderRadius: "4px" }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsDateMenuOpen(false)}
                        style={{
                          marginTop: "4px",
                          backgroundColor: "#7c3a27",
                          color: "#ffffff",
                          border: "none",
                          borderRadius: "4px",
                          padding: "8px",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        Apply Filter
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Refresh Button */}
            <button
              type="button"
              className="refresh-btn"
              onClick={() => loadData()}
              title="Refresh Data"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: "7px",
                padding: "7px 11px",
                cursor: "pointer",
                color: "#475569",
                boxShadow: "0 1px 2px rgba(0,0,0,0.03)"
              }}
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>

            {/* Quick Purchase Primary Button */}
            {(session?.isOwner || selected?.permissions?.includes("purchasing.create_po:create")) && (
              <button
                type="button"
                className="quick-po-btn"
                onClick={() => {
                  if (!selected?.organizationId || !selected?.locationId || selected.locationId === "ALL") {
                    alert("Please select an active branch context first.");
                    return;
                  }
                  setIsQuickPurchaseOpen(true);
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  backgroundColor: "#7c3a27",
                  color: "#ffffff",
                  padding: "7px 16px",
                  fontSize: "13px",
                  fontWeight: 600,
                  borderRadius: "7px",
                  border: "none",
                  cursor: "pointer",
                  boxShadow: "0 1px 3px rgba(124, 58, 39, 0.25)"
                }}
              >
                <Zap size={14} />
                <span>Quick PO ⚡</span>
              </button>
            )}
          </div>
        </header>

        {/* Error Banner */}
        {error && (
          <div style={{
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: "10px",
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "16px",
            color: "#991b1b"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <AlertCircle size={17} />
              <span style={{ fontSize: "13px", fontWeight: 600 }}>{error}</span>
            </div>
            <button type="button" onClick={() => loadData()} style={{ background: "none", border: "none", color: "#991b1b", fontWeight: 700, cursor: "pointer", fontSize: "12px" }}>
              Retry
            </button>
          </div>
        )}

        {/* Pending Tasks Banner */}
        {!loading && pendingTasks.length > 0 && (
          <ActionRequiredBanner
            tasks={pendingTasks as any}
            onTaskResolved={() => loadData()}
          />
        )}

        {/* 1. KPI Row (5-column Grid - 100% Real Live DB Data - Clickable to Filtered Reports) */}
        <div className="kpi-grid">
          {/* Total Purchase Value */}
          <Link
            href={`/purchasing/reports?type=all&from=${currentRangeBounds.startDate}&to=${currentRangeBounds.endDate}${queryTenant}`}
            className="premium-card kpi-card-clickable"
            style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
            title="Click to view all purchase records justifying this spend"
          >
            <div style={{ width: "30px", height: "30px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, backgroundColor: "#eff6ff", color: "#3b82f6" }}>
              <FileText size={15} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="kpi-label">Total Purchase Value</div>
              <div className="kpi-value">
                {formatCurrency(kpiData.totalMonthlySpend)}
              </div>
              <div style={{ fontSize: "10px", fontWeight: 600, color: kpiData.spendVsLastMonthPercent > 0 ? "#16a34a" : kpiData.spendVsLastMonthPercent < 0 ? "#dc2626" : "#64748b", display: "flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <span style={{ fontSize: "8px" }}>{kpiData.spendVsLastMonthPercent > 0 ? "▲" : kpiData.spendVsLastMonthPercent < 0 ? "▼" : "—"}</span>
                <span>{Math.abs(kpiData.spendVsLastMonthPercent)}%</span>
                <span style={{ color: "#94a3b8", fontWeight: 400 }}>vs prev mo</span>
              </div>
            </div>
          </Link>

          {/* Purchase Orders */}
          <Link
            href={`/purchasing/reports?type=all_orders&from=${currentRangeBounds.startDate}&to=${currentRangeBounds.endDate}${queryTenant}`}
            className="premium-card kpi-card-clickable"
            style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
            title={`Click to view all ${kpiData.totalOrdersCount} purchase orders`}
          >
            <div style={{ width: "30px", height: "30px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, backgroundColor: "#e0f2fe", color: "#0284c7" }}>
              <ShoppingCart size={15} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="kpi-label">Purchase Orders</div>
              <div className="kpi-value">{kpiData.totalOrdersCount}</div>
              <div style={{ fontSize: "10px", fontWeight: 600, color: kpiData.ordersThisMonthCount > 0 ? "#16a34a" : "#64748b", display: "flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
                <span style={{ fontSize: "8px" }}>{kpiData.ordersThisMonthCount > 0 ? "▲" : "—"}</span>
                <span>{kpiData.ordersThisMonthCount} this month</span>
              </div>
            </div>
          </Link>

          {/* Goods Received */}
          <Link
            href={`/purchasing/reports?type=goods_received&from=${currentRangeBounds.startDate}&to=${currentRangeBounds.endDate}${queryTenant}`}
            className="premium-card kpi-card-clickable"
            style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
            title={`Click to view all ${kpiData.goodsReceivedCount} received orders`}
          >
            <div style={{ width: "30px", height: "30px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, backgroundColor: "#dcfce7", color: "#16a34a" }}>
              <Truck size={15} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="kpi-label">Goods Received</div>
              <div className="kpi-value">{kpiData.goodsReceivedCount}</div>
              <div style={{ fontSize: "10px", fontWeight: 600, color: kpiData.goodsReceivedCount > 0 ? "#16a34a" : "#64748b", display: "flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
                <span style={{ fontSize: "8px" }}>{kpiData.goodsReceivedCount > 0 ? "▲" : "—"}</span>
                <span>{kpiData.goodsReceivedCount} this month</span>
              </div>
            </div>
          </Link>

          {/* Pending Receipts */}
          <Link
            href={`/purchasing/reports?type=pending_receipts${queryTenant}`}
            className="premium-card kpi-card-clickable"
            style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
            title={`Click to view the ${kpiData.pendingReceiptsCount} pending receipt orders`}
          >
            <div style={{ width: "30px", height: "30px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, backgroundColor: "#fef3c7", color: "#d97706" }}>
              <Clock size={15} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="kpi-label">Pending Receipts</div>
              <div className="kpi-value">{kpiData.pendingReceiptsCount}</div>
              <div style={{ fontSize: "10px", fontWeight: 600, color: kpiData.overdueCount > 0 ? "#dc2626" : "#64748b", display: "flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {kpiData.overdueCount > 0 ? (
                  <>
                    <span style={{ fontSize: "8px" }}>▲</span>
                    <span>{kpiData.overdueCount} awaiting</span>
                  </>
                ) : (
                  <span>On schedule</span>
                )}
              </div>
            </div>
          </Link>

          {/* Pending Bills */}
          <Link
            href={`/purchasing/reports?type=pending_bills${queryTenant}`}
            className="premium-card kpi-card-clickable"
            style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}
            title={`Click to view all ${kpiData.pendingBillsCount} pending invoices / bills`}
          >
            <div style={{ width: "30px", height: "30px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, backgroundColor: "#ffedd5", color: "#ea580c" }}>
              <Wallet size={15} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="kpi-label">Pending Bills</div>
              <div className="kpi-value">{formatCurrency(kpiData.pendingBillsAmount)}</div>
              <div style={{ fontSize: "10px", fontWeight: 500, color: "#d97706", whiteSpace: "nowrap" }}>
                <span>{kpiData.pendingBillsCount} invoices</span>
              </div>
            </div>
          </Link>
        </div>

        {/* 2. Analytics Row (63% / 37% Grid - Connected to Live Aggregations) */}
        <div className="analytics-grid">
          {/* Monthly Trend */}
          <div className="premium-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>Monthly Purchase Trend</h2>
              <div style={{ display: "inline-flex", backgroundColor: "#f1f5f9", borderRadius: "6px", padding: "2px", gap: "2px" }}>
                {(["3M", "6M", "12M"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setTrendRange(r)}
                    style={{
                      border: "none",
                      background: trendRange === r ? "#451a03" : "transparent",
                      color: trendRange === r ? "#ffffff" : "#64748b",
                      padding: "4px 10px",
                      fontSize: "11px",
                      fontWeight: 600,
                      borderRadius: "4px",
                      cursor: "pointer"
                    }}
                  >
                    {r === "3M" ? "3 Months" : r === "6M" ? "6 Months" : "12 Months"}
                  </button>
                ))}
              </div>
            </div>

            {/* High-Fidelity SVG Stacked Chart with Live Trend Data */}
            <div style={{ position: "relative", width: "100%", height: "230px" }}>
              <svg viewBox="0 0 540 210" style={{ width: "100%", height: "100%", overflow: "visible" }}>
                {/* Horizontal Grid lines */}
                <g stroke="#f1f5f9" strokeWidth="1">
                  <line x1="72" y1="20" x2="520" y2="20" />
                  <line x1="72" y1="55" x2="520" y2="55" />
                  <line x1="72" y1="90" x2="520" y2="90" />
                  <line x1="72" y1="125" x2="520" y2="125" />
                  <line x1="72" y1="160" x2="520" y2="160" />
                </g>

                {/* Y-Axis Labels based on max trend spend */}
                <g fill="#94a3b8" fontSize="10" textAnchor="end">
                  <text x="64" y="24">{formatCurrency(maxTrendSpend)}</text>
                  <text x="64" y="59">{formatCurrency(Math.round(maxTrendSpend * 0.75))}</text>
                  <text x="64" y="94">{formatCurrency(Math.round(maxTrendSpend * 0.50))}</text>
                  <text x="64" y="129">{formatCurrency(Math.round(maxTrendSpend * 0.25))}</text>
                  <text x="64" y="164">₹ 0</text>
                </g>

                {/* Live Stacked Bars */}
                {monthlyTrends.map((col, idx) => {
                  const count = monthlyTrends.length || 1;
                  const availableWidth = 440;
                  const step = availableWidth / count;
                  const barWidth = Math.min(28, Math.max(16, Math.floor(step * 0.55)));
                  const xPos = 82 + (idx + 0.5) * step;
                  const baseY = 160;
                  const scale = 140 / (maxTrendSpend || 1);

                  const hGreen = Math.max(2, Math.round(col.vegetables * scale));
                  const hBrown = Math.max(2, Math.round(col.meat * scale));
                  const hYellow = Math.max(2, Math.round(col.dry * scale));
                  const hBlue = Math.max(2, Math.round(col.others * scale));

                  const yGreen = baseY - hGreen;
                  const yBrown = yGreen - hBrown;
                  const yYellow = yBrown - hYellow;
                  const yBlue = yYellow - hBlue;

                  return (
                    <g key={idx}>
                      <rect x={xPos - barWidth / 2} y={yGreen} width={barWidth} height={hGreen} fill="#22c55e" />
                      <rect x={xPos - barWidth / 2} y={yBrown} width={barWidth} height={hBrown} fill="#9a3412" />
                      <rect x={xPos - barWidth / 2} y={yYellow} width={barWidth} height={hYellow} fill="#f59e0b" />
                      <rect x={xPos - barWidth / 2} y={yBlue} width={barWidth} height={hBlue} rx="3" fill="#38bdf8" />
                      <text x={xPos} y="178" fill="#64748b" fontSize={count > 6 ? "9" : "11"} textAnchor="middle">{col.month}</text>
                    </g>
                  );
                })}

                {/* Overlaid Total Trend Line */}
                {monthlyTrends.length > 1 && (
                  <>
                    <polyline
                      fill="none"
                      stroke="#3b1d11"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      points={monthlyTrends.map((col, idx) => {
                        const count = monthlyTrends.length || 1;
                        const availableWidth = 440;
                        const step = availableWidth / count;
                        const xPos = 82 + (idx + 0.5) * step;
                        const scale = 140 / (maxTrendSpend || 1);
                        const yPos = 160 - Math.round(col.total * scale);
                        return `${xPos},${Math.max(20, yPos)}`;
                      }).join(" ")}
                    />
                    {monthlyTrends.map((col, idx) => {
                      const count = monthlyTrends.length || 1;
                      const availableWidth = 440;
                      const step = availableWidth / count;
                      const xPos = 82 + (idx + 0.5) * step;
                      const scale = 140 / (maxTrendSpend || 1);
                      const yPos = Math.max(20, 160 - Math.round(col.total * scale));
                      return (
                        <circle key={idx} cx={xPos} cy={yPos} r="3.5" fill="#3b1d11" stroke="#ffffff" strokeWidth="1.5" />
                      );
                    })}
                  </>
                )}
              </svg>
            </div>

            {/* Bottom Legend */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "16px", marginTop: "8px", fontSize: "11px", color: "#64748b" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", backgroundColor: "#22c55e" }} />
                <span>Vegetables & Fruits</span>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", backgroundColor: "#9a3412" }} />
                <span>Non-Veg & Seafood</span>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", backgroundColor: "#f59e0b" }} />
                <span>Dry Items & Groceries</span>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", backgroundColor: "#38bdf8" }} />
                <span>Others</span>
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ width: "12px", height: "2px", backgroundColor: "#3b1d11", display: "inline-block", position: "relative" }}>
                  <span style={{ width: "4px", height: "4px", borderRadius: "50%", backgroundColor: "#3b1d11", position: "absolute", top: "-1px", left: "4px" }} />
                </span>
                <span>Total</span>
              </span>
            </div>
          </div>

          {/* Category Donut - Connected to Live DB Category Breakdown */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>Purchase by Category</h2>
              <select
                value={categoryPeriod}
                onChange={(e) => setCategoryPeriod(e.target.value)}
                aria-label="Select Purchase by Category period"
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#334155",
                  backgroundColor: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: "6px",
                  padding: "4px 8px",
                  cursor: "pointer",
                  outline: "none"
                }}
              >
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="this_week">This Week</option>
                <option value="last_week">Last Week</option>
                <option value="this_month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="last_3_months">Last 3 Months</option>
                <option value="last_6_months">Last 6 Months</option>
                <option value="last_1_year">Last 1 Year</option>
              </select>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
              {/* Donut Chart */}
              <div style={{
                width: "122px",
                height: "122px",
                borderRadius: "50%",
                background: conicGradientString,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0
              }}>
                <div style={{ width: "78px", height: "78px", borderRadius: "50%", backgroundColor: "#ffffff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#0f172a" }}>
                    {formatCurrency(totalCategorySpend)}
                  </span>
                  <span style={{ fontSize: "7.5px", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>TOTAL PURCHASE</span>
                </div>
              </div>

              {/* Dynamic Category Breakdown Table */}
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", width: "100%", fontSize: "11px" }}>
                {categoryBreakdown.length === 0 ? (
                  <div style={{ color: "#64748b", fontSize: "12px", fontWeight: 500 }}>
                    No purchases in this period
                  </div>
                ) : (
                  categoryBreakdown.map((cat, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <span style={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: cat.color, flexShrink: 0 }} />
                        <span style={{ color: "#334155" }}>{cat.name}</span>
                      </span>
                      <span style={{ display: "inline-flex", gap: "8px", flexShrink: 0 }}>
                        <span style={{ color: "#94a3b8", width: "26px", textAlign: "right" }}>{cat.percentage}%</span>
                        <span style={{ fontWeight: 600, color: "#1e293b", minWidth: "55px", textAlign: "right" }}>
                          {formatCurrency(cat.value)}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 3. Operational Tables Row (2-column Grid - Live DB Data) */}
        <div className="tables-grid">
          {/* Recent Purchase Orders */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>
                Recent Purchase Orders <span style={{ fontSize: "11px", fontWeight: 500, color: "#64748b" }}>(Last 10 Days)</span>
              </h2>
              <Link href={`/purchasing/reports?type=all_orders&from=${currentRangeBounds.startDate}&to=${currentRangeBounds.endDate}${queryTenant}`} style={{ fontSize: "11px", fontWeight: 600, color: "#2563eb", textDecoration: "none" }}>
                View All
              </Link>
            </div>

            {/* Desktop Table */}
            <div className="desktop-only-feed" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "auto" }}>
                <thead>
                  <tr>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>PO No.</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Date</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Vendor</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Status</th>
                    <th className="table-header" style={{ textAlign: "right", whiteSpace: "nowrap" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", padding: "20px", color: "#64748b", fontSize: "13px" }}>
                        No purchase orders in the last 10 days.
                      </td>
                    </tr>
                  ) : (
                    paginatedPurchases.map((po) => (
                      <tr key={po.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        {/* PO No. - Single line, click opens preview modal */}
                        <td className="table-cell" style={{ fontFamily: "monospace", fontWeight: 600, whiteSpace: "nowrap" }}>
                          {po.publicToken ? (
                            <button
                              type="button"
                              onClick={() => setPreviewToken(po.publicToken!)}
                              title="Click to preview PO document"
                              style={{
                                color: "#2563eb",
                                background: "none",
                                border: "none",
                                padding: 0,
                                cursor: "pointer",
                                fontSize: "inherit",
                                fontFamily: "inherit",
                                fontWeight: 600,
                                textDecoration: "underline",
                                textAlign: "left",
                                whiteSpace: "nowrap"
                              }}
                            >
                              {po.poNumber}
                            </button>
                          ) : (
                            <span style={{ color: "#475569", whiteSpace: "nowrap" }}>{po.poNumber}</span>
                          )}
                        </td>

                        {/* Date - Single line */}
                        <td className="table-cell" style={{ color: "#64748b", whiteSpace: "nowrap" }}>
                          {po.date}
                        </td>

                        {/* Vendor Name - Single line with ellipsis if long */}
                        <td className="table-cell" style={{ fontWeight: 600, color: "#1e293b", whiteSpace: "nowrap", maxWidth: "220px", overflow: "hidden", textOverflow: "ellipsis" }} title={po.vendorName}>
                          {po.vendorName}
                        </td>

                        {/* Status Capsule */}
                        <td className="table-cell" style={{ whiteSpace: "nowrap" }}>
                          {getStatusCapsule(po.status, po.escalationLevel)}
                        </td>

                        {/* Actions */}
                        <td className="table-cell" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: "6px" }}>
                            {/* Ongoing Routine Task: Get Closing Stock (before closing stock is submitted, including escalated tasks) */}
                            {po.isRoutineTask && (po.status === "CYCLE STARTED" || po.status === "ESCALATED" || po.status === "MAX ESCALATED") && po.actionUrl && (
                              <Link
                                href={po.actionUrl}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  backgroundColor: "#7c3a27",
                                  color: "#ffffff",
                                  textDecoration: "none",
                                  borderRadius: "4px",
                                  padding: "3px 9px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  boxShadow: "0 1px 2px rgba(124, 58, 39, 0.25)"
                                }}
                                title="Open scheduled stock assessment to create PO"
                              >
                                <Zap size={12} />
                                <span>Get Closing Stock</span>
                              </Link>
                            )}

                            {/* Assessment Pending / Audited Routine: Direct Place PO Button */}
                            {(po.status === "ASSESSMENT PENDING" || po.status === "AUDITED") && (
                              <Link
                                href={po.actionUrl || `/purchasing/purchase-orders/create?vendorName=${encodeURIComponent(po.vendorName)}&taskId=${po.id}${selected?.organizationId ? `&organizationId=${selected.organizationId}` : ""}${selected?.locationId ? `&locationId=${selected.locationId}` : ""}`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  backgroundColor: "#7c3a27",
                                  color: "#ffffff",
                                  textDecoration: "none",
                                  borderRadius: "4px",
                                  padding: "3px 9px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  boxShadow: "0 1px 2px rgba(124, 58, 39, 0.25)"
                                }}
                                title="Place Purchase Order for this stock"
                              >
                                <Zap size={12} />
                                <span>Place PO</span>
                              </Link>
                            )}

                            {/* Global Users Only: Skip stale/unwanted routine task without creating dummy PO */}
                            {po.isRoutineTask && (session?.isOwner || session?.isGlobalUser) && po.status !== "AUDITED" && po.status !== "CANCELLED" && (
                              <button
                                type="button"
                                onClick={() => handleSkipRoutineTask(po.id, po.vendorName)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  backgroundColor: "#ffffff",
                                  color: "#64748b",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: "4px",
                                  padding: "3px 8px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer"
                                }}
                                title="Skip routine task (Global Users only)"
                              >
                                <span>Skip</span>
                              </button>
                            )}

                            {/* Review & Approve Button - For pending_approval POs */}
                            {!po.isRoutineTask && (po.rawStatus === "pending_approval" || po.rawStatus === "pending_review") && (
                              <button
                                type="button"
                                onClick={() => openApprovalModal(po.id, po.poNumber, po.publicToken)}
                                title="Review and Approve PO"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  backgroundColor: "#059669",
                                  color: "#ffffff",
                                  border: "none",
                                  borderRadius: "4px",
                                  padding: "3px 9px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  boxShadow: "0 1px 2px rgba(5, 150, 105, 0.25)"
                                }}
                              >
                                <CheckCircle2 size={12} />
                                <span>Review</span>
                              </button>
                            )}

                            {/* WhatsApp Action Button - For approved or sent POs (hide once received/completed/audited) */}
                            {!po.isRoutineTask && po.rawStatus !== "pending_approval" && po.rawStatus !== "pending_review" && po.rawStatus !== "received" && po.rawStatus !== "completed" && po.rawStatus !== "audited" && (
                              <button
                                type="button"
                                onClick={() => handleSendWhatsApp(po)}
                                title={po.isSentToVendor ? "Already sent to vendor (Click to re-send)" : (po.vendorPhone ? `Send WhatsApp to ${po.vendorPhone}` : "Share PO on WhatsApp")}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  backgroundColor: po.isSentToVendor ? "#f1f5f9" : "#25D366",
                                  color: po.isSentToVendor ? "#475569" : "#ffffff",
                                  border: po.isSentToVendor ? "1px solid #cbd5e1" : "none",
                                  borderRadius: "4px",
                                  padding: "3px 8px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  boxShadow: po.isSentToVendor ? "none" : "0 1px 2px rgba(37, 211, 102, 0.25)"
                                }}
                              >
                                <MessageCircle size={12} />
                                <span>{po.isSentToVendor ? "Resend" : "WhatsApp"}</span>
                              </button>
                            )}

                            {/* Quick Receive Goods Action - Only when approved/sent/in transit and NOT already received */}
                            {!po.isRoutineTask && !po.receivedByUserId && !po.cashierBillAmount && po.rawStatus !== "received" && po.rawStatus !== "completed" && po.rawStatus !== "audited" && (po.rawStatus === "approved" || po.rawStatus === "sent_to_vendor" || po.rawStatus === "pending_receipt" || po.rawStatus === "in_transit" || po.rawStatus === "ordered") && (
                              <button
                                type="button"
                                onClick={() => openReceiveModal(po)}
                                title="Quick Receive Goods against this PO"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "3px",
                                  backgroundColor: "#2563eb",
                                  color: "#ffffff",
                                  border: "none",
                                  borderRadius: "4px",
                                  padding: "3px 8px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  cursor: "pointer",
                                  boxShadow: "0 1px 2px rgba(37, 99, 235, 0.25)"
                                }}
                              >
                                <PackageCheck size={12} />
                                <span>Receive</span>
                              </button>
                            )}

                            {/* Eye Icon Button linked to Activity Timeline Modal (PO or Task) */}
                            {po.isRoutineTask ? (
                              <button
                                type="button"
                                onClick={() => setTimelineTaskId(po.id)}
                                title="View Task Lifecycle & Audit Timeline"
                                style={{
                                  color: "#475569",
                                  padding: "4px",
                                  background: "#f1f5f9",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: "4px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center"
                                }}
                              >
                                <Eye size={14} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setTimelinePoId(po.id)}
                                title="View Activity & Audit Timeline"
                                style={{
                                  color: "#475569",
                                  padding: "4px",
                                  background: "#f1f5f9",
                                  border: "1px solid #cbd5e1",
                                  borderRadius: "4px",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center"
                                }}
                              >
                                <Eye size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Fallback Cards */}
            <div className="mobile-only-feed">
              {paginatedPurchases.map((po) => (
                <div key={po.id} style={{ border: "1px solid #e2e8f0", borderRadius: "10px", padding: "12px", display: "flex", flexDirection: "column", gap: "10px", backgroundColor: "#ffffff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    {po.publicToken ? (
                      <button
                        type="button"
                        onClick={() => setPreviewToken(po.publicToken!)}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                          fontFamily: "monospace",
                          fontSize: "13px",
                          fontWeight: 700,
                          color: "#2563eb",
                          textDecoration: "underline"
                        }}
                      >
                        {po.poNumber}
                      </button>
                    ) : (
                      <span style={{ fontFamily: "monospace", fontSize: "13px", fontWeight: 700, color: "#1e293b" }}>{po.poNumber}</span>
                    )}
                    <span style={{ fontSize: "12px", color: "#64748b" }}>{po.date}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "14px", fontWeight: 600, color: "#1e293b" }}>{po.vendorName}</span>
                    <div>{getStatusCapsule(po.status, po.escalationLevel)}</div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: "8px", paddingTop: "8px", borderTop: "1px dashed #f1f5f9" }}>
                    {/* Routine Task Assess Button */}
                    {po.isRoutineTask && (po.status === "CYCLE STARTED" || po.status === "ESCALATED" || po.status === "MAX ESCALATED") && po.actionUrl && (
                      <Link
                        href={po.actionUrl}
                        className="mobile-action-btn"
                        style={{
                          gap: "5px",
                          backgroundColor: "#7c3a27",
                          color: "#ffffff",
                          textDecoration: "none",
                          boxShadow: "0 1px 2px rgba(124, 58, 39, 0.25)"
                        }}
                      >
                        <Zap size={13} />
                        <span>Get Closing Stock</span>
                      </Link>
                    )}

                    {/* Assessment Pending / Audited Routine: Direct Place PO Button */}
                    {(po.status === "ASSESSMENT PENDING" || po.status === "AUDITED") && (
                      <Link
                        href={po.actionUrl || `/purchasing/purchase-orders/create?vendorName=${encodeURIComponent(po.vendorName)}&taskId=${po.id}${selected?.organizationId ? `&organizationId=${selected.organizationId}` : ""}${selected?.locationId ? `&locationId=${selected.locationId}` : ""}`}
                        className="mobile-action-btn"
                        style={{
                          gap: "5px",
                          backgroundColor: "#7c3a27",
                          color: "#ffffff",
                          textDecoration: "none",
                          boxShadow: "0 1px 2px rgba(124, 58, 39, 0.25)"
                        }}
                      >
                        <Zap size={13} />
                        <span>Place PO</span>
                      </Link>
                    )}

                    {/* Global Users Only: Skip stale/unwanted routine task */}
                    {po.isRoutineTask && (session?.isOwner || session?.isGlobalUser) && po.status !== "AUDITED" && po.status !== "CANCELLED" && (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => handleSkipRoutineTask(po.id, po.vendorName)}
                        style={{
                          gap: "5px",
                          backgroundColor: "#ffffff",
                          color: "#64748b",
                          border: "1px solid #cbd5e1",
                        }}
                      >
                        <span>Skip</span>
                      </button>
                    )}

                    {/* Review & Approve Button - For pending_approval POs */}
                    {!po.isRoutineTask && (po.rawStatus === "pending_approval" || po.rawStatus === "pending_review") && (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => openApprovalModal(po.id, po.poNumber, po.publicToken)}
                        title="Review and Approve PO"
                        style={{
                          gap: "5px",
                          backgroundColor: "#059669",
                          color: "#ffffff",
                          border: "none",
                          boxShadow: "0 1px 2px rgba(5, 150, 105, 0.25)"
                        }}
                      >
                        <CheckCircle2 size={13} />
                        <span>Review</span>
                      </button>
                    )}

                    {/* WhatsApp Button */}
                    {!po.isRoutineTask && po.rawStatus !== "pending_approval" && po.rawStatus !== "pending_review" && (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => handleSendWhatsApp(po)}
                        title={po.isSentToVendor ? "Already sent to vendor (Click to re-send)" : (po.vendorPhone ? `Send WhatsApp to ${po.vendorPhone}` : "Share PO on WhatsApp")}
                        style={{
                          gap: "5px",
                          backgroundColor: po.isSentToVendor ? "#94a3b8" : "#25D366",
                          color: "#ffffff",
                          border: "none",
                          opacity: po.isSentToVendor ? 0.85 : 1
                        }}
                      >
                        <MessageCircle size={13} />
                        <span>{po.isSentToVendor ? "Sent" : "WhatsApp"}</span>
                      </button>
                    )}

                    {/* Quick Receive Button - Only enabled when NOT already received */}
                    {!po.isRoutineTask && !po.receivedByUserId && !po.cashierBillAmount && po.rawStatus !== "received" && po.rawStatus !== "completed" && po.rawStatus !== "audited" && (po.rawStatus === "approved" || po.rawStatus === "sent_to_vendor" || po.rawStatus === "pending_receipt" || po.rawStatus === "in_transit" || po.rawStatus === "ordered") && (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => openReceiveModal(po)}
                        title="Quick Receive into inventory"
                        style={{
                          gap: "5px",
                          backgroundColor: "#2563eb",
                          color: "#ffffff",
                          border: "none"
                        }}
                      >
                        <PackageCheck size={13} />
                        <span>Receive</span>
                      </button>
                    )}

                    {/* Cancel Button for Active POs */}
                    {!po.isRoutineTask && po.rawStatus !== "completed" && po.rawStatus !== "cancelled" && po.rawStatus !== "rejected" && (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={async () => {
                          const confirmCancel = window.confirm(`Are you sure you want to cancel Purchase Order #${po.poNumber}?`);
                          if (!confirmCancel) return;
                          try {
                            const res = await fetch(`/api/purchase-orders/${po.id}/cancel`, {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ reason: "Cancelled by user from Purchasing Dashboard" })
                            });
                            if (res.ok) {
                              await loadData();
                            } else {
                              const d = await res.json().catch(() => ({}));
                              alert(d.error || "Failed to cancel PO");
                            }
                          } catch (e) {
                            console.error(e);
                            alert("Error cancelling PO");
                          }
                        }}
                        title="Cancel Purchase Order"
                        style={{
                          gap: "4px",
                          backgroundColor: "#fef2f2",
                          color: "#dc2626",
                          border: "1px solid #fecaca"
                        }}
                      >
                        <X size={13} />
                        <span>Cancel</span>
                      </button>
                    )}

                    {/* Eye Icon Button linked to Activity Timeline */}
                    {po.isRoutineTask ? (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => setTimelineTaskId(po.id)}
                        title="View Task Lifecycle & Audit Timeline"
                        style={{
                          color: "#475569",
                          padding: "6px 10px",
                          background: "#f1f5f9",
                          border: "1px solid #cbd5e1"
                        }}
                      >
                        <Eye size={14} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="mobile-action-btn"
                        onClick={() => setTimelinePoId(po.id)}
                        title="View PO Audit Timeline"
                        style={{
                          color: "#475569",
                          padding: "6px 10px",
                          background: "#f1f5f9",
                          border: "1px solid #cbd5e1"
                        }}
                      >
                        <Eye size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {/* Pagination Bar (5 items per page) */}
            {purchases.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "10px", paddingTop: "10px", borderTop: "1px solid #f1f5f9", fontSize: "12px", color: "#64748b" }}>
                <span>
                  Showing {(safeRecentPoPage - 1) * RECENT_PO_PAGE_SIZE + 1}–{Math.min(safeRecentPoPage * RECENT_PO_PAGE_SIZE, purchases.length)} of {purchases.length}
                </span>
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    disabled={safeRecentPoPage <= 1}
                    onClick={() => setRecentPoPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: "4px 10px",
                      fontSize: "11px",
                      fontWeight: 600,
                      borderRadius: "6px",
                      border: "1px solid #e2e8f0",
                      backgroundColor: safeRecentPoPage <= 1 ? "#f8fafc" : "#ffffff",
                      color: safeRecentPoPage <= 1 ? "#cbd5e1" : "#334155",
                      cursor: safeRecentPoPage <= 1 ? "not-allowed" : "pointer"
                    }}
                  >
                    Prev
                  </button>
                  <span style={{ fontSize: "11px", fontWeight: 600, color: "#334155", padding: "0 4px" }}>
                    {safeRecentPoPage} / {totalRecentPoPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeRecentPoPage >= totalRecentPoPages}
                    onClick={() => setRecentPoPage((p) => Math.min(totalRecentPoPages, p + 1))}
                    style={{
                      padding: "4px 10px",
                      fontSize: "11px",
                      fontWeight: 600,
                      borderRadius: "6px",
                      border: "1px solid #e2e8f0",
                      backgroundColor: safeRecentPoPage >= totalRecentPoPages ? "#f8fafc" : "#ffffff",
                      color: safeRecentPoPage >= totalRecentPoPages ? "#cbd5e1" : "#334155",
                      cursor: safeRecentPoPage >= totalRecentPoPages ? "not-allowed" : "pointer"
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Pending Deliveries & Follow-ups - Connected to Live Actionable POs */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>Pending Deliveries & Follow-ups</h2>
              <Link href={`/purchasing/reports?type=pending_receipts${queryTenant}`} style={{ fontSize: "11px", fontWeight: 600, color: "#2563eb", textDecoration: "none" }}>
                View All
              </Link>
            </div>

            <div className="table-scroll-container" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "auto" }}>
                <thead>
                  <tr>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>PO No.</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Vendor</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Expected Date</th>
                    <th className="table-header" style={{ textAlign: "center", whiteSpace: "nowrap" }}>Days</th>
                    <th className="table-header" style={{ whiteSpace: "nowrap" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingDeliveries.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", padding: "20px", color: "#64748b", fontSize: "13px" }}>
                        No shipments pending delivery.
                      </td>
                    </tr>
                  ) : (
                    pendingDeliveries.map((del) => (
                      <tr key={del.id}>
                        <td className="table-cell" style={{ whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            onClick={() => setTimelinePoId(del.id)}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              cursor: "pointer",
                              color: "#2563eb",
                              fontFamily: "inherit",
                              fontWeight: 600,
                              textDecoration: "underline",
                              textAlign: "left"
                            }}
                            title="Click to view timeline"
                          >
                            {del.poNumber}
                          </button>
                        </td>
                        <td className="table-cell" style={{ fontWeight: 600, color: "#1e293b", whiteSpace: "nowrap", maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis" }} title={del.vendorName}>
                          {del.vendorName}
                        </td>
                        <td className="table-cell" style={{ color: "#64748b", whiteSpace: "nowrap" }}>{del.expectedDate}</td>
                        <td className="table-cell" style={{ textAlign: "center", fontWeight: 700, color: del.days > 0 ? "#dc2626" : "#64748b", whiteSpace: "nowrap" }}>
                          {del.days}
                        </td>
                        <td className="table-cell" style={{ whiteSpace: "nowrap" }}>{getStatusCapsule(del.status)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 4. Performance Section (3-column Grid - Live DB Data) */}
        <div className="performance-grid">
          {/* Top 5 Vendors - Real DB Aggregation */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>Top 5 Vendors (Last 3 Months)</h2>
              <Link href={`/purchasing/vendors${queryTenant ? `?${queryTenant.slice(1)}` : ""}`} style={{ fontSize: "11px", fontWeight: 600, color: "#2563eb", textDecoration: "none" }}>
                View All
              </Link>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {topVendors.length === 0 ? (
                <div style={{ textAlign: "center", padding: "16px", color: "#64748b", fontSize: "12px" }}>
                  No vendor purchases recorded yet.
                </div>
              ) : (
                topVendors.map((v) => (
                  <div key={v.rank} style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        backgroundColor: "#9a3412",
                        color: "#ffffff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 700,
                        fontSize: "10px",
                        flexShrink: 0
                      }}>
                        {v.rank}
                      </span>
                      <span title={v.name} style={{ fontWeight: 500, color: "#1e293b", flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {v.name}
                      </span>
                      <span style={{ fontWeight: 600, color: "#0f172a", fontFamily: "monospace", flexShrink: 0 }}>
                        {formatCurrency(v.totalSpent)}
                      </span>
                    </div>
                    <div style={{ width: "100%", height: "5px", backgroundColor: "#f1f5f9", borderRadius: "3px", overflow: "hidden" }}>
                      <div style={{ width: `${v.pct}%`, height: "100%", backgroundColor: "#c2410c", borderRadius: "3px" }} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Top 5 Purchased Items - Real DB PO Lines Aggregation */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0 }}>Top 5 Purchased Items (By Value)</h2>
              <Link href={`/purchasing/items${queryTenant ? `?${queryTenant.slice(1)}` : ""}`} style={{ fontSize: "11px", fontWeight: 600, color: "#2563eb", textDecoration: "none" }}>
                View All
              </Link>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {topItems.length === 0 ? (
                <div style={{ textAlign: "center", padding: "16px", color: "#64748b", fontSize: "12px" }}>
                  No item purchase history found.
                </div>
              ) : (
                topItems.map((item) => (
                  <div key={item.rank} style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        backgroundColor: "#9a3412",
                        color: "#ffffff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 700,
                        fontSize: "10px",
                        flexShrink: 0
                      }}>
                        {item.rank}
                      </span>
                      <span title={item.name} style={{ fontWeight: 500, color: "#1e293b", flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {item.name}
                      </span>
                      <span style={{ fontWeight: 600, color: "#0f172a", fontFamily: "monospace", flexShrink: 0 }}>
                        {formatCurrency(item.totalValue)}
                      </span>
                    </div>
                    <div style={{ width: "100%", height: "5px", backgroundColor: "#f1f5f9", borderRadius: "3px", overflow: "hidden" }}>
                      <div style={{ width: `${item.pct}%`, height: "100%", backgroundColor: "#c2410c", borderRadius: "3px" }} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Low Stock Alerts - Real DB Items & Inventory Ledger Balance */}
          <div className="premium-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", margin: 0, display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <span>Low Stock Alerts</span>
                <span style={{ color: "#dc2626", fontSize: "12px", fontWeight: 500 }}>
                  (Purchase Needed)
                </span>
              </h2>
              <Link href={`/inventory${queryTenant ? `?${queryTenant.slice(1)}` : ""}`} style={{ fontSize: "11px", fontWeight: 600, color: "#2563eb", textDecoration: "none" }}>
                View All
              </Link>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr>
                    <th className="table-header" style={{ padding: "6px 6px" }}>Item</th>
                    <th className="table-header" style={{ padding: "6px 6px", whiteSpace: "nowrap" }}>Stock</th>
                    <th className="table-header" style={{ padding: "6px 6px", whiteSpace: "nowrap" }}>Min</th>
                    <th className="table-header" style={{ padding: "6px 6px", textAlign: "right", whiteSpace: "nowrap" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStockItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", padding: "16px", color: "#64748b", fontSize: "12px" }}>
                        All items are above minimum stock levels.
                      </td>
                    </tr>
                  ) : (
                    lowStockItems.map((stock) => (
                      <tr key={stock.id}>
                        <td className="table-cell" style={{ padding: "7px 6px", fontWeight: 500, maxWidth: "120px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={stock.name}>{stock.name}</td>
                        <td className="table-cell" style={{ padding: "7px 6px", color: "#dc2626", fontWeight: 600, whiteSpace: "nowrap" }}>{stock.currentStock}</td>
                        <td className="table-cell" style={{ padding: "7px 6px", color: "#64748b", whiteSpace: "nowrap" }}>{stock.minStock}</td>
                        <td className="table-cell" style={{ padding: "7px 6px", textAlign: "right", whiteSpace: "nowrap" }}>
                          {(session?.isOwner || selected?.permissions?.includes("purchasing.create_po:create")) ? (
                            <Link
                              href={`/purchasing/purchase-orders/create${queryTenant ? `?${queryTenant.slice(1)}` : ""}`}
                              style={{
                                backgroundColor: "#dc2626",
                                color: "#ffffff",
                                border: "none",
                                borderRadius: "6px",
                                padding: "4px 10px",
                                fontSize: "11px",
                                fontWeight: 600,
                                textDecoration: "none",
                                display: "inline-block",
                                whiteSpace: "nowrap",
                                boxShadow: "0 1px 2px rgba(220, 38, 38, 0.25)"
                              }}
                            >
                              Purchase
                            </Link>
                          ) : (
                            <span style={{ fontSize: "11px", color: "#94a3b8" }}>-</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Shift-End Spot Purchase Audit Queue (Last section of Purchase Dashboard) */}
        {selected?.organizationId && selected?.locationId && (
          <div id="shift-end-audit" style={{ marginTop: "4px", scrollMarginTop: "80px" }}>
            <ShiftEndAuditQueue
              purchases={spotAuditList}
              organizationId={selected.organizationId}
              locationId={selected.locationId}
              currentUserId={session?.user?.id || ""}
              onAuditComplete={() => loadData({ silent: true })}
            />
          </div>
        )}
      </div>

      {/* Review & Approve PO Modal */}
      {reviewingPo && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "rgba(15, 23, 42, 0.65)",
          backdropFilter: "blur(3px)",
          zIndex: 9999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px"
        }}>
          <div style={{
            backgroundColor: "#ffffff",
            width: "100%",
            maxWidth: "680px",
            maxHeight: "88vh",
            borderRadius: "12px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.04)"
          }}>
            {/* Modal Header */}
            <div style={{
              padding: "16px 20px",
              borderBottom: "1px solid #e2e8f0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              backgroundColor: "#f8fafc"
            }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#0f172a" }}>
                  Review & Approve Purchase Order
                </h2>
                <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                  {reviewingPo.poNumber || `PO #${reviewingPo.id.slice(0, 8)}`} {reviewingPo.vendorName ? `• ${reviewingPo.vendorName}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewingPo(null)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "6px",
                  borderRadius: "6px",
                  color: "#64748b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body: Items table */}
            <div style={{ flex: 1, overflowY: "auto", padding: "20px" }}>
              {loadingLines ? (
                <div style={{ textAlign: "center", padding: "40px", color: "#64748b" }}>
                  <RefreshCw size={24} style={{ animation: "spin 1s linear infinite", margin: "0 auto 10px auto", display: "block" }} />
                  <div style={{ fontSize: "13px", fontWeight: 600 }}>Loading PO line items...</div>
                </div>
              ) : reviewLines.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px", color: "#64748b" }}>
                  <AlertCircle size={28} style={{ margin: "0 auto 8px auto", color: "#f59e0b" }} />
                  <div style={{ fontSize: "14px", fontWeight: 600 }}>No items found in this purchase order.</div>
                </div>
              ) : (
                <>
                  <div style={{ marginBottom: "12px", fontSize: "12px", color: "#64748b" }}>
                    Verify the ordered items and quantities before granting approval:
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                    <thead>
                      <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left", backgroundColor: "#f8fafc" }}>
                        <th style={{ padding: "8px 10px", fontWeight: 600, color: "#475569" }}>Item Name</th>
                        <th style={{ padding: "8px 10px", fontWeight: 600, color: "#475569", width: "110px" }}>Closing Stock</th>
                        <th style={{ padding: "8px 10px", fontWeight: 600, color: "#475569", width: "120px" }}>Quantity</th>
                        <th style={{ padding: "8px 10px", fontWeight: 600, color: "#475569", textAlign: "right", width: "100px" }}>Unit Rate</th>
                        <th style={{ padding: "8px 10px", fontWeight: 600, color: "#475569", textAlign: "right", width: "100px" }}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reviewLines.map((line, idx) => {
                        const lineTotal = (Number(line.editQuantity) || 0) * (Number(line.unitRate) || 0);
                        return (
                          <tr key={line.id || idx} style={{ borderBottom: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "10px", fontWeight: 500, color: "#0f172a" }}>
                              {line.itemName || "Item"}
                            </td>
                            <td style={{ padding: "10px", color: "#64748b", fontSize: "12px", whiteSpace: "nowrap" }}>
                              {line.eodClosingStock != null ? `${line.eodClosingStock}${line.unit ? ` ${line.unit}` : ""}` : "—"}
                            </td>
                            <td style={{ padding: "10px", whiteSpace: "nowrap" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={line.editQuantity}
                                  onChange={(e) => {
                                    const next = [...reviewLines];
                                    next[idx].editQuantity = e.target.value;
                                    setReviewLines(next);
                                  }}
                                  style={{
                                    width: "70px",
                                    padding: "4px 8px",
                                    border: "1px solid #cbd5e1",
                                    borderRadius: "4px",
                                    fontSize: "13px",
                                    fontWeight: 600,
                                    textAlign: "right"
                                  }}
                                />
                                <span style={{ fontSize: "11px", color: "#64748b" }}>{line.unitOfMeasure || ""}</span>
                              </div>
                            </td>
                            <td style={{ padding: "10px", textAlign: "right", color: "#64748b" }}>
                              ₹{Number(line.unitRate || 0).toLocaleString("en-IN")}
                            </td>
                            <td style={{ padding: "10px", textAlign: "right", fontWeight: 600, color: "#0f172a" }}>
                              ₹{lineTotal.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{ borderTop: "2px solid #e2e8f0" }}>
                        <td colSpan={3} style={{ padding: "12px 10px", fontWeight: 700, textAlign: "right", color: "#0f172a" }}>
                          Total Amount:
                        </td>
                        <td style={{ padding: "12px 10px", fontWeight: 700, textAlign: "right", color: "#0f172a", fontSize: "14px" }}>
                          ₹{reviewLines.reduce((acc, l) => acc + ((Number(l.editQuantity) || 0) * (Number(l.unitRate) || 0)), 0).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: "14px 20px",
              borderTop: "1px solid #e2e8f0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              backgroundColor: "#f8fafc"
            }}>
              <button
                type="button"
                onClick={() => setReviewingPo(null)}
                style={{
                  padding: "7px 14px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "6px",
                  backgroundColor: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#475569",
                  cursor: "pointer"
                }}
              >
                Cancel
              </button>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => handleApproveAction("reject")}
                  disabled={submittingApproval || loadingLines}
                  style={{
                    padding: "7px 16px",
                    border: "1px solid #fecaca",
                    borderRadius: "6px",
                    backgroundColor: "#fef2f2",
                    fontSize: "13px",
                    fontWeight: 700,
                    color: "#dc2626",
                    cursor: submittingApproval || loadingLines ? "not-allowed" : "pointer"
                  }}
                >
                  {submittingApproval ? "Processing..." : "Reject PO"}
                </button>
                <button
                  type="button"
                  onClick={() => handleApproveAction("accept")}
                  disabled={submittingApproval || loadingLines || reviewLines.length === 0}
                  style={{
                    padding: "7px 20px",
                    border: "none",
                    borderRadius: "6px",
                    backgroundColor: "#16a34a",
                    fontSize: "13px",
                    fontWeight: 700,
                    color: "#ffffff",
                    cursor: submittingApproval || loadingLines || reviewLines.length === 0 ? "not-allowed" : "pointer",
                    boxShadow: "0 1px 3px rgba(22, 163, 74, 0.3)"
                  }}
                >
                  {submittingApproval ? "Approving..." : "Approve PO"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* PO Preview Modal */}
      {previewToken && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "rgba(15, 23, 42, 0.65)",
          backdropFilter: "blur(3px)",
          zIndex: 9999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px"
        }}>
          <div style={{
            backgroundColor: "#ffffff",
            width: "92%",
            maxWidth: "920px",
            height: "90vh",
            borderRadius: "12px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.04)"
          }}>
            <div style={{
              padding: "14px 20px",
              borderBottom: "1px solid #e2e8f0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              backgroundColor: "#f8fafc"
            }}>
              <h2 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: "#0f172a" }}>Purchase Order Preview</h2>
              <button
                type="button"
                onClick={() => setPreviewToken(null)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", color: "#64748b" }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ flex: 1, backgroundColor: "#f1f5f9" }}>
              <iframe
                src={`/public/po/${previewToken}`}
                style={{ width: "100%", height: "100%", border: "none" }}
                title="PO Preview"
              />
            </div>
          </div>
        </div>
      )}

      {/* PO Timeline Modal */}
      {timelinePoId && (
        <POTimelineModal poId={timelinePoId} onClose={() => setTimelinePoId(null)} />
      )}

      {/* Task Timeline Modal */}
      {timelineTaskId && (
        <TaskTimelineModal taskId={timelineTaskId} onClose={() => setTimelineTaskId(null)} />
      )}

      {/* Quick Receive PO Modal */}
      {receivingPo && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "rgba(15, 23, 42, 0.65)",
          backdropFilter: "blur(3px)",
          zIndex: 9999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "20px"
        }}>
          <div style={{
            backgroundColor: "#ffffff",
            width: "100%",
            maxWidth: "760px",
            maxHeight: "90vh",
            borderRadius: "12px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.04)"
          }}>
            {/* Modal Header */}
            <div style={{
              padding: "16px 20px",
              borderBottom: "1px solid #e2e8f0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              backgroundColor: "#f8fafc"
            }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>
                  Quick Receive: {receivingPo.poNumber}
                </h2>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px" }}>
                  <span style={{ fontSize: "12px", color: "#64748b" }}>Vendor: {receivingPo.vendorName}</span>
                  {receiveLines.length > 0 && (
                    <span style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "12px",
                      backgroundColor: receiveLines.every(l => l.acknowledged) ? "#dcfce7" : "#fef3c7",
                      color: receiveLines.every(l => l.acknowledged) ? "#15803d" : "#b45309"
                    }}>
                      {receiveLines.filter(l => l.acknowledged).length} / {receiveLines.length} Verified
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {receiveLines.length > 1 && (
                  <button
                    type="button"
                    onClick={handleReceiveSetAllOk}
                    style={{
                      padding: "5px 10px",
                      backgroundColor: "#16a34a",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: "6px",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                      boxShadow: "0 1px 2px rgba(22, 163, 74, 0.25)"
                    }}
                  >
                    ✓ Mark All as OK
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeReceiveModal}
                  style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", color: "#64748b" }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
              {loadingReceiveLines ? (
                <div style={{ textAlign: "center", padding: "28px", color: "#64748b", fontSize: "13px" }}>
                  Loading PO line items...
                </div>
              ) : receiveLines.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px", color: "#64748b", fontSize: "13px" }}>
                  No item lines found for this purchase order.
                </div>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", backgroundColor: "#f8fafc" }}>
                      <th style={{ padding: "10px 8px", color: "#475569", fontWeight: 600 }}>Item Name</th>
                      <th style={{ padding: "10px 8px", color: "#475569", fontWeight: 600, textAlign: "center", width: "85px" }}>Ordered</th>
                      <th style={{ padding: "10px 8px", color: "#475569", fontWeight: 600, textAlign: "center", width: "120px" }}>Received Qty</th>
                      <th style={{ padding: "10px 8px", color: "#475569", fontWeight: 600, textAlign: "center", width: "115px" }}>Status</th>
                      <th style={{ padding: "10px 8px", color: "#475569", fontWeight: 600, textAlign: "center", width: "165px" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receiveLines.map((line: any, idx: number) => {
                      const isAck = line.acknowledged;
                      const action = line.actionTaken;

                      return (
                        <tr 
                          key={idx} 
                          style={{ 
                            borderBottom: "1px solid #f1f5f9",
                            backgroundColor: !isAck ? "#ffffff" : action === "OK" ? "#f0fdf4" : action === "ZERO" ? "#fef2f2" : "#fffbeb",
                            transition: "background-color 0.15s ease"
                          }}
                        >
                          <td style={{ padding: "10px 8px", color: "#1e293b", fontWeight: 600 }}>
                            {line.itemName}
                          </td>
                          <td style={{ padding: "10px 8px", textAlign: "center", fontWeight: 600, color: "#334155" }}>
                            {line.orderedQuantity} {line.unitOfMeasure || ""}
                          </td>
                          <td style={{ padding: "10px 8px", textAlign: "center" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={line.receivedQuantity !== undefined && line.receivedQuantity !== null ? line.receivedQuantity : ""}
                                onChange={(e) => handleReceiveQtyChange(idx, e.target.value)}
                                style={{
                                  width: "75px",
                                  padding: "5px 6px",
                                  border: line.isZero ? "1px solid #f87171" : isAck ? "1px solid #86efac" : "1px solid #cbd5e1",
                                  borderRadius: "5px",
                                  fontSize: "12px",
                                  fontWeight: 700,
                                  textAlign: "center",
                                  backgroundColor: line.isZero ? "#fee2e2" : "#ffffff",
                                  color: line.isZero ? "#b91c1c" : "#0f172a"
                                }}
                              />
                              <span style={{ fontSize: "11px", color: "#64748b" }}>{line.unitOfMeasure || ""}</span>
                            </div>
                          </td>
                          <td style={{ padding: "10px 8px", textAlign: "center" }}>
                            {!isAck ? (
                              <span style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                backgroundColor: "#f1f5f9",
                                color: "#64748b",
                                fontSize: "10px",
                                fontWeight: 600
                              }}>
                                Pending
                              </span>
                            ) : action === "OK" ? (
                              <span style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                backgroundColor: "#dcfce7",
                                color: "#16a34a",
                                fontSize: "10px",
                                fontWeight: 700
                              }}>
                                ✓ OK ({line.receivedQuantity})
                              </span>
                            ) : action === "ZERO" ? (
                              <span style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                backgroundColor: "#fee2e2",
                                color: "#dc2626",
                                fontSize: "10px",
                                fontWeight: 700
                              }}>
                                ✕ Not Recv (0)
                              </span>
                            ) : (
                              <span style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                backgroundColor: "#fef3c7",
                                color: "#b45309",
                                fontSize: "10px",
                                fontWeight: 700
                              }}>
                                ✎ Edited ({line.receivedQuantity})
                              </span>
                            )}
                          </td>
                          <td style={{ padding: "10px 8px", textAlign: "center" }}>
                            <div style={{ display: "inline-flex", gap: "5px" }}>
                              <button
                                type="button"
                                onClick={() => handleReceiveSetOk(idx)}
                                style={{
                                  padding: "5px 10px",
                                  backgroundColor: action === "OK" ? "#16a34a" : "#dcfce7",
                                  color: action === "OK" ? "#ffffff" : "#16a34a",
                                  border: action === "OK" ? "1px solid #15803d" : "1px solid #bbf7d0",
                                  borderRadius: "5px",
                                  cursor: "pointer",
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  transition: "all 0.15s ease"
                                }}
                              >
                                All OK
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReceiveSetZero(idx)}
                                style={{
                                  padding: "5px 8px",
                                  backgroundColor: action === "ZERO" ? "#dc2626" : "#fee2e2",
                                  color: action === "ZERO" ? "#ffffff" : "#dc2626",
                                  border: action === "ZERO" ? "1px solid #b91c1c" : "1px solid #fecaca",
                                  borderRadius: "5px",
                                  cursor: "pointer",
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  transition: "all 0.15s ease"
                                }}
                              >
                                Not Received
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              <div style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px dashed #e2e8f0" }}>
                <label style={{ display: "block", marginBottom: "6px", fontWeight: 600, fontSize: "12px", color: "#334155" }}>
                  Proof of Delivery / Delivery Challan (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => setProcessOwnerProof(e.target.files?.[0] || null)}
                  style={{
                    fontSize: "12px",
                    width: "100%",
                    padding: "8px",
                    border: "1px dashed #cbd5e1",
                    borderRadius: "6px",
                    backgroundColor: "#f8fafc"
                  }}
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: "14px 20px",
              borderTop: "1px solid #e2e8f0",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              backgroundColor: "#f8fafc"
            }}>
              <div>
                {receiveLines.length > 0 && !receiveLines.every(l => l.acknowledged) && (
                  <span style={{ fontSize: "11px", color: "#e11d48", fontWeight: 600 }}>
                    * Verify all items before submitting
                  </span>
                )}
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  onClick={async () => {
                    if (!receivingPo) return;
                    const confirmCancel = window.confirm(`Are you sure you want to cancel Purchase Order #${receivingPo.poNumber || receivingPo.id.slice(0, 8)}?`);
                    if (!confirmCancel) return;
                    setSubmittingReceive(true);
                    try {
                      const res = await fetch(`/api/purchase-orders/${receivingPo.id}/cancel`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ reason: "Cancelled at Goods Receipt stage (Not Received)" })
                      });
                      if (res.ok) {
                        closeReceiveModal();
                        await loadData();
                      } else {
                        const d = await res.json().catch(() => ({}));
                        alert(d.error || "Failed to cancel PO");
                      }
                    } catch (e) {
                      console.error(e);
                      alert("Error cancelling PO");
                    } finally {
                      setSubmittingReceive(false);
                    }
                  }}
                  disabled={submittingReceive}
                  style={{
                    padding: "7px 14px",
                    border: "1px solid #fecaca",
                    borderRadius: "6px",
                    backgroundColor: "#fef2f2",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#dc2626",
                    cursor: submittingReceive ? "not-allowed" : "pointer"
                  }}
                >
                  Cancel Order
                </button>
                <button
                  type="button"
                  onClick={closeReceiveModal}
                  style={{
                    padding: "7px 14px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    backgroundColor: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "#475569",
                    cursor: "pointer"
                  }}
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleSubmitQuickReceive}
                  disabled={submittingReceive || loadingReceiveLines || receiveLines.length === 0 || !receiveLines.every(l => l.acknowledged)}
                  style={{
                    padding: "7px 18px",
                    border: "none",
                    borderRadius: "6px",
                    backgroundColor: submittingReceive || loadingReceiveLines || receiveLines.length === 0 || !receiveLines.every(l => l.acknowledged) ? "#94a3b8" : (receiveLines.length > 0 && receiveLines.every(l => Number(l.receivedQuantity || 0) === 0) ? "#dc2626" : "#2563eb"),
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 700,
                    cursor: submittingReceive || loadingReceiveLines || receiveLines.length === 0 || !receiveLines.every(l => l.acknowledged) ? "not-allowed" : "pointer",
                    boxShadow: receiveLines.every(l => l.acknowledged) ? "0 1px 3px rgba(37, 99, 235, 0.3)" : "none"
                  }}
                >
                  {submittingReceive 
                    ? "Submitting..." 
                    : (receiveLines.length > 0 && receiveLines.every(l => Number(l.receivedQuantity || 0) === 0) 
                        ? "Mark All Not Received (Cancel)" 
                        : "Submit to Cashier")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Purchase Modal */}
      {isQuickPurchaseOpen && selected?.organizationId && selected?.locationId && (
        <QuickPurchaseModal
          isOpen={isQuickPurchaseOpen}
          onClose={() => setIsQuickPurchaseOpen(false)}
          organizationId={selected.organizationId}
          locationId={selected.locationId}
          currentUserId={session?.user?.id || ""}
          onSuccess={() => loadData()}
        />
      )}

      {/* Kalki BOS Styled WhatsApp Dispatch Modal */}
      {whatsAppModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(15, 23, 42, 0.65)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px",
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "480px",
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
              border: "1px solid #e2e8f0",
              overflow: "hidden",
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid #f1f5f9",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                backgroundColor: "#f8fafc",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "8px",
                    backgroundColor: "#dcfce7",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#16a34a",
                  }}
                >
                  <MessageCircle size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "600", color: "#0f172a" }}>
                    Send PO via WhatsApp
                  </h3>
                  <p style={{ margin: 0, fontSize: "12px", color: "#64748b" }}>
                    Purchase Order #{whatsAppModal.poNumber} approved
                  </p>
                </div>
              </div>
              <button
                onClick={() => setWhatsAppModal(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "#94a3b8",
                  padding: "4px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: "6px",
                }}
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: "20px" }}>
              <p style={{ margin: "0 0 16px 0", fontSize: "14px", color: "#334155", lineHeight: 1.5 }}>
                The purchase order has been approved successfully. Would you like to dispatch it to the supplier now?
              </p>

              <div
                style={{
                  backgroundColor: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  fontSize: "13px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748b" }}>Supplier:</span>
                  <strong style={{ color: "#0f172a" }}>{whatsAppModal.vendorName}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748b" }}>Contact:</span>
                  <span style={{ color: "#0f172a", fontFamily: "monospace" }}>{whatsAppModal.vendorPhone}</span>
                </div>
                {whatsAppModal.totalAmount ? (
                  <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px dashed #e2e8f0", paddingTop: "6px" }}>
                    <span style={{ color: "#64748b" }}>Total Amount:</span>
                    <strong style={{ color: "#16a34a" }}>{formatIndianCurrency(whatsAppModal.totalAmount)}</strong>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Actions Footer */}
            <div
              style={{
                padding: "14px 20px",
                backgroundColor: "#f8fafc",
                borderTop: "1px solid #f1f5f9",
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
              }}
            >
              <button
                type="button"
                onClick={() => setWhatsAppModal(null)}
                style={{
                  padding: "9px 16px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  color: "#475569",
                  fontSize: "13px",
                  fontWeight: "600",
                  cursor: "pointer",
                }}
              >
                Skip for Now
              </button>
              <button
                type="button"
                onClick={handleConfirmSendWhatsAppModal}
                style={{
                  padding: "9px 18px",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#16a34a",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: "600",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
                }}
              >
                <Check size={16} />
                Send via WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
