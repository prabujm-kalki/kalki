"use server";

import { headers } from "next/headers";
import { db } from "@/db";
import {
  feedbackConfig,
  feedbackCalls,
  feedbackCallAttempts,
  salesInvoices,
  salesInvoiceLines,
  customers,
  crmTickets,
  kuabEvents,
} from "@/db/schema";
import { requireAuthenticatedUser, loadAuthorizationGrants } from "@/lib/authorization";
import { eq, and, desc, gte, lte, lt, gt, inArray, isNull, sql, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";

export type FeedbackPermission = "crm.feedback.execute" | "crm.feedback.manage";

async function requireFeedbackPermission(permission: FeedbackPermission) {
  const user = await requireAuthenticatedUser(await headers());
  if (!user) {
    throw new Error("Unauthorized");
  }
  const grants = await loadAuthorizationGrants(user.id);
  if (grants.isOwner) {
    return user;
  }
  const orgPerms = grants.organizationPermissions.map((p: { permissionCode?: string; code?: string }) => p.permissionCode || p.code || "");
  const locPerms = grants.locationPermissions.map((p: { permissionCode?: string; code?: string }) => p.permissionCode || p.code || "");
  const allPerms = new Set([...orgPerms, ...locPerms]);
  if (!allPerms.has(permission) && !allPerms.has("crm.feedback.manage")) {
    throw new Error(`Forbidden: missing permission ${permission}`);
  }
  return user;
}

function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return null;
}

function computeNextAttemptAt(
  retryMode: string,
  retryDelayMinutes: number,
  fixedRoutineSlots: string[]
): Date {
  const now = new Date();
  if (retryMode === "ROLLING_DELAY") {
    return new Date(now.getTime() + retryDelayMinutes * 60 * 1000);
  }
  // FIXED_SLOTS: pick the next upcoming HH:MM slot today (or first slot tomorrow)
  const sortedSlots = [...fixedRoutineSlots].sort();
  const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const nextSlotToday = sortedSlots.find((s) => s > currentHHMM);
  const target = new Date(now);
  if (nextSlotToday) {
    const [hh, mm] = nextSlotToday.split(":").map(Number);
    target.setHours(hh, mm, 0, 0);
    return target;
  }
  const [hh, mm] = (sortedSlots[0] || "10:30").split(":").map(Number);
  target.setDate(target.getDate() + 1);
  target.setHours(hh, mm, 0, 0);
  return target;
}

export async function getFeedbackConfig(organizationId: string, locationId?: string | null) {
  if (locationId) {
    const [locCfg] = await db
      .select()
      .from(feedbackConfig)
      .where(and(eq(feedbackConfig.organizationId, organizationId), eq(feedbackConfig.locationId, locationId)))
      .limit(1);
    if (locCfg) return locCfg;
  }

  const [orgCfg] = await db
    .select()
    .from(feedbackConfig)
    .where(and(eq(feedbackConfig.organizationId, organizationId), isNull(feedbackConfig.locationId)))
    .limit(1);

  if (orgCfg) return orgCfg;

  return {
    id: null,
    organizationId,
    locationId: locationId ?? null,
    cooldownDays: 14,
    maxAttempts: 2,
    retryMode: "FIXED_SLOTS",
    retryDelayMinutes: 180,
    fixedRoutineSlots: ["10:30", "15:30"],
    autoExpireAtMidnight: true,
    escalationThreshold: 2,
    positiveTags: ["Great Taste", "Polite Staff", "Fast Service", "Value for Money"],
    negativeTags: ["Too Spicy", "Served Cold", "Long Wait", "Portion Size", "Cleanliness", "Billing Delay"],
    googleReviewTemplateName: null as string | null,
    fallbackFeedbackTemplateName: null as string | null,
  };
}

