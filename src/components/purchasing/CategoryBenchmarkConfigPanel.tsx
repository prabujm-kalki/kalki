"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSessionView } from "@/components/AppShell";
import {
  fetchCategoryBenchmarks,
  saveCategoryBenchmarks,
  CategoryBenchmarkConfigRow,
} from "@/app/purchasing/benchmark-actions";
import type { PurchaseBenchmarkBasis } from "@/db/schema";
import { Sliders, Save, CheckCircle2, AlertCircle, BarChart2, Loader2 } from "lucide-react";

interface EditableRow extends CategoryBenchmarkConfigRow {
  minInput: string;
  maxInput: string;
}

export function CategoryBenchmarkConfigPanel({
  organizationId: propOrgId,
  locationId: propLocId,
}: {
  organizationId?: string;
  locationId?: string;
}) {
  const { selected } = useSessionView();
  const orgId = propOrgId || selected?.organizationId || "";
  const locId = propLocId || selected?.locationId || "";

  const [basis, setBasis] = useState<PurchaseBenchmarkBasis>("PCT_OF_SALES");
  const [applyToBranchOnly, setApplyToBranchOnly] = useState<boolean>(false);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = async (selectedBasis: PurchaseBenchmarkBasis) => {
    if (!orgId) return;
    setLoading(true);
    setFeedback(null);
    const res = await fetchCategoryBenchmarks({
      organizationId: orgId,
      locationId: locId,
      basis: selectedBasis,
    });
    if (res.success) {
      setRows(
        res.rows.map((r) => ({
          ...r,
          minInput: r.maxPct !== null ? String(r.minPct) : "0",
          maxInput: r.maxPct !== null ? String(r.maxPct) : "",
        }))
      );
    } else {
      setFeedback({ type: "error", text: res.error || "Failed to load benchmarks" });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData(basis);
  }, [orgId, locId, basis]);

  const handleRowChange = (index: number, field: "minInput" | "maxInput" | "isActive", value: string | boolean) => {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const handleSave = async () => {
    if (!orgId) return;
    setSaving(true);
    setFeedback(null);
    const payload = rows.map((r) => {
      const parsedMax = r.maxInput.trim() === "" ? null : parseFloat(r.maxInput);
      const parsedMin = r.minInput.trim() === "" ? 0 : parseFloat(r.minInput);
      return {
        categoryId: r.categoryId,
        categoryName: r.categoryName,
        minPct: isNaN(parsedMin) ? 0 : parsedMin,
        maxPct: parsedMax !== null && !isNaN(parsedMax) ? parsedMax : null,
        isActive: r.isActive,
      };
    });

    const res = await saveCategoryBenchmarks({
      organizationId: orgId,
      locationId: locId,
      basis,
      applyToBranchOnly,
      rows: payload,
    });

    if (res.success) {
      setFeedback({
        type: "success",
        text: `Saved ${basis === "PCT_OF_SALES" ? "% of Sales" : "% of Total Purchase"} benchmarks successfully.`,
      });
      await loadData(basis);
    } else {
      setFeedback({ type: "error", text: res.error || "Failed to save benchmarks" });
    }
    setSaving(false);
  };

  const queryParams = new URLSearchParams();
  if (orgId) queryParams.set("organizationId", orgId);
  if (locId) queryParams.set("locationId", locId);
  queryParams.set("type", "benchmarks");
  queryParams.set("basis", basis);

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "10px",
              backgroundColor: "#eff6ff",
              border: "1px solid #bfdbfe",
              color: "#2563eb",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Sliders size={20} />
          </div>
          <div>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, color: "#0f172a", margin: "0 0 0.2rem 0" }}>
              Category Purchase Benchmarks (Monitoring Range)
            </h3>
            <p style={{ margin: 0, fontSize: "0.835rem", color: "#64748b" }}>
              Set acceptable Min–Max % ranges per category to monitor spend on a single sheet without blocking purchases.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              backgroundColor: "#f1f5f9",
              padding: "3px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
            }}
          >
            <button
              type="button"
              onClick={() => setBasis("PCT_OF_SALES")}
              style={{
                border: "none",
                padding: "5px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                backgroundColor: basis === "PCT_OF_SALES" ? "#1e293b" : "transparent",
                color: basis === "PCT_OF_SALES" ? "#ffffff" : "#475569",
              }}
            >
              % of Sales
            </button>
            <button
              type="button"
              onClick={() => setBasis("PCT_OF_PURCHASE")}
              style={{
                border: "none",
                padding: "5px 12px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                backgroundColor: basis === "PCT_OF_PURCHASE" ? "#1e293b" : "transparent",
                color: basis === "PCT_OF_PURCHASE" ? "#ffffff" : "#475569",
              }}
            >
              % of Total Purchase
            </button>
          </div>

          <Link
            href={`/purchasing/reports?${queryParams.toString()}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 12px",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              color: "#2563eb",
              backgroundColor: "#eff6ff",
              border: "1px solid #bfdbfe",
              textDecoration: "none",
            }}
          >
            <BarChart2 size={14} />
            Open Benchmark Sheet
          </Link>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            marginBottom: "14px",
            padding: "10px 14px",
            borderRadius: "8px",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            backgroundColor: feedback.type === "success" ? "#f0fdf4" : "#fef2f2",
            color: feedback.type === "success" ? "#166534" : "#991b1b",
            border: `1px solid ${feedback.type === "success" ? "#bbf7d0" : "#fecaca"}`,
          }}
        >
          {feedback.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {loading ? (
        <div style={{ padding: "32px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
          Loading categories...
        </div>
      ) : (
        <>
          <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", overflow: "hidden" }}>
            <table className="kalki-table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th>Category</th>
                  <th style={{ width: "140px", textAlign: "right" }}>
                    Min % ({basis === "PCT_OF_SALES" ? "of Sales" : "of Purchase"})
                  </th>
                  <th style={{ width: "140px", textAlign: "right" }}>
                    Max % ({basis === "PCT_OF_SALES" ? "of Sales" : "of Purchase"})
                  </th>
                  <th style={{ width: "110px", textAlign: "center" }}>Monitor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.categoryName}>
                    <td>
                      <div style={{ fontWeight: 600, color: "#0f172a", fontSize: "13px" }}>
                        {row.categoryName}
                      </div>
                      {row.isBranchOverride && (
                        <span style={{ fontSize: "11px", color: "#2563eb" }}>Branch override</span>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={row.minInput}
                        onChange={(e) => handleRowChange(idx, "minInput", e.target.value)}
                        placeholder="0"
                        style={{
                          width: "90px",
                          padding: "5px 8px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          textAlign: "right",
                          fontSize: "13px",
                        }}
                      />
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={row.maxInput}
                        onChange={(e) => handleRowChange(idx, "maxInput", e.target.value)}
                        placeholder="Not set"
                        style={{
                          width: "90px",
                          padding: "5px 8px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          textAlign: "right",
                          fontSize: "13px",
                        }}
                      />
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={row.isActive}
                        onChange={(e) => handleRowChange(idx, "isActive", e.target.checked)}
                        style={{ width: "16px", height: "16px", cursor: "pointer" }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            style={{
              marginTop: "14px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            {locId && locId !== "ALL" ? (
              <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#475569", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={applyToBranchOnly}
                  onChange={(e) => setApplyToBranchOnly(e.target.checked)}
                />
                Save as branch-specific override (otherwise applies organization-wide)
              </label>
            ) : (
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Leave Max % blank for categories you don&apos;t want to benchmark yet.
              </div>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="kalki-button kalki-button--primary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 18px",
                fontSize: "13px",
                fontWeight: 600,
                borderRadius: "8px",
                cursor: saving ? "not-allowed" : "pointer",
              }}
            >
              {saving ? <Loader2 size={15} /> : <Save size={15} />}
              {saving ? "Saving..." : "Save Benchmarks"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
