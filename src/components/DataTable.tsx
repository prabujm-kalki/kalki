"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export type DataTableColumn<T> = {
  key: string;
  header: string;
  headerNode?: ReactNode;
  align?: "left" | "right" | "center";
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
  width?: string;
};

export type DataTableFilterOption = {
  label: string;
  value: string;
};

export type DataTableFilter<T = unknown> = {
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: DataTableFilterOption[];
  predicate?: (row: T, value: string) => boolean;
  minWidth?: string;
};

type FilterBarProps = {
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchPlaceholder?: string;
  filters?: DataTableFilter<any>[];
  onResetFilters?: () => void;
  hasActiveFilters?: boolean;
  extra?: ReactNode;
  embedded?: boolean;
};

export function FilterBar({
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search…",
  filters = [],
  onResetFilters,
  hasActiveFilters,
  extra,
  embedded = false,
}: FilterBarProps) {
  const active =
    hasActiveFilters ??
    (Boolean(searchQuery && searchQuery.trim().length > 0) ||
      filters.some((f) => f.value !== "ALL" && f.value !== ""));

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "0.65rem",
        padding: embedded ? "0.85rem 1rem" : "0.75rem 0.9rem",
        background: embedded ? "#f8fafc" : "#ffffff",
        borderBottom: embedded ? "1px solid var(--border, #e2e8f0)" : "none",
        border: embedded ? undefined : "1px solid var(--kalki-border, #e2e8f0)",
        borderRadius: embedded ? undefined : "12px",
        boxShadow: embedded ? undefined : "0 1px 3px rgba(15, 23, 42, 0.05)",
        alignItems: "flex-end",
      }}
    >
      {onSearchChange && (
        <div
          style={{
            flex: "1 1 220px",
            minWidth: "180px",
            maxWidth: "360px",
            display: "flex",
            flexDirection: "column",
            gap: "0.25rem",
          }}
        >
          <label
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              color: "#475569",
              textTransform: "uppercase",
              letterSpacing: "0.03em",
            }}
          >
            Search
          </label>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <input
              type="search"
              value={searchQuery ?? ""}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              style={{
                width: "100%",
                height: "36px",
                padding: "0.45rem 1.9rem 0.45rem 0.7rem",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                fontSize: "0.85rem",
                color: "#0f172a",
                boxSizing: "border-box",
              }}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onSearchChange("")}
                style={{
                  position: "absolute",
                  right: "0.4rem",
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
        <div
          key={filter.key}
          style={{
            flex: "0 1 auto",
            minWidth: filter.minWidth ?? "145px",
            maxWidth: "230px",
            display: "flex",
            flexDirection: "column",
            gap: "0.25rem",
          }}
        >
          <label
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              color: "#475569",
              textTransform: "uppercase",
              letterSpacing: "0.03em",
            }}
          >
            {filter.label}
          </label>
          <select
            value={filter.value}
            onChange={(e) => filter.onChange(e.target.value)}
            style={{
              width: "100%",
              height: "36px",
              padding: "0.4rem 0.6rem",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              fontSize: "0.85rem",
              color: "#0f172a",
              boxSizing: "border-box",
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

      {active && onResetFilters && (
        <button
          type="button"
          onClick={onResetFilters}
          style={{
            padding: "0 0.85rem",
            borderRadius: "6px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#334155",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: "pointer",
            height: "36px",
            whiteSpace: "nowrap",
          }}
        >
          Reset Filters
        </button>
      )}

      {extra && (
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
          }}
        >
          {extra}
        </div>
      )}
    </div>
  );
}

type TablePaginationProps = {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  embedded?: boolean;
};

