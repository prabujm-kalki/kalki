"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Volume2, Image as ImageIcon } from "lucide-react";
import {
  fetchEodStockCloseData,
  assignEodStockClosePerson,
  submitEodStockCloseAction,
} from "./actions";

type ItemLanguage = "en" | "ta" | "hi";

const EOD_LANGUAGE_STORAGE_KEY = "kalki_eod_stock_item_language";

const ITEM_LANGUAGE_OPTIONS: Array<{ code: ItemLanguage; label: string }> = [
  { code: "en", label: "English" },
  { code: "ta", label: "தமிழ்" },
  { code: "hi", label: "हिन्दी" },
];

type ItemRow = {
  id: string;
  name: string;
  nameEn?: string;
  nameTa?: string;
  nameHi?: string;
  imageUrl?: string | null;
  unit: string | null;
  secondaryUnit?: string | null;
  prepUnit?: string | null;
  prepUnitConversion?: number | null;
};

const CP1252_REVERSE_MAP: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
  0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
  0x017e: 0x9e, 0x0178: 0x9f,
};

function repairMojibake(value: string): string {
  if (!/à[®¯¤¥]|Ã[\x80-\xbf]|Â[\x80-\xbf]/.test(value)) return value;
  try {
    const bytes = new Uint8Array(value.length);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code <= 0xff) {
        bytes[i] = code;
      } else if (CP1252_REVERSE_MAP[code] !== undefined) {
        bytes[i] = CP1252_REVERSE_MAP[code];
      } else {
        return value;
      }
    }
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return decoded || value;
  } catch {
    return value;
  }
}

function getLocalizedItemName(item: ItemRow, lang: ItemLanguage): string {
  const fallback = item.nameEn?.trim() || item.name;
  if (lang === "ta") return item.nameTa?.trim() ? repairMojibake(item.nameTa.trim()) : fallback;
  if (lang === "hi") return item.nameHi?.trim() ? repairMojibake(item.nameHi.trim()) : fallback;
  return fallback;
}
type ScheduleGroup = {
  scheduleId: string;
  displayLabel?: string | null;
  reminderTime: string;
  frequencyRule: string;
  items: ItemRow[];
};
type EmployeeRow = { id: string; name: string; userId: string | null };

