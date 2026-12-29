"use client";

import {
  ShoppingCart,
  FileText,
  Users,
  Clock,
  TrendingUp,
  IndianRupee,
  Undo2,
  ChevronDown,
  RefreshCw,
  CalendarCheck,
  Lock,
  Plus,
  ArrowUpRight,
} from "lucide-react";
import {
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from "recharts";
import { useEffect, useRef, useState } from "react";
import { fetchSalesDashboardMetrics } from "@/app/sales/dashboard-actions";
import { useSessionView } from "@/components/AppShell";
import Link from "next/link";



import { useRouter } from 'next/navigation';

type SalesMetricsState = {
  totalSales: number;
  totalInvoices: number;
  receivables: number;
  overdue: number;
  avgOrderValue: number;
  recentSales: any[];
  topCustomers: any[];
  trendData: any[];
  categoryData: any[];
  deltas: { totalSales: number; totalInvoices: number; receivables: number; overdue: number; avgOrderValue: number };
};

const EMPTY_METRICS: SalesMetricsState = {
  totalSales: 0,
  totalInvoices: 0,
  receivables: 0,
  overdue: 0,
  avgOrderValue: 0,
  recentSales: [],
  topCustomers: [],
  trendData: [],
  categoryData: [],
  deltas: { totalSales: 0, totalInvoices: 0, receivables: 0, overdue: 0, avgOrderValue: 0 }
};

// Module-level + sessionStorage SWR cache so revisiting Overview renders in <1ms
const salesOverviewMemoryCache = new Map<string, { data: SalesMetricsState; fetchedAt: number }>();
const CACHE_PREFIX = "kalki:sales-overview:v1:";

function readCachedMetrics(key: string): { data: SalesMetricsState; fetchedAt: number } | null {
  const mem = salesOverviewMemoryCache.get(key);
  if (mem) return mem;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: SalesMetricsState; fetchedAt: number };
    if (parsed && parsed.data) {
      salesOverviewMemoryCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage parse/quota errors
  }
  return null;
}