export function TablePagination({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  itemLabel,
  embedded = true,
}: TablePaginationProps) {
  const [jumpValue, setJumpValue] = useState("");
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(pageSize, 1)));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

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

  function handleJump(e: FormEvent) {
    e.preventDefault();
    const parsed = parseInt(jumpValue.trim(), 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(Math.max(1, parsed), totalPages);
    onPageChange(clamped);
    setJumpValue("");
  }

  const navBtnBase = (disabled: boolean) => ({
    padding: "0.3rem 0.55rem",
    borderRadius: "5px",
    border: "1px solid #cbd5e1",
    background: disabled ? "#f1f5f9" : "#ffffff",
    color: disabled ? "#94a3b8" : "#0f172a",
    cursor: disabled ? "not-allowed" : "pointer",
    fontSize: "0.78rem",
    fontWeight: 600,
    lineHeight: 1.2,
  });

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "space-between",
        alignItems: "center",
        gap: "0.75rem",
        padding: "0.75rem 1rem",
        background: "#f8fafc",
        borderTop: embedded ? "1px solid var(--border, #e2e8f0)" : "none",
        border: embedded ? undefined : "1px solid var(--kalki-border, #e2e8f0)",
        borderRadius: embedded ? undefined : "10px",
        fontSize: "0.82rem",
        color: "#475569",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <span>
          Showing <strong>{startItem}</strong>–<strong>{endItem}</strong> of <strong>{totalItems}</strong>
          {itemLabel ? ` ${itemLabel}` : ""}
        </span>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", whiteSpace: "nowrap" }}>
          <span>Per page:</span>
          <select
            aria-label="Items per page"
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            style={{
              width: "auto",
              minWidth: "66px",
              padding: "0.28rem 0.45rem",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              fontSize: "0.82rem",
              fontWeight: 600,
              color: "#0f172a",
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

      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(1)}
            style={navBtnBase(safePage <= 1)}
            title="First page"
            aria-label="First page"
          >
            «
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            style={navBtnBase(safePage <= 1)}
          >
            Prev
          </button>

          {getPageNumbers().map((p, i) =>
            p === "…" ? (
              <span key={`ellipsis-${i}`} style={{ padding: "0 0.25rem", color: "#94a3b8" }}>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                aria-current={p === safePage ? "page" : undefined}
                style={{
                  minWidth: "30px",
                  padding: "0.3rem 0.5rem",
                  borderRadius: "5px",
                  border: p === safePage ? "1px solid #0f172a" : "1px solid #cbd5e1",
                  background: p === safePage ? "#0f172a" : "#ffffff",
                  color: p === safePage ? "#ffffff" : "#0f172a",
                  cursor: "pointer",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  lineHeight: 1.2,
                }}
              >
                {p}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
            style={navBtnBase(safePage >= totalPages)}
          >
            Next
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(totalPages)}
            style={navBtnBase(safePage >= totalPages)}
            title="Last page"
            aria-label="Last page"
          >
            »
          </button>
        </div>

        <form onSubmit={handleJump} style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
          <span style={{ fontSize: "0.78rem", color: "#64748b", whiteSpace: "nowrap" }}>Go to</span>
          <input
            type="number"
            min={1}
            max={totalPages}
            inputMode="numeric"
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            placeholder={`1-${totalPages}`}
            aria-label="Jump to page number"
            style={{
              width: "64px",
              height: "28px",
              padding: "0.2rem 0.4rem",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              fontSize: "0.78rem",
              color: "#0f172a",
              boxSizing: "border-box",
            }}
          />
          <button
            type="submit"
            disabled={!jumpValue.trim() || totalPages <= 1}
            style={{
              height: "28px",
              padding: "0 0.55rem",
              borderRadius: "5px",
              border: "1px solid #0f172a",
              background: !jumpValue.trim() || totalPages <= 1 ? "#e2e8f0" : "#0f172a",
              color: !jumpValue.trim() || totalPages <= 1 ? "#64748b" : "#ffffff",
              cursor: !jumpValue.trim() || totalPages <= 1 ? "not-allowed" : "pointer",
              fontSize: "0.76rem",
              fontWeight: 700,
            }}
          >
            Go
          </button>
        </form>
      </div>
    </div>
  );
}

type DataTableProps<T> = {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchPlaceholder?: string;
  filters?: DataTableFilter<T>[];
  onResetFilters?: () => void;
  toolbarExtra?: ReactNode;
  defaultPageSize?: number;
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
  toolbarExtra,
  defaultPageSize = 10,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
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
      {/* Layer 1: Standard Search & Filter Toolbar */}
      {(onSearchChange || filters.length > 0 || toolbarExtra) && (
        <FilterBar
          embedded
          searchQuery={searchQuery}
          onSearchChange={
            onSearchChange
              ? (val) => {
                  onSearchChange(val);
                  setCurrentPage(1);
                }
              : undefined
          }
          searchPlaceholder={searchPlaceholder}
          filters={filters.map((f) => ({
            ...f,
            onChange: (val) => {
              f.onChange(val);
              setCurrentPage(1);
            },
          }))}
          onResetFilters={
            onResetFilters
              ? () => {
                  onResetFilters();
                  setCurrentPage(1);
                }
              : undefined
          }
          extra={toolbarExtra}
        />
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
                    {col.headerNode ?? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                        {col.header}
                        {isSortable && (
                          <span style={{ fontSize: "0.7rem", color: isSorted ? "#0f172a" : "#94a3b8" }}>
                            {isSorted ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}
                          </span>
                        )}
                      </span>
                    )}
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

      {/* Layer 3: Pagination, Page-Size & Go-To Footer */}
      <TablePagination
        embedded
        totalItems={totalItems}
        currentPage={safePage}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={pageSizeOptions}
      />
    </div>
  );
}
