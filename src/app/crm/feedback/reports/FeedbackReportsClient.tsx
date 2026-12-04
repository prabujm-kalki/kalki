"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";

interface CallRow {
  id: string;
  customerName: string;
  customerPhone: string;
  billNumber: string;
  billDate: string;
  orderCategory: string;
  billAmount: string;
  status: string;
  foodRating: number | null;
  serviceRating: number | null;
  ambienceRating: number | null;
  tags: unknown;
  categoryTags?: unknown;
  itemRatings?: unknown;
}

interface AttemptRow {
  calledByUserId: string;
  callerName: string | null;
  disposition: string;
}

interface Props {
  calls: CallRow[];
  attempts: AttemptRow[];
  activeRange: string;
  organizationId: string;
  locationId: string;
}

const DATE_RANGES = [
  { key: "today", label: "Today" },
  { key: "this_week", label: "This Week" },
  { key: "last_week", label: "Last Week" },
  { key: "last_15_days", label: "Last 15 Days" },
  { key: "last_month", label: "Last Month" },
  { key: "last_3_months", label: "Last 3 Months" },
  { key: "last_6_months", label: "Last 6 Months" },
];

export default function FeedbackReportsClient({
  calls,
  attempts,
  activeRange,
  organizationId,
  locationId,
}: Props) {
  const router = useRouter();

  const handleRangeChange = (rangeKey: string) => {
    const params = new URLSearchParams();
    if (organizationId) params.set("organizationId", organizationId);
    if (locationId) params.set("locationId", locationId);
    params.set("range", rangeKey);
    router.push(`/crm/feedback/reports?${params.toString()}`);
  };
  const completed = calls.filter((c) => c.status === "COMPLETED");
  const totalQueued = calls.length;
  const contactRate = totalQueued > 0 ? Math.round((completed.length / totalQueued) * 100) : 0;

  const avg = (nums: (number | null)[]) => {
    const valid = nums.filter((n): n is number => typeof n === "number");
    if (valid.length === 0) return "0.0";
    // Item-level ratings summary
  const itemRatingMap = new Map<string, { sum: number; count: number }>();
  for (const c of completed) {
    const list = Array.isArray(c.itemRatings)
      ? (c.itemRatings as { itemName?: string; rating?: number }[])
      : [];
    for (const ir of list) {
      if (ir.itemName && typeof ir.rating === "number" && ir.rating > 0) {
        const cur = itemRatingMap.get(ir.itemName) ?? { sum: 0, count: 0 };
        cur.sum += ir.rating;
        cur.count += 1;
        itemRatingMap.set(ir.itemName, cur);
      }
    }
  }
  const itemSummaries = Array.from(itemRatingMap.entries())
    .map(([name, data]) => ({
      name,
      avg: (data.sum / data.count).toFixed(1),
      count: data.count,
    }))
    .sort((a, b) => Number(b.avg) - Number(a.avg));

  return (valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1);
  };

  const foodAvg = avg(completed.map((c) => c.foodRating));
  const serviceAvg = avg(completed.map((c) => c.serviceRating));
  const ambienceAvg = avg(completed.map((c) => c.ambienceRating));

  const allPillars = completed.flatMap((c) =>
    [c.foodRating, c.serviceRating, c.ambienceRating].filter((n): n is number => typeof n === "number")
  );
  const overallCsat = allPillars.length > 0 ? (allPillars.reduce((a, b) => a + b, 0) / allPillars.length).toFixed(2) : "0.00";

  const recoveryAlerts = completed.filter(
    (c) =>
      (c.foodRating !== null && c.foodRating <= 2) ||
      (c.serviceRating !== null && c.serviceRating <= 2) ||
      (c.ambienceRating !== null && c.ambienceRating <= 2)
  ).length;

  // Tag frequency
  const tagCounts = new Map<string, number>();
  for (const c of completed) {
    const list = Array.isArray(c.tags) ? (c.tags as string[]) : [];
    for (const t of list) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  // Caller productivity
  const callerMap = new Map<string, { name: string; attempted: number; connected: number }>();
  for (const a of attempts) {
    const cur = callerMap.get(a.calledByUserId) ?? {
      name: a.callerName || "Executive",
      attempted: 0,
      connected: 0,
    };
    cur.attempted++;
    if (a.disposition === "CONNECTED") cur.connected++;
    callerMap.set(a.calledByUserId, cur);
  }
  const callers = Array.from(callerMap.values()).sort((a, b) => b.attempted - a.attempted);

  const handleExportCsv = () => {
    const header = "Bill Date,Bill Number,Customer,Phone,Category,Amount,Status,Food,Service,Ambience\n";
    const rows = calls
      .map((c) =>
        [
          c.billDate,
          c.billNumber,
          `"${c.customerName.replace(/"/g, '""')}"`,
          c.customerPhone,
          c.orderCategory,
          c.billAmount,
          c.status,
          c.foodRating ?? "",
          c.serviceRating ?? "",
          c.ambienceRating ?? "",
        ].join(",")
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `feedback-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const kpiCardStyle: React.CSSProperties = {
    padding: "1.1rem",
    borderRadius: "12px",
    background: "#ffffff",
    border: "1px solid #e2e8f0",
  };

  // Item-level ratings summary
  const itemRatingMap = new Map<string, { sum: number; count: number }>();
  for (const c of completed) {
    const list = Array.isArray(c.itemRatings)
      ? (c.itemRatings as { itemName?: string; rating?: number }[])
      : [];
    for (const ir of list) {
      if (ir.itemName && typeof ir.rating === "number" && ir.rating > 0) {
        const cur = itemRatingMap.get(ir.itemName) ?? { sum: 0, count: 0 };
        cur.sum += ir.rating;
        cur.count += 1;
        itemRatingMap.set(ir.itemName, cur);
      }
    }
  }
  const itemSummaries = Array.from(itemRatingMap.entries())
    .map(([name, data]) => ({
      name,
      avg: (data.sum / data.count).toFixed(1),
      count: data.count,
    }))
    .sort((a, b) => Number(b.avg) - Number(a.avg));

  return (
    <div style={{ maxWidth: "1100px", margin: "0 auto", padding: "1.5rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: "1.35rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
            Post-Dining Feedback Analytics
          </h1>
          <p style={{ fontSize: "0.85rem", color: "#64748b", margin: "2px 0 0" }}>
            {DATE_RANGES.find((r) => r.key === activeRange)?.label || "Selected Period"} • {totalQueued} bills queued
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          style={{
            minHeight: "40px",
            padding: "0 1rem",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "6px",
            cursor: "pointer",
          }}
        >
          <Download size={16} />
          Export CSV
        </button>
      </div>

      {/* Date Range Filters */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1.25rem" }}>
        {DATE_RANGES.map((r) => {
          const active = activeRange === r.key;
          // Item-level ratings summary
  const itemRatingMap = new Map<string, { sum: number; count: number }>();
  for (const c of completed) {
    const list = Array.isArray(c.itemRatings)
      ? (c.itemRatings as { itemName?: string; rating?: number }[])
      : [];
    for (const ir of list) {
      if (ir.itemName && typeof ir.rating === "number" && ir.rating > 0) {
        const cur = itemRatingMap.get(ir.itemName) ?? { sum: 0, count: 0 };
        cur.sum += ir.rating;
        cur.count += 1;
        itemRatingMap.set(ir.itemName, cur);
      }
    }
  }
  const itemSummaries = Array.from(itemRatingMap.entries())
    .map(([name, data]) => ({
      name,
      avg: (data.sum / data.count).toFixed(1),
      count: data.count,
    }))
    .sort((a, b) => Number(b.avg) - Number(a.avg));

  return (
            <button
              key={r.key}
              type="button"
              onClick={() => handleRangeChange(r.key)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "999px",
                border: active ? "none" : "1px solid #cbd5e1",
                background: active ? "#0f172a" : "#ffffff",
                color: active ? "#ffffff" : "#334155",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {r.label}
            </button>
          );
        })}
      </div>

      {/* 4-Column KPI Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "1rem",
          marginBottom: "1.5rem",
        }}
      >
        <div style={kpiCardStyle}>
          <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>Overall CSAT</div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#0f172a", marginTop: "4px" }}>
            {overallCsat} <span style={{ fontSize: "0.95rem", color: "#64748b" }}>/ 5.0</span>
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>Pillar Averages</div>
          <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0f172a", marginTop: "8px" }}>
            Food {foodAvg}★ • Service {serviceAvg}★ • Ambience {ambienceAvg}★
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>Contact Rate</div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#2563eb", marginTop: "4px" }}>
            {contactRate}%
          </div>
        </div>
        <div style={kpiCardStyle}>
          <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>Recovery Alerts (≤2★)</div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#dc2626", marginTop: "4px" }}>
            {recoveryAlerts}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
        {/* Top Tags */}
        <div style={kpiCardStyle}>
          <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 0.75rem" }}>Top Feedback Drivers</h3>
          {topTags.length === 0 ? (
            <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No tags recorded yet.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {topTags.map(([tag, count]) => (
                <li
                  key={tag}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "0.45rem 0",
                    borderBottom: "1px solid #f1f5f9",
                    fontSize: "0.88rem",
                  }}
                >
                  <span>{tag}</span>
                  <strong>{count}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Caller Productivity Ledger */}
        <div style={kpiCardStyle}>
          <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 0.75rem" }}>Caller Productivity Ledger</h3>
          {callers.length === 0 ? (
            <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No call attempts logged yet.</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
              <thead>
                <tr style={{ textAlign: "left", color: "#64748b", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "0.4rem 0" }}>Executive</th>
                  <th style={{ padding: "0.4rem 0" }}>Attempts</th>
                  <th style={{ padding: "0.4rem 0" }}>Connected</th>
                </tr>
              </thead>
              <tbody>
                {callers.map((c, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "0.45rem 0", fontWeight: 600 }}>{c.name}</td>
                    <td style={{ padding: "0.45rem 0" }}>{c.attempted}</td>
                    <td style={{ padding: "0.45rem 0", color: "#16a34a", fontWeight: 600 }}>{c.connected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Item-Level Ratings */}
      <div style={{ ...kpiCardStyle, marginTop: "1rem" }}>
        <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 0.75rem" }}>Item-Level Ratings</h3>
        {itemSummaries.length === 0 ? (
          <p style={{ color: "#64748b", fontSize: "0.85rem", margin: 0 }}>No item-level ratings recorded yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#64748b", borderBottom: "1px solid #e2e8f0" }}>
                <th style={{ padding: "0.4rem 0" }}>Item</th>
                <th style={{ padding: "0.4rem 0" }}>Ratings</th>
                <th style={{ padding: "0.4rem 0" }}>Avg Rating</th>
              </tr>
            </thead>
            <tbody>
              {itemSummaries.map((item) => (
                <tr key={item.name} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "0.45rem 0", fontWeight: 600 }}>{item.name}</td>
                  <td style={{ padding: "0.45rem 0" }}>{item.count}</td>
                  <td style={{ padding: "0.45rem 0", color: "#d97706", fontWeight: 700 }}>{item.avg} ★</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
