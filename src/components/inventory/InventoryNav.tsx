"use client";

import Link from "next/link";
import {
  Boxes,
  GitMerge,
  ChefHat,
  CupSoda,
  PackagePlus,
  ClipboardCheck,
  Trash2,
  ArrowLeftRight,
  Factory,
  BarChart3,
  Settings,
  Repeat,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";

export type InventorySection =
  | "LEDGER"
  | "MAPPING"
  | "RECIPES"
  | "RESALE"
  | "GRN"
  | "EOD"
  | "WASTAGE"
  | "TRANSFERS"
  | "PRODUCTION"
  | "REPORTS"
  | "SETTINGS";

type TopGroupKey = "LEDGER" | "MOVEMENTS" | "EOD" | "RECIPES_POS" | "REPORTS" | "SETTINGS";

const TOP_NAV_ITEMS: Array<{
  key: TopGroupKey;
  label: string;
  path: string;
  icon: React.ComponentType<{ size?: number }>;
  members: InventorySection[];
}> = [
  { key: "LEDGER", label: "Stock & Alerts", path: "/inventory", icon: Boxes, members: ["LEDGER"] },
  {
    key: "MOVEMENTS",
    label: "Stock Movements",
    path: "/inventory/wastage",
    icon: Repeat,
    members: ["WASTAGE", "TRANSFERS", "GRN"],
  },
  { key: "EOD", label: "EOD Stock Close", path: "/inventory/eod-count", icon: ClipboardCheck, members: ["EOD"] },
  {
    key: "RECIPES_POS",
    label: "Recipes & POS",
    path: "/inventory/recipes",
    icon: ChefHat,
    members: ["RECIPES", "MAPPING", "RESALE", "PRODUCTION"],
  },
  { key: "REPORTS", label: "Reports", path: "/inventory/reports", icon: BarChart3, members: ["REPORTS"] },
  { key: "SETTINGS", label: "Settings", path: "/inventory/settings", icon: Settings, members: ["SETTINGS"] },
];

const SUB_TABS: Partial<
  Record<
    TopGroupKey,
    Array<{
      key: InventorySection;
      label: string;
      path: string;
      icon: React.ComponentType<{ size?: number }>;
    }>
  >
> = {
  MOVEMENTS: [
    { key: "WASTAGE", label: "Wastage & Staff Meals", path: "/inventory/wastage", icon: Trash2 },
    { key: "TRANSFERS", label: "Transfers", path: "/inventory/transfers", icon: ArrowLeftRight },
    { key: "GRN", label: "Opening & Stock-In", path: "/inventory/grn", icon: PackagePlus },
  ],
  RECIPES_POS: [
    { key: "RECIPES", label: "Recipes / BOM", path: "/inventory/recipes", icon: ChefHat },
    { key: "MAPPING", label: "TM Bill Mapping", path: "/inventory/mapping", icon: GitMerge },
    { key: "RESALE", label: "Direct Resale", path: "/inventory/resale", icon: CupSoda },
    { key: "PRODUCTION", label: "Batch Prep", path: "/inventory/production", icon: Factory },
  ],
};

export function useInventoryScopeQuery(): string {
  const { selected } = useSessionView();
  if (!selected) return "";
  return `?organizationId=${encodeURIComponent(selected.organizationId)}&locationId=${encodeURIComponent(selected.locationId)}`;
}

export function InventoryNav({
  active,
  counts,
}: {
  active: InventorySection;
  onSelect?: (section: InventorySection) => void;
  counts?: { ledger?: number; alerts?: number; variance?: number; unmapped?: number };
}) {
  const { selected, session } = useSessionView();
  const qs = useInventoryScopeQuery();

  const canSee = (key: InventorySection): boolean => {
    if (!session || session.isOwner) return true;
    const perms = selected?.permissions ?? [];
    if (perms.some((p) => p === "*" || p.startsWith("inventory.stock:"))) return true;
    const prefixMap: Record<InventorySection, string[]> = {
      LEDGER: ["inventory.stock:", "inventory.items:", "purchasing.dashboard:"],
      MAPPING: ["inventory.mapping:", "inventory.items:"],
      RECIPES: ["inventory.recipes:", "inventory.items:"],
      RESALE: ["inventory.stock:", "inventory.mapping:"],
      GRN: ["inventory.stock:", "purchasing.receive_grn:"],
      EOD: ["inventory.eod_count:", "purchasing.eod_stock_close:"],
      WASTAGE: ["inventory.wastage:", "inventory.stock:"],
      TRANSFERS: ["inventory.transfers:", "inventory.stock:"],
      PRODUCTION: ["inventory.production:", "inventory.recipes:"],
      REPORTS: ["inventory.reports:", "purchasing.reports:"],
      SETTINGS: ["inventory.settings:", "settings.general_settings:"],
    };
    return prefixMap[key].some((pref) => perms.some((p) => p.startsWith(pref)));
  };

  const activeGroup = TOP_NAV_ITEMS.find((g) => g.members.includes(active))?.key ?? "LEDGER";
  const subTabs = SUB_TABS[activeGroup]?.filter((sub) => canSee(sub.key)) ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginBottom: "1rem" }}>
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "10px",
          padding: "0.45rem 0.6rem",
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
        }}
      >
        <nav
          aria-label="Inventory Sub-Modules"
          style={{
            display: "flex",
            gap: "0.3rem",
            overflowX: "auto",
            WebkitOverflowScrolling: "touch",
            paddingBottom: "2px",
            scrollbarWidth: "thin",
          }}
        >
          {TOP_NAV_ITEMS.filter((grp) => grp.members.some((m) => canSee(m))).map((item) => {
            const Icon = item.icon;
            const isActive = activeGroup === item.key;
            const firstAllowedMember = item.members.find((m) => canSee(m));
            const targetPath =
              firstAllowedMember && SUB_TABS[item.key]
                ? SUB_TABS[item.key]!.find((s) => s.key === firstAllowedMember)?.path ?? item.path
                : item.path;
            const badge =
              item.key === "LEDGER" && counts?.alerts
                ? counts.alerts
                : item.key === "RECIPES_POS" && counts?.unmapped
                ? counts.unmapped
                : undefined;

            return (
              <Link
                key={item.key}
                href={`${targetPath}${qs}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.45rem 0.8rem",
                  borderRadius: "7px",
                  fontSize: "0.82rem",
                  fontWeight: isActive ? 700 : 500,
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  background: isActive ? "#0f172a" : "transparent",
                  color: isActive ? "#ffffff" : "#475569",
                  border: isActive ? "1px solid #0f172a" : "1px solid transparent",
                  transition: "all 0.15s ease",
                }}
              >
                <Icon size={14} />
                <span>{item.label}</span>
                {typeof badge === "number" && badge > 0 && (
                  <span
                    style={{
                      fontSize: "0.68rem",
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: "999px",
                      background: isActive ? "#ef4444" : "#fef2f2",
                      color: isActive ? "#ffffff" : "#b91c1c",
                    }}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {subTabs.length > 0 && (
        <nav
          aria-label="Inventory Section Views"
          style={{
            display: "flex",
            gap: "0.4rem",
            flexWrap: "wrap",
            padding: "0 0.15rem",
          }}
        >
          {subTabs.map((sub) => {
            const SubIcon = sub.icon;
            const isSubActive = active === sub.key;
            const subBadge =
              sub.key === "MAPPING" && counts?.unmapped ? counts.unmapped : undefined;
            return (
              <Link
                key={sub.key}
                href={`${sub.path}${qs}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.35rem 0.75rem",
                  borderRadius: "999px",
                  fontSize: "0.78rem",
                  fontWeight: isSubActive ? 700 : 500,
                  textDecoration: "none",
                  background: isSubActive ? "#e2e8f0" : "#ffffff",
                  color: isSubActive ? "#0f172a" : "#475569",
                  border: isSubActive ? "1px solid #cbd5e1" : "1px solid #e2e8f0",
                  transition: "all 0.15s ease",
                }}
              >
                <SubIcon size={13} />
                <span>{sub.label}</span>
                {typeof subBadge === "number" && subBadge > 0 && (
                  <span
                    style={{
                      fontSize: "0.66rem",
                      fontWeight: 700,
                      padding: "1px 5px",
                      borderRadius: "999px",
                      background: "#fef2f2",
                      color: "#b91c1c",
                    }}
                  >
                    {subBadge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
