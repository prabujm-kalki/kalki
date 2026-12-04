"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Mic, ArrowLeft } from "lucide-react";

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
  remarks?: string | null;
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
  const [showVoiceNotes, setShowVoiceNotes] = useState(false);
  const [showRecoveryAlerts, setShowRecoveryAlerts] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<string | null>(null);

  const voiceNoteCalls = calls
    .map((c) => {
      const cat = c.categoryTags as { voiceNoteUrl?: string | null } | null | undefined;
      return { ...c, voiceNoteUrl: cat?.voiceNoteUrl ?? null };
    })
    .filter((c): c is typeof c & { voiceNoteUrl: string } => Boolean(c.voiceNoteUrl));

  const handleRangeChange = (rangeKey: string) => {
    const params = new URLSearchParams();
    if (organizationId) params.set("organizationId", organizationId);
    if (locationId) params.set("locationId", locationId);
    params.set("range", rangeKey);
    router.push(`/crm/feedback/reports?${params.toString()}`);
  };
  const completed = calls.filter((c) => c.status === "COMPLETED");
  const totalQueued = calls.length;
  const totalAttemptsCount = attempts.length;
  const connectedAttemptsCount = attempts.filter((a) => a.disposition === "CONNECTED").length;
  const contactRate =
    totalAttemptsCount > 0 ? Math.round((connectedAttemptsCount / totalAttemptsCount) * 100) : 0;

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

  const recoveryAlertCalls = completed.filter((c) => {
    const hasLowPillar =
      (c.foodRating !== null && c.foodRating <= 2) ||
      (c.serviceRating !== null && c.serviceRating <= 2) ||
      (c.ambienceRating !== null && c.ambienceRating <= 2);
    if (hasLowPillar) return true;
    const items = Array.isArray(c.itemRatings)
      ? (c.itemRatings as { itemName?: string; rating?: number }[])
      : [];
    return items.some((ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2);
  });
  const recoveryAlerts = recoveryAlertCalls.length;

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
    .slice(0, 5);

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
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <button
            type="button"
            onClick={() => setShowVoiceNotes((v) => !v)}
            style={{
              minHeight: "40px",
              padding: "0 1rem",
              borderRadius: "8px",
              border: showVoiceNotes ? "1px solid #0f172a" : "1px solid #cbd5e1",
              background: showVoiceNotes ? "#0f172a" : "#ffffff",
              color: showVoiceNotes ? "#ffffff" : "#0f172a",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: "6px",
              cursor: "pointer",
            }}
          >
            {showVoiceNotes ? <ArrowLeft size={16} /> : <Mic size={16} />}
            {showVoiceNotes ? "Back to Analytics" : `Voice Notes (${voiceNoteCalls.length})`}
          </button>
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
      {showVoiceNotes ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          {voiceNoteCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No voice notes recorded in this period.
            </div>
          ) : showRecoveryAlerts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Recovery Alerts (≤2★) — {recoveryAlerts}
            </h2>
            <button
              type="button"
              onClick={() => setShowRecoveryAlerts(false)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {recoveryAlertCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No recovery alerts in this period.
            </div>
          ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            recoveryAlertCalls.map((c) => {
              const lowItems = Array.isArray(c.itemRatings)
                ? (c.itemRatings as { itemName?: string; rating?: number }[]).filter(
                    (ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2
                  )
                : [];
              return (
                <div key={c.id} style={kpiCardStyle}>
                  <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                    {c.customerName}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                    +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                    Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                    {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                  </div>
                  {lowItems.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "4px", fontWeight: 600 }}>
                      Low-rated items: {lowItems.map((i) => `${i.itemName} (${i.rating}★)`).join(", ")}
                    </div>
                  )}
                  {c.remarks && (
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                      &ldquo;{c.remarks}&rdquo;
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            voiceNoteCalls.map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                      {c.customerName}
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                      +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                      Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                      {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                    </div>
                    {c.remarks && (
                      <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                        &ldquo;{c.remarks}&rdquo;
                      </div>
                    )}
                  </div>
                  <audio controls src={c.voiceNoteUrl} style={{ height: "36px", minWidth: "260px" }} />
                </div>
              </div>
            ))
          )}
        </div>
      ) : showRecoveryAlerts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Recovery Alerts (≤2★) — {recoveryAlerts}
            </h2>
            <button
              type="button"
              onClick={() => setShowRecoveryAlerts(false)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {recoveryAlertCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No recovery alerts in this period.
            </div>
          ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            recoveryAlertCalls.map((c) => {
              const lowItems = Array.isArray(c.itemRatings)
                ? (c.itemRatings as { itemName?: string; rating?: number }[]).filter(
                    (ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2
                  )
                : [];
              return (
                <div key={c.id} style={kpiCardStyle}>
                  <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                    {c.customerName}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                    +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                    Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                    {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                  </div>
                  {lowItems.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "4px", fontWeight: 600 }}>
                      Low-rated items: {lowItems.map((i) => `${i.itemName} (${i.rating}★)`).join(", ")}
                    </div>
                  )}
                  {c.remarks && (
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                      &ldquo;{c.remarks}&rdquo;
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
        <>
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
        <div
          onClick={() => setShowRecoveryAlerts(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setShowRecoveryAlerts(true);
          }}
          style={{ ...kpiCardStyle, cursor: "pointer" }}
        >
          <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>
            Recovery Alerts (≤2★)
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#dc2626", marginTop: "4px" }}>
            {recoveryAlerts}
          </div>
          <div style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "2px" }}>
            Click to view details
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
        {/* Top Tags */}
        <div style={kpiCardStyle}>
          <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 0.75rem" }}>Top Feedback Drivers</h3>
          {topTags.length === 0 ? (
            <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No tags recorded yet.</p>
          ) : showRecoveryAlerts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Recovery Alerts (≤2★) — {recoveryAlerts}
            </h2>
            <button
              type="button"
              onClick={() => setShowRecoveryAlerts(false)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {recoveryAlertCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No recovery alerts in this period.
            </div>
          ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            recoveryAlertCalls.map((c) => {
              const lowItems = Array.isArray(c.itemRatings)
                ? (c.itemRatings as { itemName?: string; rating?: number }[]).filter(
                    (ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2
                  )
                : [];
              return (
                <div key={c.id} style={kpiCardStyle}>
                  <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                    {c.customerName}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                    +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                    Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                    {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                  </div>
                  {lowItems.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "4px", fontWeight: 600 }}>
                      Low-rated items: {lowItems.map((i) => `${i.itemName} (${i.rating}★)`).join(", ")}
                    </div>
                  )}
                  {c.remarks && (
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                      &ldquo;{c.remarks}&rdquo;
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {topTags.map(([tag, count]) => (
                <li
                  key={tag}
                  onClick={() => setSelectedDriver(tag)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "0.45rem 0.25rem",
                    borderBottom: "1px solid #f1f5f9",
                    fontSize: "0.88rem",
                    cursor: "pointer",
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
          ) : showRecoveryAlerts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Recovery Alerts (≤2★) — {recoveryAlerts}
            </h2>
            <button
              type="button"
              onClick={() => setShowRecoveryAlerts(false)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {recoveryAlertCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No recovery alerts in this period.
            </div>
          ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            recoveryAlertCalls.map((c) => {
              const lowItems = Array.isArray(c.itemRatings)
                ? (c.itemRatings as { itemName?: string; rating?: number }[]).filter(
                    (ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2
                  )
                : [];
              return (
                <div key={c.id} style={kpiCardStyle}>
                  <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                    {c.customerName}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                    +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                    Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                    {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                  </div>
                  {lowItems.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "4px", fontWeight: 600 }}>
                      Low-rated items: {lowItems.map((i) => `${i.itemName} (${i.rating}★)`).join(", ")}
                    </div>
                  )}
                  {c.remarks && (
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                      &ldquo;{c.remarks}&rdquo;
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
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
        ) : showRecoveryAlerts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Recovery Alerts (≤2★) — {recoveryAlerts}
            </h2>
            <button
              type="button"
              onClick={() => setShowRecoveryAlerts(false)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {recoveryAlertCalls.length === 0 ? (
            <div style={{ ...kpiCardStyle, textAlign: "center", color: "#64748b", padding: "2rem" }}>
              No recovery alerts in this period.
            </div>
          ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
            recoveryAlertCalls.map((c) => {
              const lowItems = Array.isArray(c.itemRatings)
                ? (c.itemRatings as { itemName?: string; rating?: number }[]).filter(
                    (ir) => typeof ir.rating === "number" && ir.rating > 0 && ir.rating <= 2
                  )
                : [];
              return (
                <div key={c.id} style={kpiCardStyle}>
                  <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                    {c.customerName}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                    +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                    Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                    {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                  </div>
                  {lowItems.length > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626", marginTop: "4px", fontWeight: 600 }}>
                      Low-rated items: {lowItems.map((i) => `${i.itemName} (${i.rating}★)`).join(", ")}
                    </div>
                  )}
                  {c.remarks && (
                    <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                      &ldquo;{c.remarks}&rdquo;
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : selectedDriver ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>
              Feedback Driver: {selectedDriver}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDriver(null)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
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
              <ArrowLeft size={15} />
              Back to Analytics
            </button>
          </div>
          {completed
            .filter((c) => Array.isArray(c.tags) && (c.tags as string[]).includes(selectedDriver))
            .map((c) => (
              <div key={c.id} style={kpiCardStyle}>
                <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
                  {c.customerName}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "2px" }}>
                  +91 {c.customerPhone} • Bill #{c.billNumber} • {c.billDate} • {c.orderCategory} • ₹{c.billAmount}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: "4px" }}>
                  Food: {c.foodRating ?? "-"}★ | Service: {c.serviceRating ?? "-"}★
                  {c.ambienceRating !== null ? ` | Ambience: ${c.ambienceRating}★` : ""}
                </div>
                {c.remarks && (
                  <div style={{ fontSize: "0.82rem", color: "#334155", marginTop: "4px", fontStyle: "italic" }}>
                    &ldquo;{c.remarks}&rdquo;
                  </div>
                )}
              </div>
            ))}
        </div>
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
        </>
      )}
    </div>
  );
}