export async function saveFeedbackConfig(input: {
  organizationId: string;
  locationId?: string | null;
  cooldownDays: number;
  maxAttempts: number;
  retryMode: "FIXED_SLOTS" | "ROLLING_DELAY";
  retryDelayMinutes: number;
  fixedRoutineSlots: string[];
  autoExpireAtMidnight: boolean;
  escalationThreshold: number;
  positiveTags: string[];
  negativeTags: string[];
  googleReviewTemplateName?: string | null;
  fallbackFeedbackTemplateName?: string | null;
}) {
  await requireFeedbackPermission("crm.feedback.manage");

  const existing = await db
    .select({ id: feedbackConfig.id })
    .from(feedbackConfig)
    .where(
      input.locationId
        ? and(eq(feedbackConfig.organizationId, input.organizationId), eq(feedbackConfig.locationId, input.locationId))
        : and(eq(feedbackConfig.organizationId, input.organizationId), isNull(feedbackConfig.locationId))
    )
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(feedbackConfig)
      .set({
        cooldownDays: input.cooldownDays,
        maxAttempts: input.maxAttempts,
        retryMode: input.retryMode,
        retryDelayMinutes: input.retryDelayMinutes,
        fixedRoutineSlots: input.fixedRoutineSlots,
        autoExpireAtMidnight: input.autoExpireAtMidnight,
        escalationThreshold: input.escalationThreshold,
        positiveTags: input.positiveTags,
        negativeTags: input.negativeTags,
        googleReviewTemplateName: input.googleReviewTemplateName ?? null,
        fallbackFeedbackTemplateName: input.fallbackFeedbackTemplateName ?? null,
        updatedAt: new Date(),
      })
      .where(eq(feedbackConfig.id, existing[0].id));
  } else {
    await db.insert(feedbackConfig).values({
      organizationId: input.organizationId,
      locationId: input.locationId ?? null,
      cooldownDays: input.cooldownDays,
      maxAttempts: input.maxAttempts,
      retryMode: input.retryMode,
      retryDelayMinutes: input.retryDelayMinutes,
      fixedRoutineSlots: input.fixedRoutineSlots,
      autoExpireAtMidnight: input.autoExpireAtMidnight,
      escalationThreshold: input.escalationThreshold,
      positiveTags: input.positiveTags,
      negativeTags: input.negativeTags,
      googleReviewTemplateName: input.googleReviewTemplateName ?? null,
      fallbackFeedbackTemplateName: input.fallbackFeedbackTemplateName ?? null,
    });
  }

  revalidatePath("/crm/feedback/settings");
  return { success: true };
}

export async function syncFeedbackQueue(organizationId: string, locationId: string) {
  await requireFeedbackPermission("crm.feedback.execute");
  const cfg = await getFeedbackConfig(organizationId, locationId);

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);
  const dayStart = new Date(`${yesterdayStr}T00:00:00.000Z`);
  const dayEnd = new Date(`${yesterdayStr}T23:59:59.999Z`);

  const cooldownCutoff = new Date();
  cooldownCutoff.setDate(cooldownCutoff.getDate() - cfg.cooldownDays);

  // Pull yesterday's invoices for this location joined with customer phone
  const invoices = await db
    .select({
      id: salesInvoices.id,
      customerId: salesInvoices.customerId,
      customerName: salesInvoices.customerName,
      customerPhone: customers.phone,
      invoiceNumber: salesInvoices.invoiceNumber,
      orderCategory: salesInvoices.orderCategory,
      grandTotal: salesInvoices.grandTotal,
    })
    .from(salesInvoices)
    .leftJoin(customers, eq(salesInvoices.customerId, customers.id))
    .where(
      and(
        eq(salesInvoices.organizationId, organizationId),
        eq(salesInvoices.locationId, locationId),
        gte(salesInvoices.invoiceDate, dayStart),
        lte(salesInvoices.invoiceDate, dayEnd)
      )
    )
    .orderBy(desc(salesInvoices.grandTotal));

  // Deduplicate by normalized phone (keep highest grandTotal since ordered DESC)
  const phoneMap = new Map<string, typeof invoices[number]>();
  for (const inv of invoices) {
    const phone = normalizePhone(inv.customerPhone);
    if (!phone) continue;
    if (!phoneMap.has(phone)) {
      phoneMap.set(phone, inv);
    }
  }

  if (phoneMap.size === 0) {
    return { queued: 0 };
  }

  const phones = Array.from(phoneMap.keys());

  // Check recent calls within cooldown or DND
  const recentOrDnd = await db
    .select({ customerPhone: feedbackCalls.customerPhone, status: feedbackCalls.status })
    .from(feedbackCalls)
    .where(
      and(
        eq(feedbackCalls.organizationId, organizationId),
        inArray(feedbackCalls.customerPhone, phones),
        or(eq(feedbackCalls.status, "DND"), gte(feedbackCalls.createdAt, cooldownCutoff))
      )
    );
  const blockedPhones = new Set(recentOrDnd.map((r) => r.customerPhone));

  let queued = 0;
  for (const [phone, inv] of phoneMap.entries()) {
    if (blockedPhones.has(phone)) continue;
    const inserted = await db
      .insert(feedbackCalls)
      .values({
        organizationId,
        locationId,
        salesInvoiceId: inv.id,
        customerId: inv.customerId,
        customerName: inv.customerName || "Guest",
        customerPhone: phone,
        billDate: yesterdayStr,
        billNumber: inv.invoiceNumber,
        orderCategory: (inv.orderCategory || "DINE_IN").toUpperCase(),
        billAmount: String(inv.grandTotal ?? "0.00"),
        status: "PENDING",
      })
      .onConflictDoNothing({ target: feedbackCalls.salesInvoiceId })
      .returning({ id: feedbackCalls.id });

    if (inserted.length > 0) queued++;
  }

  revalidatePath("/crm/feedback");
  return { queued };
}

