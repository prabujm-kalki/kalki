"use client";

import { useSessionView } from "@/components/AppShell";

export type InventorySection =
  | "LEDGER"
  | "RECIPES"
  | "GRN"
  | "ALERTS"
  | "VARIANCE";

export function InventoryNav({
  active,
  onSelect,
  counts,
}: {
  active: InventorySection;
  onSelect?: (section: InventorySection) => void;
  counts?: { ledger?: number; alerts?: number; variance?: number };
}) {
  const { selected } = useSessionView();
  const qs = selected
    ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}`
    : "";

  const tabs: Array<{
    key: InventorySection;
    label: string;
    href?: string;
    badge?: number;
  }> = [
    { key: "LEDGER", label: "Stock Ledger", badge: counts?.ledger },
    { key: "RECIPES", label: "Recipes / BOM", href: `/inventory/recipes${qs}` },
    { key: "ALERTS", label: "Low-Stock Alerts", badge: counts?.alerts },
    { key: "VARIANCE", label: "Variance & COGS", badge: counts?.variance },
  ];

  return (
    <nav
      aria-label="Inventory Sub-Modules"
      style={{
        display: "flex",
        gap: "0.5rem",
        flexWrap: "wrap",
        padding: "0.75rem 1rem",
        background: "var(--surface, #fff)",
        border: "1px solid var(--border, #e5e7eb)",
        borderRadius: "8px",
        marginBottom: "1rem",
      }}
    >
      {tabs.map((tab) => {
        const isActive = active === tab.key;
        const style: React.CSSProperties = {
          padding: "0.5rem 1rem",
          borderRadius: "6px",
          fontWeight: isActive ? 600 : 500,
          fontSize: "0.9rem",
          textDecoration: "none",
          cursor: "pointer",
          border: isActive ? "1px solid var(--accent, #111827)" : "1px solid transparent",
          background: isActive ? "var(--accent, #111827)" : "transparent",
          color: isActive ? "#fff" : "inherit",
        };

        if (tab.href && !onSelect) {
          return (
            <a key={tab.key} href={tab.href} style={style}>
              {tab.label}
            </a>
          );
        }

        if (tab.href && onSelect) {
          return (
            <a key={tab.key} href={tab.href} style={style}>
              {tab.label}
            </a>
          );
        }

        return (
          <button
            key={tab.key}
            type="button"
            style={style}
            onClick={() => {
              if (onSelect) {
                onSelect(tab.key);
              } else {
                window.location.href = `/inventory${qs}`;
              }
            }}
          >
            {tab.label}
            {typeof tab.badge === "number" ? ` (${tab.badge})` : ""}
          </button>
        );
      })}
    </nav>
  );
}
