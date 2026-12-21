"use server";

import { db } from "@/db";
import {
  events,
  eventConfigurations,
  cateringCombos,
  comboPricingTiers,
  eventFinancials,
  salesChannels,
  salesInvoices,
  salesInvoiceLines,
  customers,
  crmCustomerProfiles,
  crmLeads,
  salesReceipts,
  salesReceiptAllocations,
  journalEntries,
  journalLineItems,
  accounts,
} from "@/db/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { emitEvent } from "@/domains/kuab/service";
import { sendWhatsAppTextMessage } from "@/lib/whatsapp";

// Helper: Ensure B2B Catering or Hall Booking Sales Channel exists
export async function getOrCreateCateringSalesChannel(organizationId: string, locationId?: string) {
  const existing = await db
    .select()
    .from(salesChannels)
    .where(
      and(
        eq(salesChannels.organizationId, organizationId),
        eq(salesChannels.name, "B2B Catering / Hall Booking")
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const [created] = await db
    .insert(salesChannels)
    .values({
      organizationId,
      locationId: locationId || null,
      name: "B2B Catering / Hall Booking",
      type: "B2B",
      fulfillmentType: "SCHEDULED",
      requiresDispatch: false,
      isActive: true,
    })
    .returning();

  return created;
}

/**
 * Maps an event status to the corresponding CRM B2B Lead Stage:
 * ENQUIRY -> NEW_ENQUIRY
 * LIKELY -> CONTACTED
 * CONFIRMED_NO_ADVANCE -> QUOTE_SENT
 * BOOKED_PAID -> WON
 * AT_RISK -> CONTACTED
 * CANCELLED -> LOST
 * COMPLETED / COMPLETED_PENDING -> WON
 */
export async function mapEventStatusToLeadStage(eventStatus: string): Promise<string> {
  switch (eventStatus) {
    case "ENQUIRY":
      return "NEW_ENQUIRY";
    case "LIKELY":
      return "CONTACTED";
    case "CONFIRMED_NO_ADVANCE":
      return "QUOTE_SENT";
    case "BOOKED_PAID":
    case "COMPLETED":
    case "COMPLETED_PENDING":
      return "WON";
    case "AT_RISK":
      return "CONTACTED";
    case "CANCELLED":
      return "LOST";
    default:
      return "NEW_ENQUIRY";
  }
}

/**
 * Creates or synchronizes a corresponding CRM B2B Catering Lead for every event.
 */
export async function syncEventToCrmLead(params: {
  eventId: string;
  leadId?: string | null;
  organizationId: string;
  locationId: string;
  customerId?: string | null;
  title: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
  eventDate: Date;
  estimatedValue: number;
  eventStatus: string;
  notes?: string | null;
}): Promise<string | null> {
  const {
    eventId,
    leadId,
    organizationId,
    locationId,
    customerId,
    title,
    contactName,
    contactPhone,
    contactEmail,
    eventDate,
    estimatedValue,
    eventStatus,
    notes,
  } = params;

  const stage = await mapEventStatusToLeadStage(eventStatus);

  if (leadId) {
    // Update existing linked lead
    await db
      .update(crmLeads)
      .set({
        title,
        customerId: customerId || null,
        contactName,
        contactPhone,
        contactEmail: contactEmail || null,
        estimatedValue: estimatedValue.toFixed(2),
        eventDate,
        stage,
        notes: notes || null,
        updatedAt: new Date(),
      })
      .where(eq(crmLeads.id, leadId));
    return leadId;
  }

  // Check if a lead already exists for this title / event
  const [existingLead] = await db
    .select()
    .from(crmLeads)
    .where(
      and(
        eq(crmLeads.organizationId, organizationId),
        eq(crmLeads.contactPhone, contactPhone),
        eq(crmLeads.title, title)
      )
    )
    .limit(1);

  if (existingLead) {
    await db
      .update(crmLeads)
      .set({
        customerId: customerId || existingLead.customerId,
        stage,
        estimatedValue: estimatedValue.toFixed(2),
        eventDate,
        updatedAt: new Date(),
      })
      .where(eq(crmLeads.id, existingLead.id));

    // Link back to event
    await db.update(events).set({ leadId: existingLead.id }).where(eq(events.id, eventId));
    return existingLead.id;
  }

  // Create new CRM Lead in B2B / Catering pipeline
  const [createdLead] = await db
    .insert(crmLeads)
    .values({
      organizationId,
      locationId: locationId || null,
      customerId: customerId || null,
      title: title.trim(),
      leadType: "CATERING",
      contactName: contactName.trim(),
      contactPhone: contactPhone.trim(),
      contactEmail: contactEmail?.trim() || null,
      estimatedValue: estimatedValue.toFixed(2),
      eventDate,
      stage,
      notes: notes?.trim() || `Auto-linked from Events & Catering booking: ${title}`,
    })
    .returning();

  // Link lead ID back to event
  await db.update(events).set({ leadId: createdLead.id }).where(eq(events.id, eventId));
  return createdLead.id;
}

// ----------------------------------------------------
// 1. EVENT CONFIGURATIONS (Halls, Combos, Tiers)
// ----------------------------------------------------

export async function getEventConfigurations(organizationId: string, locationId: string) {
  const halls = await db
    .select()
    .from(eventConfigurations)
    .where(
      and(
        eq(eventConfigurations.organizationId, organizationId),
        eq(eventConfigurations.locationId, locationId)
      )
    )
    .orderBy(desc(eventConfigurations.createdAt));

  const combos = await db
    .select()
    .from(cateringCombos)
    .where(
      and(
        eq(cateringCombos.organizationId, organizationId),
        eq(cateringCombos.locationId, locationId)
      )
    )
    .orderBy(desc(cateringCombos.createdAt));

  const tiers = await db
    .select()
    .from(comboPricingTiers)
    .orderBy(comboPricingTiers.minPax);

  return { halls, combos, tiers };
}

export async function upsertHallConfiguration(params: {
  id?: string;
  organizationId: string;
  locationId: string;
  hallName: string;
  capacity: number;
  timeSlots: string[];
  functionTypes: string[];
  baseRent: number;
  cleaningFee: number;
  cautionDeposit: number;
}) {
  if (params.id) {
    await db
      .update(eventConfigurations)
      .set({
        hallName: params.hallName,
        capacity: params.capacity,
        timeSlots: params.timeSlots,
        functionTypes: params.functionTypes,
        baseRent: params.baseRent.toString(),
        cleaningFee: params.cleaningFee.toString(),
        cautionDeposit: params.cautionDeposit.toString(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(eventConfigurations.id, params.id),
          eq(eventConfigurations.organizationId, params.organizationId),
          eq(eventConfigurations.locationId, params.locationId)
        )
      );
  } else {
    await db.insert(eventConfigurations).values({
      organizationId: params.organizationId,
      locationId: params.locationId,
      hallName: params.hallName,
      capacity: params.capacity,
      timeSlots: params.timeSlots,
      functionTypes: params.functionTypes,
      baseRent: params.baseRent.toString(),
      cleaningFee: params.cleaningFee.toString(),
      cautionDeposit: params.cautionDeposit.toString(),
    });
  }

  revalidatePath("/settings/events");
  revalidatePath("/events");
  return { success: true };
}

export async function upsertCateringCombo(params: {
  id?: string;
  organizationId: string;
  locationId: string;
  name: string;
  mealType: string;
  description?: string;
  menuItems: string[];
  basePricePerPax: number;
  tiers?: { minPax: number; maxPax?: number | null; pricePerPax: number }[];
}) {
  let comboId = params.id;

  if (comboId) {
    await db
      .update(cateringCombos)
      .set({
        name: params.name,
        mealType: params.mealType,
        description: params.description || null,
        menuItems: params.menuItems,
        basePricePerPax: params.basePricePerPax.toString(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(cateringCombos.id, comboId),
          eq(cateringCombos.organizationId, params.organizationId),
          eq(cateringCombos.locationId, params.locationId)
        )
      );

    // Replace pricing tiers
    if (params.tiers) {
      await db.delete(comboPricingTiers).where(eq(comboPricingTiers.comboId, comboId));
    }
  } else {
    const [created] = await db
      .insert(cateringCombos)
      .values({
        organizationId: params.organizationId,
        locationId: params.locationId,
        name: params.name,
        mealType: params.mealType,
        description: params.description || null,
        menuItems: params.menuItems,
        basePricePerPax: params.basePricePerPax.toString(),
      })
      .returning();
    comboId = created.id;
  }

  if (params.tiers && params.tiers.length > 0 && comboId) {
    for (const t of params.tiers) {
      await db.insert(comboPricingTiers).values({
        comboId,
        minPax: t.minPax,
        maxPax: t.maxPax ?? null,
        pricePerPax: t.pricePerPax.toString(),
      });
    }
  }

  revalidatePath("/settings/events");
  revalidatePath("/events");
  return { success: true, comboId };
}

export async function deleteHallConfiguration(params: {
  id: string;
  organizationId: string;
  locationId: string;
}) {
  await db
    .delete(eventConfigurations)
    .where(
      and(
        eq(eventConfigurations.id, params.id),
        eq(eventConfigurations.organizationId, params.organizationId),
        eq(eventConfigurations.locationId, params.locationId)
      )
    );

  revalidatePath("/settings/events");
  revalidatePath("/events");
  return { success: true };
}

export async function deleteCateringCombo(params: {
  id: string;
  organizationId: string;
  locationId: string;
}) {
  await db
    .delete(cateringCombos)
    .where(
      and(
        eq(cateringCombos.id, params.id),
        eq(cateringCombos.organizationId, params.organizationId),
        eq(cateringCombos.locationId, params.locationId)
      )
    );

  revalidatePath("/settings/events");
  revalidatePath("/events");
  return { success: true };
}

// ----------------------------------------------------
// 2. EVENTS CRUD & WORKFLOW
// ----------------------------------------------------

export async function getEvents(organizationId: string, locationId: string) {
  const query = db
    .select({
      event: events,
      hall: eventConfigurations,
      combo: cateringCombos,
      financials: eventFinancials,
      customer: customers,
      invoice: salesInvoices,
      receipt: salesReceipts,
    })
    .from(events)
    .leftJoin(eventConfigurations, eq(events.hallId, eventConfigurations.id))
    .leftJoin(cateringCombos, eq(events.comboId, cateringCombos.id))
    .leftJoin(eventFinancials, eq(events.id, eventFinancials.eventId))
    .leftJoin(customers, eq(events.customerId, customers.id))
    .leftJoin(salesInvoices, eq(eventFinancials.invoiceId, salesInvoices.id))
    .leftJoin(salesReceiptAllocations, eq(salesInvoices.id, salesReceiptAllocations.invoiceId))
    .leftJoin(salesReceipts, eq(salesReceiptAllocations.receiptId, salesReceipts.id))
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.locationId, locationId)
      )
    )
    .orderBy(events.eventDate);

  const results = await query;
  return results;
}

export async function upsertEvent(params: {
  id?: string;
  organizationId: string;
  locationId: string;
  title: string;
  functionType: string;
  eventDate: string; // ISO
  timeSlot: string;
  guaranteedPax: number;
  expectedPax: number;
  hallId?: string | null;
  comboId?: string | null;
  pricePerPax?: number;
  hallRent?: number;
  cleaningFee?: number;
  acRatePerHour?: number;
  acHours?: number;
  acCharge?: number;
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  specialInstructions?: string;
  dietaryRestrictions?: string;
  notes?: string;
  status?: string;
  // Financial inputs
  advancePaid?: number;
  advancePaymentMethod?: "CASH" | "UPI" | "NEFT" | string;
  discountAmount?: number;
}) {
  const tentativePax = params.expectedPax || params.guaranteedPax || 50;
  const pax = params.guaranteedPax || tentativePax;
  let pPerPax = params.pricePerPax || 0;
  let hRent = params.hallRent ?? 0;
  let cFee = params.cleaningFee ?? 0;
  let acRate = params.acRatePerHour ?? 0;
  const acHoursVal = params.acHours ?? 0;

  // Auto-resolve combo pricing tier if comboId specified and pricePerPax not manually set
  if (params.comboId && (!pPerPax || pPerPax === 0)) {
    const tiers = await db
      .select()
      .from(comboPricingTiers)
      .where(eq(comboPricingTiers.comboId, params.comboId))
      .orderBy(comboPricingTiers.minPax);

    let matchedTier = null;
    for (const tier of tiers) {
      if (pax >= tier.minPax && (tier.maxPax === null || pax <= tier.maxPax)) {
        matchedTier = tier;
        break;
      }
    }

    if (matchedTier) {
      pPerPax = Number(matchedTier.pricePerPax);
    } else {
      const [combo] = await db
        .select()
        .from(cateringCombos)
        .where(eq(cateringCombos.id, params.comboId))
        .limit(1);
      if (combo) pPerPax = Number(combo.basePricePerPax);
    }
  }

  // Auto-resolve hall rent, cleaning fee, and AC rate if hallId specified and not manually set
  if (params.hallId) {
    const [hall] = await db
      .select()
      .from(eventConfigurations)
      .where(eq(eventConfigurations.id, params.hallId))
      .limit(1);
    if (hall) {
      if (!hRent || hRent === 0) hRent = Number(hall.baseRent);
      if (params.cleaningFee === undefined) cFee = Number(hall.cleaningFee);
      if (params.acRatePerHour === undefined) acRate = Number(hall.acRatePerHour);
    }
  }
  const acChargeVal = params.acCharge !== undefined ? params.acCharge : acHoursVal * acRate;

  // 1. Customer Handoff & Tagging (CRM integration)
  let customerId: string | null = null;
  if (params.contactPhone) {
    const [existingCustomer] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, params.organizationId),
          eq(customers.phone, params.contactPhone.trim())
        )
      )
      .limit(1);

    if (existingCustomer) {
      customerId = existingCustomer.id;
    } else {
      const [newCustomer] = await db
        .insert(customers)
        .values({
          organizationId: params.organizationId,
          name: params.contactName,
          phone: params.contactPhone.trim(),
          email: params.contactEmail || null,
        })
        .returning();
      customerId = newCustomer.id;
    }

    // Ensure customer has CRM Profile with tag ["HIGH_VALUE_CATERING"]
    if (customerId) {
      const [crmProfile] = await db
        .select()
        .from(crmCustomerProfiles)
        .where(eq(crmCustomerProfiles.customerId, customerId))
        .limit(1);

      if (crmProfile) {
        const currentTags: string[] = Array.isArray(crmProfile.tags) ? (crmProfile.tags as string[]) : [];
        if (!currentTags.includes("HIGH_VALUE_CATERING")) {
          await db
            .update(crmCustomerProfiles)
            .set({
              tags: [...currentTags, "HIGH_VALUE_CATERING"],
              updatedAt: new Date(),
            })
            .where(eq(crmCustomerProfiles.id, crmProfile.id));
        }
      } else {
        await db.insert(crmCustomerProfiles).values({
          organizationId: params.organizationId,
          customerId,
          tags: ["HIGH_VALUE_CATERING"],
          rfmSegment: "NEW",
          lifecycleStage: "NEW",
          priorityScore: 80, // High-value prospect
        });
      }
    }
  }

  const foodCost = tentativePax * pPerPax;
  const additionalChargesVal = cFee + acChargeVal;
  const grandTotal = Math.max(0, foodCost + hRent + additionalChargesVal - (params.discountAmount || 0));
  const advance = params.advancePaid || 0;
  const balance = Math.max(0, grandTotal - advance);
  const paymentStatus = advance >= grandTotal && grandTotal > 0 ? "PAID" : advance > 0 ? "PARTIAL" : "UNPAID";

  let eventId = params.id;
  const initialStatus = params.status || (advance > 0 ? "BOOKED_PAID" : "ENQUIRY");

  if (eventId) {
    await db
      .update(events)
      .set({
        title: params.title,
        functionType: params.functionType,
        eventDate: new Date(params.eventDate),
        timeSlot: params.timeSlot,
        guaranteedPax: pax,
        expectedPax: tentativePax,
        hallId: params.hallId || null,
        comboId: params.comboId || null,
        pricePerPax: pPerPax.toString(),
        hallRent: hRent.toString(),
        cleaningFee: cFee.toFixed(2),
        acRatePerHour: acRate.toFixed(2),
        acHours: acHoursVal.toFixed(2),
        acCharge: acChargeVal.toFixed(2),
        contactName: params.contactName,
        contactPhone: params.contactPhone,
        contactEmail: params.contactEmail || null,
        specialInstructions: params.specialInstructions || null,
        dietaryRestrictions: params.dietaryRestrictions || null,
        notes: params.notes || null,
        customerId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(events.id, eventId),
          eq(events.organizationId, params.organizationId),
          eq(events.locationId, params.locationId)
        )
      );

    // Update financials
    await db
      .update(eventFinancials)
      .set({
        totalFoodCost: foodCost.toString(),
        hallRentAmount: hRent.toString(),
        cleaningCharge: cFee.toFixed(2),
        acCharge: acChargeVal.toFixed(2),
        additionalCharges: additionalChargesVal.toFixed(2),
        discountAmount: (params.discountAmount || 0).toString(),
        grandTotal: grandTotal.toString(),
        advancePaid: advance.toString(),
        balanceDue: balance.toString(),
        paymentStatus,
        updatedAt: new Date(),
      })
      .where(eq(eventFinancials.eventId, eventId));
  } else {
    const [newEvent] = await db
      .insert(events)
      .values({
        organizationId: params.organizationId,
        locationId: params.locationId,
        customerId,
        hallId: params.hallId || null,
        comboId: params.comboId || null,
        title: params.title,
        functionType: params.functionType,
        eventDate: new Date(params.eventDate),
        timeSlot: params.timeSlot,
        guaranteedPax: pax,
        expectedPax: tentativePax,
        pricePerPax: pPerPax.toString(),
        hallRent: hRent.toString(),
        cleaningFee: cFee.toFixed(2),
        acRatePerHour: acRate.toFixed(2),
        acHours: acHoursVal.toFixed(2),
        acCharge: acChargeVal.toFixed(2),
        status: initialStatus,
        contactName: params.contactName,
        contactPhone: params.contactPhone,
        contactEmail: params.contactEmail || null,
        specialInstructions: params.specialInstructions || null,
        dietaryRestrictions: params.dietaryRestrictions || null,
        notes: params.notes || null,
      })
      .returning();

    eventId = newEvent.id;

    // Insert financials
    await db.insert(eventFinancials).values({
      organizationId: params.organizationId,
      eventId,
      totalFoodCost: foodCost.toString(),
      hallRentAmount: hRent.toString(),
      cleaningCharge: cFee.toFixed(2),
      acCharge: acChargeVal.toFixed(2),
      additionalCharges: additionalChargesVal.toFixed(2),
      discountAmount: (params.discountAmount || 0).toString(),
      grandTotal: grandTotal.toString(),
      advancePaid: advance.toString(),
      balanceDue: balance.toString(),
      paymentStatus,
    });

    // WhatsApp Auto-Responder (Phase 2): When logged as ENQUIRY
    if (initialStatus === "ENQUIRY" && params.contactPhone) {
      try {
        const welcomeMessage = `Namaste ${params.contactName}! 🙏\n\nThank you for inquiring with Kalki Events & Catering for your ${params.functionType.toLowerCase()} on ${new Date(params.eventDate).toLocaleDateString()}.\n\nWe have received your requirement for ${pax} guests. Our banquet and catering event coordinators are reviewing your date. Here is our menu catalog & catering packages: https://kalki.menu/catering\n\nFor instant queries, feel free to reply directly to this message.`;
        await sendWhatsAppTextMessage(params.contactPhone, welcomeMessage, params.organizationId);
      } catch (waErr) {
        console.error("[Events Auto-Responder Error]:", waErr);
      }
    }
  }

  // Synchronize / Link with CRM B2B & Catering Sub-module
  try {
    const existingEvt = eventId
      ? (await db.select({ leadId: events.leadId }).from(events).where(eq(events.id, eventId)).limit(1))[0]
      : null;

    await syncEventToCrmLead({
      eventId,
      leadId: existingEvt?.leadId || null,
      organizationId: params.organizationId,
      locationId: params.locationId,
      customerId,
      title: `${params.title} (${pax} Pax)`,
      contactName: params.contactName,
      contactPhone: params.contactPhone,
      contactEmail: params.contactEmail,
      eventDate: new Date(params.eventDate),
      estimatedValue: grandTotal,
      eventStatus: initialStatus,
      notes: params.notes || `Function: ${params.functionType} | Slot: ${params.timeSlot}`,
    });
  } catch (syncErr) {
    console.error("[Events-CRM-Sync Error]:", syncErr);
  }

  // If status is CONFIRMED_NO_ADVANCE or BOOKED_PAID, trigger KUAB Event Bus handshake
  if (initialStatus === "CONFIRMED_NO_ADVANCE" || initialStatus === "BOOKED_PAID") {
    await updateEventStatus({
      eventId,
      organizationId: params.organizationId,
      locationId: params.locationId,
      newStatus: initialStatus,
    });
  }

  // Industry-Standard Advance Receipt Handshake:
  // At booking time, record the Advance Receipt & GL entry (Cash/UPI/NEFT) WITHOUT generating a premature Final Sales Invoice.
  // The Final Sales Invoice is generated on the function date once actual plate count & AC hours are finalized.
  if (advance > 0) {
    try {
      await recordEventAdvanceReceipt({
        eventId,
        organizationId: params.organizationId,
        locationId: params.locationId,
        userId: "00000000-0000-0000-0000-000000000000",
        amount: advance,
        paymentMethod: params.advancePaymentMethod || "CASH",
      });
    } catch (advErr) {
      console.error("[upsertEvent Advance Receipt Error]:", advErr);
    }
  }

  try {
    revalidatePath("/events");
    revalidatePath("/crm/leads");
    revalidatePath("/sales/invoices");
    revalidatePath("/finance/sales-receivables/receipts");
    revalidatePath("/finance/sales-receivables/invoices");
  } catch {
    // Graceful fallback when invoked outside Next.js request context (e.g. standalone scripts/tests)
  }
  return { success: true, eventId };
}

