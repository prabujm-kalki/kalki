"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Save,
  Loader2,
  ListOrdered,
  CheckCircle2,
  ArrowDownAZ,
  Package,
} from "lucide-react";
import { useSessionView } from "@/components/AppShell";
import { StatusMessage } from "@/components/StatusMessage";
import { KalkiButton } from "@/components/ui/KalkiButton";
import { apiGet, apiSend } from "@/lib/api";

type VendorItemRow = {
  id: string;
  itemId?: string | null;
  itemName: string;
  itemCode: string | null;
  unitOfMeasure: string;
  sortOrder?: number;
};

type VendorSummary = {
  id: string;
  name: string;
};

export function ArrangeVendorItemsClient({ vendorId }: { vendorId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selected } = useSessionView();

  const returnUrl = searchParams.get("returnUrl");

  const [vendor, setVendor] = useState<VendorSummary | null>(null);
  const [items, setItems] = useState<VendorItemRow[]>([]);
  const [initialIds, setInitialIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const query = new URLSearchParams({
      organizationId: selected.organizationId,
      locationId: selected.locationId,
    });

    Promise.all([
      apiGet<{ items: VendorSummary[] }>(`/api/vendors?${query.toString()}`),
      apiGet<{ items: VendorItemRow[] }>(
        `/api/vendor-items?${query.toString()}&vendorId=${vendorId}`
      ),
    ])
      .then(([vendorsRes, itemsRes]) => {
        if (cancelled) return;
        const foundVendor = (vendorsRes.items || []).find((v) => v.id === vendorId) || null;
        setVendor(foundVendor);
        const list = itemsRes.items || [];
        setItems(list);
        setInitialIds(list.map((i) => i.id));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load vendor items");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selected, vendorId]);

  const hasChanges =
    items.length === initialIds.length &&
    items.some((item, idx) => item.id !== initialIds[idx]);

  const moveItem = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
    setSavedSuccess(false);
  };

  const sortAlphabetically = () => {
    setItems((prev) =>
      [...prev].sort((a, b) => (a.itemName || "").localeCompare(b.itemName || ""))
    );
    setSavedSuccess(false);
  };

  const handleSave = async () => {
    if (!selected || items.length === 0) return;
    setSaving(true);
    setError(null);
    setSavedSuccess(false);

    try {
      await apiSend("/api/vendor-items/reorder", "PATCH", {
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        vendorId,
        orderedVendorItemIds: items.map((i) => i.id),
      });
      setInitialIds(items.map((i) => i.id));
      setSavedSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save item order");
    } finally {
      setSaving(false);
    }
  };

  if (!selected) {
    return (
      <StatusMessage tone="empty">
        Select an organization location to arrange vendor items.
      </StatusMessage>
    );
  }

  const fallbackBackUrl = `/purchasing/vendors/${vendorId}?organizationId=${selected.organizationId}&locationId=${selected.locationId}`;
  const backHref = returnUrl || fallbackBackUrl;

  return (
    <div
      className="kalki-main-content"
      style={{ maxWidth: "900px", margin: "0 auto", padding: "20px" }}
    >
      {/* Header */}
      <div className="kalki-page-header" style={{ marginBottom: "20px" }}>
        <button
          type="button"
          onClick={() => router.push(backHref)}
          className="kalki-breadcrumbs"
          style={{
            background: "none",
            border: "none",
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: 0,
            cursor: "pointer",
            color: "var(--kalki-text-secondary, #64748b)",
            fontSize: "13px",
            marginBottom: "10px",
          }}
        >
          <ArrowLeft size={14} /> Back
        </button>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                backgroundColor: "#eff6ff",
                border: "1px solid #bfdbfe",
                color: "#2563eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <ListOrdered size={20} />
            </div>
            <div>
              <h1
                className="kalki-page-title"
                style={{ fontSize: "20px", fontWeight: 700, margin: 0, color: "#0f172a" }}
              >
                Arrange Item Order — {vendor?.name || "Vendor"}
              </h1>
              <p
                className="kalki-page-description"
                style={{ fontSize: "13px", color: "#64748b", margin: "4px 0 0 0" }}
              >
                Use the up and down arrows to arrange items in the exact order you want to verify them.
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <KalkiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={sortAlphabetically}
              disabled={loading || items.length < 2 || saving}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              title="Sort items alphabetically (A-Z)"
            >
              <ArrowDownAZ size={15} /> Sort A–Z
            </KalkiButton>

            <KalkiButton
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleSave()}
              disabled={loading || saving || !hasChanges}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              {saving ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Save size={15} /> Save Order
                </>
              )}
            </KalkiButton>
          </div>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: "12px 16px",
            backgroundColor: "#fee2e2",
            border: "1px solid #fca5a5",
            color: "#b91c1c",
            borderRadius: "8px",
            marginBottom: "16px",
            fontSize: "13px",
          }}
        >
          {error}
        </div>
      )}

      {savedSuccess && (
        <div
          style={{
            padding: "12px 16px",
            backgroundColor: "#dcfce7",
            border: "1px solid #86efac",
            color: "#15803d",
            borderRadius: "8px",
            marginBottom: "16px",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontWeight: 600 }}>
            <CheckCircle2 size={16} /> Item order saved! This order will be used in stock verification and purchase orders.
          </span>
          <Link
            href={backHref}
            style={{
              fontSize: "12px",
              fontWeight: 600,
              color: "#15803d",
              textDecoration: "underline",
              whiteSpace: "nowrap",
            }}
          >
            Return &rarr;
          </Link>
        </div>
      )}

      <div
        className="card"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "10px",
          boxShadow: "0 1px 3px rgba(0,0,0,0.03)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "12px 18px",
            backgroundColor: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>
            Configured Items ({items.length})
          </span>
          {hasChanges && (
            <span
              style={{
                fontSize: "12px",
                fontWeight: 600,
                color: "#d97706",
                backgroundColor: "#fef3c7",
                padding: "2px 10px",
                borderRadius: "999px",
              }}
            >
              Unsaved changes
            </span>
          )}
        </div>

        {loading ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
            Loading configured items...
          </div>
        ) : items.length === 0 ? (
          <div
            style={{
              padding: "48px 20px",
              textAlign: "center",
              color: "#64748b",
              fontSize: "13px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <Package size={28} style={{ color: "#94a3b8" }} />
            <div>No items are configured for this vendor yet.</div>
            <Link
              href={fallbackBackUrl}
              style={{ color: "#2563eb", fontWeight: 600, textDecoration: "none" }}
            >
              Go to Vendor Profile to add items &rarr;
            </Link>
          </div>
        ) : (
          <div>
            {items.map((item, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === items.length - 1;
              return (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "10px 18px",
                    borderBottom: isLast ? "none" : "1px solid #f1f5f9",
                    backgroundColor: "#ffffff",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        width: "28px",
                        height: "28px",
                        borderRadius: "6px",
                        backgroundColor: "#f1f5f9",
                        color: "#334155",
                        fontSize: "12px",
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {idx + 1}
                    </span>

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: "14px",
                          fontWeight: 600,
                          color: "#0f172a",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item.itemName}
                      </div>
                      {item.itemCode && (
                        <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                          Code: {item.itemCode}
                        </div>
                      )}
                    </div>

                    <span
                      style={{
                        padding: "2px 8px",
                        backgroundColor: "#f1f5f9",
                        color: "#475569",
                        borderRadius: "4px",
                        fontSize: "12px",
                        fontWeight: 500,
                        flexShrink: 0,
                      }}
                    >
                      {item.unitOfMeasure}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => moveItem(idx, -1)}
                      disabled={isFirst || saving}
                      title="Move Up"
                      aria-label={`Move ${item.itemName} up`}
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: isFirst ? "#f8fafc" : "#ffffff",
                        color: isFirst ? "#cbd5e1" : "#334155",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: isFirst ? "not-allowed" : "pointer",
                      }}
                    >
                      <ArrowUp size={15} />
                    </button>

                    <button
                      type="button"
                      onClick={() => moveItem(idx, 1)}
                      disabled={isLast || saving}
                      title="Move Down"
                      aria-label={`Move ${item.itemName} down`}
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: isLast ? "#f8fafc" : "#ffffff",
                        color: isLast ? "#cbd5e1" : "#334155",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: isLast ? "not-allowed" : "pointer",
                      }}
                    >
                      <ArrowDown size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {items.length > 8 && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "16px" }}>
          <KalkiButton
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleSave()}
            disabled={loading || saving || !hasChanges}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            {saving ? (
              <>
                <Loader2 size={15} className="animate-spin" /> Saving...
              </>
            ) : (
              <>
                <Save size={15} /> Save Order
              </>
            )}
          </KalkiButton>
        </div>
      )}
    </div>
  );
}
