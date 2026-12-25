"use client";

import React, { useEffect, useState } from "react";
import { CheckCheck, Edit3, RotateCcw, Send, X } from "lucide-react";
import {
  buildWhatsAppWebUrl,
  formatIndianCurrency,
  normalizeWhatsAppPhone,
  openWhatsAppUrl,
} from "@/lib/whatsapp-po";

export interface WhatsAppPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called after the message is successfully sent (or opened via wa.me). */
  onSent?: () => void;
  poId?: string;
  poNumber: string;
  totalAmount?: number | string | null;
  vendorName: string;
  vendorPhone: string;
  initialMessage: string;
  dispatchMode: "API_AUTOMATED" | "WEB_LINK_POPUP";
  /** Optional custom send override; if omitted, uses PO API or wa.me based on dispatchMode. */
  onCustomSend?: (editedMessage: string, editedPhoneDigits: string) => Promise<void>;
}

/**
 * WhatsApp-style confirmation & editing modal.
 * Displays the recipient header, editable phone number, and editable WhatsApp message bubble
 * so users can review, edit, or delete lines before sending.
 */
export function WhatsAppPreviewModal({
  isOpen,
  onClose,
  onSent,
  poId,
  poNumber,
  totalAmount,
  vendorName,
  vendorPhone,
  initialMessage,
  dispatchMode,
  onCustomSend,
}: WhatsAppPreviewModalProps) {
  const [messageText, setMessageText] = useState(initialMessage);
  const [phoneInput, setPhoneInput] = useState(vendorPhone);
  const [editingPhone, setEditingPhone] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMessageText(initialMessage);
      setPhoneInput(vendorPhone);
      setEditingPhone(false);
      setSending(false);
      setError(null);
    }
  }, [isOpen, initialMessage, vendorPhone]);

  if (!isOpen) return null;

  const normalizedPhone = normalizeWhatsAppPhone(phoneInput);
  const isModified = messageText !== initialMessage || phoneInput !== vendorPhone;
  const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const lineCount = messageText ? messageText.split("\n").length : 0;

  const handleSend = async () => {
    if (!messageText.trim()) {
      setError("Message body cannot be empty.");
      return;
    }
    if (!normalizedPhone) {
      setError("Please enter a valid recipient phone number.");
      return;
    }

    setSending(true);
    setError(null);

    try {
      if (onCustomSend) {
        await onCustomSend(messageText.trim(), normalizedPhone);
      } else if (dispatchMode === "API_AUTOMATED" && poId) {
        const res = await fetch(`/api/purchase-orders/${poId}/send-whatsapp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customMessage: messageText.trim(),
            customPhone: normalizedPhone,
            isDefaultMessage: messageText.trim() === initialMessage.trim(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to send WhatsApp message via API.");
        }
      } else {
        if (poId) {
          try {
            await fetch(`/api/purchase-orders/${poId}/mark-sent`, { method: "POST" });
          } catch (e) {
            console.error("Failed to mark PO as sent:", e);
          }
        }
        const url = buildWhatsAppWebUrl(normalizedPhone, messageText.trim());
        openWhatsAppUrl(url);
      }

      onSent?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to send WhatsApp message.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10050,
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "14px",
          width: "100%",
          maxWidth: "540px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 48px -12px rgba(0, 0, 0, 0.28)",
          border: "1px solid #cbd5e1",
        }}
      >
        {/* WhatsApp-style Header */}
        <div
          style={{
            padding: "14px 18px",
            backgroundColor: "#075e54",
            color: "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "50%",
                backgroundColor: "#25D366",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: "16px",
                flexShrink: 0,
                boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
              }}
            >
              {(vendorName || "V").charAt(0).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: "15px",
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {vendorName || "Vendor"}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "2px", flexWrap: "wrap" }}>
                {editingPhone ? (
                  <input
                    type="text"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    onBlur={() => setEditingPhone(false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setEditingPhone(false);
                    }}
                    autoFocus
                    placeholder="Phone number"
                    style={{
                      fontSize: "12px",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      border: "1px solid #86efac",
                      backgroundColor: "#ffffff",
                      color: "#0f172a",
                      width: "150px",
                      outline: "none",
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingPhone(true)}
                    title="Click to edit phone number"
                    style={{
                      background: "rgba(255,255,255,0.14)",
                      border: "none",
                      borderRadius: "4px",
                      color: "#e2e8f0",
                      fontSize: "12px",
                      padding: "2px 7px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                    }}
                  >
                    <span>{normalizedPhone ? `+${normalizedPhone}` : "No phone number"}</span>
                    <Edit3 size={11} />
                  </button>
                )}
                <span style={{ fontSize: "11px", color: "#bbf7d0", fontWeight: 500 }}>
                  {poNumber}
                  {totalAmount !== undefined && totalAmount !== null
                    ? ` • ${formatIndianCurrency(totalAmount)}`
                    : ""}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Close modal"
            style={{
              background: "rgba(255,255,255,0.12)",
              border: "none",
              color: "#ffffff",
              cursor: sending ? "not-allowed" : "pointer",
              width: "30px",
              height: "30px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Sub-bar: Edit hint & Reset */}
        <div
          style={{
            padding: "8px 16px",
            backgroundColor: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "12px",
            color: "#475569",
          }}
        >
          <span>Review or edit the message below before sending</span>
          {isModified && (
            <button
              type="button"
              onClick={() => {
                setMessageText(initialMessage);
                setPhoneInput(vendorPhone);
              }}
              style={{
                background: "none",
                border: "none",
                color: "#0284c7",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: 0,
              }}
            >
              <RotateCcw size={12} />
              Reset
            </button>
          )}
        </div>

        {/* WhatsApp Chat Wallpaper & Editable Outgoing Bubble */}
        <div
          style={{
            padding: "18px",
            backgroundColor: "#efeae2",
            overflowY: "auto",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div
            style={{
              alignSelf: "flex-end",
              width: "100%",
              backgroundColor: "#d9fdd3",
              borderRadius: "10px 0px 10px 10px",
              padding: "10px 12px 8px 12px",
              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.12)",
              border: "1px solid #bbf7d0",
              position: "relative",
            }}
          >
            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              rows={Math.min(18, Math.max(7, lineCount + 1))}
              placeholder="Type your WhatsApp message..."
              style={{
                width: "100%",
                border: "none",
                outline: "none",
                backgroundColor: "transparent",
                color: "#111b21",
                fontSize: "13.5px",
                lineHeight: 1.5,
                fontFamily: "inherit",
                resize: "vertical",
                minHeight: "150px",
                maxHeight: "380px",
              }}
            />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: "4px",
                paddingTop: "4px",
                borderTop: "1px dashed rgba(22, 163, 74, 0.25)",
                fontSize: "11px",
                color: "#667781",
              }}
            >
              <span>{messageText.length} chars • {lineCount} lines</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                {nowTime}
                <CheckCheck size={14} color="#53bdeb" />
              </span>
            </div>
          </div>

          {error && (
            <div
              style={{
                padding: "9px 12px",
                borderRadius: "8px",
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                fontSize: "12.5px",
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer with Cancel & WhatsApp Send Button */}
        <div
          style={{
            padding: "12px 18px",
            backgroundColor: "#ffffff",
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <span style={{ fontSize: "11.5px", color: "#64748b" }}>
            {dispatchMode === "API_AUTOMATED" ? "Sends via WhatsApp Business API" : "Opens WhatsApp Web / App"}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              style={{
                padding: "9px 16px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#475569",
                fontSize: "13px",
                fontWeight: 600,
                cursor: sending ? "not-allowed" : "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={sending || !messageText.trim()}
              style={{
                padding: "9px 18px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: sending || !messageText.trim() ? "#86efac" : "#25D366",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 700,
                cursor: sending || !messageText.trim() ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                boxShadow: "0 2px 6px rgba(37, 211, 102, 0.35)",
              }}
            >
              <Send size={15} />
              {sending ? "Sending..." : "Send on WhatsApp"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