// ----------------------------------------------------
// 3. KUAB EVENT BUS HANDSHAKE & STATUS TRANSITIONS
// ----------------------------------------------------

export async function updateEventStatus(params: {
  eventId: string;
  organizationId: string;
  locationId: string;
  newStatus: string;
}) {
  const { eventId, organizationId, locationId, newStatus } = params;

  const [event] = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizationId, organizationId),
        eq(events.locationId, locationId)
      )
    )
    .limit(1);

  if (!event) return { success: false, error: "Event not found" };

  const isConfirmedTransition =
    (newStatus === "CONFIRMED_NO_ADVANCE" || newStatus === "BOOKED_PAID") &&
    !event.confirmedAt;

  await db
    .update(events)
    .set({
      status: newStatus,
      confirmedAt: isConfirmedTransition ? new Date() : event.confirmedAt,
      updatedAt: new Date(),
    })
    .where(eq(events.id, eventId));

  // Sync updated status to linked CRM Lead
  const targetLeadStage = await mapEventStatusToLeadStage(newStatus);
  try {
    if (event.leadId) {
      await db
        .update(crmLeads)
        .set({
          stage: targetLeadStage,
          updatedAt: new Date(),
        })
        .where(eq(crmLeads.id, event.leadId));
    } else {
      // If lead was not linked yet, find or create
      await syncEventToCrmLead({
        eventId: event.id,
        organizationId: event.organizationId,
        locationId: event.locationId,
        customerId: event.customerId,
        title: `${event.title} (${event.guaranteedPax} Pax)`,
        contactName: event.contactName,
        contactPhone: event.contactPhone,
        contactEmail: event.contactEmail,
        eventDate: event.eventDate,
        estimatedValue: Number(event.pricePerPax || 0) * event.guaranteedPax + Number(event.hallRent || 0),
        eventStatus: newStatus,
        notes: event.notes,
      });
    }
  } catch (crmErr) {
    console.error("[updateEventStatus CRM Sync Error]:", crmErr);
  }

  // KUAB Handshake: Trigger Kitchen & Purchasing Tasks if transitioning to Confirmed
  if (isConfirmedTransition) {
    await emitEvent({
      organizationId,
      eventType: "EVENT_CONFIRMED",
      sourceModule: "EVENTS_CATERING",
      payload: {
        organizationId,
        locationId,
        eventId,
        eventTitle: event.title,
        eventDate: event.eventDate,
        guaranteedPax: event.guaranteedPax,
        contactName: event.contactName,
        contactPhone: event.contactPhone,
      },
    });
  }

  try {
    revalidatePath("/events");
    revalidatePath("/crm/leads");
  } catch {
    // Graceful fallback
  }
  return { success: true, newStatus };
}

