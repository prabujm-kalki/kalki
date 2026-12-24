"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useSessionView } from "@/components/AppShell";
import {
  FileText,
  Receipt,
  Eye,
  X,
  ExternalLink,
  Calendar,
  MapPin,
  Phone,
  Tag,
} from "lucide-react";
import ReceivePaymentModal, { InvoiceItem } from "@/components/sales/ReceivePaymentModal";

interface InvoicesClientProps {
  invoices: InvoiceItem[];
  organizationId: string;
  isOverdueOnly: boolean;
}

function formatDate(dateString: string | Date | null | undefined) {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatCurrency(amount: number | string) {
  return `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getSourceBadgeStyle(sourceType?: InvoiceItem["sourceType"]) {
  switch (sourceType) {
    case "EVENT":
      return { bg: "#fef3c7", color: "#92400e", border: "#fde68a" };
    case "POS":
      return { bg: "#e0f2fe", color: "#075985", border: "#bae6fd" };
    case "CHANNEL":
      return { bg: "#ede9fe", color: "#5b21b6", border: "#ddd6fe" };
    default:
      return { bg: "#f1f5f9", color: "#334155", border: "#cbd5e1" };
  }
}

function getParticularsSummary(inv: InvoiceItem) {
  if (inv.eventTitle) {
    const metaParts = [
      inv.eventFunctionType,
      inv.eventDate ? formatDate(inv.eventDate) : null,
      inv.eventPax ? `${inv.eventPax} Pax` : null,
    ].filter(Boolean);
    return {
      title: inv.eventTitle,
      subtitle: metaParts.join(" • "),
    };
  }

  const lines = inv.lines || [];
  if (lines.length > 0) {
    const firstDesc = lines[0].description;
    const extraCount = lines.length - 1;
    return {
      title: firstDesc,
      subtitle: extraCount > 0 ? `+${extraCount} more item${extraCount > 1 ? "s" : ""}` : "",
    };
  }

  return {
    title: inv.channelName || "Sales Invoice",
    subtitle: inv.paymentMode ? `Mode: ${inv.paymentMode.replace(/_/g, " ")}` : "",
  };
}

export default function InvoicesClient({
  invoices,
  organizationId,
  isOverdueOnly,
}: InvoicesClientProps) {
  const router = useRouter();
  const { selected } = useSessionView();
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [detailInvoice, setDetailInvoice] = useState<InvoiceItem | null>(null);

  const activeOrgId = organizationId || selected?.organizationId || "";
  const activeLocationId = selected?.locationId || "";

  const handleOpenPayment = (inv: InvoiceItem) => {
    setDetailInvoice(null);
    setSelectedInvoice(inv);
    setIsModalOpen(true);
  };

  const handlePaymentSuccess = () => {
    setIsModalOpen(false);
    setSelectedInvoice(null);
    router.refresh();
  };

  const getSourceHref = (inv: InvoiceItem) => {
    const locId = inv.locationId || activeLocationId;
    const query = `?organizationId=${activeOrgId}${locId ? `&locationId=${locId}` : ""}`;
    if (inv.sourceType === "EVENT") {
      return `/events${query}`;
    }
    if (inv.sourceType === "POS" || inv.sourceType === "SALES" || inv.sourceType === "CHANNEL") {
      return `/sales/invoices/all${query}&q=${encodeURIComponent(inv.invoiceNumber)}`;
    }
    return null;
  };

  return (
    <div className="kalki-main-content">
      <div
        className="kalki-page-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <h1
            className="kalki-page-title"
            style={{ display: "flex", alignItems: "center", gap: "8px" }}
          >
            <FileText size={24} color="#3b82f6" />
            {isOverdueOnly ? "Overdue Invoices" : "Outstanding Invoices"}
          </h1>
          <p className="kalki-page-description">
            {isOverdueOnly
              ? "Viewing unpaid invoices past their payment due date."
              : "Manage and track all unpaid sales invoices waiting for collection."}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <a
            href={`/finance/sales-receivables/invoices?organizationId=${activeOrgId}${activeLocationId ? `&locationId=${activeLocationId}` : ""}`}
            style={{
              padding: "6px 14px",
              borderRadius: "6px",
              fontSize: "13px",
              fontWeight: 500,
              textDecoration: "none",
              backgroundColor: !isOverdueOnly ? "#3b82f6" : "#f1f5f9",
              color: !isOverdueOnly ? "#ffffff" : "#475569",
              border: "1px solid " + (!isOverdueOnly ? "#2563eb" : "#cbd5e1"),
            }}
          >
            All Open Invoices
          </a>
          <a
            href={`/finance/sales-receivables/invoices?organizationId=${activeOrgId}${activeLocationId ? `&locationId=${activeLocationId}` : ""}&filter=overdue`}
            style={{
              padding: "6px 14px",
              borderRadius: "6px",
              fontSize: "13px",
              fontWeight: 500,
              textDecoration: "none",
              backgroundColor: isOverdueOnly ? "#dc2626" : "#f1f5f9",
              color: isOverdueOnly ? "#ffffff" : "#475569",
              border: "1px solid " + (isOverdueOnly ? "#b91c1c" : "#cbd5e1"),
            }}
          >
            Overdue Only
          </a>
        </div>
      </div>

      <div className="kalki-section" style={{ padding: 0, overflow: "hidden", marginTop: "24px" }}>
        {invoices.length === 0 ? (
          <div style={{ textAlign: "center", padding: "64px", color: "#64748b" }}>
            <Receipt size={48} style={{ opacity: 0.3, marginBottom: "16px" }} />
            <p>No outstanding invoices found.</p>
            <p style={{ fontSize: "13px", marginTop: "8px" }}>
              All sales invoices have been paid or none exist yet.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="kalki-table">
              <thead>
                <tr>
                  <th>Invoice No.</th>
                  <th>Source</th>
                  <th>Particulars</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Due Date</th>
                  <th style={{ textAlign: "right" }}>Total Amount</th>
                  <th style={{ textAlign: "right" }}>Balance Due</th>
                  <th style={{ textAlign: "center" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => {
                  const isOverdue = inv.dueDate ? new Date(inv.dueDate as any) < new Date() : false;
                  const badge = getSourceBadgeStyle(inv.sourceType);
                  const particulars = getParticularsSummary(inv);

                  return (
                    <tr key={inv.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setDetailInvoice(inv)}
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            fontWeight: 600,
                            color: "#2563eb",
                            cursor: "pointer",
                            textAlign: "left",
                            fontSize: "inherit",
                          }}
                          title="Click to inspect invoice breakdown"
                        >
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "2px 8px",
                            borderRadius: "9999px",
                            fontSize: "11px",
                            fontWeight: 600,
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {inv.sourceLabel || "Sales Invoice"}
                        </span>
                      </td>
                      <td style={{ maxWidth: "260px" }}>
                        <div
                          style={{
                            fontWeight: 500,
                            color: "#0f172a",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          title={particulars.title}
                        >
                          {particulars.title}
                        </div>
                        {particulars.subtitle && (
                          <div
                            style={{
                              fontSize: "11px",
                              color: "#64748b",
                              marginTop: "2px",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {particulars.subtitle}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, color: "#0f172a" }}>
                          {inv.customerName || "Unknown Customer"}
                        </div>
                        {inv.customerPhone && (
                          <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                            {inv.customerPhone}
                          </div>
                        )}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{formatDate(inv.invoiceDate)}</td>
                      <td
                        style={{
                          whiteSpace: "nowrap",
                          color: isOverdue ? "#dc2626" : "inherit",
                          fontWeight: isOverdue ? 600 : 400,
                        }}
                      >
                        {formatDate(inv.dueDate)} {isOverdue && "(Overdue)"}
                      </td>
                      <td style={{ textAlign: "right", color: "#64748b", whiteSpace: "nowrap" }}>
                        {formatCurrency(inv.totalAmount)}
                      </td>
                      <td
                        style={{
                          textAlign: "right",
                          fontWeight: 600,
                          color: "#0f172a",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatCurrency(inv.balanceDue)}
                      </td>
                      <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                          <button
                            type="button"
                            onClick={() => setDetailInvoice(inv)}
                            title="View Receivable Details"
                            style={{
                              padding: "5px 10px",
                              fontSize: "12px",
                              cursor: "pointer",
                              fontWeight: 500,
                              borderRadius: "6px",
                              backgroundColor: "#f8fafc",
                              color: "#334155",
                              border: "1px solid #cbd5e1",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <Eye size={13} />
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenPayment(inv)}
                            className="kalki-button kalki-button--primary"
                            style={{
                              padding: "5px 14px",
                              fontSize: "12px",
                              cursor: "pointer",
                              fontWeight: 600,
                              borderRadius: "6px",
                            }}
                          >
                            Receive Payment
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receivable Details Modal */}
      {detailInvoice && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9998,
            padding: "16px",
          }}
          onClick={() => setDetailInvoice(null)}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "620px",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
              border: "1px solid #e2e8f0",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "18px 24px",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                backgroundColor: "#f8fafc",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#0f172a" }}>
                    {detailInvoice.invoiceNumber}
                  </h3>
                  {(() => {
                    const badge = getSourceBadgeStyle(detailInvoice.sourceType);
                    return (
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "9999px",
                          fontSize: "11px",
                          fontWeight: 600,
                          backgroundColor: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {detailInvoice.sourceLabel}
                      </span>
                    );
                  })()}
                </div>
                <p style={{ margin: "4px 0 0 0", fontSize: "12px", color: "#64748b" }}>
                  Issued on {formatDate(detailInvoice.invoiceDate)}
                  {detailInvoice.dueDate ? ` • Due ${formatDate(detailInvoice.dueDate)}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailInvoice(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#64748b",
                  cursor: "pointer",
                  padding: "4px",
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Origin & Customer Metadata */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: "12px",
                  padding: "14px",
                  backgroundColor: "#f8fafc",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  fontSize: "13px",
                }}
              >
                <div>
                  <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
                    Customer
                  </div>
                  <div style={{ fontWeight: 600, color: "#0f172a", marginTop: "4px" }}>
                    {detailInvoice.customerName}
                  </div>
                  {detailInvoice.customerPhone && (
                    <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "#475569", fontSize: "12px", marginTop: "2px" }}>
                      <Phone size={12} /> {detailInvoice.customerPhone}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
                    Origin / Channel
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "4px", fontWeight: 600, color: "#0f172a", marginTop: "4px" }}>
                    <Tag size={12} /> {detailInvoice.channelName || detailInvoice.sourceLabel}
                  </div>
                  {detailInvoice.locationName && (
                    <div style={{ display: "flex", alignItems: "center", gap: "4px", color: "#475569", fontSize: "12px", marginTop: "2px" }}>
                      <MapPin size={12} /> {detailInvoice.locationName}
                    </div>
                  )}
                </div>
              </div>

              {/* Event Context if linked to an Event */}
              {detailInvoice.eventTitle && (
                <div
                  style={{
                    padding: "12px 14px",
                    backgroundColor: "#fffbeb",
                    border: "1px solid #fde68a",
                    borderRadius: "8px",
                    fontSize: "13px",
                  }}
                >
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#92400e", textTransform: "uppercase" }}>
                    Linked Event / Catering Booking
                  </div>
                  <div style={{ fontWeight: 600, color: "#0f172a", marginTop: "4px" }}>
                    {detailInvoice.eventTitle}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: "#78350f", marginTop: "4px" }}>
                    {detailInvoice.eventFunctionType && <span>Type: {detailInvoice.eventFunctionType}</span>}
                    {detailInvoice.eventDate && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Calendar size={12} /> {formatDate(detailInvoice.eventDate)}
                      </span>
                    )}
                    {detailInvoice.eventTimeSlot && <span>Slot: {detailInvoice.eventTimeSlot}</span>}
                    {detailInvoice.eventPax && <span>Guests: {detailInvoice.eventPax} Pax</span>}
                  </div>
                </div>
              )}

              {/* Line Items Breakdown */}
              <div>
                <div style={{ fontSize: "12px", fontWeight: 700, color: "#334155", marginBottom: "8px" }}>
                  Billed Items / Services
                </div>
                {detailInvoice.lines && detailInvoice.lines.length > 0 ? (
                  <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px", overflow: "hidden" }}>
                    <table className="kalki-table" style={{ margin: 0 }}>
                      <thead>
                        <tr>
                          <th>Description</th>
                          <th style={{ textAlign: "right" }}>Qty</th>
                          <th style={{ textAlign: "right" }}>Rate</th>
                          <th style={{ textAlign: "right" }}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailInvoice.lines.map((line) => (
                          <tr key={line.id}>
                            <td style={{ fontSize: "12px", color: "#0f172a" }}>{line.description}</td>
                            <td style={{ textAlign: "right", fontSize: "12px", whiteSpace: "nowrap" }}>
                              {line.quantity} {line.uom}
                            </td>
                            <td style={{ textAlign: "right", fontSize: "12px", whiteSpace: "nowrap" }}>
                              {formatCurrency(line.unitRate)}
                            </td>
                            <td style={{ textAlign: "right", fontSize: "12px", fontWeight: 600, whiteSpace: "nowrap" }}>
                              {formatCurrency(line.lineTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ fontSize: "12px", color: "#64748b", padding: "12px", backgroundColor: "#f8fafc", borderRadius: "6px", border: "1px solid #e2e8f0" }}>
                    No line-item breakdown recorded on this invoice.
                  </div>
                )}
              </div>

              {/* Financial Summary */}
              <div
                style={{
                  backgroundColor: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  padding: "12px 16px",
                  fontSize: "13px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748b" }}>Invoice Total</span>
                  <span style={{ fontWeight: 500 }}>{formatCurrency(detailInvoice.totalAmount)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#64748b" }}>Paid / Receipts Allocated</span>
                  <span style={{ color: "#16a34a", fontWeight: 500 }}>
                    {formatCurrency(detailInvoice.paidAmount)}
                  </span>
                </div>
                {Number(detailInvoice.creditApplied) > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "#64748b" }}>Credit Notes Applied</span>
                    <span style={{ color: "#16a34a", fontWeight: 500 }}>
                      {formatCurrency(detailInvoice.creditApplied)}
                    </span>
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    paddingTop: "8px",
                    borderTop: "1px dashed #cbd5e1",
                    fontWeight: 700,
                    fontSize: "14px",
                  }}
                >
                  <span>Balance Due</span>
                  <span style={{ color: "#dc2626" }}>{formatCurrency(detailInvoice.balanceDue)}</span>
                </div>
              </div>

              {/* Footer Actions */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginTop: "4px" }}>
                {(() => {
                  const sourceHref = getSourceHref(detailInvoice);
                  if (!sourceHref) return <div />;
                  return (
                    <a
                      href={sourceHref}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "#2563eb",
                        textDecoration: "none",
                      }}
                    >
                      <ExternalLink size={14} />
                      Open in {detailInvoice.sourceType === "EVENT" ? "Events & Catering" : "Sales Invoices"}
                    </a>
                  );
                })()}
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setDetailInvoice(null)}
                    style={{
                      padding: "7px 14px",
                      fontSize: "13px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#334155",
                      cursor: "pointer",
                      fontWeight: 500,
                    }}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenPayment(detailInvoice)}
                    className="kalki-button kalki-button--primary"
                    style={{
                      padding: "7px 16px",
                      fontSize: "13px",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    Receive Payment
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Instant In-Place Modal */}
      <ReceivePaymentModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedInvoice(null);
        }}
        invoice={selectedInvoice}
        organizationId={activeOrgId}
        locationId={activeLocationId || selectedInvoice?.locationId || ""}
        onSuccess={handlePaymentSuccess}
      />
    </div>
  );
}
