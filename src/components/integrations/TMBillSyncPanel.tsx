"use client";

import { useState } from "react";
import { KalkiButton } from "@/components/ui/KalkiButton";
import { KalkiCard } from "@/components/ui/KalkiCard";
import Link from "next/link";

export function TMBillSyncPanel({ organizationId, locationId, onSyncComplete }: { organizationId: string, locationId?: string, onSyncComplete?: () => void }) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<{
    currentDay: string;
    completed: number;
    total: number;
    processed: number;
    pushed: number;
  } | null>(null);

  const getTodayString = () => new Date().toISOString().split('T')[0];
  const [fromDateStr, setFromDateStr] = useState(getTodayString());
  const [toDateStr, setToDateStr] = useState(getTodayString());

  const handleSync = async () => {
    if (!fromDateStr || !toDateStr) {
      setMessage("Error: Please select both From Date and To Date.");
      return;
    }
    if (fromDateStr > toDateStr) {
      setMessage("Error: From Date cannot be after To Date.");
      return;
    }

    setIsSyncing(true);
    setMessage(null);

    try {
      // Build 1-day chunks so multi-day syncs don't hit Nginx's 60s gateway timeout
      const dates: string[] = [];
      const cursor = new Date(`${fromDateStr}T00:00:00`);
      const end = new Date(`${toDateStr}T00:00:00`);
      while (cursor <= end) {
        const y = cursor.getFullYear();
        const m = String(cursor.getMonth() + 1).padStart(2, "0");
        const d = String(cursor.getDate()).padStart(2, "0");
        dates.push(`${y}-${m}-${d}`);
        cursor.setDate(cursor.getDate() + 1);
      }

      let totalProcessed = 0;
      let totalPushed = 0;

      for (let i = 0; i < dates.length; i++) {
        const day = dates[i];
        setSyncProgress({
          currentDay: day,
          completed: i,
          total: dates.length,
          processed: totalProcessed,
          pushed: totalPushed,
        });

        const response = await fetch("/api/integrations/tmbill/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId,
            locationId,
            fromDate: `${day} 00:00:00`,
            toDate: `${day} 23:59:59`,
          }),
        });

        const rawText = await response.text();
        let data: any = null;
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            `Server returned HTTP ${response.status} (${response.statusText || "Non-JSON response"}) on ${day}.`
          );
        }

        if (!response.ok) {
          throw new Error(data?.details || data?.error || `Failed to sync ${day}`);
        }

        totalProcessed += data.result?.totalProcessed || 0;
        totalPushed += data.result?.pushedToSales || 0;

        setSyncProgress({
          currentDay: day,
          completed: i + 1,
          total: dates.length,
          processed: totalProcessed,
          pushed: totalPushed,
        });
      }

      setMessage(
        `Success: Processed ${totalProcessed} orders across ${dates.length} day(s) (Imported ${totalPushed} new invoices).`
      );
      if (onSyncComplete) {
        onSyncComplete();
      }
    } catch (error: any) {
      setMessage(`Error: ${error.message || "An error occurred during sync."}`);
    } finally {
      setIsSyncing(false);
      setSyncProgress(null);
    }
  };

  return (
    <KalkiCard>
      <div className="stack" style={{ gap: "1rem" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div>
            <h3>TMBill POS Integration</h3>
            <p className="muted" style={{ margin: 0 }}>
              Synchronize sales orders and ADSR reports from your TMBill POS system directly into Kalki BOS.
            </p>
          </div>
        </div>
        
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end", backgroundColor: "var(--background-alt)", padding: "1rem", borderRadius: "8px" }}>
          <div className="row" style={{ gap: "1rem" }}>
            <div className="field">
              <label>From Date</label>
              <input type="date" value={fromDateStr} onChange={e => setFromDateStr(e.target.value)} className="input" />
            </div>
            <div className="field">
              <label>To Date</label>
              <input type="date" value={toDateStr} onChange={e => setToDateStr(e.target.value)} className="input" />
            </div>
          </div>
          <KalkiButton onClick={handleSync} isLoading={isSyncing} variant="primary">
            {isSyncing ? "Syncing..." : "Sync Now"}
          </KalkiButton>
        </div>
        
        {isSyncing && syncProgress && (
          <div
            style={{
              padding: "0.9rem 1rem",
              borderRadius: "8px",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              display: "flex",
              flexDirection: "column",
              gap: "0.55rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.85rem" }}>
              <span style={{ fontWeight: 600, color: "#0f172a" }}>
                Syncing {syncProgress.currentDay}...
              </span>
              <span style={{ color: "#475569", fontWeight: 500 }}>
                Day {Math.min(syncProgress.completed + 1, syncProgress.total)} of {syncProgress.total} (
                {Math.round((syncProgress.completed / syncProgress.total) * 100)}%)
              </span>
            </div>
            <div
              style={{
                width: "100%",
                height: "8px",
                backgroundColor: "#e2e8f0",
                borderRadius: "9999px",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${Math.round((syncProgress.completed / syncProgress.total) * 100)}%`,
                  height: "100%",
                  backgroundColor: "#2563eb",
                  borderRadius: "9999px",
                  transition: "width 0.3s ease",
                }}
              />
            </div>
            <div style={{ display: "flex", gap: "1.25rem", fontSize: "0.78rem", color: "#64748b" }}>
              <span>Orders Processed: <strong style={{ color: "#0f172a" }}>{syncProgress.processed}</strong></span>
              <span>Invoices Imported: <strong style={{ color: "#0f172a" }}>{syncProgress.pushed}</strong></span>
            </div>
          </div>
        )}

        {message && (
          <div style={{ marginTop: "1rem", padding: "0.5rem", borderRadius: "4px", backgroundColor: message.startsWith("Error") ? "#fee2e2" : "#dcfce7", color: message.startsWith("Error") ? "#991b1b" : "#166534" }}>
            {message}
          </div>
        )}
      </div>
    </KalkiCard>
  );
}
