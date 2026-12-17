"use client";

import { useMemo, useState, type ReactNode } from "react";

export type DataTableColumn<T> = {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
  width?: string;
};

export type DataTableFilterOption = {
  label: string;
  value: string;
};

export type DataTableFilter<T> = {
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: DataTableFilterOption[];
  predicate?: (row: T, value: string) => boolean;
};

type DataTableProps<T> = {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchPlaceholder?: string;
  filters?: DataTableFilter<T>[];
  onResetFilters?: () => void;
  defaultPageSize?: 10 | 25 | 50;
  pageSizeOptions?: number[];
  emptyMessage?: string;
  onRowClick?: (row: T) => void;
};

export function DataTable<T>({
  data,
  columns,
  rowKey,
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search…",
  filters = [],
  onResetFilters,
  defaultPageSize = 10,
  pageSizeOptions = [10, 25, 50],
  emptyMessage = "No matching records found.",
  onRowClick,
}: DataTableProps<T>) {
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return data;
    const getVal = col.sortValue;
    return [...data].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === "number" && typeof vb === "number") {
        return sortDir === "asc" ? va - vb : vb - va;
      }
      return sortDir === "asc"
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
  }, [data, columns, sortKey, sortDir]);

  const totalItems = sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedData = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, safePage, pageSize]);

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const hasActiveFilters =
    Boolean(searchQuery && searchQuery.trim().length > 0) ||
    filters.some((f) => f.value !== "ALL" && f.value !== "");

  function handleSort(col: DataTableColumn<T>) {
    if (!col.sortValue) return;
    if (sortKey === col.key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(col.key);
      setSortDir("asc");
    }
    setCurrentPage(1);
  }

  function getPageNumbers(): (number | "…")[] {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | "…")[] = [1];
    if (safePage > 3) pages.push("…");
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push("…");
    pages.push(totalPages);
    return pages;
  }

  return (
    <div
      style={{
        border: "1px solid var(--border, #e2e8f0)",
        borderRadius: "10px",
        background: "#ffffff",
        boxShadow: "0 1px 3px rgba(15, 23, 42, 0.05)",
        overflow: "hidden",
      }}
    >
      {/* Layer 1: Search & Filter Toolbar */}
      {(onSearchChange || filters.length > 0) && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            padding: "0.9rem 1rem",
            background: "#f8fafc",
            borderBottom: "1px solid var(--border, #e2e8f0)",
            alignItems: "flex-end",
          }}
        >
          {onSearchChange && (
            <div style={{ flex: "1 1 240px", minWidth: "200px", display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "#475569", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                Search
              </label>
              <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                <input
                  type="search"
                  value={searchQuery ?? ""}
                  onChange={(e) => {
                    onSearchChange(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  style={{
                    width: "100%",
                    padding: "0.5rem 2rem 0.5rem 0.75rem",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    fontSize: "0.875rem",
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      onSearchChange("");
                      setCurrentPage(1);
                    }}
                    style={{
                      position: "absolute",
                      right: "0.45rem",
                      background: "transparent",
                      border: "none",
                      color: "#64748b",
                      cursor: "pointer",
                      fontSize: "1rem",
                      lineHeight: 1,
                      padding: "0.15rem 0.3rem",
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          )}

          {filters.map((filter) => (
            <div key={filter.key} style={{ flex: "0 1 180px", minWidth: "150px", display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "#475569", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                {filter.label}
              </label>
              <select
                value={filter.value}
                onChange={(e) => {
                  filter.onChange(e.target.value);
                  setCurrentPage(1);
                }}
                style={{
                  padding: "0.5rem 0.65rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontSize: "0.875rem",
                }}
              >
                {filter.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}

          {hasActiveFilters && onResetFilters && (
            <button
              type="button"
              onClick={() => {
                onResetFilters();
                setCurrentPage(1);
              }}
              style={{
                padding: "0.5rem 0.85rem",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
                height: "36px",
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Layer 2: Data Table */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
          <thead>
            <tr
              style={{
                background: "#f1f5f9",
                borderBottom: "1px solid var(--border, #e2e8f0)",
              }}
            >
              {columns.map((col) => {
                const isSortable = Boolean(col.sortValue);
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col)}
                    style={{
                      padding: "0.75rem 1rem",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                      color: "#475569",
                      textAlign: col.align ?? "left",
                      width: col.width,
                      cursor: isSortable ? "pointer" : "default",
                      userSelect: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                      {col.header}
                      {isSortable && (
                        <span style={{ fontSize: "0.7rem", color: isSorted ? "#0f172a" : "#94a3b8" }}>
                          {isSorted ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paginatedData.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  style={{
                    padding: "2.5rem 1rem",
                    textAlign: "center",
                    color: "#64748b",
                    fontSize: "0.9rem",
                  }}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedData.map((row, idx) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  style={{
                    borderBottom: idx === paginatedData.length - 1 ? "none" : "1px solid #f1f5f9",
                    background: idx % 2 === 1 ? "#fafbfc" : "#ffffff",
                    cursor: onRowClick ? "pointer" : "default",
                    transition: "background 0.12s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "#f1f5f9";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = idx % 2 === 1 ? "#fafbfc" : "#ffffff";
                  }}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      style={{
                        padding: "0.8rem 1rem",
                        fontSize: "0.875rem",
                        color: "#0f172a",
                        textAlign: col.align ?? "left",
                        verticalAlign: "middle",
                      }}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Layer 3: Pagination & Page-Size Footer */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          padding: "0.75rem 1rem",
          background: "#f8fafc",
          borderTop: "1px solid var(--border, #e2e8f0)",
          fontSize: "0.82rem",
          color: "#475569",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <span>
            Showing <strong>{startItem}</strong>–<strong>{endItem}</strong> of <strong>{totalItems}</strong>
          </span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <span>Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              style={{
                padding: "0.25rem 0.5rem",
                borderRadius: "5px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                fontSize: "0.82rem",
                fontWeight: 600,
              }}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            style={{
              padding: "0.3rem 0.65rem",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              background: safePage <= 1 ? "#f1f5f9" : "#ffffff",
              color: safePage <= 1 ? "#94a3b8" : "#0f172a",
              cursor: safePage <= 1 ? "not-allowed" : "pointer",
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            Prev
          </button>

          {getPageNumbers().map((p, i) =>
            p === "…" ? (
              <span key={`ellipsis-${i}`} style={{ padding: "0 0.35rem", color: "#94a3b8" }}>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => setCurrentPage(p)}
                style={{
                  minWidth: "30px",
                  padding: "0.3rem 0.5rem",
                  borderRadius: "5px",
                  border: p === safePage ? "1px solid #0f172a" : "1px solid #cbd5e1",
                  background: p === safePage ? "#0f172a" : "#ffffff",
                  color: p === safePage ? "#ffffff" : "#0f172a",
                  cursor: "pointer",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                }}
              >
                {p}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            style={{
              padding: "0.3rem 0.65rem",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              background: safePage >= totalPages ? "#f1f5f9" : "#ffffff",
              color: safePage >= totalPages ? "#94a3b8" : "#0f172a",
              cursor: safePage >= totalPages ? "not-allowed" : "pointer",
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