export function EodStockCloseClient({
  organizationId,
  locationId,
}: {
  organizationId: string;
  locationId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTaskId = searchParams.get("taskId");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [scheduleGroups, setScheduleGroups] = useState<ScheduleGroup[]>([]);
  const [submittingScheduleId, setSubmittingScheduleId] = useState<string | null>(null);
  const [submittedScheduleIds, setSubmittedScheduleIds] = useState<string[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [selectedSupervisorId, setSelectedSupervisorId] = useState<string>("");
  const [assigningSup, setAssigningSup] = useState(false);
  const [activeTask, setActiveTask] = useState<{
    id: string;
    status: string;
    assignedEmployeeId: string | null;
    completedAt: string | null;
  } | null>(null);
  const [activeSupervisorTask, setActiveSupervisorTask] = useState<{
    id: string;
    status: string;
    assignedEmployeeId: string | null;
    completedAt: string | null;
  } | null>(null);
  const [stockValues, setStockValues] = useState<Record<string, string>>({});
  const [prepValues, setPrepValues] = useState<Record<string, string>>({});
  const [showMissingScheduleIds, setShowMissingScheduleIds] = useState<Record<string, boolean>>({});
  const [scheduleDriven, setScheduleDriven] = useState<boolean>(false);
  const [itemLanguage, setItemLanguage] = useState<ItemLanguage>("en");
  const [speakingItemId, setSpeakingItemId] = useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const speakItemName = (item: ItemRow) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const text = getLocalizedItemName(item, itemLanguage);
    if (!text) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const bcp47 = itemLanguage === "ta" ? "ta-IN" : itemLanguage === "hi" ? "hi-IN" : "en-IN";
      utterance.lang = bcp47;
      utterance.rate = 0.92;
      const voices = synth.getVoices();
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(itemLanguage));
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }
      utterance.onstart = () => setSpeakingItemId(item.id);
      utterance.onend = () => setSpeakingItemId((prev) => (prev === item.id ? null : prev));
      utterance.onerror = () => setSpeakingItemId((prev) => (prev === item.id ? null : prev));
      setSpeakingItemId(item.id);
      synth.speak(utterance);
    } catch {
      setSpeakingItemId(null);
    }
  };

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(EOD_LANGUAGE_STORAGE_KEY);
      if (saved === "en" || saved === "ta" || saved === "hi") {
        setItemLanguage(saved);
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);

  const handleLanguageChange = (lang: ItemLanguage) => {
    setItemLanguage(lang);
    try {
      window.localStorage.setItem(EOD_LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  };

  const isValidNonNegativeInput = (raw: string | undefined): boolean => {
    if (raw === undefined) return false;
    const trimmed = raw.trim();
    if (trimmed === "") return false;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0;
  };

  const isItemCounted = (item: ItemRow): boolean => {
    if (isValidNonNegativeInput(stockValues[item.id])) return true;
    if (item.prepUnit && isValidNonNegativeInput(prepValues[item.id])) return true;
    return false;
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchEodStockCloseData({
        organizationId,
        locationId,
        vendorId: searchParams.get("vendorId"),
      });
      setScheduleGroups(data.scheduleGroups || []);
      setScheduleDriven(Boolean(data.scheduleDriven));
      setEmployees(data.employees);
      setActiveTask(data.activeTask);
      setActiveSupervisorTask(data.activeSupervisorTask || null);
      if (data.activeTask?.assignedEmployeeId) {
        setSelectedEmployeeId(data.activeTask.assignedEmployeeId);
      }
      if (data.activeSupervisorTask?.assignedEmployeeId) {
        setSelectedSupervisorId(data.activeSupervisorTask.assignedEmployeeId);
      }
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load EOD Stock Close data",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (organizationId && locationId) {
      loadData();
    }
  }, [organizationId, locationId]);

  const handleAssign = async () => {
    if (!selectedEmployeeId) return;
    const emp = employees.find((e) => e.id === selectedEmployeeId);
    if (!emp) return;

    setAssigning(true);
    setMessage(null);
    try {
      const res = await assignEodStockClosePerson({
        organizationId,
        locationId,
        employeeId: emp.id,
        userId: emp.userId,
      });
      if (!res.success) {
        setMessage({ type: "error", text: res.error || "Failed to assign person" });
        return;
      }
      setMessage({
        type: "success",
        text: `Assigned EOD Stock Close to ${emp.name}. Punch-out is gated until they submit.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to assign person",
      });
    } finally {
      setAssigning(false);
    }
  };

  const handleAssignSupervisor = async () => {
    if (!selectedSupervisorId) return;
    const emp = employees.find((e) => e.id === selectedSupervisorId);
    if (!emp) return;

    setAssigningSup(true);
    setMessage(null);
    try {
      await assignEodStockClosePerson({
        organizationId,
        locationId,
        employeeId: emp.id,
        userId: emp.userId,
        taskType: "po_placed",
      });
      setMessage({
        type: "success",
        text: `Assigned Supervisor PO Placed task to ${emp.name}. Their punch-out is gated until a PO is placed.`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to assign supervisor",
      });
    } finally {
      setAssigningSup(false);
    }
  };

  const handleSubmitSchedule = async (group: ScheduleGroup) => {
    const missingItems = group.items.filter((item) => !isItemCounted(item));
    if (missingItems.length > 0) {
      setShowMissingScheduleIds((prev) => ({ ...prev, [group.scheduleId]: true }));
      setMessage({
        type: "error",
        text: `Please enter a closing stock count (enter 0 if empty) for all ${missingItems.length} remaining ${missingItems.length === 1 ? "item" : "items"} before submitting.`,
      });
      return;
    }

    setShowMissingScheduleIds((prev) => ({ ...prev, [group.scheduleId]: false }));
    setSubmittingScheduleId(group.scheduleId);
    setMessage(null);

    try {
      const entries = group.items.map((item) => {
        const primary = Number(stockValues[item.id] ?? 0) || 0;
        const prep = Number(prepValues[item.id] ?? 0) || 0;
        const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 1;
        const total = item.prepUnit ? primary + prep * conv : primary;
        return {
          itemId: item.id,
          closingStock: Number(total.toFixed(3)),
        };
      });

      const res = await submitEodStockCloseAction({
        organizationId,
        locationId,
        taskId: urlTaskId || activeTask?.id || undefined,
        entries,
      });

      const isSamePerson = Boolean(
        activeTask?.assignedUserId &&
        activeSupervisorTask?.assignedUserId &&
        activeTask.assignedUserId === activeSupervisorTask.assignedUserId
      );

      if (isSamePerson) {
        router.push(`/purchasing/purchase-orders/create?organizationId=${organizationId}&locationId=${locationId}`);
        return;
      }

      setSubmittedScheduleIds((prev) =>
        prev.includes(group.scheduleId) ? prev : [...prev, group.scheduleId]
      );
      const recon = res.eodReconciliation;
      const reconSuffix = recon
        ? recon.autoApproved
          ? ` Actual inventory updated (${recon.matchedItems} matched, ${recon.shortageCount} shortage, ${recon.surplusCount} surplus).`
          : ` Variance recorded (${recon.exceededLinesCount} item(s) exceeded tolerance — sent for supervisor approval before updating actual stock).`
        : "";
      setMessage({
        type: "success",
        text: `${entries.length} ${entries.length === 1 ? "item" : "items"} stock submitted successfully.${reconSuffix}`,
      });
      await loadData();
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to submit EOD Stock Close",
      });
    } finally {
      setSubmittingScheduleId(null);
    }
  };

  if (loading) {
    return (
      <div className="card" style={{ padding: "1.5rem", color: "#64748b" }}>
        Loading EOD Stock Close...
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {message && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.6rem",
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            fontSize: "0.85rem",
            fontWeight: 500,
            backgroundColor: message.type === "success" ? "#ecfdf5" : "#fef2f2",
            color: message.type === "success" ? "#065f46" : "#991b1b",
            border: `1px solid ${message.type === "success" ? "#a7f3d0" : "#fecaca"}`,
          }}
        >
          <span>{message.text}</span>
          {message.type === "success" && (
            <span style={{ display: "inline-flex", gap: "0.75rem", fontSize: "0.8rem", fontWeight: 600 }}>
              <a href="/inventory/reports" style={{ color: "#065f46", textDecoration: "underline" }}>View Difference Report</a>
              <a href="/inventory/eod-count" style={{ color: "#065f46", textDecoration: "underline" }}>Review / Approve EOD</a>
            </span>
          )}
        </div>
      )}

      {/* Schedule-wise Closing Stock Entry */}
      <div className="card" style={{ padding: "1.25rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "#0f172a" }}>
            Closing Stock Count ({scheduleGroups.reduce((sum, g) => sum + g.items.length, 0)} items across {scheduleGroups.length} schedule{scheduleGroups.length === 1 ? "" : "s"})
          </h2>
          <div
            role="group"
            aria-label="Item Name Language"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.25rem",
              padding: "0.2rem",
              borderRadius: "8px",
              backgroundColor: "#f1f5f9",
              border: "1px solid #e2e8f0",
            }}
          >
            {ITEM_LANGUAGE_OPTIONS.map((opt) => {
              const isActive = itemLanguage === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => handleLanguageChange(opt.code)}
                  aria-pressed={isActive}
                  style={{
                    padding: "0.3rem 0.7rem",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: isActive ? "#2563eb" : "transparent",
                    color: isActive ? "#ffffff" : "#475569",
                    fontSize: "0.78rem",
                    fontWeight: isActive ? 700 : 600,
                    cursor: "pointer",
                    transition: "background-color 0.15s ease, color 0.15s ease",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {scheduleGroups.length === 0 ? (
          <div style={{ padding: "1.5rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
            {scheduleDriven
              ? "No scheduled PO items have triggered yet for today."
              : "No active PO schedules configured for this location."}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {scheduleGroups.map((group, idx) => {
              const isTaskCompleted =
                (!urlTaskId || activeTask?.id === urlTaskId) &&
                activeTask?.status === "completed";
              const isGroupSubmitted =
                isTaskCompleted || submittedScheduleIds.includes(group.scheduleId);
              const isButtonDisabled =
                isGroupSubmitted ||
                submittingScheduleId === group.scheduleId ||
                group.items.length === 0;
              const countedCount = group.items.filter((item) => isItemCounted(item)).length;
              const allCounted = group.items.length > 0 && countedCount === group.items.length;
              const showMissing = Boolean(showMissingScheduleIds[group.scheduleId]) && !isGroupSubmitted;

              return (
              <div
                key={group.scheduleId}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  overflow: "hidden",
                  opacity: isGroupSubmitted ? 0.65 : 1,
                  backgroundColor: isGroupSubmitted ? "#f8fafc" : "#ffffff",
                }}
              >
                <div
                  style={{
                    padding: "0.6rem 0.85rem",
                    backgroundColor: "#f8fafc",
                    borderBottom: "1px solid #e2e8f0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "#0f172a" }}>
                      {group.displayLabel || `Schedule #${idx + 1}`}
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      {group.frequencyRule} {group.reminderTime ? `@ ${group.reminderTime}` : ""} • {group.items.length} {group.items.length === 1 ? "item" : "items"}
                    </span>
                    {!isGroupSubmitted && group.items.length > 0 && (
                      <span
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "999px",
                          backgroundColor: allCounted ? "#dcfce7" : "#fef3c7",
                          color: allCounted ? "#166534" : "#92400e",
                        }}
                      >
                        {countedCount} / {group.items.length} counted
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSubmitSchedule(group)}
                    disabled={isButtonDisabled}
                    style={{
                      padding: "0.4rem 0.9rem",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: isGroupSubmitted ? "#94a3b8" : "#2563eb",
                      color: "#ffffff",
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      cursor: isButtonDisabled ? "not-allowed" : "pointer",
                      opacity: isButtonDisabled ? 0.7 : 1,
                    }}
                  >
                    {isGroupSubmitted
                      ? "Submitted"
                      : submittingScheduleId === group.scheduleId
                        ? "Submitting..."
                        : "Submit Stock"}
                  </button>
                </div>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  {group.items.length === 0 ? (
                    <div style={{ padding: "1rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                      No items linked to this schedule.
                    </div>
                  ) : (
                    group.items.map((item) => {
                      const itemCounted = isItemCounted(item);
                      const isMissingHighlight = showMissing && !itemCounted;
                      const localizedName = getLocalizedItemName(item, itemLanguage);
                      const showImage = Boolean(item.imageUrl && !brokenImageIds[item.id]);
                      const isSpeaking = speakingItemId === item.id;
                      return (
                      <div
                        key={`${group.scheduleId}-${item.id}`}
                        style={{
                          padding: "0.75rem 0.85rem",
                          borderBottom: "1px solid #f1f5f9",
                          backgroundColor: isMissingHighlight ? "#fef2f2" : undefined,
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.5rem",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0, flex: 1 }}>
                            {showImage ? (
                              <img
                                src={item.imageUrl!}
                                alt={localizedName}
                                loading="lazy"
                                onError={() =>
                                  setBrokenImageIds((prev) => ({ ...prev, [item.id]: true }))
                                }
                                style={{
                                  width: "44px",
                                  height: "44px",
                                  borderRadius: "8px",
                                  objectFit: "cover",
                                  border: "1px solid #e2e8f0",
                                  backgroundColor: "#f8fafc",
                                  flexShrink: 0,
                                }}
                              />
                            ) : (
                              <div
                                aria-hidden="true"
                                style={{
                                  width: "44px",
                                  height: "44px",
                                  borderRadius: "8px",
                                  border: "1px solid #e2e8f0",
                                  backgroundColor: "#f8fafc",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  color: "#94a3b8",
                                  flexShrink: 0,
                                }}
                              >
                                <ImageIcon size={18} />
                              </div>
                            )}
                            <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "#0f172a", wordBreak: "break-word" }}>
                              {localizedName}
                            </span>
                            <button
                              type="button"
                              onClick={() => speakItemName(item)}
                              aria-label={`Listen to ${localizedName}`}
                              title="Listen to item name"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                width: "32px",
                                height: "32px",
                                borderRadius: "999px",
                                border: isSpeaking ? "1px solid #2563eb" : "1px solid #cbd5e1",
                                backgroundColor: isSpeaking ? "#dbeafe" : "#f8fafc",
                                color: isSpeaking ? "#1d4ed8" : "#475569",
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                            >
                              <Volume2 size={16} />
                            </button>
                            {isMissingHighlight && (
                              <span
                                style={{
                                  fontSize: "0.68rem",
                                  fontWeight: 700,
                                  color: "#b91c1c",
                                  backgroundColor: "#fee2e2",
                                  padding: "1px 6px",
                                  borderRadius: "999px",
                                }}
                              >
                                Required (enter 0 if empty)
                              </span>
                            )}
                          </div>
                          <span
                            style={{
                              fontSize: "0.72rem",
                              fontWeight: 600,
                              color: "#475569",
                              backgroundColor: "#f1f5f9",
                              padding: "2px 8px",
                              borderRadius: "999px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {item.secondaryUnit
                              ? `${item.unit || "-"} / ${item.secondaryUnit}`
                              : item.unit || "-"}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            disabled={isGroupSubmitted}
                            value={stockValues[item.id] ?? ""}
                            onChange={(e) =>
                              setStockValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="Count"
                            style={{
                              width: "95px",
                              minHeight: "42px",
                              padding: "0.4rem 0.6rem",
                              borderRadius: "8px",
                              border: isMissingHighlight ? "1.5px solid #ef4444" : "1px solid #cbd5e1",
                              fontSize: "16px",
                              fontWeight: 600,
                              backgroundColor: isGroupSubmitted ? "#f1f5f9" : "#ffffff",
                              color: isGroupSubmitted ? "#64748b" : "#0f172a",
                              cursor: isGroupSubmitted ? "not-allowed" : "text",
                            }}
                          />
                          <span style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 500 }}>
                            {item.unit || ""}
                          </span>
                          {item.prepUnit && (
                            <>
                              <span style={{ fontSize: "0.85rem", color: "#94a3b8" }}>+</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                disabled={isGroupSubmitted}
                                value={prepValues[item.id] ?? ""}
                                onChange={(e) =>
                                  setPrepValues((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                placeholder="Count"
                                style={{
                                  width: "95px",
                                  minHeight: "42px",
                                  padding: "0.4rem 0.6rem",
                                  borderRadius: "8px",
                                  border: isMissingHighlight ? "1.5px solid #ef4444" : "1px solid #cbd5e1",
                                  fontSize: "16px",
                                  fontWeight: 600,
                                  backgroundColor: isGroupSubmitted ? "#f1f5f9" : "#ffffff",
                                  color: isGroupSubmitted ? "#64748b" : "#0f172a",
                                  cursor: isGroupSubmitted ? "not-allowed" : "text",
                                }}
                              />
                              <span style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 500 }}>
                                {item.prepUnit}
                              </span>
                              {(() => {
                                const p = Number(stockValues[item.id] ?? 0) || 0;
                                const pr = Number(prepValues[item.id] ?? 0) || 0;
                                const conv = item.prepUnitConversion && item.prepUnitConversion > 0 ? item.prepUnitConversion : 1;
                                const tot = p + pr * conv;
                                return pr > 0 ? (
                                  <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#0f172a", backgroundColor: "#e2e8f0", padding: "3px 8px", borderRadius: "6px" }}>
                                    = {Number(tot.toFixed(3))} {item.unit}
                                  </span>
                                ) : null;
                              })()}
                            </>
                          )}
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>
                {group.items.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "0.75rem 1rem",
                      backgroundColor: "#f8fafc",
                      borderTop: "1px solid #e2e8f0",
                    }}
                  >
                    <span style={{ fontSize: "0.78rem", fontWeight: 600, color: allCounted ? "#166534" : "#64748b" }}>
                      {isGroupSubmitted
                        ? `${group.items.length} items submitted`
                        : `${countedCount} / ${group.items.length} items counted`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSubmitSchedule(group)}
                      disabled={isButtonDisabled}
                      style={{
                        padding: "0.4rem 0.9rem",
                        borderRadius: "6px",
                        border: "none",
                        backgroundColor: isGroupSubmitted ? "#94a3b8" : "#2563eb",
                        color: "#ffffff",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        cursor: isButtonDisabled ? "not-allowed" : "pointer",
                        opacity: isButtonDisabled ? 0.7 : 1,
                      }}
                    >
                      {isGroupSubmitted
                        ? "Submitted"
                        : submittingScheduleId === group.scheduleId
                          ? "Submitting..."
                          : "Submit Stock"}
                    </button>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
