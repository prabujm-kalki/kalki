"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Package,
  Truck,
  ShoppingCart,
  Users,
  FileText,
  UserCheck,
  ArrowRight,
} from "lucide-react";
import { KalkiModal } from "@/components/ui/KalkiModal";
import { apiGet } from "@/lib/api";
import type { GlobalSearchResult } from "@/domains/platform/global-search.service";

function getEntityIcon(entityType: GlobalSearchResult["entityType"]) {
  const props = { size: 16, strokeWidth: 1.9 };
  switch (entityType) {
    case "ITEM":
      return <Package {...props} color="#2563eb" />;
    case "VENDOR":
      return <Truck {...props} color="#7c3aed" />;
    case "PURCHASE_ORDER":
      return <ShoppingCart {...props} color="#d97706" />;
    case "CUSTOMER":
      return <Users {...props} color="#059669" />;
    case "INVOICE":
      return <FileText {...props} color="#0284c7" />;
    case "EMPLOYEE":
      return <UserCheck {...props} color="#b45309" />;
  }
}

export function GlobalSearchModal({
  isOpen,
  onClose,
  organizationId,
  locationId,
}: {
  isOpen: boolean;
  onClose: () => void;
  organizationId?: string | null;
  locationId?: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setResults([]);
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !organizationId || !locationId) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          organizationId,
          locationId,
          q: trimmed,
        });
        const data = await apiGet<{ results: GlobalSearchResult[] }>(
          `/api/search?${qs.toString()}`,
        );
        setResults(data.results || []);
        setActiveIndex(0);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [isOpen, query, organizationId, locationId]);

  function navigateTo(item: GlobalSearchResult) {
    onClose();
    router.push(item.href);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length ? (prev - 1 + results.length) % results.length : 0,
      );
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      navigateTo(results[activeIndex]);
    }
  }

  return (
    <KalkiModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Search size={18} /> Global Search
        </span>
      }
      subtitle="Search items, vendors, POs, customers, invoices, or employees (↑↓ to navigate, Enter to open)"
      maxWidth="660px"
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {!organizationId || !locationId ? (
          <div style={{ padding: "16px", color: "#64748b", fontSize: "0.9rem" }}>
            Please select a branch/location first to search records.
          </div>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                padding: "8px 12px",
                backgroundColor: "#f8fafc",
              }}
            >
              <Search size={18} color="#64748b" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type at least 2 characters (e.g. PO number, vendor, item, employee)..."
                style={{
                  flex: 1,
                  border: "none",
                  outline: "none",
                  backgroundColor: "transparent",
                  fontSize: "0.95rem",
                  color: "#0f172a",
                }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  style={{
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    color: "#64748b",
                    fontSize: "0.8rem",
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            <div style={{ maxHeight: "360px", overflowY: "auto" }}>
              {loading && (
                <div style={{ padding: "16px", color: "#64748b", fontSize: "0.88rem" }}>
                  Searching...
                </div>
              )}

              {!loading && query.trim().length >= 2 && results.length === 0 && (
                <div style={{ padding: "20px", textAlign: "center", color: "#64748b", fontSize: "0.9rem" }}>
                  No matching records found in this location.
                </div>
              )}

              {!loading &&
                results.map((item, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${item.entityType}-${item.id}`}
                      type="button"
                      onClick={() => navigateTo(item)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: "1px solid transparent",
                        backgroundColor: isActive ? "#eff6ff" : "#ffffff",
                        borderColor: isActive ? "#bfdbfe" : "transparent",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                        <div
                          style={{
                            width: "32px",
                            height: "32px",
                            borderRadius: "8px",
                            backgroundColor: "#f1f5f9",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                          }}
                        >
                          {getEntityIcon(item.entityType)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: "0.9rem",
                              color: "#0f172a",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {item.title}
                          </div>
                          <div
                            style={{
                              fontSize: "0.78rem",
                              color: "#64748b",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                        {item.badge && (
                          <span
                            style={{
                              fontSize: "0.72rem",
                              fontWeight: 600,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              backgroundColor: "#f1f5f9",
                              color: "#334155",
                            }}
                          >
                            {item.badge}
                          </span>
                        )}
                        <ArrowRight size={14} color="#94a3b8" />
                      </div>
                    </button>
                  );
                })}
            </div>
          </>
        )}
      </div>
    </KalkiModal>
  );
}
