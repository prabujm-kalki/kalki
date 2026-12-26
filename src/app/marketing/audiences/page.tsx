"use client";

import { useState, useEffect } from "react";
import { useSessionView } from "@/components/AppShell";
import {
  Users,
  Filter,
  CheckCircle2,
  Search,
  ArrowRight,
  ShieldCheck,
  Flame,
  AlertTriangle,
  Award,
  Clock,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
  X,
  Tag,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CUSTOM_SEGMENT_PREFIX,
  extractCustomSegmentId,
  isCustomSegmentAudience,
} from "@/domains/marketing/audienceTypes";
import {
  formatSegmentRuleSummary,
  matchesSegmentRules,
  normalizeSegmentRules,
  type MarketingSegmentDTO,
  type MarketingSegmentRules,
} from "@/domains/marketing/segmentTypes";

export default function MarketingAudiencesPage() {
  const { selected } = useSessionView();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [customersList, setCustomersList] = useState<any[]>([]);
  const [customSegments, setCustomSegments] = useState<MarketingSegmentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSegment, setSelectedSegment] = useState(searchParams.get("segment") || "ALL");
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [exclude7Days, setExclude7Days] = useState(false);
  const [page, setPage] = useState(Number(searchParams.get("page") || 1));
  const pageSize = 20;

  // Custom Segment Modal state
  const [segmentModalOpen, setSegmentModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<MarketingSegmentDTO | null>(null);
  const [segName, setSegName] = useState("");
  const [segDescription, setSegDescription] = useState("");
  const [segMinSpend, setSegMinSpend] = useState("");
  const [segMaxSpend, setSegMaxSpend] = useState("");
  const [segMinOrders, setSegMinOrders] = useState("");
  const [segRecencyMax, setSegRecencyMax] = useState("");
  const [segRecencyMin, setSegRecencyMin] = useState("");
  const [segRfmList, setSegRfmList] = useState<string[]>([]);
  const [savingSegment, setSavingSegment] = useState(false);
  const [segmentError, setSegmentError] = useState<string | null>(null);

  const fetchCustomSegments = async () => {
    if (!selected?.organizationId) return;
    try {
      const locParam = selected.locationId ? `&locationId=${selected.locationId}` : "";
      const res = await fetch(
        `/api/marketing/segments?organizationId=${selected.organizationId}${locParam}&includeCounts=true`
      );
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setCustomSegments(json.data);
      }
    } catch (e) {
      console.error("[Fetch Custom Segments Error]:", e);
    }
  };

  // Ingest customer records along with RFM profiles from CRM
  useEffect(() => {
    if (!selected?.organizationId) return;
    setLoading(true);
    const locParam = selected.locationId ? `&locationId=${selected.locationId}` : "";
    fetch(`/api/customers?organizationId=${selected.organizationId}${locParam}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.customers && Array.isArray(data.customers)) {
          setCustomersList(data.customers);
        } else if (Array.isArray(data)) {
          setCustomersList(data);
        }
      })
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));

    fetchCustomSegments();
  }, [selected?.organizationId, selected?.locationId]);

  const openCreateSegmentModal = () => {
    setEditingSegment(null);
    setSegName("");
    setSegDescription("");
    setSegMinSpend("");
    setSegMaxSpend("");
    setSegMinOrders("");
    setSegRecencyMax("");
    setSegRecencyMin("");
    setSegRfmList([]);
    setSegmentError(null);
    setSegmentModalOpen(true);
  };

  const openEditSegmentModal = (seg: MarketingSegmentDTO) => {
    setEditingSegment(seg);
    setSegName(seg.name);
    setSegDescription(seg.description || "");
    setSegMinSpend(seg.rules.minSpend != null ? String(seg.rules.minSpend) : "");
    setSegMaxSpend(seg.rules.maxSpend != null ? String(seg.rules.maxSpend) : "");
    setSegMinOrders(seg.rules.minOrders != null ? String(seg.rules.minOrders) : "");
    setSegRecencyMax(seg.rules.recencyDaysMax != null ? String(seg.rules.recencyDaysMax) : "");
    setSegRecencyMin(seg.rules.recencyDaysMin != null ? String(seg.rules.recencyDaysMin) : "");
    setSegRfmList(seg.rules.rfmSegments || []);
    setSegmentError(null);
    setSegmentModalOpen(true);
  };

  const buildDraftRules = (): MarketingSegmentRules =>
    normalizeSegmentRules({
      minSpend: segMinSpend,
      maxSpend: segMaxSpend,
      minOrders: segMinOrders,
      recencyDaysMax: segRecencyMax,
      recencyDaysMin: segRecencyMin,
      rfmSegments: segRfmList,
    });

  const draftPreviewCount = customersList.filter((c) => {
    if (!c.phone || c.phone.trim().length < 10) return false;
    return matchesSegmentRules(c, buildDraftRules());
  }).length;

  const handleSaveSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected?.organizationId) return;
    if (!segName.trim()) {
      setSegmentError("Please enter a segment name.");
      return;
    }

    setSavingSegment(true);
    setSegmentError(null);
    try {
      const rules = buildDraftRules();
      const url = editingSegment
        ? `/api/marketing/segments/${editingSegment.id}`
        : "/api/marketing/segments";
      const method = editingSegment ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          locationId: selected.locationId || null,
          name: segName.trim(),
          description: segDescription.trim() || null,
          rules,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSegmentError(json.error || "Failed to save segment.");
        return;
      }

      setSegmentModalOpen(false);
      await fetchCustomSegments();
      if (json.data?.id) {
        handleSegmentChange(`${CUSTOM_SEGMENT_PREFIX}${json.data.id}`);
      }
    } catch (err: any) {
      setSegmentError(err?.message || "Network error saving segment.");
    } finally {
      setSavingSegment(false);
    }
  };

  const handleDeleteSegment = async (seg: MarketingSegmentDTO) => {
    if (!selected?.organizationId) return;
    const confirmed = window.confirm(
      `Delete custom segment "${seg.name}"? Existing campaigns will not be affected.`
    );
    if (!confirmed) return;

    try {
      const res = await fetch(
        `/api/marketing/segments/${seg.id}?organizationId=${selected.organizationId}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (json.success) {
        if (selectedSegment === `${CUSTOM_SEGMENT_PREFIX}${seg.id}`) {
          handleSegmentChange("ALL");
        }
        await fetchCustomSegments();
      } else {
        alert(json.error || "Failed to delete segment");
      }
    } catch (err: any) {
      alert(err?.message || "Failed to delete segment");
    }
  };

  // Sync segment changes to URL state
  const handleSegmentChange = (seg: string) => {
    setSelectedSegment(seg);
    setPage(1);
    const params = new URLSearchParams(window.location.search);
    if (seg === "ALL") {
      params.delete("segment");
    } else {
      params.set("segment", seg);
    }
    params.set("page", "1");
    router.replace(`/marketing/audiences?${params.toString()}`);
  };

  const activeCustomSegmentId = extractCustomSegmentId(selectedSegment);
  const activeCustomSegment = activeCustomSegmentId
    ? customSegments.find((s) => s.id === activeCustomSegmentId) || null
    : null;

  // Filter criteria logic
  const now = new Date();
  const filtered = customersList.filter((c) => {
    const matchesSearch =
      (c.name && c.name.toLowerCase().includes(search.toLowerCase())) ||
      (c.phone && c.phone.includes(search));
    if (!matchesSearch) return false;

    // Segment filter
    if (isCustomSegmentAudience(selectedSegment)) {
      if (!c.phone || c.phone.trim().length < 10) return false;
      if (activeCustomSegment && !matchesSegmentRules(c, activeCustomSegment.rules)) {
        return false;
      }
    } else if (selectedSegment === "CHAMPIONS") {
      if (c.rfmSegment !== "CHAMPIONS" && Number(c.totalBillsCount || 0) < 5) return false;
    } else if (selectedSegment === "LOYAL") {
      if (c.rfmSegment !== "LOYAL" && Number(c.totalBillsCount || 0) < 3) return false;
    } else if (selectedSegment === "AT_RISK") {
      if (c.rfmSegment !== "AT_RISK" && c.rfmSegment !== "DORMANT") return false;
    } else if (selectedSegment === "REACHABLE") {
      if (!c.phone || c.phone.trim().length < 10) return false;
    }

    // Exclusion rule: Exclude if messaged within past 7 days
    if (exclude7Days && c.lastMessagedAt) {
      const msgDate = new Date(c.lastMessagedAt);
      const diffDays = (now.getTime() - msgDate.getTime()) / (1000 * 3600 * 24);
      if (diffDays <= 7) return false;
    }

    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const reachableCount = customersList.filter((c) => c.phone && c.phone.trim().length >= 10).length;
  const championsCount = customersList.filter(
    (c) => c.rfmSegment === "CHAMPIONS" || Number(c.totalBillsCount || 0) >= 5
  ).length;
  const atRiskCount = customersList.filter(
    (c) => c.rfmSegment === "AT_RISK" || c.rfmSegment === "DORMANT"
  ).length;

  const query = selected ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}` : "";

  return (
    <div style={{ maxWidth: "1280px", margin: "0 auto", paddingBottom: "3rem" }}>
      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
            Audience Builder & Smart Segments
          </h1>
          <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.875rem", color: "#64748b" }}>
            Directly ingests RFM cohorts from CRM Intelligence. Apply suppression & exclusion rules.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <button
            type="button"
            onClick={openCreateSegmentModal}
            style={{
              padding: "0.5rem 0.95rem",
              borderRadius: "0.5rem",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              border: "1px solid #cbd5e1",
              fontSize: "0.85rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
            }}
          >
            <Plus size={15} />
            Create Custom Segment
          </button>
          <Link
            href={`/marketing/campaigns${query ? `${query}&` : "?"}segment=${encodeURIComponent(selectedSegment)}&exclude7Days=${exclude7Days ? "true" : "false"}`}
            style={{
              padding: "0.5rem 1rem",
              borderRadius: "0.5rem",
              backgroundColor: "#16a34a",
              color: "#ffffff",
              fontSize: "0.85rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
            }}
          >
            Broadcast to Filtered Segment ({filtered.length})
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {/* Segments Ingested from CRM */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "1rem",
          marginBottom: "1.5rem",
        }}
      >
        <div
          onClick={() => handleSegmentChange("ALL")}
          style={{
            padding: "1rem",
            borderRadius: "0.5rem",
            backgroundColor: "#ffffff",
            border: `2px solid ${selectedSegment === "ALL" ? "#16a34a" : "#e2e8f0"}`,
            cursor: "pointer",
            boxShadow: selectedSegment === "ALL" ? "0 2px 8px rgba(22, 163, 74, 0.15)" : "none",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              All Customers
            </span>
            <Users size={16} color="#64748b" />
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0f172a", marginTop: "0.25rem" }}>
            {customersList.length}
          </div>
        </div>

        <div
          onClick={() => handleSegmentChange("CHAMPIONS")}
          style={{
            padding: "1rem",
            borderRadius: "0.5rem",
            backgroundColor: "#ffffff",
            border: `2px solid ${selectedSegment === "CHAMPIONS" ? "#16a34a" : "#e2e8f0"}`,
            cursor: "pointer",
            boxShadow: selectedSegment === "CHAMPIONS" ? "0 2px 8px rgba(22, 163, 74, 0.15)" : "none",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              CRM Champions
            </span>
            <Award size={16} color="#16a34a" />
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#16a34a", marginTop: "0.25rem" }}>
            {championsCount}
          </div>
        </div>

        <div
          onClick={() => handleSegmentChange("AT_RISK")}
          style={{
            padding: "1rem",
            borderRadius: "0.5rem",
            backgroundColor: "#ffffff",
            border: `2px solid ${selectedSegment === "AT_RISK" ? "#16a34a" : "#e2e8f0"}`,
            cursor: "pointer",
            boxShadow: selectedSegment === "AT_RISK" ? "0 2px 8px rgba(22, 163, 74, 0.15)" : "none",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              At Risk / Win-back
            </span>
            <AlertTriangle size={16} color="#d97706" />
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#d97706", marginTop: "0.25rem" }}>
            {atRiskCount}
          </div>
        </div>

        <div
          onClick={() => handleSegmentChange("REACHABLE")}
          style={{
            padding: "1rem",
            borderRadius: "0.5rem",
            backgroundColor: "#ffffff",
            border: `2px solid ${selectedSegment === "REACHABLE" ? "#16a34a" : "#e2e8f0"}`,
            cursor: "pointer",
            boxShadow: selectedSegment === "REACHABLE" ? "0 2px 8px rgba(22, 163, 74, 0.15)" : "none",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              WhatsApp Ready
            </span>
            <CheckCircle2 size={16} color="#0284c7" />
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0284c7", marginTop: "0.25rem" }}>
            {reachableCount}
          </div>
        </div>
      </div>

      {/* Custom Saved Segments */}
      <div style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Tag size={16} color="#16a34a" />
            <h2 style={{ fontSize: "1rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Custom Saved Segments ({customSegments.length})
            </h2>
            <span style={{ fontSize: "0.78rem", color: "#64748b" }}>
              Automatically synced to the Marketing Campaign audience dropdown
            </span>
          </div>
          <button
            type="button"
            onClick={openCreateSegmentModal}
            style={{
              padding: "0.35rem 0.75rem",
              borderRadius: "0.375rem",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              fontSize: "0.78rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.3rem",
            }}
          >
            <Plus size={13} /> New Segment
          </button>
        </div>

        {customSegments.length === 0 ? (
          <div
            style={{
              padding: "1.1rem 1.25rem",
              borderRadius: "0.5rem",
              border: "1px dashed #cbd5e1",
              backgroundColor: "#f8fafc",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: "0.82rem",
              color: "#475569",
            }}
          >
            <span>
              No custom segments yet. Create a segment (e.g., <strong>New Year Offer — Min ₹1,000</strong>) to filter customers and use it directly in Campaigns.
            </span>
            <button
              type="button"
              onClick={openCreateSegmentModal}
              style={{
                padding: "0.4rem 0.85rem",
                borderRadius: "0.375rem",
                backgroundColor: "#16a34a",
                color: "#ffffff",
                border: "none",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              + Create First Segment
            </button>
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
              gap: "0.85rem",
            }}
          >
            {customSegments.map((seg) => {
              const segKey = `${CUSTOM_SEGMENT_PREFIX}${seg.id}`;
              const isSelected = selectedSegment === segKey;
              return (
                <div
                  key={seg.id}
                  onClick={() => handleSegmentChange(segKey)}
                  style={{
                    padding: "0.95rem 1rem",
                    borderRadius: "0.5rem",
                    backgroundColor: "#ffffff",
                    border: `2px solid ${isSelected ? "#16a34a" : "#e2e8f0"}`,
                    cursor: "pointer",
                    boxShadow: isSelected ? "0 2px 8px rgba(22, 163, 74, 0.15)" : "none",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: "0.5rem",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.9rem",
                          fontWeight: 700,
                          color: "#0f172a",
                        }}
                      >
                        {seg.name}
                      </span>
                      <div
                        style={{ display: "flex", gap: "0.25rem" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          title="Edit segment"
                          onClick={() => openEditSegmentModal(seg)}
                          style={{
                            padding: "0.2rem",
                            border: "none",
                            background: "transparent",
                            color: "#64748b",
                            cursor: "pointer",
                          }}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          title="Delete segment"
                          onClick={() => handleDeleteSegment(seg)}
                          style={{
                            padding: "0.2rem",
                            border: "none",
                            background: "transparent",
                            color: "#dc2626",
                            cursor: "pointer",
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: "0.75rem",
                        color: "#475569",
                        marginTop: "0.25rem",
                      }}
                    >
                      {formatSegmentRuleSummary(seg.rules)}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingTop: "0.35rem",
                      borderTop: "1px solid #f1f5f9",
                    }}
                  >
                    <span style={{ fontSize: "1.1rem", fontWeight: 700, color: "#16a34a" }}>
                      {seg.recipientCount ?? 0}{" "}
                      <span style={{ fontSize: "0.72rem", fontWeight: 500, color: "#64748b" }}>
                        reachable
                      </span>
                    </span>
                    <Link
                      href={`/marketing/campaigns${query ? `${query}&` : "?"}segment=${encodeURIComponent(segKey)}&exclude7Days=${exclude7Days ? "true" : "false"}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "#0284c7",
                        textDecoration: "none",
                      }}
                    >
                      Use in Campaign →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Exclusion & Fatigue Controls */}
      <div
        style={{
          backgroundColor: "#f8fafc",
          borderRadius: "0.5rem",
          border: "1px solid #e2e8f0",
          padding: "0.85rem 1.25rem",
          marginBottom: "1.25rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <ShieldCheck size={20} color="#16a34a" />
          <div>
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "#0f172a" }}>
              Smart Fatigue Suppression Rule:
            </span>
            <span style={{ fontSize: "0.8rem", color: "#64748b", marginLeft: "0.5rem" }}>
              Automatically prevent message fatigue by excluding contacts messaged recently.
            </span>
          </div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", fontSize: "0.85rem", fontWeight: 600, color: "#334155" }}>
          <input
            type="checkbox"
            checked={exclude7Days}
            onChange={(e) => setExclude7Days(e.target.checked)}
            style={{ width: "16px", height: "16px", cursor: "pointer" }}
          />
          Exclude if messaged in past 7 days
        </label>
      </div>

      {/* Customer Audience Ledger */}
      <div style={{ backgroundColor: "#ffffff", borderRadius: "0.75rem", border: "1px solid #e2e8f0", overflow: "hidden" }}>
        <div
          style={{
            padding: "0.75rem 1rem",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search audience by name or phone..."
            style={{
              padding: "0.4rem 0.75rem",
              borderRadius: "0.375rem",
              border: "1px solid #cbd5e1",
              fontSize: "0.8rem",
              width: "280px",
              outline: "none",
            }}
          />
          <span style={{ fontSize: "0.8rem", color: "#64748b" }}>
            Showing {filtered.length} eligible recipients (Page {page} of {totalPages})
          </span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr
                style={{
                  backgroundColor: "#f8fafc",
                  borderBottom: "1px solid #e2e8f0",
                  textAlign: "left",
                  color: "#64748b",
                  fontSize: "0.75rem",
                  textTransform: "uppercase",
                }}
              >
                <th style={{ padding: "0.75rem 1.25rem" }}>Customer Name</th>
                <th style={{ padding: "0.75rem 1rem" }}>Phone Number</th>
                <th style={{ padding: "0.75rem 1rem" }}>Total Spend</th>
                <th style={{ padding: "0.75rem 1rem" }}>CRM Cohort</th>
                <th style={{ padding: "0.75rem 1rem" }}>WhatsApp Channel</th>
                <th style={{ padding: "0.75rem 1.25rem", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>
                    No audience records match the criteria.
                  </td>
                </tr>
              ) : (
                paginated.map((c) => {
                  const isReachable = c.phone && c.phone.trim().length >= 10;
                  return (
                    <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "0.8rem 1.25rem", fontWeight: 600, color: "#0f172a" }}>
                        {c.name || "Customer"}
                      </td>
                      <td style={{ padding: "0.8rem 1rem", color: "#475569" }}>
                        {c.phone || "—"}
                      </td>
                      <td style={{ padding: "0.8rem 1rem", fontWeight: 600, color: "#0f172a" }}>
                        ₹{Number(c.monetarySpend || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                      </td>
                      <td style={{ padding: "0.8rem 1rem" }}>
                        <span
                          style={{
                            padding: "0.2rem 0.5rem",
                            borderRadius: "0.25rem",
                            backgroundColor: "#f1f5f9",
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            color: "#334155",
                          }}
                        >
                          {c.rfmSegment || "NEW"}
                        </span>
                      </td>
                      <td style={{ padding: "0.8rem 1rem" }}>
                        {isReachable ? (
                          <span
                            style={{
                              color: "#16a34a",
                              fontSize: "0.75rem",
                              fontWeight: 600,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.25rem",
                            }}
                          >
                            <CheckCircle2 size={13} /> Reachable
                          </span>
                        ) : (
                          <span style={{ color: "#94a3b8", fontSize: "0.75rem" }}>No valid mobile</span>
                        )}
                      </td>
                      <td style={{ padding: "0.8rem 1.25rem", textAlign: "right" }}>
                        {isReachable && (
                          <Link
                            href={`/marketing/inbox${query}&phone=${c.phone}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              padding: "0.25rem 0.5rem",
                              borderRadius: "0.375rem",
                              border: "1px solid #cbd5e1",
                              backgroundColor: "#ffffff",
                              color: "#16a34a",
                              fontSize: "0.75rem",
                              fontWeight: 600,
                              textDecoration: "none",
                            }}
                          >
                            Chat in Inbox →
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side URL State Pagination Controls */}
        <div
          style={{
            padding: "0.75rem 1.25rem",
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            backgroundColor: "#ffffff",
          }}
        >
          <span style={{ fontSize: "0.8rem", color: "#64748b" }}>
            Page {page} of {totalPages}
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                const nextP = page - 1;
                setPage(nextP);
                const params = new URLSearchParams(window.location.search);
                params.set("page", String(nextP));
                router.replace(`/marketing/audiences?${params.toString()}`);
              }}
              style={{
                padding: "0.35rem 0.65rem",
                borderRadius: "0.375rem",
                border: "1px solid #cbd5e1",
                backgroundColor: page <= 1 ? "#f8fafc" : "#ffffff",
                color: page <= 1 ? "#94a3b8" : "#334155",
                fontSize: "0.75rem",
                cursor: page <= 1 ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.25rem",
              }}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => {
                const nextP = page + 1;
                setPage(nextP);
                const params = new URLSearchParams(window.location.search);
                params.set("page", String(nextP));
                router.replace(`/marketing/audiences?${params.toString()}`);
              }}
              style={{
                padding: "0.35rem 0.65rem",
                borderRadius: "0.375rem",
                border: "1px solid #cbd5e1",
                backgroundColor: page >= totalPages ? "#f8fafc" : "#ffffff",
                color: page >= totalPages ? "#94a3b8" : "#334155",
                fontSize: "0.75rem",
                cursor: page >= totalPages ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.25rem",
              }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Custom Segment Modal */}
      {segmentModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "0.75rem",
              width: "100%",
              maxWidth: "540px",
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "1rem 1.25rem",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#0f172a" }}>
                  {editingSegment ? "Edit Custom Segment" : "Create Custom Segment"}
                </h3>
                <p style={{ margin: "0.15rem 0 0 0", fontSize: "0.78rem", color: "#64748b" }}>
                  Saved segments automatically appear in the Marketing Campaign audience dropdown.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSegmentModalOpen(false)}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  color: "#64748b",
                  padding: "0.25rem",
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSegment}>
              <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                    Segment Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={segName}
                    onChange={(e) => setSegName(e.target.value)}
                    placeholder="e.g. New Year Offer (Min ₹1000)"
                    style={{
                      width: "100%",
                      padding: "0.5rem 0.75rem",
                      borderRadius: "0.375rem",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.85rem",
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                    Description (Optional)
                  </label>
                  <input
                    type="text"
                    value={segDescription}
                    onChange={(e) => setSegDescription(e.target.value)}
                    placeholder="Customers eligible for New Year VIP offer"
                    style={{
                      width: "100%",
                      padding: "0.5rem 0.75rem",
                      borderRadius: "0.375rem",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.85rem",
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                      Min Total Spend (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={segMinSpend}
                      onChange={(e) => setSegMinSpend(e.target.value)}
                      placeholder="e.g. 1000"
                      style={{
                        width: "100%",
                        padding: "0.5rem 0.75rem",
                        borderRadius: "0.375rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.85rem",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                      Max Total Spend (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={segMaxSpend}
                      onChange={(e) => setSegMaxSpend(e.target.value)}
                      placeholder="Optional"
                      style={{
                        width: "100%",
                        padding: "0.5rem 0.75rem",
                        borderRadius: "0.375rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.85rem",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                      Min Orders
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={segMinOrders}
                      onChange={(e) => setSegMinOrders(e.target.value)}
                      placeholder="Optional"
                      style={{
                        width: "100%",
                        padding: "0.45rem 0.65rem",
                        borderRadius: "0.375rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.82rem",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                      Visited ≤ (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={segRecencyMax}
                      onChange={(e) => setSegRecencyMax(e.target.value)}
                      placeholder="Optional"
                      style={{
                        width: "100%",
                        padding: "0.45rem 0.65rem",
                        borderRadius: "0.375rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.82rem",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "#334155", marginBottom: "0.3rem" }}>
                      Inactive ≥ (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={segRecencyMin}
                      onChange={(e) => setSegRecencyMin(e.target.value)}
                      placeholder="Optional"
                      style={{
                        width: "100%",
                        padding: "0.45rem 0.65rem",
                        borderRadius: "0.375rem",
                        border: "1px solid #cbd5e1",
                        fontSize: "0.82rem",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "#334155", marginBottom: "0.35rem" }}>
                    RFM Cohorts (Optional — leave unchecked for all)
                  </label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                    {["CHAMPIONS", "LOYAL", "AT_RISK", "DORMANT", "NEW"].map((rfm) => {
                      const checked = segRfmList.includes(rfm);
                      return (
                        <label
                          key={rfm}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.35rem",
                            padding: "0.3rem 0.6rem",
                            borderRadius: "0.375rem",
                            border: `1px solid ${checked ? "#16a34a" : "#cbd5e1"}`,
                            backgroundColor: checked ? "#f0fdf4" : "#ffffff",
                            fontSize: "0.76rem",
                            fontWeight: 600,
                            color: checked ? "#15803d" : "#475569",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSegRfmList((prev) => [...prev, rfm]);
                              } else {
                                setSegRfmList((prev) => prev.filter((item) => item !== rfm));
                              }
                            }}
                          />
                          {rfm}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    padding: "0.65rem 0.85rem",
                    borderRadius: "0.5rem",
                    backgroundColor: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "0.82rem",
                    color: "#166534",
                  }}
                >
                  <span>Matching reachable customers (live preview):</span>
                  <strong>{draftPreviewCount}</strong>
                </div>

                {segmentError && (
                  <div
                    style={{
                      padding: "0.6rem 0.8rem",
                      borderRadius: "0.375rem",
                      backgroundColor: "#fef2f2",
                      border: "1px solid #fecaca",
                      color: "#b91c1c",
                      fontSize: "0.8rem",
                    }}
                  >
                    {segmentError}
                  </div>
                )}
              </div>

              <div
                style={{
                  padding: "0.9rem 1.25rem",
                  borderTop: "1px solid #e2e8f0",
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "0.6rem",
                  backgroundColor: "#f8fafc",
                }}
              >
                <button
                  type="button"
                  onClick={() => setSegmentModalOpen(false)}
                  disabled={savingSegment}
                  style={{
                    padding: "0.45rem 0.9rem",
                    borderRadius: "0.375rem",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#334155",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSegment}
                  style={{
                    padding: "0.45rem 1rem",
                    borderRadius: "0.375rem",
                    border: "none",
                    backgroundColor: "#16a34a",
                    color: "#ffffff",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    cursor: savingSegment ? "not-allowed" : "pointer",
                  }}
                >
                  {savingSegment ? "Saving..." : editingSegment ? "Save Changes" : "Create Segment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