// ----------------------------------------------------
// 4. FINANCIAL HANDSHAKE (Industry-Standard Two-Stage)
// ----------------------------------------------------

async function ensureEventCustomer(event: typeof events.$inferSelect): Promise<string> {
  if (event.customerId) return event.customerId;
  const [c] = await db
    .insert(customers)
    .values({
      organizationId: event.organizationId,
      name: event.contactName,
      phone: event.contactPhone,
      email: event.contactEmail || null,
    })
    .returning();
  await db.update(events).set({ customerId: c.id }).where(eq(events.id, event.id));
  return c.id;
}

function normalizeEventPaymentMethod(method?: string): "CASH" | "UPI" | "NEFT" {
  const upper = String(method || "CASH").toUpperCase();
  if (upper === "UPI") return "UPI";
  if (upper === "NEFT" || upper === "BANK" || upper === "BANK_TRANSFER") return "NEFT";
  return "CASH";
}

async function createEventReceiptAndJournal(params: {
  organizationId: string;
  locationId: string;
  customerId: string;
  userId: string;
  amount: number;
  paymentMethod: string;
  referenceNumber: string;
  notes: string;
  narration: string;
}) {
  const normalizedPaymentMethod = normalizeEventPaymentMethod(params.paymentMethod);
  const isBankOrDigital = normalizedPaymentMethod === "UPI" || normalizedPaymentMethod === "NEFT";
  const receiptNumber = `REC-EVT-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

  const [receipt] = await db
    .insert(salesReceipts)
    .values({
      organizationId: params.organizationId,
      locationId: params.locationId,
      customerId: params.customerId,
      receiptNumber,
      receiptDate: new Date(),
      amount: params.amount.toFixed(2),
      paymentMethod: normalizedPaymentMethod,
      referenceNumber: params.referenceNumber,
      notes: params.notes,
    })
    .returning();

  const allAccounts = await db
    .select()
    .from(accounts)
    .where(eq(accounts.organizationId, params.organizationId));

  // Industry standard: Credit "Advance from Customers" (liability) if configured, else fallback to Accounts Receivable
  const creditAccount =
    allAccounts.find(
      (a) =>
        a.controlAccountType === "CUSTOMER_ADVANCE" ||
        a.name.toLowerCase().includes("advance from customer") ||
        a.name.toLowerCase().includes("customer advance")
    ) ||
    allAccounts.find(
      (a) =>
        a.controlAccountType === "ACCOUNTS_RECEIVABLE" ||
        a.controlAccountType === "CUSTOMER_RECEIVABLE" ||
        a.code === "1210" ||
        a.code === "AR-CTRL" ||
        a.name.toLowerCase().includes("accounts receivable")
    );

  const debitAccount = isBankOrDigital
    ? allAccounts.find(
        (a) =>
          a.code === "1130" ||
          a.code === "BANK-001" ||
          a.name.toLowerCase().includes("bank") ||
          a.name.toLowerCase().includes("upi")
      ) || allAccounts.find((a) => a.controlAccountType === "CASH_AND_BANK")
    : allAccounts.find(
        (a) =>
          a.code === "1110" ||
          a.code === "CASH-001" ||
          a.name.toLowerCase().includes("cash in hand") ||
          a.controlAccountType === "CASH"
      ) ||
      allAccounts.find((a) => a.code === "1120" || a.name.toLowerCase().includes("petty cash")) ||
      allAccounts.find((a) => a.controlAccountType === "CASH_AND_BANK");

  if (creditAccount && debitAccount) {
    const entryNumber = `JE-REC-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const [je] = await db
      .insert(journalEntries)
      .values({
        organizationId: params.organizationId,
        entryNumber,
        entryDate: new Date().toISOString().split("T")[0],
        narration: params.narration,
        sourceModule: "RECEIVABLES",
        sourceReferenceId: receipt.id,
        totalAmount: params.amount.toFixed(2),
        status: "POSTED",
        createdById: params.userId,
      })
      .returning();

    await db.insert(journalLineItems).values([
      {
        journalEntryId: je.id,
        accountId: debitAccount.id,
        locationId: params.locationId,
        partyId: params.customerId,
        partyType: "CUSTOMER",
        debit: params.amount.toFixed(2),
        credit: "0",
        narration: params.narration,
      },
      {
        journalEntryId: je.id,
        accountId: creditAccount.id,
        locationId: params.locationId,
        partyId: params.customerId,
        partyType: "CUSTOMER",
        debit: "0",
        credit: params.amount.toFixed(2),
        narration: params.narration,
      },
    ]);
  }

  return receipt;
}

