"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useVoiceDraft } from "@/hooks/useVoiceDraft";
import { useSessionView } from "@/components/AppShell";
import {
  upsertEvent,
  updateEventStatus,
  finalizeAndBillEvent,
} from "./actions";
import { HallConfig, CateringComboConfig } from "@/app/settings/events/EventsSettingsClient";
import { AudienceSelectorModal, DisplayItem } from "@/components/crm/AudienceSelectorModal";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import {
  TamilDateDetailDrawer,
  TamilCalendarDayClient,
} from "@/components/events/TamilDateDetailDrawer";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Send,
  CheckCircle2,
  FileText,
  Megaphone,
  CheckSquare,
  Square,
  Receipt,
  Flame,
  Sparkles,
  Calendar as CalendarIcon,
  Users,
} from "lucide-react";

const TAMIL_MONTH_TA: Record<string, string> = {
  Chithirai: "சித்திரை",
  Vaikasi: "வைகாசி",
  Aani: "ஆனி",
  Aadi: "ஆடி",
  Aavani: "ஆவணி",
  Purattasi: "புரட்டாசி",
  Aippasi: "ஐப்பசி",
  Karthigai: "கார்த்திகை",
  Margazhi: "மார்கழி",
  Thai: "தை",
  Maasi: "மாசி",
  Panguni: "பங்குனி",
};

function MangalyamIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 6C7 11 9.5 14 12 14C14.5 14 17 11 19 6" stroke="#b45309" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="16.5" r="3.2" fill="#f59e0b" stroke="#b45309" strokeWidth="1.4" />
      <circle cx="8" cy="14.5" r="1.4" fill="#d97706" />
      <circle cx="16" cy="14.5" r="1.4" fill="#d97706" />
    </svg>
  );
}

export interface EventItemData {
  id: string;
  title: string;
  functionType: string;
  eventDate: string;
  timeSlot: string;
  guaranteedPax: number;
  expectedPax: number;
  actualPax?: number | null;
  pricePerPax: string | number;
  hallRent: string | number;
  cleaningFee?: string | number;
  acRatePerHour?: string | number;
  acHours?: string | number;
  acCharge?: string | number;
  finalizedAt?: string | null;
  status: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
  specialInstructions?: string | null;
  notes?: string | null;
  hallId?: string | null;
  comboId?: string | null;
  customerId?: string | null;
  hallName?: string | null;
  comboName?: string | null;
  invoiceNumber?: string | null;
  receiptNumber?: string | null;
  advancePaymentMethod?: string | null;
  financials?: {
    id: string;
    totalFoodCost: string | number;
    hallRentAmount: string | number;
    cleaningCharge?: string | number;
    acCharge?: string | number;
    discountAmount: string | number;
    grandTotal: string | number;
    advancePaid: string | number;
    balanceDue: string | number;
    paymentStatus: string;
    invoiceId?: string | null;
    advanceReceiptId?: string | null;
  } | null;
}

interface Props {
  initialEvents: EventItemData[];
  halls: HallConfig[];
  combos: CateringComboConfig[];
  initialTimeframe?: string;
  openEnquiriesCount?: number;
}

// 7 STRICT COLOR CODES
// Yellow (Enquiry), Orange (Likely), Blue (Confirmed/No Advance), Green (Booked/Paid),
// Gray (At Risk), Red (Cancelled), Pink (Completed/Payment Pending)
const STATUS_COLORS: Record<
  string,
  { label: string; bg: string; text: string; border: string; badge: string }
> = {
  ENQUIRY: {
    label: "Enquiry",
    bg: "#fef9c3",
    text: "#854d0e",
    border: "#fde047",
    badge: "Yellow",
  },
  LIKELY: {
    label: "Likely",
    bg: "#ffedd5",
    text: "#9a3412",
    border: "#fdba74",
    badge: "Orange",
  },
  CONFIRMED_NO_ADVANCE: {
    label: "Confirmed (No Advance)",
    bg: "#dbeafe",
    text: "#1e40af",
    border: "#93c5fd",
    badge: "Blue",
  },
  BOOKED_PAID: {
    label: "Booked (Paid / Advance)",
    bg: "#dcfce7",
    text: "#166534",
    border: "#86efac",
    badge: "Green",
  },
  AT_RISK: {
    label: "At Risk",
    bg: "#f4f4f5",
    text: "#52525b",
    border: "#d4d4d8",
    badge: "Gray",
  },
  CANCELLED: {
    label: "Cancelled",
    bg: "#fee2e2",
    text: "#991b1b",
    border: "#fca5a5",
    badge: "Red",
  },
  COMPLETED_PENDING: {
    label: "Completed (Payment Pending)",
    bg: "#fce7f3",
    text: "#9d174d",
    border: "#fbcfe8",
    badge: "Pink",
  },
};

