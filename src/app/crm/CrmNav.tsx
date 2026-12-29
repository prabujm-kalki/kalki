"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSessionView } from "@/components/AppShell";
import { Users, PieChart, Star, Briefcase, ShieldCheck, Headphones, LayoutTemplate, PhoneCall, BarChart3, Settings, Kanban } from "lucide-react";

export function CrmNav() {
  const pathname = usePathname();
  const { selected } = useSessionView();
  const query = selected ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}` : "";

  const topLinks = [
    {
      href: "/crm/customers",
      label: "Customers",
      icon: Users,
      matchPaths: ["/crm/customers", "/crm/compliance", "/crm/intelligence", "/crm/scoring"],
    },
    {
      href: "/crm/leads",
      label: "B2B & Catering Leads",
      icon: Briefcase,
      matchPaths: ["/crm/leads"],
    },
    {
      href: "/crm/pipeline",
      label: "Deal Pipeline",
      icon: Kanban,
      matchPaths: ["/crm/pipeline"],
    },
    {
      href: "/crm/service",
      label: "Service Tickets",
      icon: Headphones,
      matchPaths: ["/crm/service"],
    },
    {
      href: "/crm/templates",
      label: "Templates",
      icon: LayoutTemplate,
      matchPaths: ["/crm/templates"],
    },
    {
      href: "/crm/feedback",
      label: "Feedback",
      icon: PhoneCall,
      matchPaths: ["/crm/feedback", "/crm/feedback/reports", "/crm/feedback/settings"],
    },
  ];

  const customerSubLinks = [
    { href: "/crm/customers", label: "Customer Master", icon: Users },
    { href: "/crm/compliance", label: "Consent Center", icon: ShieldCheck },
    { href: "/crm/intelligence", label: "Auto-Segmentation", icon: PieChart },
    { href: "/crm/scoring", label: "Predictive Scoring", icon: Star },
  ];

  const feedbackSubLinks = [
    { href: "/crm/feedback", label: "Feedback Desk", icon: PhoneCall, exact: true },
    { href: "/crm/feedback/reports", label: "Feedback Reports", icon: BarChart3 },
    { href: "/crm/feedback/settings", label: "Feedback Settings", icon: Settings },
  ];

  const isCustomersGroup = topLinks[0].matchPaths.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
  const isFeedbackGroup = topLinks[4].matchPaths.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  const activeSubLinks = isCustomersGroup
    ? customerSubLinks
    : isFeedbackGroup
      ? feedbackSubLinks
      : [];

  return (
    <div>
      <nav
        className="kalki-module-topbar"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "0.25rem",
          borderBottom: "1px solid #e2e8f0",
          backgroundColor: "#ffffff",
          padding: "0 1.25rem",
        }}
      >
        {topLinks.map((link) => {
          const Icon = link.icon;
          const isActive = link.matchPaths.some(
            (p) => pathname === p || pathname.startsWith(`${p}/`)
          );
          return (
            <Link
              key={link.href}
              href={`${link.href}${query}`}
              className={`kalki-module-link ${isActive ? "active" : ""}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.75rem 0.9rem",
                fontSize: "0.85rem",
                fontWeight: isActive ? 600 : 500,
                color: isActive ? "#d97706" : "#64748b",
                borderBottom: isActive ? "2px solid #d97706" : "2px solid transparent",
                textDecoration: "none",
                whiteSpace: "nowrap",
                transition: "all 0.15s ease",
              }}
            >
              <Icon size={16} />
              {link.label}
            </Link>
          );
        })}
      </nav>

      {activeSubLinks.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.4rem",
            backgroundColor: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            padding: "0.45rem 1.25rem",
          }}
        >
          {activeSubLinks.map((sub) => {
            const SubIcon = sub.icon;
            const isSubActive =
              "exact" in sub && sub.exact
                ? pathname === sub.href
                : pathname === sub.href || pathname.startsWith(`${sub.href}/`);
            return (
              <Link
                key={sub.href}
                href={`${sub.href}${query}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.35rem 0.75rem",
                  borderRadius: "9999px",
                  fontSize: "0.8rem",
                  fontWeight: isSubActive ? 600 : 500,
                  color: isSubActive ? "#b45309" : "#475569",
                  backgroundColor: isSubActive ? "#fef3c7" : "transparent",
                  border: isSubActive ? "1px solid #fcd34d" : "1px solid transparent",
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                  transition: "all 0.15s ease",
                }}
              >
                <SubIcon size={14} />
                {sub.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