export async function recordEventAdvanceReceipt(params: {
  eventId: string;
  organizationId: string;
  locationId: string;
  userId: string;
  amount: number;
  paymentMethod?: string;
}) {
  const { eventId, organizationId, locationId, userId, amount, paymentMethod = "CASH" } = params;
  if (amount <= 0) return { success: false, error: "Advance amount must be > 0" };

  const [event] = await db
    .select()
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.organizationId, organizationId)))
    .limit(1);
  if (!event) return { success: false, error: "Event not found" };

  const [financial] = await db
    .select()
    .from(eventFinancials)
    .where(eq(eventFinancials.eventId, eventId))
    .limit(1);
  if (!financial) return { success: false, error: "Financial record not found" };

  // Idempotent: if an advance receipt already exists for this event, do not duplicate
  if (financial.advanceReceiptId) {
    return { success: true, receiptId: financial.advanceReceiptId };
  }

  const customerId = await ensureEventCustomer(event);
  const normalizedMethod = normalizeEventPaymentMethod(paymentMethod);
  const bookingRef = `EVT-${event.id.slice(0, 8).toUpperCase()}`;

  const receipt = await createEventReceiptAndJournal({
    organizationId,
    locationId,
    customerId,
    userId,
    amount,
    paymentMethod: normalizedMethod,
    referenceNumber: bookingRef,
    notes: `Booking Advance (${normalizedMethod}) for Event: ${event.title}`,
    narration: `Event Booking Advance (${normalizedMethod}): ${event.title} (Ref: ${bookingRef})`,
  });

  await db
    .update(eventFinancials)
    .set({ advanceReceiptId: receipt.id, updatedAt: new Date() })
    .where(eq(eventFinancials.id, financial.id));

  try {
    revalidatePath("/events");
    revalidatePath("/finance/sales-receivables/receipts");
    revalidatePath("/sales/day-close");
  } catch {
    // Graceful fallback
  }

  return { success: true, receiptId: receipt.id, receiptNumber: receipt.receiptNumber };
}