export async function getFeedbackQueue(organizationId: string, locationId: string) {
  await requireFeedbackPermission("crm.feedback.execute");
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const calls = await db
    .select()
    .from(feedbackCalls)
    .where(
      and(
        eq(feedbackCalls.organizationId, organizationId),
        eq(feedbackCalls.locationId, locationId),
        or(
          inArray(feedbackCalls.status, ["PENDING", "RETRY", "CALLBACK"]),
          gte(feedbackCalls.createdAt, todayStart)
        )
      )
    )
    .orderBy(desc(feedbackCalls.billAmount));

  const invoiceIds = calls.map((c) => c.salesInvoiceId);
  const linesByInvoice = new Map<string, { itemName: string; quantity: string }[]>();

  if (invoiceIds.length > 0) {
    const lines = await db
      .select({
        invoiceId: salesInvoiceLines.invoiceId,
        itemName: salesInvoiceLines.itemDescription,
        quantity: salesInvoiceLines.quantity,
      })
      .from(salesInvoiceLines)
      .where(inArray(salesInvoiceLines.invoiceId, invoiceIds));

    for (const line of lines) {
      const arr = linesByInvoice.get(line.invoiceId) ?? [];
      arr.push({ itemName: line.itemName || "Item", quantity: String(line.quantity ?? 1) });
      linesByInvoice.set(line.invoiceId, arr);
    }
  }

  const enriched = calls.map((c) => ({
    ...c,
    items: linesByInvoice.get(c.salesInvoiceId) ?? [],
  }));

  return {
    round1: enriched.filter((c) => c.status === "PENDING" && c.attemptCount === 0),
    round2Ready: enriched.filter(
      (c) =>
        (c.status === "RETRY" || c.status === "CALLBACK") &&
        (!c.nextAttemptAt || new Date(c.nextAttemptAt) <= now)
    ),
    round2Waiting: enriched.filter(
      (c) =>
        (c.status === "RETRY" || c.status === "CALLBACK") &&
        c.nextAttemptAt &&
        new Date(c.nextAttemptAt) > now
    ),
    closed: enriched.filter((c) => ["COMPLETED", "UNREACHABLE", "DND", "EXPIRED"].includes(c.status)),
  };
}

export async function claimFeedbackCall(callId: string) {
  const user = await requireFeedbackPermission("crm.feedback.execute");
  const now = new Date();
  const lockUntil = new Date(now.getTime() + 5 * 60 * 1000);

  const [existing] = await db
    .select({ lockedByUserId: feedbackCalls.lockedByUserId, lockedUntil: feedbackCalls.lockedUntil })
    .from(feedbackCalls)
    .where(eq(feedbackCalls.id, callId))
    .limit(1);

  if (!existing) throw new Error("Feedback call not found");
  if (
    existing.lockedByUserId &&
    existing.lockedByUserId !== user.id &&
    existing.lockedUntil &&
    new Date(existing.lockedUntil) > now
  ) {
    throw new Error("This customer is currently being called by another executive.");
  }

  await db
    .update(feedbackCalls)
    .set({ lockedByUserId: user.id, lockedUntil: lockUntil })
    .where(eq(feedbackCalls.id, callId));

  return { success: true, lockedUntil: lockUntil.toISOString() };
}

export async function releaseFeedbackLock(callId: string) {
  const user = await requireFeedbackPermission("crm.feedback.execute");
  await db
    .update(feedbackCalls)
    .set({ lockedByUserId: null, lockedUntil: null })
    .where(and(eq(feedbackCalls.id, callId), eq(feedbackCalls.lockedByUserId, user.id)));
  return { success: true };
}