function writeCachedMetrics(key: string, data: SalesMetricsState) {
  const entry = { data, fetchedAt: Date.now() };
  salesOverviewMemoryCache.set(key, entry);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export function SalesOverview({ onNavigate }: { onNavigate?: (tab: 'dashboard' | 'billing' | 'config') => void }) {
  const router = useRouter();
  const { session, selected } = useSessionView();
  const [dateRange, setDateRange] = useState<'Last 7 Days' | 'Last 30 Days' | 'This Month' | 'Last Month' | 'Last 3 Months' | 'Last 6 Months' | 'Last 12 Months' | 'This Year'>('Last 30 Days');
  const [grouping, setGrouping] = useState<'Daily' | 'Weekly' | 'Monthly'>('Daily');

  const cacheKey = selected ? `${selected.organizationId}:${selected.locationId}:${dateRange}:${grouping}` : "";
  const initialCached = cacheKey ? readCachedMetrics(cacheKey) : null;

  const [loading, setLoading] = useState(!initialCached);
  const [revalidating, setRevalidating] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<SalesMetricsState>(initialCached ? initialCached.data : EMPTY_METRICS);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;

    const cached = readCachedMetrics(cacheKey);
    if (cached) {
      setMetrics(cached.data);
      setLoading(false);
      setRevalidating(true);
    } else {
      setLoading(true);
    }

    const today = new Date();
    let startDate = new Date();
    let endDate = new Date();
    let prevStartDate = new Date();
    let prevEndDate = new Date();

    const setRanges = (daysOffset: number) => {
      startDate.setDate(today.getDate() - daysOffset);
      prevEndDate = new Date(startDate);
      prevEndDate.setDate(prevEndDate.getDate() - 1);
      prevStartDate = new Date(prevEndDate);
      prevStartDate.setDate(prevStartDate.getDate() - daysOffset);
    };

    if (dateRange === 'Last 7 Days') {
      setRanges(7);
      if (grouping === 'Monthly') setGrouping('Daily');
    } else if (dateRange === 'Last 30 Days') {
      setRanges(30);
    } else if (dateRange === 'Last 3 Months') {
      setRanges(90);
    } else if (dateRange === 'Last 6 Months') {
      setRanges(180);
    } else if (dateRange === 'Last 12 Months') {
      setRanges(365);
      if (grouping === 'Daily') setGrouping('Monthly');
    } else if (dateRange === 'This Month') {
      startDate = new Date(today.getFullYear(), today.getMonth(), 1);
      prevEndDate = new Date(startDate);
      prevEndDate.setDate(0);
      prevStartDate = new Date(prevEndDate.getFullYear(), prevEndDate.getMonth(), 1);
    } else if (dateRange === 'Last Month') {
      endDate = new Date(today.getFullYear(), today.getMonth(), 0); // Last day of prev month
      startDate = new Date(endDate.getFullYear(), endDate.getMonth(), 1);

      prevEndDate = new Date(startDate);
      prevEndDate.setDate(0);
      prevStartDate = new Date(prevEndDate.getFullYear(), prevEndDate.getMonth(), 1);
    } else if (dateRange === 'This Year') {
      startDate = new Date(today.getFullYear(), 0, 1);
      prevEndDate = new Date(startDate);
      prevEndDate.setDate(0);
      prevStartDate = new Date(prevEndDate.getFullYear(), 0, 1);
      if (grouping === 'Daily') setGrouping('Monthly');
    }

    const toLocalDateString = (d: Date) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    fetchSalesDashboardMetrics(selected.organizationId, selected.locationId, {
      startDate: toLocalDateString(startDate),
      endDate: toLocalDateString(endDate),
      prevStartDate: toLocalDateString(prevStartDate),
      prevEndDate: toLocalDateString(prevEndDate),
      viewType: grouping
    }).then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        const nextMetrics = { ...EMPTY_METRICS, ...res.data };
        setMetrics(nextMetrics);
        writeCachedMetrics(cacheKey, nextMetrics);
      }
      setLoading(false);
      setRevalidating(false);
    }).catch(() => {
      if (cancelled) return;
      setLoading(false);
      setRevalidating(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selected, dateRange, grouping, cacheKey, refreshTick]);

  const formatCurrency = (val: number) => 
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

  const DeltaBadge = ({ delta }: { delta: number }) => {
    if (delta === 0) {
      return (
        <span style={{ fontSize: "0.65rem", color: "#94a3b8", fontWeight: "500" }}>
          — vs prev
        </span>
      );
    }
    const isPositive = delta > 0;
    const color = isPositive ? "#16a34a" : "#dc2626";
    const bg = isPositive ? "#dcfce7" : "#fee2e2";
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.65rem", color: "#64748b", fontWeight: "500" }}>
        <span style={{ padding: "1px 5px", borderRadius: "9999px", backgroundColor: bg, color, fontWeight: "600" }}>
          {isPositive ? "↑" : "↓"} {Math.abs(delta).toFixed(1)}%
        </span>
        <span>vs prev</span>
      </span>
    );
  };

  if (loading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: "64px", color: "#64748b" }}>
        <RefreshCw className="lucide-spin" size={32} />
      </div>
    );
  }

  const orgLocQuery = selected ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}` : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", width: "100%", maxWidth: "100%", padding: "1.25rem 1.5rem", boxSizing: "border-box", margin: "0 auto", backgroundColor: "#f8fafc", borderRadius: "0.75rem" }}>
      {/* Unified Top Action & Filter Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "0.625rem", padding: "0.625rem 0.875rem", boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
          <Link
            href={`/sales/orders/billing${orgLocQuery}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.45rem 0.85rem", borderRadius: "0.375rem",
              backgroundColor: "#2563eb", color: "#ffffff",
              fontSize: "0.8rem", fontWeight: "600", textDecoration: "none",
              boxShadow: "0 1px 2px rgba(37, 99, 235, 0.25)"
            }}
          >
            <Plus size={14} />
            <span>Create Invoice</span>
          </Link>

          <Link
            href={`/finance/sales-receivables/customer-balances${orgLocQuery}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.45rem 0.8rem", borderRadius: "0.375rem",
              backgroundColor: "#ffffff", color: "#4f46e5",
              border: "1px solid #e0e7ff",
              fontSize: "0.8rem", fontWeight: "600", textDecoration: "none",
              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)"
            }}
          >
            <IndianRupee size={14} />
            <span>Record Receipt</span>
          </Link>

          <Link
            href={`/sales/returns/credit-notes${orgLocQuery}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.45rem 0.8rem", borderRadius: "0.375rem",
              backgroundColor: "#ffffff", color: "#7e22ce",
              border: "1px solid #f3e8ff",
              fontSize: "0.8rem", fontWeight: "600", textDecoration: "none",
              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)"
            }}
          >
            <Undo2 size={14} />
            <span>Credit Note</span>
          </Link>

          <Link
            href={`/sales/day-close${orgLocQuery}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: "0.375rem",
              padding: "0.45rem 0.8rem", borderRadius: "0.375rem",
              backgroundColor: "#f0fdf4", color: "#15803d",
              border: "1px solid #bbf7d0",
              fontSize: "0.8rem", fontWeight: "600", textDecoration: "none",
              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)"
            }}
          >
            <CalendarCheck size={14} />
            <span>EOD Close</span>
          </Link>

          <div ref={moreRef} style={{ position: "relative" }}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              style={{
                display: "inline-flex", alignItems: "center", gap: "0.25rem",
                padding: "0.45rem 0.7rem", borderRadius: "0.375rem",
                backgroundColor: "#ffffff", color: "#475569",
                border: "1px solid #e2e8f0",
                fontSize: "0.8rem", fontWeight: "500", cursor: "pointer",
                boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)"
              }}
            >
              <span>More</span>
              <ChevronDown size={13} />
            </button>
            {moreOpen && (
              <div
                style={{
                  position: "absolute", top: "calc(100% + 4px)", left: 0, zIndex: 30,
                  minWidth: "180px", backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0", borderRadius: "0.5rem",
                  boxShadow: "0 10px 15px -3px rgba(0, 0, 0, 0.1)",
                  padding: "0.25rem", display: "flex", flexDirection: "column"
                }}
              >
                <Link
                  href={`/sales/quotations/new${orgLocQuery}`}
                  onClick={() => setMoreOpen(false)}
                  style={{ padding: "0.45rem 0.75rem", fontSize: "0.8rem", color: "#334155", textDecoration: "none", borderRadius: "0.375rem" }}
                >
                  New Quotation
                </Link>
                <Link
                  href={`/sales/import${orgLocQuery}`}
                  onClick={() => setMoreOpen(false)}
                  style={{ padding: "0.45rem 0.75rem", fontSize: "0.8rem", color: "#334155", textDecoration: "none", borderRadius: "0.375rem" }}
                >
                  Import POS Sales
                </Link>
                <Link
                  href={`/finance/sales-receivables/ageing${orgLocQuery}`}
                  onClick={() => setMoreOpen(false)}
                  style={{ padding: "0.45rem 0.75rem", fontSize: "0.8rem", color: "#334155", textDecoration: "none", borderRadius: "0.375rem" }}
                >
                  Receivables Ageing
                </Link>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            title={revalidating ? "Syncing latest sales..." : "Refresh dashboard"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0.45rem",
              borderRadius: "0.375rem",
              border: "1px solid #e5e7eb",
              backgroundColor: "#fff",
              color: revalidating ? "#2563eb" : "#6b7280",
              cursor: "pointer",
              boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.05)"
            }}
          >
            <RefreshCw size={15} className={revalidating ? "lucide-spin" : undefined} />
          </button>
          <select 
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as any)}
            style={{ padding: "0.4rem 0.75rem", borderRadius: "0.375rem", border: "1px solid #e5e7eb", backgroundColor: "#fff", fontSize: "0.8125rem", fontWeight: "500", color: "#374151", cursor: "pointer", outline: "none", boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.05)" }}
          >
            <option>Last 7 Days</option>
            <option>Last 30 Days</option>
            <option>This Month</option>
            <option>Last Month</option>
            <option>Last 3 Months</option>
            <option>Last 6 Months</option>
            <option>Last 12 Months</option>
            <option>This Year</option>
          </select>
        </div>
      </div>

      {/* Single-Line 5-KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(168px, 1fr))", gap: "0.875rem", width: "100%" }}>
        {/* Card 1: Total Sales */}
        <div className="card" style={{ padding: "0.875rem 1rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", gap: "0.35rem", background: "linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)", border: "1px solid #bbf7d0", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: "#166534", textTransform: "uppercase", letterSpacing: "0.02em" }}>Total Sales</span>
            <div style={{ width: "26px", height: "26px", borderRadius: "6px", backgroundColor: "#16a34a", display: "flex", alignItems: "center", justifyContent: "center", color: "#ffffff" }}>
              <ShoppingCart size={14} />
            </div>
          </div>
          <div style={{ fontSize: "1.125rem", fontWeight: "700", color: "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {formatCurrency(metrics.totalSales)}
          </div>
          <div>
            <DeltaBadge delta={metrics.deltas?.totalSales || 0} />
          </div>
        </div>

        {/* Card 2: Total Invoices */}
        <div className="card" style={{ padding: "0.875rem 1rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", gap: "0.35rem", background: "linear-gradient(135deg, #ffffff 0%, #eff6ff 100%)", border: "1px solid #dbeafe", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: "#1e40af", textTransform: "uppercase", letterSpacing: "0.02em" }}>Total Invoices</span>
            <div style={{ width: "26px", height: "26px", borderRadius: "6px", backgroundColor: "#dbeafe", display: "flex", alignItems: "center", justifyContent: "center", color: "#0284c7" }}>
              <FileText size={14} />
            </div>
          </div>
          <div style={{ fontSize: "1.125rem", fontWeight: "700", color: "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {metrics.totalInvoices.toLocaleString('en-IN')}
          </div>
          <div>
            <DeltaBadge delta={metrics.deltas?.totalInvoices || 0} />
          </div>
        </div>

        {/* Card 3: Receivables */}
        <div 
          className="card" 
          style={{ padding: "0.875rem 1rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", gap: "0.35rem", cursor: "pointer", transition: "transform 0.15s ease", background: "linear-gradient(135deg, #ffffff 0%, #fff7ed 100%)", border: "1px solid #fed7aa", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}
          onClick={() => selected && router.push(`/finance/sales-receivables/customer-balances?organizationId=${selected.organizationId}&locationId=${selected.locationId}`)}
          onMouseOver={(e) => e.currentTarget.style.transform = 'translateY(-2px)'}
          onMouseOut={(e) => e.currentTarget.style.transform = 'translateY(0)'}
          title="View Customer Receivables & Balances"
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: "#9a3412", textTransform: "uppercase", letterSpacing: "0.02em", display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
              Receivables <ArrowUpRight size={11} color="#ea580c" />
            </span>
            <div style={{ width: "26px", height: "26px", borderRadius: "6px", backgroundColor: "#ffedd5", display: "flex", alignItems: "center", justifyContent: "center", color: "#ea580c" }}>
              <Users size={14} />
            </div>
          </div>
          <div style={{ fontSize: "1.125rem", fontWeight: "700", color: "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {formatCurrency(metrics.receivables)}
          </div>
          <div>
            <DeltaBadge delta={metrics.deltas?.receivables || 0} />
          </div>
        </div>

        {/* Card 4: Overdue */}
        <div 
          className="card" 
          style={{ padding: "0.875rem 1rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", gap: "0.35rem", cursor: "pointer", transition: "transform 0.15s ease", background: "linear-gradient(135deg, #ffffff 0%, #fef2f2 100%)", border: "1px solid #fecaca", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}
          onClick={() => selected && router.push(`/finance/sales-receivables/invoices?organizationId=${selected.organizationId}&locationId=${selected.locationId}&filter=overdue`)}
          onMouseOver={(e) => e.currentTarget.style.transform = 'translateY(-2px)'}
          onMouseOut={(e) => e.currentTarget.style.transform = 'translateY(0)'}
          title="View Overdue Invoices List"
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: "#991b1b", textTransform: "uppercase", letterSpacing: "0.02em", display: "inline-flex", alignItems: "center", gap: "0.2rem" }}>
              Overdue <ArrowUpRight size={11} color="#dc2626" />
            </span>
            <div style={{ width: "26px", height: "26px", borderRadius: "6px", backgroundColor: "#fee2e2", display: "flex", alignItems: "center", justifyContent: "center", color: "#dc2626" }}>
              <Clock size={14} />
            </div>
          </div>
          <div style={{ fontSize: "1.125rem", fontWeight: "700", color: metrics.overdue > 0 ? "#dc2626" : "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {formatCurrency(metrics.overdue)}
          </div>
          <div>
            <DeltaBadge delta={metrics.deltas?.overdue || 0} />
          </div>
        </div>

        {/* Card 5: Avg Order Value */}
        <div className="card" style={{ padding: "0.875rem 1rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", gap: "0.35rem", background: "linear-gradient(135deg, #ffffff 0%, #faf5ff 100%)", border: "1px solid #e9d5ff", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: "#6b21a8", textTransform: "uppercase", letterSpacing: "0.02em" }}>Avg Order Value</span>
            <div style={{ width: "26px", height: "26px", borderRadius: "6px", backgroundColor: "#f3e8fd", display: "flex", alignItems: "center", justifyContent: "center", color: "#9333ea" }}>
              <TrendingUp size={14} />
            </div>
          </div>
          <div style={{ fontSize: "1.125rem", fontWeight: "700", color: "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {formatCurrency(metrics.avgOrderValue)}
          </div>
          <div>
            <DeltaBadge delta={metrics.deltas?.avgOrderValue || 0} />
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", width: "100%" }}>
        {/* Trend Chart */}
        <div className="card" style={{ flex: "2 1 500px", padding: "1.25rem 1.5rem", borderRadius: "0.625rem", backgroundColor: "#ffffff", border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h3 style={{ fontSize: "1rem", fontWeight: "600" }}>Sales Trend</h3>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              {(['Daily', 'Weekly', 'Monthly'] as const).map(type => (
                <button 
                  key={type}
                  onClick={() => setGrouping(type)}
                  style={{ 
                    border: grouping === type ? "none" : "1px solid #e5e7eb",
                    fontSize: "0.75rem", padding: "0.2rem 0.5rem", 
                    borderRadius: "0.375rem", cursor: "pointer",
                    backgroundColor: grouping === type ? "#eff6ff" : "transparent",
                    color: grouping === type ? "#2563eb" : "#6b7280",
                    fontWeight: grouping === type ? "bold" : "normal",
                  }}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
          <div style={{ height: "220px", width: "100%" }}>
            {metrics.trendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={metrics.trendData} margin={{ top: 10, right: 10, bottom: 0, left: -15 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: "#6b7280" }}
                    dy={10}
                    tickFormatter={(val: string) => {
                      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                        const d = new Date(val + 'T00:00:00');
                        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
                      }
                      return val;
                    }}
                  />
                  <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#6b7280" }} tickFormatter={(val) => val === 0 ? "0" : `${(val/1000).toFixed(0)}k`} />
                  <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#16a34a" }} allowDecimals={false} />
                  <Tooltip 
                    formatter={(value: any, name: any) => [name === "sales" ? formatCurrency(Number(value || 0)) : value, name === "sales" ? "Sales" : "Orders"]}
                    labelStyle={{ color: "#374151", fontWeight: "bold", marginBottom: "0.25rem", fontSize: "11px" }}
                    contentStyle={{ borderRadius: "0.5rem", border: "none", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)", fontSize: "11px" }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} formatter={(value) => <span style={{ color: "#374151" }}>{value === "sales" ? "Sales" : "No. of Orders"}</span>}/>
                  <Bar yAxisId="left" dataKey="sales" barSize={24} fill="#7cb3ff" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="orders" stroke="#22c55e" strokeWidth={2} dot={{ r: 3, fill: "#22c55e", strokeWidth: 2, stroke: "#fff" }} activeDot={{ r: 5 }} />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#9ca3af', fontSize: '13px' }}>
                No trend data for this period
              </div>
            )}
          </div>
        </div>

        {/* Donut Chart */}
        <div className="card" style={{ flex: "1 1 300px", padding: "1.25rem 1.5rem", borderRadius: "0.625rem", display: "flex", flexDirection: "column", backgroundColor: "#ffffff", border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <h3 style={{ fontSize: "1rem", fontWeight: "600", marginBottom: "0.5rem" }}>Sales by Category</h3>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <div style={{ height: "150px", width: "100%", position: "relative" }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={metrics.totalSales === 0 ? [{ value: 1, color: "#f3f4f6" }] : metrics.categoryData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={60}
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                  >
                    {(metrics.totalSales === 0 ? [{ value: 1, color: "#f3f4f6" }] : metrics.categoryData).map((entry: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  {metrics.totalSales > 0 && <Tooltip formatter={(val: any) => formatCurrency(Number(val || 0))} contentStyle={{ borderRadius: "0.5rem", border: "none", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)", fontSize: "11px" }} />}
                </PieChart>
              </ResponsiveContainer>
              <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", textAlign: "center" }}>
                <div style={{ fontSize: "0.875rem", fontWeight: "bold", color: "#1f2937" }}>
                  {metrics.totalSales > 0 ? formatCurrency(metrics.totalSales) : "0"}
                </div>
                <div style={{ fontSize: "0.65rem", color: "#6b7280" }}>Total Sales</div>
              </div>
            </div>
            
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginTop: "0.5rem" }}>
              {metrics.totalSales > 0 && metrics.categoryData.map((cat: any, i: number) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <div style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: cat.color }}></div>
                    <span style={{ color: "#374151" }}>{cat.name}</span>
                  </div>
                  <span style={{ fontWeight: "600", color: "#1f2937", fontVariantNumeric: "tabular-nums" }}>
                    {formatCurrency(cat.value)} ({Math.round((cat.value / metrics.totalSales) * 100)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tables Row */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", width: "100%" }}>
        {/* Recent Sales Table */}
        <div className="card" style={{ flex: "1.5 1 400px", padding: "1.25rem 1.5rem", borderRadius: "0.625rem", overflowY: 'auto', backgroundColor: "#ffffff", border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h3 style={{ fontSize: "1rem", fontWeight: "600" }}>Recent Sales</h3>
            <Link
              href={`/sales/invoices${orgLocQuery}`}
              style={{ fontSize: "0.75rem", fontWeight: "500", color: "#2563eb", textDecoration: "none" }}
            >
              View all →
            </Link>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #f3f4f6", color: "#6b7280", textAlign: "left" }}>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500" }}>#</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500" }}>Date</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500" }}>Customer</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500" }}>Type</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500", textAlign: "right" }}>Amount</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500", textAlign: "right" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {metrics.recentSales.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "2rem", color: "#9ca3af" }}>
                    No recent sales data found.
                  </td>
                </tr>
              )}
              {metrics.recentSales.map((sale: any, i: number) => (
                <tr key={i} style={{ borderBottom: i !== metrics.recentSales.length - 1 ? "1px solid #f3f4f6" : "none" }}>
                  <td style={{ padding: "0.65rem 0" }}>
                    <Link
                      href={`/sales/invoices${orgLocQuery}`}
                      style={{ color: "#2563eb", textDecoration: "none", fontWeight: "500" }}
                    >
                      {sale.id}
                    </Link>
                  </td>
                  <td style={{ padding: "0.65rem 0", color: "#374151" }}>{sale.date}</td>
                  <td style={{ padding: "0.65rem 0", color: "#374151" }}>{sale.customer}</td>
                  <td style={{ padding: "0.65rem 0", color: "#6b7280" }}>{sale.type}</td>
                  <td style={{ padding: "0.65rem 0", color: "#374151", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>₹ {sale.amount}</td>
                  <td style={{ padding: "0.65rem 0", textAlign: "right" }}>
                    <span style={{
                      padding: "0.2rem 0.45rem",
                      borderRadius: "9999px",
                      fontSize: "0.65rem",
                      fontWeight: "500",
                      backgroundColor: sale.status === "Paid" ? "#dcfce7" : sale.status === "Unpaid" ? "#fee2e2" : "#ffedd5",
                      color: sale.status === "Paid" ? "#166534" : sale.status === "Unpaid" ? "#991b1b" : "#9a3412"
                    }}>
                      {sale.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Top Customers Table */}
        <div className="card" style={{ flex: "1 1 300px", padding: "1.25rem 1.5rem", borderRadius: "0.625rem", overflowY: 'auto', backgroundColor: "#ffffff", border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <h3 style={{ fontSize: "1rem", fontWeight: "600" }}>Top Customers</h3>
            <Link
              href={`/finance/sales-receivables/customer-balances${orgLocQuery}`}
              style={{ fontSize: "0.75rem", fontWeight: "500", color: "#2563eb", textDecoration: "none" }}
            >
              View all →
            </Link>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #f3f4f6", color: "#6b7280", textAlign: "left" }}>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500" }}>Customer</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500", textAlign: "right" }}>Sales Amount</th>
                <th style={{ paddingBottom: "0.5rem", fontWeight: "500", textAlign: "right" }}>Orders</th>
              </tr>
            </thead>
            <tbody>
              {metrics.topCustomers.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center", padding: "2rem", color: "#9ca3af" }}>
                    No customer data found.
                  </td>
                </tr>
              )}
              {metrics.topCustomers.map((cust: any, i: number) => (
                <tr key={i} style={{ borderBottom: i !== metrics.topCustomers.length - 1 ? "1px solid #f3f4f6" : "none" }}>
                  <td style={{ padding: "0.5rem 0", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <div style={{ width: "24px", height: "24px", borderRadius: "50%", backgroundColor: cust.bg, color: cust.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.65rem", fontWeight: "600" }}>
                      {cust.initials}
                    </div>
                    <span style={{ color: "#374151", maxWidth: '140px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cust.name}</span>
                  </td>
                  <td style={{ padding: "0.5rem 0", color: "#374151", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>₹ {cust.amount}</td>
                  <td style={{ padding: "0.5rem 0", color: "#6b7280", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{cust.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