export async function finalizeAndBillEvent(params: {
  eventId: string;
  organizationId: string;
  locationId: string;
  userId: string;
  actualPax: number;
  pricePerPax: number;
  hallRent: number;
  cleaningFee: number;
  acRatePerHour: number;
  acHours: number;
  acCharge: number;
  discountAmount?: number;
  finalPaymentAmount?: number;
  finalPaymentMethod?: "CASH" | "UPI" | "NEFT" | string;
}) {
  const {
    eventId,
    organizationId,
    locationId,
    userId,
    actualPax,
    pricePerPax,
    hallRent,
    cleaningFee,
    acRatePerHour,
    acHours,
    acCharge,
    discountAmount = 0,
    finalPaymentAmount = 0,
    finalPaymentMethod = "CASH",
  } = params;

  const [event] = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizationId, organizationId),
        eq(events.locationId, locationId)
      )
    )
    .limit(1);
  if (!event) return { success: false, error: "Event not found" };

  const [financial] = await db
    .select()
    .from(eventFinancials)
    .where(eq(eventFinancials.eventId, eventId))
    .limit(1);
  if (!financial) return { success: false, error: "Financial record not found" };

  const foodCost = actualPax * pricePerPax;
  const additionalCharges = cleaningFee + acCharge;
  const grandTotal = Math.max(0, foodCost + hallRent + additionalCharges - discountAmount);
  const previousAdvance = Number(financial.advancePaid || 0);
  const totalPaid = previousAdvance + Math.max(0, finalPaymentAmount);
  const balanceDue = Math.max(0, grandTotal - totalPaid);
  const paymentStatus = balanceDue <= 0 ? "PAID" : totalPaid > 0 ? "PARTIAL" : "UNPAID";
  const nextStatus = balanceDue <= 0 ? "BOOKED_PAID" : "COMPLETED_PENDING";

  await db
    .update(events)
    .set({
      actualPax,
      guaranteedPax: actualPax,
      pricePerPax: pricePerPax.toFixed(2),
      hallRent: hallRent.toFixed(2),
      cleaningFee: cleaningFee.toFixed(2),
      acRatePerHour: acRatePerHour.toFixed(2),
      acHours: acHours.toFixed(2),
      acCharge: acCharge.toFixed(2),
      finalizedAt: new Date(),
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(eq(events.id, eventId));

  await db
    .update(eventFinancials)
    .set({
      totalFoodCost: foodCost.toFixed(2),
      hallRentAmount: hallRent.toFixed(2),
      cleaningCharge: cleaningFee.toFixed(2),
      acCharge: acCharge.toFixed(2),
      additionalCharges: additionalCharges.toFixed(2),
      discountAmount: discountAmount.toFixed(2),
      grandTotal: grandTotal.toFixed(2),
      advancePaid: totalPaid.toFixed(2),
      balanceDue: balanceDue.toFixed(2),
      paymentStatus,
      updatedAt: new Date(),
    })
    .where(eq(eventFinancials.id, financial.id));

  const invoiceRes = await generateEventSalesInvoice({
    eventId,
    organizationId,
    locationId,
    userId,
    paymentMethod: finalPaymentMethod,
  });

  if (invoiceRes.success && invoiceRes.invoiceId && finalPaymentAmount > 0) {
    const customerId = await ensureEventCustomer(event);
    const normalizedMethod = normalizeEventPaymentMethod(finalPaymentMethod);
    const finalReceipt = await createEventReceiptAndJournal({
      organizationId,
      locationId,
      customerId,
      userId,
      amount: finalPaymentAmount,
      paymentMethod: normalizedMethod,
      referenceNumber: invoiceRes.invoiceNumber || `EVT-${eventId.slice(0, 8)}`,
      notes: `Final Settlement (${normalizedMethod}) for Event: ${event.title}`,
      narration: `Event Final Settlement (${normalizedMethod}): ${event.title} (Ref: ${invoiceRes.invoiceNumber})`,
    });

    await db.insert(salesReceiptAllocations).values({
      receiptId: finalReceipt.id,
      invoiceId: invoiceRes.invoiceId,
      amountApplied: finalPaymentAmount.toFixed(2),
    });
  }

  try {
    revalidatePath("/events");
    revalidatePath("/sales/invoices");
    revalidatePath("/finance/sales-receivables/receipts");
    revalidatePath("/finance/sales-receivables/invoices");
    revalidatePath("/sales/day-close");
  } catch {
    // Graceful fallback
  }

  return invoiceRes;
}

export async function generateEventSalesInvoice(params: {
  eventId: string;
  organizationId: string;
  locationId: string;
  userId: string;
  paymentMethod?: "CASH" | "UPI" | "NEFT" | string;
}) {
  const { eventId, organizationId, locationId, userId, paymentMethod = "CASH" } = params;

  // 1. Fetch Event & Financials
  const [event] = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizationId, organizationId),
        eq(events.locationId, locationId)
      )
    )
    .limit(1);

  if (!event) return { success: false, error: "Event not found" };

  const [financial] = await db
    .select()
    .from(eventFinancials)
    .where(eq(eventFinancials.eventId, eventId))
    .limit(1);

  if (!financial) return { success: false, error: "Financial record not found" };

  if (financial.invoiceId) {
    return { success: true, invoiceId: financial.invoiceId, message: "Invoice already generated." };
  }

  // 2. Fetch or Create "B2B Catering / Hall Booking" Sales Channel
  const cateringChannel = await getOrCreateCateringSalesChannel(organizationId, locationId);

  // 3. Ensure Customer ID exists
  let customerId = event.customerId;
  if (!customerId) {
    const [c] = await db
      .insert(customers)
      .values({
        organizationId,
        name: event.contactName,
        phone: event.contactPhone,
        email: event.contactEmail || null,
      })
      .returning();
    customerId = c.id;
    await db.update(events).set({ customerId }).where(eq(events.id, eventId));
  }

  const invoiceNumber = `INV-EVT-${Date.now().toString().slice(-6)}`;
  const grandTotal = Number(financial.grandTotal);
  const advancePaid = Number(financial.advancePaid || 0);
  const balanceDue = Math.max(0, grandTotal - advancePaid);
  const paymentStatus = balanceDue <= 0 ? "PAID" : advancePaid > 0 ? "PARTIAL" : "UNPAID";

  // 4. Generate Sales Invoice strictly segregated to the B2B Catering channel
  const [invoice] = await db
    .insert(salesInvoices)
    .values({
      organizationId,
      locationId,
      channelId: cateringChannel.id, // STRICT CHANNEL SEGREGATION
      customerId,
      customerName: event.contactName,
      invoiceNumber,
      invoiceDate: new Date(),
      issueDate: new Date(),
      totalAmount: grandTotal.toString(),
      subtotalAmount: grandTotal.toString(),
      taxableAmount: grandTotal.toString(),
      grandTotal: grandTotal.toString(),
      advancePaid: advancePaid.toFixed(2),
      balanceDue: balanceDue.toFixed(2),
      paymentStatus,
      paymentMode: advancePaid > 0 ? "ADVANCE_SETTLED" : "ON_ACCOUNT",
      status: "ISSUED",
      createdUserId: userId,
      orderCategory: "CATERING_AND_EVENTS",
    })
    .returning();

  // 5. Add Invoice Lines (Food Catering & Hall Rent)
  if (Number(financial.totalFoodCost) > 0) {
    await db.insert(salesInvoiceLines).values({
      invoiceId: invoice.id,
      description: `Catering Package for ${event.title} (${event.guaranteedPax} Pax)`,
      unitPrice: event.pricePerPax,
      totalAmount: financial.totalFoodCost,
      itemId: "00000000-0000-0000-0000-000000000001", // Virtual Catering Service Item
      itemDescription: `Catering - ${event.guaranteedPax} Pax`,
      uom: "PAX",
      quantity: event.guaranteedPax.toString(),
      unitRate: event.pricePerPax,
      gstRate: "0.00",
      taxableAmount: financial.totalFoodCost,
      lineTotal: financial.totalFoodCost,
    });
  }

  if (Number(financial.hallRentAmount) > 0) {
    await db.insert(salesInvoiceLines).values({
      invoiceId: invoice.id,
      description: `Hall Rent Booking - ${event.timeSlot}`,
      unitPrice: financial.hallRentAmount,
      totalAmount: financial.hallRentAmount,
      itemId: "00000000-0000-0000-0000-000000000002", // Virtual Hall Rent Service Item
      itemDescription: `Hall Rent - ${event.timeSlot}`,
      uom: "SLOT",
      quantity: "1.000",
      unitRate: financial.hallRentAmount,
      gstRate: "0.00",
      taxableAmount: financial.hallRentAmount,
      lineTotal: financial.hallRentAmount,
    });
  }

  if (Number(financial.cleaningCharge) > 0) {
    await db.insert(salesInvoiceLines).values({
      invoiceId: invoice.id,
      description: `Cleaning / Dining Charge`,
      unitPrice: financial.cleaningCharge,
      totalAmount: financial.cleaningCharge,
      itemId: "00000000-0000-0000-0000-000000000003", // Virtual Cleaning Service Item
      itemDescription: `Cleaning / Dining Charge`,
      uom: "EVENT",
      quantity: "1.000",
      unitRate: financial.cleaningCharge,
      gstRate: "0.00",
      taxableAmount: financial.cleaningCharge,
      lineTotal: financial.cleaningCharge,
    });
  }

  if (Number(financial.acCharge) > 0) {
    const acHrs = Number(event.acHours || 0);
    const acRate = Number(event.acRatePerHour || 0);
    const acDesc = acHrs > 0 && acRate > 0 ? `AC Charge (${acHrs} hrs @ ₹${acRate}/hr)` : `AC Charge`;
    await db.insert(salesInvoiceLines).values({
      invoiceId: invoice.id,
      description: acDesc,
      unitPrice: acHrs > 0 && acRate > 0 ? acRate.toFixed(2) : financial.acCharge,
      totalAmount: financial.acCharge,
      itemId: "00000000-0000-0000-0000-000000000004", // Virtual AC Service Item
      itemDescription: acDesc,
      uom: acHrs > 0 ? "HR" : "EVENT",
      quantity: acHrs > 0 ? acHrs.toFixed(3) : "1.000",
      unitRate: acHrs > 0 && acRate > 0 ? acRate.toFixed(2) : financial.acCharge,
      gstRate: "0.00",
      taxableAmount: financial.acCharge,
      lineTotal: financial.acCharge,
    });
  }

  // 6. Allocate existing Advance Receipt (if collected at booking) OR create one if missing
  let receiptId: string | null = financial.advanceReceiptId || null;
  if (advancePaid > 0) {
    try {
      if (receiptId) {
        const [existingAdvReceipt] = await db
          .select()
          .from(salesReceipts)
          .where(eq(salesReceipts.id, receiptId))
          .limit(1);

        const amountToAllocate = Math.min(
          advancePaid,
          Number(existingAdvReceipt?.amount || advancePaid)
        );
        await db.insert(salesReceiptAllocations).values({
          receiptId,
          invoiceId: invoice.id,
          amountApplied: amountToAllocate.toFixed(2),
        });
      } else {
        const normalizedMethod = normalizeEventPaymentMethod(paymentMethod);
        const receipt = await createEventReceiptAndJournal({
          organizationId,
          locationId,
          customerId,
          userId,
          amount: advancePaid,
          paymentMethod: normalizedMethod,
          referenceNumber: invoiceNumber,
          notes: `Advance payment (${normalizedMethod}) for Booking: ${event.title} (${invoiceNumber})`,
          narration: `Event Advance Receipt (${normalizedMethod}): ${event.title} (Ref: ${invoiceNumber})`,
        });
        receiptId = receipt.id;

        await db.insert(salesReceiptAllocations).values({
          receiptId: receipt.id,
          invoiceId: invoice.id,
          amountApplied: advancePaid.toFixed(2),
        });
      }
    } catch (rcptErr) {
      console.error("[generateEventSalesInvoice Receipt Error]:", rcptErr);
    }
  }

  // 7. Link invoice back to event financials
  await db
    .update(eventFinancials)
    .set({
      invoiceId: invoice.id,
      channelId: cateringChannel.id,
      paymentStatus,
      updatedAt: new Date(),
    })
    .where(eq(eventFinancials.eventId, eventId));

  try {
    revalidatePath("/events");
    revalidatePath("/sales/invoices");
    revalidatePath("/finance/sales-receivables/receipts");
    revalidatePath("/finance/sales-receivables/invoices");
  } catch {
    // Graceful fallback
  }
  return { success: true, invoiceId: invoice.id, invoiceNumber, receiptId };
}