export async function logCallDisposition(input: {
  callId: string;
  disposition: "NO_ANSWER" | "BUSY" | "SWITCHED_OFF" | "NOT_REACHABLE" | "CALLBACK_REQUESTED" | "WRONG_NUMBER" | "DND";
  callbackAt?: string | null;
  notes?: string | null;
}) {
  const user = await requireFeedbackPermission("crm.feedback.execute");

  const [call] = await db
    .select()
    .from(feedbackCalls)
    .where(eq(feedbackCalls.id, input.callId))
    .limit(1);
  if (!call) throw new Error("Feedback call not found");

  const cfg = await getFeedbackConfig(call.organizationId, call.locationId);
  const nextAttemptNumber = call.attemptCount + 1;

  await db.insert(feedbackCallAttempts).values({
    organizationId: call.organizationId,
    feedbackCallId: call.id,
    attemptNumber: nextAttemptNumber,
    calledByUserId: user.id,
    disposition: input.disposition,
    notes: input.notes ?? null,
  });

  let nextStatus = call.status;
  let nextAttemptAt: Date | null = null;

  if (input.disposition === "WRONG_NUMBER" || input.disposition === "DND") {
    nextStatus = "DND";
  } else if (input.disposition === "CALLBACK_REQUESTED") {
    nextStatus = "CALLBACK";
    nextAttemptAt = input.callbackAt ? new Date(input.callbackAt) : new Date(Date.now() + 2 * 60 * 60 * 1000);
  } else {
    if (nextAttemptNumber >= cfg.maxAttempts) {
      nextStatus = "UNREACHABLE";
    } else {
      nextStatus = "RETRY";
      nextAttemptAt = computeNextAttemptAt(
        cfg.retryMode,
        cfg.retryDelayMinutes,
        (cfg.fixedRoutineSlots as string[]) || ["10:30", "15:30"]
      );
    }
  }

  await db
    .update(feedbackCalls)
    .set({
      attemptCount: nextAttemptNumber,
      lastDisposition: input.disposition,
      status: nextStatus,
      nextAttemptAt,
      lockedByUserId: null,
      lockedUntil: null,
    })
    .where(eq(feedbackCalls.id, call.id));

  revalidatePath("/crm/feedback");
  return { success: true, status: nextStatus, nextAttemptAt };
}

export async function submitFeedbackRating(input: {
  callId: string;
  foodRating: number;
  serviceRating: number;
  ambienceRating?: number | null;
  tags: string[];
  remarks?: string | null;
}) {
  const user = await requireFeedbackPermission("crm.feedback.execute");

  const [call] = await db
    .select()
    .from(feedbackCalls)
    .where(eq(feedbackCalls.id, input.callId))
    .limit(1);
  if (!call) throw new Error("Feedback call not found");

  const isDineIn = call.orderCategory === "DINE_IN";
  const finalAmbience = isDineIn ? (input.ambienceRating ?? null) : null;

  await db.insert(feedbackCallAttempts).values({
    organizationId: call.organizationId,
    feedbackCallId: call.id,
    attemptNumber: call.attemptCount + 1,
    calledByUserId: user.id,
    disposition: "CONNECTED",
    notes: input.remarks ?? null,
  });

  await db
    .update(feedbackCalls)
    .set({
      attemptCount: call.attemptCount + 1,
      lastDisposition: "CONNECTED",
      status: "COMPLETED",
      foodRating: input.foodRating,
      serviceRating: input.serviceRating,
      ambienceRating: finalAmbience,
      tags: input.tags,
      remarks: input.remarks ?? null,
      completedByUserId: user.id,
      completedAt: new Date(),
      lockedByUserId: null,
      lockedUntil: null,
    })
    .where(eq(feedbackCalls.id, call.id));

  const cfg = await getFeedbackConfig(call.organizationId, call.locationId);
  const ratings = [input.foodRating, input.serviceRating];
  if (finalAmbience !== null) ratings.push(finalAmbience);
  const minRating = Math.min(...ratings);

  let escalated = false;
  if (minRating <= cfg.escalationThreshold) {
    escalated = true;
    // Create High-Priority CRM Service Ticket
    await db.insert(crmTickets).values({
      organizationId: call.organizationId,
      locationId: call.locationId,
      customerId: call.customerId,
      ticketNumber: `FBK-${Date.now().toString().slice(-6)}`,
      subject: `Post-Dining Recovery: ${call.customerName} (Bill #${call.billNumber})`,
      description: `Low rating (${minRating}★). Tags: ${input.tags.join(", ") || "None"}. Remarks: ${input.remarks || "N/A"}`,
      urgency: "HIGH",
      status: "OPEN",
      category: "FEEDBACK",
    });

    // Publish FEEDBACK_NEGATIVE_ALERT to KUAB
    await db.insert(kuabEvents).values({
      organizationId: call.organizationId,
      eventType: "FEEDBACK_NEGATIVE_ALERT",
      sourceModule: "CRM_FEEDBACK",
      payload: {
        feedbackCallId: call.id,
        locationId: call.locationId,
        billNumber: call.billNumber,
        customerName: call.customerName,
        customerPhone: call.customerPhone,
        minRating,
        tags: input.tags,
        remarks: input.remarks ?? null,
      },
      status: "PENDING",
    });
  }

  revalidatePath("/crm/feedback");
  return {
    success: true,
    escalated,
    isPromoter: ratings.every((r) => r >= 4),
  };
}
