"use client";

import React from "react";

export interface VendorAckBadgeProps {
  whatsappDeliveryStatus?: string | null;
  whatsappSentAt?: string | Date | null;
  whatsappReadAt?: string | Date | null;
  vendorAckStatus?: string | null;
  vendorAckAt?: string | Date | null;
  vendorAckNote?: string | null;
  vendorAckSource?: string | null;
}

function formatShortTime(val?: string | Date | null): string {
  if (!val) return "";
  try {
    return new Date(val).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

export function VendorAckBadge(props: VendorAckBadgeProps) {
  const ackStatus = (props.vendorAckStatus || "").toUpperCase();
  const waStatus = (props.whatsappDeliveryStatus || "").toUpperCase();

  let label = "";
  let bg = "#f1f5f9";
  let color = "#475569";
  let border = "#cbd5e1";
  let titleParts: string[] = [];

  if (ackStatus === "CONFIRMED") {
    label = "✓ Vendor Confirmed";
    bg = "#dcfce7";
    color = "#166534";
    border = "#86efac";
    const t = formatShortTime(props.vendorAckAt);
    if (t) titleParts.push(`Confirmed at ${t}`);
    if (props.vendorAckSource) titleParts.push(`via ${props.vendorAckSource.replace(/_/g, " ")}`);
    if (props.vendorAckNote) titleParts.push(`Note: "${props.vendorAckNote}"`);
  } else if (ackStatus === "CHANGES_REQUESTED") {
    label = "! Changes Requested";
    bg = "#fef3c7";
    color = "#92400e";
    border = "#fcd34d";
    const t = formatShortTime(props.vendorAckAt);
    if (t) titleParts.push(`Requested at ${t}`);
    if (props.vendorAckNote) titleParts.push(`Note: "${props.vendorAckNote}"`);
  } else if (ackStatus === "REPLIED") {
    label = "💬 Vendor Replied";
    bg = "#dbeafe";
    color = "#1e40af";
    border = "#93c5fd";
    const t = formatShortTime(props.vendorAckAt);
    if (t) titleParts.push(`Replied at ${t}`);
    if (props.vendorAckNote) titleParts.push(`"${props.vendorAckNote}"`);
  } else if (waStatus === "READ" || props.whatsappReadAt) {
    label = "✓✓ Seen";
    bg = "#e0f2fe";
    color = "#0369a1";
    border = "#7dd3fc";
    const t = formatShortTime(props.whatsappReadAt);
    titleParts.push(t ? `Seen on WhatsApp at ${t}` : "Seen by vendor on WhatsApp");
  } else if (waStatus === "DELIVERED") {
    label = "✓✓ Delivered";
    bg = "#f1f5f9";
    color = "#334155";
    border = "#cbd5e1";
    titleParts.push("Delivered to vendor WhatsApp (not yet seen)");
  } else if (waStatus === "FAILED") {
    label = "✕ WA Failed";
    bg = "#fee2e2";
    color = "#b91c1c";
    border = "#fca5a5";
    titleParts.push("WhatsApp delivery failed");
  } else if (waStatus === "SENT" || props.whatsappSentAt) {
    label = "✓ Sent";
    bg = "#f8fafc";
    color = "#64748b";
    border = "#e2e8f0";
    const t = formatShortTime(props.whatsappSentAt);
    titleParts.push(t ? `Dispatched via WhatsApp at ${t}` : "Dispatched via WhatsApp");
  } else {
    return null;
  }

  return (
    <span
      title={titleParts.join(" • ")}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        padding: "2px 8px",
        borderRadius: "9999px",
        fontSize: "11px",
        fontWeight: 600,
        backgroundColor: bg,
        color,
        border: `1px solid ${border}`,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}
