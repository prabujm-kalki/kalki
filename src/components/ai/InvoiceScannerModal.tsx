"use client";

import { useState, useRef } from "react";
import { Sparkles, Upload, X, FileText, CheckCircle, Copy } from "lucide-react";

export interface ExtractedInvoiceLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface ExtractedInvoiceData {
  vendorName: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  currency?: string;
  subtotal?: number;
  taxAmount?: number;
  totalAmount: number;
  notes?: string;
  lineItems: ExtractedInvoiceLineItem[];
}

interface InvoiceScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExtracted?: (data: ExtractedInvoiceData) => void;
}

export function InvoiceScannerModal({
  isOpen,
  onClose,
  onExtracted,
}: InvoiceScannerModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractedInvoiceData | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (selected: File | null) => {
    if (!selected) return;
    setFile(selected);
    setError(null);
    setResult(null);
    if (selected.type.startsWith("image/")) {
      setPreviewUrl(URL.createObjectURL(selected));
    } else {
      setPreviewUrl(null);
    }
  };

  const handleScan = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/ai/extract-invoice", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to extract invoice data");
        return;
      }
      setResult(json.data);
      onExtracted?.(json.data);
    } catch (e: any) {
      setError(e?.message || "Network error while scanning invoice");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyJson = () => {
    if (!result) return;
    navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatAmount = (val?: number, currency = "INR") => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
    }).format(Number(val) || 0);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        className="card"
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "0.75rem",
          width: "100%",
          maxWidth: "760px",
          maxHeight: "90vh",
          overflowY: "auto",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15)",
          border: "1px solid var(--border-color, #e2e8f0)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "1rem 1.25rem",
            borderBottom: "1px solid var(--border-color, #e2e8f0)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Sparkles size={18} color="#2563eb" />
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}>
              Smart Invoice & Receipt Scanner (Gemini AI)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "0.25rem",
              color: "#64748b",
            }}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div
            onClick={() => inputRef.current?.click()}
            style={{
              border: "2px dashed #cbd5e1",
              borderRadius: "0.5rem",
              padding: "1.5rem",
              textAlign: "center",
              cursor: "pointer",
              backgroundColor: "#f8fafc",
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              style={{ display: "none" }}
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            />
            <Upload size={24} color="#64748b" style={{ margin: "0 auto 0.5rem" }} />
            <p style={{ margin: 0, fontSize: "0.875rem", fontWeight: 500, color: "#1e293b" }}>
              {file ? file.name : "Click to upload a vendor bill, receipt, or invoice"}
            </p>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.75rem", color: "#64748b" }}>
              Supports PNG, JPEG, WEBP, or PDF
            </p>
          </div>

          {previewUrl && (
            <div style={{ textAlign: "center" }}>
              <img
                src={previewUrl}
                alt="Invoice preview"
                style={{
                  maxHeight: "200px",
                  borderRadius: "0.375rem",
                  border: "1px solid #e2e8f0",
                }}
              />
            </div>
          )}

          {error && (
            <div
              style={{
                padding: "0.75rem 1rem",
                borderRadius: "0.375rem",
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                fontSize: "0.875rem",
              }}
            >
              {error}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
            <button
              type="button"
              onClick={handleScan}
              disabled={!file || loading}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.5rem 1rem",
                borderRadius: "0.375rem",
                border: "none",
                backgroundColor: !file || loading ? "#94a3b8" : "#2563eb",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.875rem",
                cursor: !file || loading ? "not-allowed" : "pointer",
              }}
            >
              <Sparkles size={16} />
              {loading ? "Extracting with Gemini..." : "Scan with Gemini AI"}
            </button>
          </div>

          {result && (
            <div
              style={{
                border: "1px solid #e2e8f0",
                borderRadius: "0.5rem",
                padding: "1rem",
                backgroundColor: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: "0.75rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", color: "#15803d", fontWeight: 600, fontSize: "0.875rem" }}>
                  <CheckCircle size={16} />
                  Extracted Invoice Details
                </div>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.25rem 0.6rem",
                    fontSize: "0.75rem",
                    borderRadius: "0.25rem",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    cursor: "pointer",
                  }}
                >
                  <Copy size={12} />
                  {copied ? "Copied!" : "Copy JSON"}
                </button>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: "0.75rem",
                  fontSize: "0.8125rem",
                }}
              >
                <div>
                  <div style={{ color: "#64748b" }}>Vendor</div>
                  <div style={{ fontWeight: 600 }}>{result.vendorName || "—"}</div>
                </div>
                <div>
                  <div style={{ color: "#64748b" }}>Invoice #</div>
                  <div style={{ fontWeight: 600 }}>{result.invoiceNumber || "—"}</div>
                </div>
                <div>
                  <div style={{ color: "#64748b" }}>Date</div>
                  <div style={{ fontWeight: 600 }}>{result.invoiceDate || "—"}</div>
                </div>
                <div>
                  <div style={{ color: "#64748b" }}>Total Amount</div>
                  <div style={{ fontWeight: 700, color: "#0f172a" }}>
                    {formatAmount(result.totalAmount, result.currency)}
                  </div>
                </div>
              </div>

              {result.lineItems?.length > 0 && (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem", backgroundColor: "#ffffff", borderRadius: "0.375rem", overflow: "hidden" }}>
                  <thead>
                    <tr style={{ backgroundColor: "#f1f5f9", textAlign: "left" }}>
                      <th style={{ padding: "0.5rem 0.75rem" }}>Description</th>
                      <th style={{ padding: "0.5rem 0.75rem", textAlign: "right" }}>Qty</th>
                      <th style={{ padding: "0.5rem 0.75rem", textAlign: "right" }}>Unit Price</th>
                      <th style={{ padding: "0.5rem 0.75rem", textAlign: "right" }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.lineItems.map((item, idx) => (
                      <tr key={idx} style={{ borderTop: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "0.5rem 0.75rem" }}>{item.description}</td>
                        <td style={{ padding: "0.5rem 0.75rem", textAlign: "right" }}>{item.quantity}</td>
                        <td style={{ padding: "0.5rem 0.75rem", textAlign: "right" }}>
                          {formatAmount(item.unitPrice, result.currency)}
                        </td>
                        <td style={{ padding: "0.5rem 0.75rem", textAlign: "right", fontWeight: 600 }}>
                          {formatAmount(item.amount, result.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