export default function EventsClient({ initialEvents, halls, combos, initialTimeframe, openEnquiriesCount = 0 }: Props) {
  const { selected, session } = useSessionView();
  const [eventList, setEventList] = useState<EventItemData[]>(initialEvents);

  // Month navigation (Defaults to current calendar month)
  const [currentDate, setCurrentDate] = useState<Date>(new Date());

  // 48 Hours Banner Visibility
  const [show48hBanner, setShow48hBanner] = useState<boolean>(initialTimeframe === "48h");

  // View state
  const [activeTab, setActiveTab] = useState<"calendar" | "marketing">("calendar");
  const [selectedMobileDay, setSelectedMobileDay] = useState<number>(() => new Date().getDate());
  const [selectedDayModal, setSelectedDayModal] = useState<number | null>(null);
  const [selectedEventDetail, setSelectedEventDetail] = useState<EventItemData | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItemData | null>(null);

  // Marketing audience modal state
  const [marketingModalOpen, setMarketingModalOpen] = useState(false);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());

  // ESCAPE KEY SHORTCUT (Requirement 2): Close all modals and drawers on ESC
  useEscapeKey(() => setModalOpen(false), modalOpen);
  useEscapeKey(() => setSelectedEventDetail(null), !!selectedEventDetail && !modalOpen);
  useEscapeKey(
    () => setSelectedDayModal(null),
    selectedDayModal !== null && !selectedEventDetail && !modalOpen
  );
  useEscapeKey(() => setMarketingModalOpen(false), marketingModalOpen);

  // Dynamic Time Slots & Function Types from configured halls or sensible defaults
  const availableTimeSlots = useMemo(() => {
    const slots = new Set<string>(["MORNING", "EVENING", "FULL_DAY"]);
    halls.forEach((h) => {
      if (Array.isArray(h.timeSlots)) {
        h.timeSlots.forEach((s) => slots.add(s));
      }
    });
    return Array.from(slots);
  }, [halls]);

  const availableFunctionTypes = useMemo(() => {
    const types = new Set<string>([
      "WEDDING",
      "RECEPTION",
      "BIRTHDAY",
      "CORPORATE",
      "ANNIVERSARY",
      "GET_TOGETHER",
    ]);
    halls.forEach((h) => {
      if (Array.isArray(h.functionTypes)) {
        h.functionTypes.forEach((f) => types.add(f));
      }
    });
    return Array.from(types);
  }, [halls]);

  // Form State
  const [formTitle, setFormTitle] = useState("");
  const [formFunctionType, setFormFunctionType] = useState("WEDDING");
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formTimeSlot, setFormTimeSlot] = useState("MORNING");
  const [formPax, setFormPax] = useState(100);
  const [formExpectedPax, setFormExpectedPax] = useState(120);
  const [formHallId, setFormHallId] = useState<string>("");
  const [formComboId, setFormComboId] = useState<string>("");
  const [formPricePerPax, setFormPricePerPax] = useState<number>(0);
  const [formHallRent, setFormHallRent] = useState<number>(0);
  const [formCleaningFee, setFormCleaningFee] = useState<number>(0);
  const [formAcRatePerHour, setFormAcRatePerHour] = useState<number>(1500);
  const [formAcHours, setFormAcHours] = useState<number>(2);
  const [formAdvance, setFormAdvance] = useState<number>(0);
  const [formAdvancePaymentMethod, setFormAdvancePaymentMethod] = useState<"CASH" | "UPI" | "NEFT">("CASH");

  // Function-Date Finalization & Billing Modal State
  const [finalizeModalEvent, setFinalizeModalEvent] = useState<EventItemData | null>(null);
  const [finActualPax, setFinActualPax] = useState<number>(100);
  const [finPricePerPax, setFinPricePerPax] = useState<number>(0);
  const [finHallRent, setFinHallRent] = useState<number>(0);
  const [finCleaningFee, setFinCleaningFee] = useState<number>(0);
  const [finAcRatePerHour, setFinAcRatePerHour] = useState<number>(1500);
  const [finAcHours, setFinAcHours] = useState<number>(2);
  const [finAcCharge, setFinAcCharge] = useState<number>(3000);
  const [finDiscount, setFinDiscount] = useState<number>(0);
  const [finFinalPayment, setFinFinalPayment] = useState<number>(0);
  const [finFinalPaymentMethod, setFinFinalPaymentMethod] = useState<"CASH" | "UPI" | "NEFT">("CASH");
  const [formStatus, setFormStatus] = useState<string>("ENQUIRY");
  const [formContactName, setFormContactName] = useState("");
  const [formContactPhone, setFormContactPhone] = useState("");
  const [formContactEmail, setFormContactEmail] = useState("");
  const [formNotes, setFormNotes] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const { draft: voiceDraft } = useVoiceDraft<{
    date?: string;
    hallName?: string;
    pax?: number;
    eventType?: string;
    status?: string;
    customerName?: string;
    phone?: string;
    notes?: string;
  }>("events");

  useEffect(() => {
    if (!voiceDraft?.fields) return;
    const f = voiceDraft.fields;
    setEditingEvent(null);
    if (f.date) setFormDate(f.date);
    if (typeof f.pax === "number" && f.pax > 0) {
      setFormPax(f.pax);
      setFormExpectedPax(f.pax);
    }
    if (f.eventType) {
      setFormFunctionType(f.eventType.toUpperCase());
      setFormTitle(`${f.customerName ? f.customerName + " - " : ""}${f.eventType}`);
    } else if (f.customerName) {
      setFormTitle(f.customerName);
    }
    if (f.status) {
      const upper = f.status.toUpperCase();
      setFormStatus(upper.includes("CONFIRM") ? "CONFIRMED" : "ENQUIRY");
    }
    if (f.customerName) setFormContactName(f.customerName);
    if (f.phone) setFormContactPhone(f.phone);
    if (f.notes) setFormNotes(f.notes);
    if (f.hallName && halls.length > 0) {
      const target = f.hallName.toLowerCase();
      const matched = halls.find((h) => ((h as unknown as { name?: string; hallName?: string }).name || (h as unknown as { hallName?: string }).hallName || "").toLowerCase().includes(target));
      if (matched) setFormHallId(matched.id);
    }
    setActionNotice(`Pre-filled from voice: "${voiceDraft.transcript}"`);
    setModalOpen(true);
  }, [voiceDraft, halls]);

  // Calendar calculations
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  // Tamil Calendar & Demand Engine state
  const [tamilDaysMap, setTamilDaysMap] = useState<Map<string, TamilCalendarDayClient>>(new Map());
  const [selectedTamilDay, setSelectedTamilDay] = useState<TamilCalendarDayClient | null>(null);

  useEffect(() => {
    const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    let cancelled = false;
    fetch(`/api/tamil-calendar?month=${monthKey}`)
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json.success || !Array.isArray(json.data)) return;
        const map = new Map<string, TamilCalendarDayClient>();
        for (const row of json.data) {
          map.set(row.gregorianDate, row);
        }
        setTamilDaysMap(map);
      })
      .catch(() => {
        // Non-blocking if calendar is not seeded yet
      });
    return () => {
      cancelled = true;
    };
  }, [year, month]);

  const firstDayOfMonth = new Date(year, month, 1);
  const lastDayOfMonth = new Date(year, month + 1, 0);
  const startingDayOfWeek = firstDayOfMonth.getDay(); // 0 is Sunday
  const daysInMonth = lastDayOfMonth.getDate();
  const totalWeeks = Math.ceil((startingDayOfWeek + daysInMonth) / 7);
  const trailingEmptyCells = totalWeeks * 7 - (startingDayOfWeek + daysInMonth);

  const monthName = currentDate.toLocaleString("default", { month: "long" });

  const prevMonth = () => {
    const next = new Date(year, month - 1, 1);
    setCurrentDate(next);
    const now = new Date();
    setSelectedMobileDay(
      next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth() ? now.getDate() : 1
    );
  };
  const nextMonth = () => {
    const next = new Date(year, month + 1, 1);
    setCurrentDate(next);
    const now = new Date();
    setSelectedMobileDay(
      next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth() ? now.getDate() : 1
    );
  };

  // Map events to day number
  // Auto-Hide: If the event is completed and event_financials shows ₹0 balance due, remove it from the active visual calendar.
  const eventsByDay = useMemo(() => {
    const map = new Map<number, EventItemData[]>();
    const y = currentDate.getFullYear();
    const m = currentDate.getMonth();
    for (const ev of eventList) {
      const isCompletedFullyPaid =
        (ev.status === "COMPLETED" || ev.status === "COMPLETED_PENDING") &&
        Number(ev.financials?.balanceDue || 0) <= 0;

      if (isCompletedFullyPaid) {
        continue; // Auto-hide from active visual calendar
      }

      const d = new Date(ev.eventDate);
      if (d.getFullYear() === y && d.getMonth() === m) {
        const day = d.getDate();
        const current = map.get(day) || [];
        current.push(ev);
        map.set(day, current);
      }
    }
    return map;
  }, [eventList, currentDate]);

  // Targetable customers for Marketing Handoff
  const uniqueEventCustomers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; phone: string; eventsCount: number }>();
    for (const ev of eventList) {
      if (ev.customerId) {
        const existing = map.get(ev.customerId);
        if (existing) {
          existing.eventsCount += 1;
        } else {
          map.set(ev.customerId, {
            id: ev.customerId,
            name: ev.contactName,
            phone: ev.contactPhone,
            eventsCount: 1,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [eventList]);

  const toggleCustomerSelection = (id: string) => {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllCustomers = () => {
    if (selectedCustomerIds.size === uniqueEventCustomers.length) {
      setSelectedCustomerIds(new Set());
    } else {
      setSelectedCustomerIds(new Set(uniqueEventCustomers.map((c) => c.id)));
    }
  };

  // Convert selected customers for GlobalTemplateModal displayData
  const displayAudienceItems: DisplayItem[] = useMemo(() => {
    return uniqueEventCustomers
      .filter((c) => selectedCustomerIds.has(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        contact: c.phone,
        totalOrders: c.eventsCount,
        avgBillValue: 25000,
      }));
  }, [uniqueEventCustomers, selectedCustomerIds]);

  const openNewEventModal = (dateStr?: string) => {
    setEditingEvent(null);
    setFormTitle("");
    setFormFunctionType("WEDDING");
    setFormDate(dateStr || new Date().toISOString().slice(0, 10));
    setFormTimeSlot("MORNING");
    setFormPax(150);
    setFormExpectedPax(150);
    setFormHallId(halls[0]?.id || "");
    setFormComboId(combos[0]?.id || "");
    setFormPricePerPax(combos[0] ? Number(combos[0].basePricePerPax) : 350);
    setFormHallRent(halls[0] ? Number(halls[0].baseRent) : 15000);
    setFormCleaningFee(halls[0] ? Number(halls[0].cleaningFee) : 1500);
    setFormAcRatePerHour(halls[0]?.acRatePerHour ? Number(halls[0].acRatePerHour) : 1500);
    setFormAcHours(2);
    setFormAdvance(0);
    setFormAdvancePaymentMethod("CASH");
    setFormStatus("ENQUIRY");
    setFormContactName("");
    setFormContactPhone("");
    setFormContactEmail("");
    setFormNotes("");
    setModalOpen(true);
  };

  const openEditEventModal = (ev: EventItemData) => {
    setEditingEvent(ev);
    setFormTitle(ev.title);
    setFormFunctionType(ev.functionType);
    setFormDate(ev.eventDate.slice(0, 10));
    setFormTimeSlot(ev.timeSlot);
    setFormPax(ev.guaranteedPax);
    setFormExpectedPax(ev.expectedPax);
    setFormHallId(ev.hallId || "");
    setFormComboId(ev.comboId || "");
    setFormPricePerPax(Number(ev.pricePerPax));
    setFormHallRent(Number(ev.hallRent));
    setFormCleaningFee(Number(ev.cleaningFee || ev.financials?.cleaningCharge || 0));
    setFormAcRatePerHour(Number(ev.acRatePerHour || 1500));
    setFormAcHours(Number(ev.acHours || 0));
    setFormAdvance(ev.financials ? Number(ev.financials.advancePaid) : 0);
    const advMethod = ev.advancePaymentMethod?.toUpperCase();
    setFormAdvancePaymentMethod(
      advMethod === "UPI" ? "UPI" : advMethod === "NEFT" ? "NEFT" : "CASH"
    );
    setFormStatus(ev.status);
    setFormContactName(ev.contactName);
    setFormContactPhone(ev.contactPhone);
    setFormContactEmail(ev.contactEmail || "");
    setFormNotes(ev.notes || "");
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected?.organizationId || !selected?.locationId) {
      alert("Please select organization & location");
      return;
    }

    if (formStatus === "BOOKED_PAID" && (!formAdvance || formAdvance <= 0)) {
      alert("Advance Paid amount is mandatory when booking status is 'Booked (Paid / Advance)'. Please enter the advance amount.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await upsertEvent({
        id: editingEvent?.id,
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        title: formTitle,
        functionType: formFunctionType,
        eventDate: formDate,
        timeSlot: formTimeSlot,
        guaranteedPax: Number(formPax),
        expectedPax: Number(formExpectedPax),
        hallId: formHallId || null,
        comboId: formComboId || null,
        pricePerPax: Number(formPricePerPax),
        hallRent: Number(formHallRent),
        cleaningFee: Number(formCleaningFee),
        acRatePerHour: Number(formAcRatePerHour),
        acHours: Number(formAcHours),
        acCharge: Number(formAcHours) * Number(formAcRatePerHour),
        advancePaid: formStatus === "BOOKED_PAID" ? Number(formAdvance) : 0,
        advancePaymentMethod: formStatus === "BOOKED_PAID" ? formAdvancePaymentMethod : undefined,
        status: formStatus,
        contactName: formContactName,
        contactPhone: formContactPhone,
        contactEmail: formContactEmail || undefined,
        notes: formNotes || undefined,
      });

      if (res.success) {
        setModalOpen(false);
        setActionNotice("Event saved successfully! KUAB automation & financials evaluated.");
        setTimeout(() => setActionNotice(null), 4000);
        window.location.reload();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error saving event";
      alert(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (eventId: string, newStatus: string) => {
    if (!selected?.organizationId || !selected?.locationId) return;
    try {
      const res = await updateEventStatus({
        eventId,
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        newStatus,
      });
      if (res.success) {
        setEventList((prev) =>
          prev.map((ev) => (ev.id === eventId ? { ...ev, status: newStatus } : ev))
        );
        if (selectedEventDetail?.id === eventId) {
          setSelectedEventDetail((prev) => (prev ? { ...prev, status: newStatus } : null));
        }
        setActionNotice(
          `Event status changed to ${newStatus}. ${
            newStatus === "BOOKED_PAID" || newStatus === "CONFIRMED_NO_ADVANCE"
              ? "⚡ KUAB Tasks dispatched: -48h Kitchen Prep & -24h Purchasing PO!"
              : ""
          }`
        );
        setTimeout(() => setActionNotice(null), 5000);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error updating status";
      alert(msg);
    }
  };

  const openFinalizeModal = (ev: EventItemData) => {
    const rate = Number(ev.acRatePerHour || 1500);
    const hrs = Number(ev.acHours || 2);
    const acChg = Number(ev.acCharge || ev.financials?.acCharge || rate * hrs);
    const cleanFee = Number(ev.cleaningFee || ev.financials?.cleaningCharge || 0);
    setFinActualPax(ev.actualPax ?? ev.expectedPax ?? ev.guaranteedPax);
    setFinPricePerPax(Number(ev.pricePerPax || 0));
    setFinHallRent(Number(ev.hallRent || ev.financials?.hallRentAmount || 0));
    setFinCleaningFee(cleanFee);
    setFinAcRatePerHour(rate);
    setFinAcHours(hrs);
    setFinAcCharge(acChg);
    setFinDiscount(Number(ev.financials?.discountAmount || 0));
    setFinFinalPayment(0);
    setFinFinalPaymentMethod("CASH");
    setSelectedEventDetail(null);
    setFinalizeModalEvent(ev);
  };

  const handleFinalizeAndBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finalizeModalEvent || !selected?.organizationId || !selected?.locationId || !session?.user?.id) return;
    setIsSubmitting(true);
    try {
      const res = await finalizeAndBillEvent({
        eventId: finalizeModalEvent.id,
        organizationId: selected.organizationId,
        locationId: selected.locationId,
        userId: session.user.id,
        actualPax: Number(finActualPax),
        pricePerPax: Number(finPricePerPax),
        hallRent: Number(finHallRent),
        cleaningFee: Number(finCleaningFee),
        acRatePerHour: Number(finAcRatePerHour),
        acHours: Number(finAcHours),
        acCharge: Number(finAcCharge),
        discountAmount: Number(finDiscount),
        finalPaymentAmount: Number(finFinalPayment),
        finalPaymentMethod: finFinalPaymentMethod,
      });

      if (res.success) {
        setFinalizeModalEvent(null);
        const invLabel = "invoiceNumber" in res && res.invoiceNumber ? res.invoiceNumber : "Final Invoice";
        setActionNotice(`Final Bill ${invLabel} generated & advance receipt allocated!`);
        setTimeout(() => setActionNotice(null), 6000);
        window.location.reload();
      } else {
        alert("error" in res && res.error ? res.error : "Failed to generate final bill");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error finalizing event";
      alert(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="kalki-events-page">
      {/* 48-Hour Order & Open Inquiries Info Banner */}
      {show48hBanner && (
        <div
          style={{
            padding: "0.65rem 1rem",
            borderRadius: "10px",
            backgroundColor: "#faf5ff",
            border: "1px solid #e9d5ff",
            color: "#581c87",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            boxShadow: "0 2px 8px rgba(139, 92, 246, 0.08)",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <span style={{ fontSize: "1.25rem" }}>📅</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#6b21a8" }}>
                Next 48 Hours: No Catering Orders Scheduled
              </div>
              <div style={{ fontSize: "0.8rem", color: "#7e22ce" }}>
                There are no confirmed banquets or catering deliveries in the next 48 hours for this location.
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {openEnquiriesCount > 0 && selected && (
              <a
                href={`/crm/leads?organizationId=${selected.organizationId}&locationId=${selected.locationId}&stage=NEW_ENQUIRY`}
                style={{
                  background: "#166534",
                  color: "#ffffff",
                  padding: "0.45rem 0.9rem",
                  borderRadius: "6px",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  textDecoration: "none",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                }}
              >
                <span>📢</span>
                Review {openEnquiriesCount} Open Enquiries
              </a>
            )}
            <button
              onClick={() => setShow48hBanner(false)}
              style={{
                background: "transparent",
                border: "none",
                color: "#9333ea",
                fontSize: "0.8rem",
                fontWeight: 600,
                cursor: "pointer",
                padding: "0.3rem 0.5rem",
              }}
            >
              Dismiss ✕
            </button>
          </div>
        </div>
      )}

      {/* Action Notification Banner */}
      {actionNotice && (
        <div
          style={{
            padding: "0.6rem 1rem",
            borderRadius: "8px",
            backgroundColor: "#ecfdf5",
            border: "1px solid #6ee7b7",
            color: "#065f46",
            fontSize: "0.85rem",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            fontWeight: 500,
            flexShrink: 0,
          }}
        >
          <CheckCircle2 size={16} />
          {actionNotice}
        </div>
      )}

      {/* Top Controls: Calendar Header & Actions */}
      <div className="kalki-events-header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <h1 className="kalki-events-title">
            {monthName} {year}
          </h1>
          <div style={{ display: "flex", gap: "0.25rem" }}>
            <button
              onClick={prevMonth}
              aria-label="Previous month"
              style={{
                padding: "0.35rem 0.5rem",
                borderRadius: "6px",
                border: "1px solid #e4e4e7",
                backgroundColor: "#ffffff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
              }}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              onClick={nextMonth}
              aria-label="Next month"
              style={{
                padding: "0.35rem 0.5rem",
                borderRadius: "6px",
                border: "1px solid #e4e4e7",
                backgroundColor: "#ffffff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Segmented View Toggle: Calendar vs Marketing Hub */}
          <div
            style={{
              display: "inline-flex",
              backgroundColor: "#f4f4f5",
              padding: "2px",
              borderRadius: "7px",
              border: "1px solid #e4e4e7",
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab("calendar")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.3rem 0.65rem",
                borderRadius: "5px",
                border: "none",
                cursor: "pointer",
                fontSize: "0.78rem",
                fontWeight: 600,
                backgroundColor: activeTab === "calendar" ? "#ffffff" : "transparent",
                color: activeTab === "calendar" ? "#18181b" : "#71717a",
                boxShadow: activeTab === "calendar" ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
              }}
            >
              <CalendarIcon size={13} />
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("marketing")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.3rem 0.65rem",
                borderRadius: "5px",
                border: "none",
                cursor: "pointer",
                fontSize: "0.78rem",
                fontWeight: 600,
                backgroundColor: activeTab === "marketing" ? "#ffffff" : "transparent",
                color: activeTab === "marketing" ? "#18181b" : "#71717a",
                boxShadow: activeTab === "marketing" ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
              }}
            >
              <Users size={13} />
              Marketing Hub ({uniqueEventCustomers.length})
            </button>
          </div>
        </div>

        <div className="kalki-events-actions">
          {/* CRM Marketing Campaign trigger button */}
          <button
            onClick={() => setMarketingModalOpen(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.45rem 0.85rem",
              backgroundColor: "#f4f4f5",
              color: "#18181b",
              border: "1px solid #e4e4e7",
              borderRadius: "6px",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "0.8rem",
            }}
          >
            <Megaphone size={15} color="#d97706" />
            Market to Event Clients ({selectedCustomerIds.size})
          </button>

          <button
            onClick={() => openNewEventModal()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.45rem 0.95rem",
              backgroundColor: "#18181b",
              color: "#ffffff",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "0.8rem",
            }}
          >
            <Plus size={15} />
            Book Event / Catering
          </button>
        </div>
      </div>

      {activeTab === "calendar" && (
        <>
          {/* 7 Color Status Legend */}
          <div className="kalki-events-legend">
            <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#71717a", textTransform: "uppercase" }}>
              Legend:
            </span>
            {Object.entries(STATUS_COLORS).map(([key, item]) => (
              <div
                key={key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  fontSize: "0.72rem",
                  color: item.text,
                  backgroundColor: item.bg,
                  border: `1px solid ${item.border}`,
                  padding: "0.1rem 0.45rem",
                  borderRadius: "4px",
                  fontWeight: 500,
                }}
              >
                <div
                  style={{
                    width: "7px",
                    height: "7px",
                    borderRadius: "50%",
                    backgroundColor: item.text,
                  }}
                />
                {item.label}
              </div>
            ))}
          </div>

          {/* Monthly Interactive Calendar Grid */}
          <div
            className="kalki-events-calendar-grid"
            style={{ "--calendar-weeks": totalWeeks } as React.CSSProperties}
          >
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dayName) => (
              <div key={dayName} className="kalki-events-weekday-header">
                {dayName}
              </div>
            ))}

            {/* Empty cells before start of month */}
            {Array.from({ length: startingDayOfWeek }).map((_, idx) => (
              <div key={`empty-start-${idx}`} className="kalki-events-day-cell--empty" />
            ))}

            {/* Calendar days */}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const dayDateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
              const dayEvents = eventsByDay.get(dayNum) || [];
              const tamilDay = tamilDaysMap.get(dayDateStr);
              const isPeakOrHigh = tamilDay?.demandTier === "PEAK" || tamilDay?.demandTier === "HIGH";
              const hasOpenHallSlot = dayEvents.length < Math.max(1, halls.length);
              const isOpenPeakDate = Boolean(isPeakOrHigh && hasOpenHallSlot);

              const isToday =
                new Date().getDate() === dayNum &&
                new Date().getMonth() === month &&
                new Date().getFullYear() === year;
              const isSunday = new Date(year, month, dayNum).getDay() === 0;
              const isMobileSelected = selectedMobileDay === dayNum;
              const thithiNorm = (tamilDay?.thithi || "").toLowerCase();
              const isAmavasya = thithiNorm.includes("amavas");
              const isPournami = thithiNorm.includes("purnim") || thithiNorm.includes("pournam");

              return (
                <div
                  key={`day-${dayNum}`}
                  className="kalki-events-day-cell"
                  onClick={() => {
                    if (typeof window !== "undefined" && window.innerWidth <= 768) {
                      setSelectedMobileDay(dayNum);
                      return;
                    }
                    if (dayEvents.length > 1) setSelectedDayModal(dayNum);
                    else if (dayEvents.length === 1) setSelectedEventDetail(dayEvents[0]);
                    else openNewEventModal(dayDateStr);
                  }}
                  style={{
                    backgroundColor: isToday ? "#fffbeb" : isSunday ? "#fff5f5" : "#ffffff",
                    boxShadow: isMobileSelected ? "inset 0 0 0 2px #d97706" : undefined,
                  }}
                >
                  {/* Desktop Cell Content */}
                  <div className="kalki-events-day-desktop-only">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "0.2rem",
                        gap: "0.2rem",
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.8rem",
                          fontWeight: isToday || isSunday ? 700 : 500,
                          color: isToday ? "#b45309" : isSunday ? "#dc2626" : "#3f3f46",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                        }}
                      >
                        {dayNum}
                        {dayEvents.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDayModal(dayNum);
                            }}
                            title={`View all ${dayEvents.length} event${dayEvents.length > 1 ? "s" : ""} on this day`}
                            style={{
                              fontSize: "0.65rem",
                              fontWeight: 600,
                              backgroundColor: dayEvents.length > 1 ? "#fef3c7" : "#f4f4f5",
                              color: dayEvents.length > 1 ? "#92400e" : "#71717a",
                              padding: "0 0.32rem",
                              borderRadius: "10px",
                              border: dayEvents.length > 1 ? "1px solid #fcd34d" : "none",
                              cursor: "pointer",
                              lineHeight: 1.4,
                            }}
                          >
                            {dayEvents.length}
                          </button>
                        )}
                        {isAmavasya && (
                          <span
                            title="Amavasya (அமாவாசை)"
                            style={{
                              display: "inline-block",
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              backgroundColor: "#18181b",
                            }}
                          />
                        )}
                        {isPournami && (
                          <span
                            title="Pournami (பௌர்ணமி)"
                            style={{
                              display: "inline-block",
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              border: "1.5px solid #52525b",
                              backgroundColor: "#ffffff",
                            }}
                          />
                        )}
                      </span>
                      {tamilDay && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTamilDay(tamilDay);
                          }}
                          title={`${tamilDay.tamilMonth} ${tamilDay.tamilDay} • Demand: ${tamilDay.demandTier} (${tamilDay.demandScore})`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "2px",
                            fontSize: "0.62rem",
                            fontWeight: 700,
                            padding: "1px 4px",
                            borderRadius: "4px",
                            border: "none",
                            cursor: "pointer",
                            backgroundColor:
                              tamilDay.demandTier === "PEAK"
                                ? "#fef3c7"
                                : tamilDay.demandTier === "HIGH"
                                ? "#ffedd5"
                                : "#f4f4f5",
                            color:
                              tamilDay.demandTier === "PEAK"
                                ? "#92400e"
                                : tamilDay.demandTier === "HIGH"
                                ? "#9a3412"
                                : "#52525b",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            maxWidth: "100%",
                          }}
                        >
                          {tamilDay.demandTier === "PEAK" && <Flame size={9} color="#d97706" />}
                          {tamilDay.demandTier === "HIGH" && <Sparkles size={9} color="#ea580c" />}
                          <span>{TAMIL_MONTH_TA[tamilDay.tamilMonth] || tamilDay.tamilMonth} {tamilDay.tamilDay}</span>
                        </button>
                      )}
                    </div>

                    {tamilDay && (tamilDay.isMuhurtham || isOpenPeakDate) && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "2px", marginBottom: "0.2rem", flexShrink: 0 }}>
                        {tamilDay.isMuhurtham && (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTamilDay(tamilDay);
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "2px",
                              fontSize: "0.58rem",
                              fontWeight: 600,
                              padding: "0 4px",
                              borderRadius: "999px",
                              backgroundColor: "#fef9c3",
                              color: "#854d0e",
                              border: "1px solid #fde047",
                            }}
                          >
                            <MangalyamIcon size={10} />
                            Muhurtham
                          </span>
                        )}
                        {isOpenPeakDate && (
                          <span
                            style={{
                              fontSize: "0.58rem",
                              fontWeight: 600,
                              padding: "0 4px",
                              borderRadius: "999px",
                              backgroundColor: "#dcfce7",
                              color: "#166534",
                              border: "1px solid #86efac",
                            }}
                          >
                            Open Peak
                          </span>
                        )}
                      </div>
                    )}

                    {/* Day Event Badges */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "2px", overflow: "hidden", minHeight: 0 }}>
                      {dayEvents.slice(0, 2).map((ev) => {
                        const colorConfig = STATUS_COLORS[ev.status] || STATUS_COLORS.ENQUIRY;
                        return (
                          <div
                            key={ev.id}
                            title={`${ev.title} • ${ev.timeSlot}${ev.hallName ? ` • ${ev.hallName}` : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEventDetail(ev);
                            }}
                            style={{
                              padding: "0.12rem 0.35rem",
                              borderRadius: "4px",
                              backgroundColor: colorConfig.bg,
                              border: `1px solid ${colorConfig.border}`,
                              color: colorConfig.text,
                              fontSize: "0.68rem",
                              fontWeight: 600,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              flexShrink: 0,
                            }}
                          >
                            {ev.title}
                          </div>
                        );
                      })}
                      {dayEvents.length > 2 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDayModal(dayNum);
                          }}
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            textAlign: "left",
                            fontSize: "0.65rem",
                            fontWeight: 600,
                            color: "#b45309",
                            cursor: "pointer",
                          }}
                        >
                          +{dayEvents.length - 2} more
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Mobile Cell Content */}
                  <div className="kalki-events-day-mobile-only">
                    <span
                      style={{
                        width: "24px",
                        height: "24px",
                        borderRadius: "50%",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "0.78rem",
                        fontWeight: isToday || isSunday || isMobileSelected ? 700 : 500,
                        backgroundColor: isMobileSelected ? "#d97706" : isToday ? "#fef3c7" : "transparent",
                        color: isMobileSelected ? "#ffffff" : isToday ? "#b45309" : isSunday ? "#dc2626" : "#18181b",
                      }}
                    >
                      {dayNum}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "2px", minHeight: "8px", flexWrap: "wrap" }}>
                      {tamilDay?.isMuhurtham && (
                        <span
                          title="Muhurtham"
                          style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "50%",
                            backgroundColor: "#eab308",
                          }}
                        />
                      )}
                      {dayEvents.slice(0, 3).map((ev) => {
                        const colorConfig = STATUS_COLORS[ev.status] || STATUS_COLORS.ENQUIRY;
                        return (
                          <span
                            key={ev.id}
                            style={{
                              width: "6px",
                              height: "6px",
                              borderRadius: "50%",
                              backgroundColor: colorConfig.text,
                            }}
                          />
                        );
                      })}
                      {dayEvents.length > 3 && (
                        <span style={{ fontSize: "0.55rem", fontWeight: 700, color: "#71717a" }}>+</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Trailing empty cells to complete the last week row */}
            {Array.from({ length: trailingEmptyCells }).map((_, idx) => (
              <div key={`empty-end-${idx}`} className="kalki-events-day-cell--empty" />
            ))}
          </div>

          {/* Mobile Selected Day Agenda */}
          {(() => {
            const safeDay = Math.min(selectedMobileDay, daysInMonth);
            const selectedDateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
            const selectedDayEvents = eventsByDay.get(safeDay) || [];
            const selectedDayTamil = tamilDaysMap.get(selectedDateStr);
            const selectedDateObj = new Date(year, month, safeDay);
            const formattedSelectedDate = selectedDateObj.toLocaleDateString("en-IN", {
              weekday: "short",
              day: "numeric",
              month: "short",
              year: "numeric",
            });

            return (
              <div className="kalki-events-mobile-agenda">
                <div
                  style={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #e4e4e7",
                    borderRadius: "10px",
                    padding: "0.85rem",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      marginBottom: "0.6rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#18181b" }}>
                        {formattedSelectedDate}
                      </div>
                      {selectedDayTamil && (
                        <button
                          type="button"
                          onClick={() => setSelectedTamilDay(selectedDayTamil)}
                          style={{
                            marginTop: "0.2rem",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            fontSize: "0.72rem",
                            fontWeight: 600,
                            padding: "2px 6px",
                            borderRadius: "4px",
                            border: "none",
                            cursor: "pointer",
                            backgroundColor: "#fef3c7",
                            color: "#92400e",
                          }}
                        >
                          {selectedDayTamil.isMuhurtham && <MangalyamIcon size={11} />}
                          {TAMIL_MONTH_TA[selectedDayTamil.tamilMonth] || selectedDayTamil.tamilMonth}{" "}
                          {selectedDayTamil.tamilDay} • {selectedDayTamil.demandTier}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openNewEventModal(selectedDateStr)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.3rem",
                        padding: "0.4rem 0.75rem",
                        backgroundColor: "#18181b",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: "6px",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <Plus size={14} />
                      Book Date
                    </button>
                  </div>

                  {selectedDayEvents.length === 0 ? (
                    <div style={{ fontSize: "0.82rem", color: "#71717a", padding: "0.5rem 0" }}>
                      No events scheduled for this date. Tap &ldquo;Book Date&rdquo; to add one.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                      {selectedDayEvents.map((ev) => {
                        const colorConfig = STATUS_COLORS[ev.status] || STATUS_COLORS.ENQUIRY;
                        return (
                          <div
                            key={ev.id}
                            onClick={() => setSelectedEventDetail(ev)}
                            style={{
                              padding: "0.65rem 0.75rem",
                              borderRadius: "8px",
                              backgroundColor: colorConfig.bg,
                              border: `1px solid ${colorConfig.border}`,
                              color: colorConfig.text,
                              cursor: "pointer",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "0.5rem",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {ev.title}
                              </div>
                              <div style={{ fontSize: "0.74rem", opacity: 0.9 }}>
                                {ev.timeSlot} • {ev.hallName || "Hall TBD"} • {ev.expectedPax} Pax
                              </div>
                            </div>
                            <span
                              style={{
                                fontSize: "0.68rem",
                                fontWeight: 700,
                                padding: "0.15rem 0.45rem",
                                borderRadius: "999px",
                                border: `1px solid ${colorConfig.border}`,
                                backgroundColor: "#ffffff",
                                flexShrink: 0,
                              }}
                            >
                              {colorConfig.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* CRM Client Selection Table for Targeted Marketing */}
      {activeTab === "marketing" && (
        <div
          className="card"
          style={{
            border: "1px solid #e4e4e7",
            borderRadius: "10px",
            padding: "1.1rem",
            backgroundColor: "#ffffff",
            boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
            overflowY: "auto",
          }}
        >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "1rem",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, color: "#18181b", margin: 0 }}>
              Event Customer Marketing Hub
            </h3>
            <p style={{ fontSize: "0.82rem", color: "#71717a", margin: "0.2rem 0 0" }}>
              High-Value Event Clients tagged with <code>[&quot;HIGH_VALUE_CATERING&quot;]</code> for drip campaigns.
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              onClick={selectAllCustomers}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                padding: "0.45rem 0.85rem",
                backgroundColor: "#f4f4f5",
                border: "1px solid #d4d4d8",
                borderRadius: "6px",
                fontSize: "0.8rem",
                cursor: "pointer",
                fontWeight: 500,
              }}
            >
              {selectedCustomerIds.size === uniqueEventCustomers.length ? (
                <CheckSquare size={16} color="#059669" />
              ) : (
                <Square size={16} />
              )}
              Select All ({uniqueEventCustomers.length})
            </button>
            <button
              disabled={selectedCustomerIds.size === 0}
              onClick={() => setMarketingModalOpen(true)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                padding: "0.45rem 1rem",
                backgroundColor: selectedCustomerIds.size === 0 ? "#e4e4e7" : "#d97706",
                color: "#ffffff",
                border: "none",
                borderRadius: "6px",
                fontSize: "0.8rem",
                fontWeight: 600,
                cursor: selectedCustomerIds.size === 0 ? "not-allowed" : "pointer",
              }}
            >
              <Send size={15} />
              Launch Marketing Template ({selectedCustomerIds.size})
            </button>
          </div>
        </div>

        <div className="desktop-only" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e4e4e7", textAlign: "left", color: "#71717a" }}>
                <th style={{ padding: "0.6rem 0.5rem", width: "40px" }}></th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Customer Name</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Phone Number</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Booked Events</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>CRM Segment</th>
              </tr>
            </thead>
            <tbody>
              {uniqueEventCustomers.map((cust) => {
                const isSelected = selectedCustomerIds.has(cust.id);
                return (
                  <tr
                    key={cust.id}
                    onClick={() => toggleCustomerSelection(cust.id)}
                    style={{
                      borderBottom: "1px solid #f4f4f5",
                      backgroundColor: isSelected ? "#fefce8" : "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <td style={{ padding: "0.6rem 0.5rem", textAlign: "center" }}>
                      {isSelected ? (
                        <CheckSquare size={16} color="#d97706" />
                      ) : (
                        <Square size={16} color="#a1a1aa" />
                      )}
                    </td>
                    <td style={{ padding: "0.6rem 0.75rem", fontWeight: 600, color: "#18181b" }}>
                      {cust.name}
                    </td>
                    <td style={{ padding: "0.6rem 0.75rem", color: "#52525b" }}>{cust.phone}</td>
                    <td style={{ padding: "0.6rem 0.75rem", color: "#52525b" }}>{cust.eventsCount} Events</td>
                    <td style={{ padding: "0.6rem 0.75rem" }}>
                      <span
                        style={{
                          backgroundColor: "#fef3c7",
                          color: "#92400e",
                          fontSize: "0.72rem",
                          fontWeight: 600,
                          padding: "0.15rem 0.5rem",
                          borderRadius: "4px",
                        }}
                      >
                        HIGH_VALUE_CATERING
                      </span>
                    </td>
                  </tr>
                );
              })}
              {uniqueEventCustomers.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ padding: "2rem", textAlign: "center", color: "#a1a1aa" }}>
                    No event customers registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mobile-only">
          {uniqueEventCustomers.length === 0 ? (
            <div style={{ padding: "1.5rem", textAlign: "center", color: "#a1a1aa", fontSize: "0.85rem" }}>
              No event customers registered yet.
            </div>
          ) : (
            uniqueEventCustomers.map((cust) => {
              const isSelected = selectedCustomerIds.has(cust.id);
              return (
                <div
                  key={cust.id}
                  onClick={() => toggleCustomerSelection(cust.id)}
                  className="kalki-mobile-card"
                  style={{
                    backgroundColor: isSelected ? "#fefce8" : "#ffffff",
                    borderColor: isSelected ? "#fde047" : "#e2e8f0",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      {isSelected ? <CheckSquare size={16} color="#d97706" /> : <Square size={16} color="#a1a1aa" />}
                      <span style={{ fontWeight: 700, color: "#18181b", fontSize: "0.9rem" }}>{cust.name}</span>
                    </div>
                    <span
                      style={{
                        backgroundColor: "#fef3c7",
                        color: "#92400e",
                        fontSize: "0.68rem",
                        fontWeight: 600,
                        padding: "0.1rem 0.4rem",
                        borderRadius: "4px",
                      }}
                    >
                      {cust.eventsCount} Events
                    </span>
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "#52525b", marginTop: "0.35rem", paddingLeft: "1.5rem" }}>
                    {cust.phone}
                  </div>
                </div>
              );
            })
          )}
        </div>
        </div>
      )}

      {/* MODAL: DAY EVENTS LIST (VIEW ALL EVENTS ON A DATE) */}
      {selectedDayModal !== null && (() => {
        const modalDateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(selectedDayModal).padStart(2, "0")}`;
        const modalDayEvents = eventsByDay.get(selectedDayModal) || [];
        const modalTamilDay = tamilDaysMap.get(modalDateStr);
        const modalDateLabel = new Date(year, month, selectedDayModal).toLocaleDateString("en-IN", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        });

        return (
          <div
            onClick={() => setSelectedDayModal(null)}
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(0,0,0,0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9998,
              padding: "1rem",
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "12px",
                width: "100%",
                maxWidth: "520px",
                maxHeight: "85vh",
                display: "flex",
                flexDirection: "column",
                padding: "1.4rem",
                boxShadow: "0 20px 25px -5px rgba(0,0,0,0.12)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                  marginBottom: "1rem",
                }}
              >
                <div>
                  <h2 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#18181b", margin: 0 }}>
                    {modalDateLabel}
                  </h2>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.3rem", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "0.78rem", color: "#71717a", fontWeight: 500 }}>
                      {modalDayEvents.length} {modalDayEvents.length === 1 ? "event" : "events"} scheduled
                    </span>
                    {modalTamilDay && (
                      <button
                        type="button"
                        onClick={() => setSelectedTamilDay(modalTamilDay)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          fontSize: "0.72rem",
                          fontWeight: 600,
                          padding: "2px 6px",
                          borderRadius: "4px",
                          border: "none",
                          cursor: "pointer",
                          backgroundColor: "#fef3c7",
                          color: "#92400e",
                        }}
                      >
                        {modalTamilDay.isMuhurtham && <MangalyamIcon size={11} />}
                        {TAMIL_MONTH_TA[modalTamilDay.tamilMonth] || modalTamilDay.tamilMonth} {modalTamilDay.tamilDay}
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDayModal(null)}
                  style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer", color: "#52525b" }}
                >
                  ✕
                </button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", overflowY: "auto", paddingRight: "2px" }}>
                {modalDayEvents.length === 0 ? (
                  <div style={{ fontSize: "0.85rem", color: "#71717a", padding: "0.75rem 0" }}>
                    No active events on this date.
                  </div>
                ) : (
                  modalDayEvents.map((ev) => {
                    const colorConfig = STATUS_COLORS[ev.status] || STATUS_COLORS.ENQUIRY;
                    return (
                      <div
                        key={ev.id}
                        onClick={() => setSelectedEventDetail(ev)}
                        style={{
                          padding: "0.75rem 0.9rem",
                          borderRadius: "8px",
                          backgroundColor: colorConfig.bg,
                          border: `1px solid ${colorConfig.border}`,
                          color: colorConfig.text,
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.75rem",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: "0.92rem",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {ev.title}
                          </div>
                          <div style={{ fontSize: "0.76rem", opacity: 0.9, marginTop: "0.15rem" }}>
                            {ev.timeSlot} • {ev.hallName || "External / No Hall"} • {ev.actualPax ?? ev.expectedPax} Pax
                          </div>
                          {ev.contactName && (
                            <div style={{ fontSize: "0.72rem", opacity: 0.8, marginTop: "0.1rem" }}>
                              {ev.contactName}{ev.contactPhone ? ` (${ev.contactPhone})` : ""}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            fontSize: "0.68rem",
                            fontWeight: 700,
                            padding: "0.18rem 0.5rem",
                            borderRadius: "999px",
                            border: `1px solid ${colorConfig.border}`,
                            backgroundColor: "#ffffff",
                            flexShrink: 0,
                          }}
                        >
                          {colorConfig.label}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1rem", paddingTop: "0.85rem", borderTop: "1px solid #f4f4f5" }}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDayModal(null);
                    openNewEventModal(modalDateStr);
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    padding: "0.48rem 0.9rem",
                    backgroundColor: "#18181b",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "6px",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Plus size={15} />
                  Book Event on This Date
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: EVENT DETAILS & KUAB / INVOICE CONTROLS */}
      {selectedEventDetail && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "1rem",
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "560px",
              padding: "1.75rem",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    padding: "0.2rem 0.6rem",
                    borderRadius: "4px",
                    backgroundColor: STATUS_COLORS[selectedEventDetail.status]?.bg || "#f4f4f5",
                    color: STATUS_COLORS[selectedEventDetail.status]?.text || "#18181b",
                    border: `1px solid ${STATUS_COLORS[selectedEventDetail.status]?.border || "#e4e4e7"}`,
                  }}
                >
                  {STATUS_COLORS[selectedEventDetail.status]?.label}
                </span>
                <h2 style={{ fontSize: "1.35rem", fontWeight: 700, color: "#18181b", marginTop: "0.5rem" }}>
                  {selectedEventDetail.title}
                </h2>
              </div>
              <button
                onClick={() => setSelectedEventDetail(null)}
                style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginTop: "1rem", fontSize: "0.85rem" }}>
              <div>
                <span style={{ color: "#71717a" }}>Date & Time:</span>
                <div style={{ fontWeight: 600, color: "#18181b" }}>
                  {new Date(selectedEventDetail.eventDate).toLocaleDateString()} ({selectedEventDetail.timeSlot})
                </div>
              </div>
              <div>
                <span style={{ color: "#71717a" }}>
                  {selectedEventDetail.finalizedAt ? "Actual Pax (Finalized):" : "Tentative Pax:"}
                </span>
                <div style={{ fontWeight: 600, color: "#18181b" }}>
                  {selectedEventDetail.actualPax ?? selectedEventDetail.expectedPax} Pax
                  {selectedEventDetail.actualPax && selectedEventDetail.expectedPax !== selectedEventDetail.actualPax
                    ? ` (Tentative: ${selectedEventDetail.expectedPax})`
                    : ""}
                </div>
              </div>
              <div>
                <span style={{ color: "#71717a" }}>Venue / Hall:</span>
                <div style={{ fontWeight: 600, color: "#18181b" }}>
                  {selectedEventDetail.hallName || "External / No Hall"}
                </div>
              </div>
              <div>
                <span style={{ color: "#71717a" }}>Catering Package:</span>
                <div style={{ fontWeight: 600, color: "#18181b" }}>
                  {selectedEventDetail.comboName || "Custom Menu"}
                </div>
              </div>
            </div>

            {/* Financial Summary */}
            <div style={{ marginTop: "1.25rem", padding: "1rem", backgroundColor: "#fafafa", borderRadius: "8px", border: "1px solid #e4e4e7" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem", marginBottom: "0.35rem" }}>
                <span style={{ color: "#52525b" }}>
                  Food Cost ({selectedEventDetail.actualPax ?? selectedEventDetail.expectedPax} Pax @ ₹{Number(selectedEventDetail.pricePerPax)}
                  {!selectedEventDetail.finalizedAt ? " — Est." : ""}):
                </span>
                <strong>₹{Number(selectedEventDetail.financials?.totalFoodCost || 0).toLocaleString()}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem", marginBottom: "0.35rem" }}>
                <span style={{ color: "#52525b" }}>Hall Rent:</span>
                <strong>₹{Number(selectedEventDetail.financials?.hallRentAmount || 0).toLocaleString()}</strong>
              </div>
              {Number(selectedEventDetail.financials?.cleaningCharge || selectedEventDetail.cleaningFee || 0) > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem", marginBottom: "0.35rem" }}>
                  <span style={{ color: "#52525b" }}>Cleaning / Dining Charge:</span>
                  <strong>₹{Number(selectedEventDetail.financials?.cleaningCharge || selectedEventDetail.cleaningFee || 0).toLocaleString()}</strong>
                </div>
              )}
              {Number(selectedEventDetail.financials?.acCharge || selectedEventDetail.acCharge || 0) > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem", marginBottom: "0.35rem" }}>
                  <span style={{ color: "#52525b" }}>
                    AC Charge ({Number(selectedEventDetail.acHours || 0)} hrs @ ₹{Number(selectedEventDetail.acRatePerHour || 0)}/hr
                    {!selectedEventDetail.finalizedAt ? " — Est." : ""}):
                  </span>
                  <strong>₹{Number(selectedEventDetail.financials?.acCharge || selectedEventDetail.acCharge || 0).toLocaleString()}</strong>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "1rem", fontWeight: 700, color: "#18181b", borderTop: "1px solid #e4e4e7", paddingTop: "0.5rem" }}>
                <span>{selectedEventDetail.finalizedAt ? "Final Total:" : "Estimated Total:"}</span>
                <span>₹{Number(selectedEventDetail.financials?.grandTotal || 0).toLocaleString()}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", color: "#047857", marginTop: "0.25rem" }}>
                <span>Advance Paid:</span>
                <span>₹{Number(selectedEventDetail.financials?.advancePaid || 0).toLocaleString()}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", color: "#dc2626", marginTop: "0.25rem" }}>
                <span>Balance Due:</span>
                <span>₹{Number(selectedEventDetail.financials?.balanceDue || 0).toLocaleString()}</span>
              </div>
            </div>

            {/* Status Change Progression Buttons */}
            <div style={{ marginTop: "1.25rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#71717a", textTransform: "uppercase" }}>
                Shift Status:
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.4rem" }}>
                {Object.keys(STATUS_COLORS).map((st) => (
                  <button
                    key={st}
                    onClick={() => handleStatusChange(selectedEventDetail.id, st)}
                    style={{
                      fontSize: "0.75rem",
                      padding: "0.3rem 0.6rem",
                      borderRadius: "4px",
                      border: selectedEventDetail.status === st ? "2px solid #18181b" : "1px solid #d4d4d8",
                      backgroundColor: STATUS_COLORS[st].bg,
                      color: STATUS_COLORS[st].text,
                      cursor: "pointer",
                      fontWeight: selectedEventDetail.status === st ? 700 : 500,
                    }}
                  >
                    {STATUS_COLORS[st].label}
                  </button>
                ))}
              </div>
            </div>

            {/* B2B Sales Invoice Generation */}
            <div style={{ marginTop: "1.5rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <button
                onClick={() => {
                  setSelectedEventDetail(null);
                  openEditEventModal(selectedEventDetail);
                }}
                style={{
                  padding: "0.55rem 1rem",
                  backgroundColor: "#f4f4f5",
                  border: "none",
                  borderRadius: "6px",
                  fontSize: "0.85rem",
                  cursor: "pointer",
                }}
              >
                Edit Details
              </button>

              {selectedEventDetail.financials?.invoiceId ? (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <a
                    href={`/sales/invoices/all?organizationId=${selected?.organizationId || ""}&locationId=${selected?.locationId || ""}&q=${encodeURIComponent(selectedEventDetail.invoiceNumber || selectedEventDetail.title || "")}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      padding: "0.55rem 1rem",
                      backgroundColor: "#10b981",
                      color: "#ffffff",
                      textDecoration: "none",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                    }}
                  >
                    <FileText size={15} />
                    View Final Bill
                  </a>
                  <a
                    href={`/finance/sales-receivables/receipts?organizationId=${selected?.organizationId || ""}&locationId=${selected?.locationId || ""}&q=${encodeURIComponent(selectedEventDetail.receiptNumber || selectedEventDetail.invoiceNumber || selectedEventDetail.contactName || "")}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      padding: "0.55rem 1rem",
                      backgroundColor: "#3b82f6",
                      color: "#ffffff",
                      textDecoration: "none",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                    }}
                  >
                    <Receipt size={15} />
                    Finance Receipt
                  </a>
                </div>
              ) : (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  {selectedEventDetail.receiptNumber && (
                    <a
                      href={`/finance/sales-receivables/receipts?organizationId=${selected?.organizationId || ""}&locationId=${selected?.locationId || ""}&q=${encodeURIComponent(selectedEventDetail.receiptNumber)}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        padding: "0.55rem 0.9rem",
                        backgroundColor: "#3b82f6",
                        color: "#ffffff",
                        textDecoration: "none",
                        borderRadius: "6px",
                        fontSize: "0.85rem",
                        fontWeight: 600,
                      }}
                    >
                      <Receipt size={15} />
                      Advance Receipt
                    </a>
                  )}
                  <button
                    onClick={() => openFinalizeModal(selectedEventDetail)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      padding: "0.55rem 1.25rem",
                      backgroundColor: "#18181b",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <FileText size={15} />
                    Finalize Count & Generate Bill
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT EVENT FORM */}
      {modalOpen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "1rem",
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "580px",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "1.75rem",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1)",
            }}
          >
            <h3 style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: "1rem", color: "#18181b" }}>
              {editingEvent ? "Edit Event / Catering Booking" : "New Event / Catering Reservation"}
            </h3>

            <form onSubmit={handleSaveEvent} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Event Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh & Priya Wedding Reception"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "0.6rem",
                    borderRadius: "6px",
                    border: "1px solid #d4d4d8",
                    marginTop: "0.25rem",
                    fontSize: "0.9rem",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Function Type *</label>
                  <select
                    value={formFunctionType}
                    onChange={(e) => setFormFunctionType(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  >
                    {availableFunctionTypes.map((fn) => (
                      <option key={fn} value={fn}>
                        {fn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Time Slot *</label>
                  <select
                    value={formTimeSlot}
                    onChange={(e) => setFormTimeSlot(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  >
                    {availableTimeSlots.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Event Date *</label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "0.6rem",
                    borderRadius: "6px",
                    border: "1px solid #d4d4d8",
                    marginTop: "0.25rem",
                    fontSize: "0.9rem",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Tentative Count (Pax) *</label>
                  <input
                    type="number"
                    required
                    value={formExpectedPax}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setFormExpectedPax(val);
                      setFormPax(val);
                    }}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Min. Guaranteed Pax</label>
                  <input
                    type="number"
                    value={formPax}
                    onChange={(e) => setFormPax(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Venue / Hall</label>
                  <select
                    value={formHallId}
                    onChange={(e) => {
                      setFormHallId(e.target.value);
                      const hall = halls.find((h) => h.id === e.target.value);
                      if (hall) {
                        setFormHallRent(Number(hall.baseRent));
                        setFormCleaningFee(Number(hall.cleaningFee || 0));
                        setFormAcRatePerHour(Number(hall.acRatePerHour || 1500));
                      }
                    }}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  >
                    <option value="">No Hall (Outdoor / Catering Only)</option>
                    {halls.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.hallName} ({h.capacity} Pax - ₹{Number(h.baseRent)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Catering Package</label>
                  <select
                    value={formComboId}
                    onChange={(e) => {
                      setFormComboId(e.target.value);
                      const combo = combos.find((c) => c.id === e.target.value);
                      if (combo) setFormPricePerPax(Number(combo.basePricePerPax));
                    }}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  >
                    <option value="">Custom Menu</option>
                    {combos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.mealType} - ₹{Number(c.basePricePerPax)}/pax)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Contact Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="Customer Name"
                    value={formContactName}
                    onChange={(e) => setFormContactName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Contact Phone *</label>
                  <input
                    type="text"
                    required
                    placeholder="9876543210"
                    value={formContactPhone}
                    onChange={(e) => setFormContactPhone(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Booking Status *</label>
                <select
                  value={formStatus}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    setFormStatus(nextStatus);
                    if (nextStatus !== "BOOKED_PAID") {
                      setFormAdvance(0);
                    }
                  }}
                  style={{
                    width: "100%",
                    padding: "0.6rem",
                    borderRadius: "6px",
                    border: "1px solid #d4d4d8",
                    marginTop: "0.25rem",
                    fontSize: "0.9rem",
                    fontWeight: 600,
                  }}
                >
                  {Object.entries(STATUS_COLORS).map(([stKey, stObj]) => (
                    <option key={stKey} value={stKey}>
                      {stObj.label} ({stObj.badge})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Confirmed Rate / Plate (₹)</label>
                  <input
                    type="number"
                    value={formPricePerPax}
                    onChange={(e) => setFormPricePerPax(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Hall Rent (₹)</label>
                  <input
                    type="number"
                    value={formHallRent}
                    onChange={(e) => setFormHallRent(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Cleaning / Dining Charge (₹)</label>
                  <input
                    type="number"
                    value={formCleaningFee}
                    onChange={(e) => setFormCleaningFee(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>AC Rate / Hr (₹)</label>
                  <input
                    type="number"
                    value={formAcRatePerHour}
                    onChange={(e) => setFormAcRatePerHour(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.85rem", fontWeight: 600, color: "#3f3f46" }}>Est. AC Hours</label>
                  <input
                    type="number"
                    step="0.5"
                    value={formAcHours}
                    onChange={(e) => setFormAcHours(Number(e.target.value))}
                    style={{
                      width: "100%",
                      padding: "0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d4d4d8",
                      marginTop: "0.25rem",
                      fontSize: "0.9rem",
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: "0.85rem", fontWeight: 600, color: formStatus === "BOOKED_PAID" ? "#047857" : "#71717a" }}>
                  Advance Paid (₹) {formStatus === "BOOKED_PAID" ? "*" : "(Only enabled on Booked Paid Advance)"}
                </label>
                <input
                  type="number"
                  min={formStatus === "BOOKED_PAID" ? "1" : "0"}
                  required={formStatus === "BOOKED_PAID"}
                  disabled={formStatus !== "BOOKED_PAID"}
                  value={formAdvance}
                  onChange={(e) => setFormAdvance(Number(e.target.value))}
                  placeholder={formStatus === "BOOKED_PAID" ? "Enter advance amount" : "0 (Disabled)"}
                  style={{
                    width: "100%",
                    padding: "0.6rem",
                    borderRadius: "6px",
                    border: formStatus === "BOOKED_PAID" ? "2px solid #059669" : "1px solid #e4e4e7",
                    backgroundColor: formStatus === "BOOKED_PAID" ? "#ffffff" : "#f4f4f5",
                    color: formStatus === "BOOKED_PAID" ? "#0f172a" : "#a1a1aa",
                    marginTop: "0.25rem",
                    fontSize: "0.9rem",
                    fontWeight: formStatus === "BOOKED_PAID" ? 700 : 400,
                    cursor: formStatus === "BOOKED_PAID" ? "text" : "not-allowed",
                  }}
                />
              </div>

              {/* Advance Payment Mode Selector (Only shown & active when status is BOOKED_PAID) */}
              {formStatus === "BOOKED_PAID" && (
                <div
                  style={{
                    padding: "0.9rem 1rem",
                    borderRadius: "8px",
                    backgroundColor: "#f0fdf4",
                    border: "1px solid #86efac",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.5rem",
                  }}
                >
                  <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#166534" }}>
                    Advance Payment Mode & Account Routing *
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.6rem" }}>
                    <label
                      onClick={() => setFormAdvancePaymentMethod("CASH")}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        padding: "0.6rem 0.7rem",
                        borderRadius: "6px",
                        border: formAdvancePaymentMethod === "CASH" ? "2px solid #16a34a" : "1px solid #cbd5e1",
                        backgroundColor: formAdvancePaymentMethod === "CASH" ? "#dcfce7" : "#ffffff",
                        cursor: "pointer",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        color: formAdvancePaymentMethod === "CASH" ? "#14532d" : "#475569",
                      }}
                    >
                      <input
                        type="radio"
                        name="advancePaymentMethod"
                        checked={formAdvancePaymentMethod === "CASH"}
                        onChange={() => setFormAdvancePaymentMethod("CASH")}
                        style={{ cursor: "pointer", accentColor: "#16a34a" }}
                      />
                      <span>💵 Cash (1110)</span>
                    </label>

                    <label
                      onClick={() => setFormAdvancePaymentMethod("UPI")}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        padding: "0.6rem 0.7rem",
                        borderRadius: "6px",
                        border: formAdvancePaymentMethod === "UPI" ? "2px solid #2563eb" : "1px solid #cbd5e1",
                        backgroundColor: formAdvancePaymentMethod === "UPI" ? "#dbeafe" : "#ffffff",
                        cursor: "pointer",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        color: formAdvancePaymentMethod === "UPI" ? "#1e40af" : "#475569",
                      }}
                    >
                      <input
                        type="radio"
                        name="advancePaymentMethod"
                        checked={formAdvancePaymentMethod === "UPI"}
                        onChange={() => setFormAdvancePaymentMethod("UPI")}
                        style={{ cursor: "pointer", accentColor: "#2563eb" }}
                      />
                      <span>📱 UPI (1130)</span>
                    </label>

                    <label
                      onClick={() => setFormAdvancePaymentMethod("NEFT")}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        padding: "0.6rem 0.7rem",
                        borderRadius: "6px",
                        border: formAdvancePaymentMethod === "NEFT" ? "2px solid #7c3aed" : "1px solid #cbd5e1",
                        backgroundColor: formAdvancePaymentMethod === "NEFT" ? "#ede9fe" : "#ffffff",
                        cursor: "pointer",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        color: formAdvancePaymentMethod === "NEFT" ? "#5b21b6" : "#475569",
                      }}
                    >
                      <input
                        type="radio"
                        name="advancePaymentMethod"
                        checked={formAdvancePaymentMethod === "NEFT"}
                        onChange={() => setFormAdvancePaymentMethod("NEFT")}
                        style={{ cursor: "pointer", accentColor: "#7c3aed" }}
                      />
                      <span>🏦 NEFT (1130)</span>
                    </label>
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "#15803d" }}>
                    ✓ Records an Advance Receipt today (counted in Day Close) &amp; debits{" "}
                    <strong>{formAdvancePaymentMethod === "CASH" ? "1110 / Cash in Hand" : "1130 / Main Bank Account"}</strong>.
                    Final bill is generated on the function date after actual count &amp; AC hours.
                  </div>
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1rem" }}>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  style={{
                    padding: "0.6rem 1.1rem",
                    backgroundColor: "#f4f4f5",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    padding: "0.6rem 1.25rem",
                    backgroundColor: "#18181b",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                  }}
                >
                  {isSubmitting ? "Saving..." : "Save Event"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FUNCTION-DATE FINALIZATION & BILLING MODAL */}
      {finalizeModalEvent && (() => {
        const foodTotal = finActualPax * finPricePerPax;
        const grandTotal = Math.max(0, foodTotal + finHallRent + finCleaningFee + finAcCharge - finDiscount);
        const advPaid = Number(finalizeModalEvent.financials?.advancePaid || 0);
        const netBalance = Math.max(0, grandTotal - advPaid);
        const remainingAfterPay = Math.max(0, netBalance - finFinalPayment);

        return (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(0,0,0,0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 10000,
              padding: "1rem",
            }}
          >
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "12px",
                width: "100%",
                maxWidth: "580px",
                padding: "1.75rem",
                maxHeight: "92vh",
                overflowY: "auto",
                boxShadow: "0 20px 25px -5px rgba(0,0,0,0.15)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <div>
                  <h2 style={{ fontSize: "1.25rem", fontWeight: 700, color: "#18181b" }}>
                    Finalize Function &amp; Generate Bill
                  </h2>
                  <p style={{ fontSize: "0.82rem", color: "#71717a", marginTop: "0.15rem" }}>
                    {finalizeModalEvent.title} • Tentative: {finalizeModalEvent.expectedPax} Pax
                  </p>
                </div>
                <button
                  onClick={() => setFinalizeModalEvent(null)}
                  style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleFinalizeAndBill} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.85rem" }}>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#18181b" }}>
                      Actual Plate Count (Final Pax) *
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={finActualPax}
                      onChange={(e) => setFinActualPax(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "2px solid #18181b",
                        marginTop: "0.25rem",
                        fontSize: "0.95rem",
                        fontWeight: 700,
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>
                      Locked Rate / Plate (₹)
                    </label>
                    <input
                      type="number"
                      value={finPricePerPax}
                      onChange={(e) => setFinPricePerPax(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.85rem" }}>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>Hall Rent (₹)</label>
                    <input
                      type="number"
                      value={finHallRent}
                      onChange={(e) => setFinHallRent(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>Cleaning / Dining Charge (₹)</label>
                    <input
                      type="number"
                      value={finCleaningFee}
                      onChange={(e) => setFinCleaningFee(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>AC Rate / Hr (₹)</label>
                    <input
                      type="number"
                      value={finAcRatePerHour}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        setFinAcRatePerHour(r);
                        setFinAcCharge(r * finAcHours);
                      }}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#18181b" }}>Actual AC Hours *</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={finAcHours}
                      onChange={(e) => {
                        const h = Number(e.target.value);
                        setFinAcHours(h);
                        setFinAcCharge(finAcRatePerHour * h);
                      }}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "2px solid #2563eb",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                        fontWeight: 700,
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>Final AC Charge (₹)</label>
                    <input
                      type="number"
                      value={finAcCharge}
                      onChange={(e) => setFinAcCharge(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>Discount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={finDiscount}
                      onChange={(e) => setFinDiscount(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#047857" }}>Collect Balance Now (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={finFinalPayment}
                      onChange={(e) => setFinFinalPayment(Number(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #059669",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "#3f3f46" }}>Payment Mode</label>
                    <select
                      value={finFinalPaymentMethod}
                      onChange={(e) => setFinFinalPaymentMethod(e.target.value as "CASH" | "UPI" | "NEFT")}
                      style={{
                        width: "100%",
                        padding: "0.55rem",
                        borderRadius: "6px",
                        border: "1px solid #d4d4d8",
                        marginTop: "0.25rem",
                        fontSize: "0.9rem",
                      }}
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="NEFT">NEFT / Bank</option>
                    </select>
                  </div>
                </div>

                {/* Live Summary Box */}
                <div style={{ padding: "0.9rem 1rem", backgroundColor: "#fafafa", borderRadius: "8px", border: "1px solid #e4e4e7", fontSize: "0.85rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.25rem" }}>
                    <span>Food ({finActualPax} × ₹{finPricePerPax}):</span>
                    <strong>₹{foodTotal.toLocaleString("en-IN")}</strong>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.25rem" }}>
                    <span>Hall Rent + Cleaning + AC:</span>
                    <strong>₹{(finHallRent + finCleaningFee + finAcCharge).toLocaleString("en-IN")}</strong>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: "0.95rem", borderTop: "1px solid #e4e4e7", paddingTop: "0.35rem", marginTop: "0.35rem" }}>
                    <span>Final Bill Total:</span>
                    <span>₹{grandTotal.toLocaleString("en-IN")}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#047857", marginTop: "0.2rem" }}>
                    <span>Less: Advance Already Paid:</span>
                    <span>- ₹{advPaid.toLocaleString("en-IN")}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#dc2626", fontWeight: 700, marginTop: "0.2rem" }}>
                    <span>Balance Due After Settlement:</span>
                    <span>₹{remainingAfterPay.toLocaleString("en-IN")}</span>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.5rem" }}>
                  <button
                    type="button"
                    onClick={() => setFinalizeModalEvent(null)}
                    style={{
                      padding: "0.6rem 1.1rem",
                      backgroundColor: "#f4f4f5",
                      border: "none",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontSize: "0.85rem",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    style={{
                      padding: "0.6rem 1.25rem",
                      backgroundColor: "#18181b",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                    }}
                  >
                    {isSubmitting ? "Generating Final Bill..." : "Confirm & Generate Final Bill"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MARKETING HANDOFF AUDIENCE SELECTOR MODAL */}
      {marketingModalOpen && selected?.organizationId && (
        <AudienceSelectorModal
          organizationId={selected.organizationId}
          locationId={selected.locationId}
          targetEntityType="CUSTOMER"
          entityIds={Array.from(selectedCustomerIds)}
          displayData={displayAudienceItems}
          defaultTemplateName="Catering & Event Special Offer"
          onClose={() => setMarketingModalOpen(false)}
        />
      )}

      <TamilDateDetailDrawer
        day={selectedTamilDay}
        onClose={() => setSelectedTamilDay(null)}
        onUpdated={(updated) => {
          setSelectedTamilDay(updated);
          setTamilDaysMap((prev) => {
            const next = new Map(prev);
            next.set(updated.gregorianDate, updated);
            return next;
          });
        }}
      />
    </div>
  );
}
