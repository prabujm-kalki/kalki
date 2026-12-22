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
import { syncFeedbackBillsFromStartDate, getSyncStartDate } from "@/domains/crm/feedback-sync.service";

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
  const orgPerms = grants.organizationPermissions.map((p) => p.permission || "");
  const locPerms = grants.locationPermissions.map((p) => p.permission || "");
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
  const coolingMinutes = Math.max(retryDelayMinutes || 60, 30);
  const minReadyTime = new Date(now.getTime() + coolingMinutes * 60 * 1000);

  if (retryMode === "ROLLING_DELAY") {
    return minReadyTime;
  }
  // FIXED_SLOTS: pick the next upcoming HH:MM slot after the cooling period
  const sortedSlots = [...fixedRoutineSlots].sort();
  const minReadyHHMM = `${String(minReadyTime.getHours()).padStart(2, "0")}:${String(minReadyTime.getMinutes()).padStart(2, "0")}`;
  const isSameDay = minReadyTime.toDateString() === now.toDateString();

  if (isSameDay) {
    const nextSlotToday = sortedSlots.find((s) => s > minReadyHHMM);
    if (nextSlotToday) {
      const [hh, mm] = nextSlotToday.split(":").map(Number);
      const target = new Date(now);
      target.setHours(hh, mm, 0, 0);
      return target;
    }
  }

  const [hh, mm] = (sortedSlots[0] || "10:30").split(":").map(Number);
  const target = new Date(now);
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
    syncDays: 2,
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
  syncDays?: number;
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
        syncDays: input.syncDays ?? 2,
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
      syncDays: input.syncDays ?? 2,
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
  const res = await syncFeedbackBillsFromStartDate(organizationId, locationId);
  revalidatePath("/crm/feedback");
  return res;
}

export async function getFeedbackQueue(organizationId: string, locationId: string) {
  await requireFeedbackPermission("crm.feedback.execute");
  const cfg = await getFeedbackConfig(organizationId, locationId);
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
        gte(feedbackCalls.billDate, getSyncStartDate(cfg.syncDays)),
        or(
          inArray(feedbackCalls.status, ["PENDING", "RETRY", "CALLBACK"]),
          gte(feedbackCalls.createdAt, todayStart)
        )
      )
    )
    .orderBy(desc(feedbackCalls.billDate), desc(feedbackCalls.billAmount));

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

  const threeMonthsAgo = new Date(now);
  threeMonthsAgo.setDate(threeMonthsAgo.getDate() - 90);

  const normalizedPhones = Array.from(
    new Set(
      calls
        .map((c) => normalizePhone(c.customerPhone))
        .filter((p): p is string => Boolean(p))
    )
  );

  type CustomerInsights = {
    totalVisits: number;
    totalBilled: number;
    last3mVisits: number;
    last3mBilled: number;
    favoriteDish: { name: string; count: number } | null;
  };

  const insightsByPhone = new Map<string, CustomerInsights>();

  if (normalizedPhones.length > 0) {
    const phoneExpr = sql<string>`RIGHT(REGEXP_REPLACE(COALESCE(${customers.phone}, ''), '[^0-9]', '', 'g'), 10)`;

    const [visitStats, dishStats] = await Promise.all([
      db
        .select({
          phoneKey: phoneExpr,
          totalVisits: sql<number>`COUNT(*)::int`,
          totalBilled: sql<number>`COALESCE(SUM(${salesInvoices.grandTotal}), 0)::float`,
          last3mVisits: sql<number>`COUNT(*) FILTER (WHERE ${salesInvoices.invoiceDate} >= ${threeMonthsAgo})::int`,
          last3mBilled: sql<number>`COALESCE(SUM(${salesInvoices.grandTotal}) FILTER (WHERE ${salesInvoices.invoiceDate} >= ${threeMonthsAgo}), 0)::float`,
        })
        .from(salesInvoices)
        .innerJoin(customers, eq(salesInvoices.customerId, customers.id))
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            inArray(phoneExpr, normalizedPhones)
          )
        )
        .groupBy(phoneExpr),
      db
        .select({
          phoneKey: phoneExpr,
          itemName: salesInvoiceLines.itemDescription,
          orderCount: sql<number>`COUNT(*)::int`,
          lastOrderedAt: sql<Date>`MAX(${salesInvoices.invoiceDate})`,
        })
        .from(salesInvoiceLines)
        .innerJoin(salesInvoices, eq(salesInvoiceLines.invoiceId, salesInvoices.id))
        .innerJoin(customers, eq(salesInvoices.customerId, customers.id))
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            inArray(phoneExpr, normalizedPhones),
            sql`NULLIF(TRIM(${salesInvoiceLines.itemDescription}), '') IS NOT NULL`
          )
        )
        .groupBy(phoneExpr, salesInvoiceLines.itemDescription)
        .orderBy(desc(sql`COUNT(*)`), desc(sql`MAX(${salesInvoices.invoiceDate})`)),
    ]);

    const favDishByPhone = new Map<string, { name: string; count: number }>();
    for (const row of dishStats) {
      if (!row.phoneKey || !row.itemName) continue;
      if (!favDishByPhone.has(row.phoneKey)) {
        favDishByPhone.set(row.phoneKey, {
          name: row.itemName.trim(),
          count: Number(row.orderCount ?? 0),
        });
      }
    }

    for (const row of visitStats) {
      if (!row.phoneKey) continue;
      insightsByPhone.set(row.phoneKey, {
        totalVisits: Number(row.totalVisits ?? 0),
        totalBilled: Math.round(Number(row.totalBilled ?? 0)),
        last3mVisits: Number(row.last3mVisits ?? 0),
        last3mBilled: Math.round(Number(row.last3mBilled ?? 0)),
        favoriteDish: favDishByPhone.get(row.phoneKey) ?? null,
      });
    }
  }

  const enriched = calls.map((c) => {
    const phoneKey = normalizePhone(c.customerPhone);
    return {
      ...c,
      items: linesByInvoice.get(c.salesInvoiceId) ?? [],
      customerInsights: (phoneKey ? insightsByPhone.get(phoneKey) : undefined) ?? {
        totalVisits: 0,
        totalBilled: 0,
        last3mVisits: 0,
        last3mBilled: 0,
        favoriteDish: null,
      },
    };
  });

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
  disposition:
    | "NO_ANSWER"
    | "BUSY"
    | "SWITCHED_OFF"
    | "NOT_REACHABLE"
    | "CALL_WAITING"
    | "CALLBACK_REQUESTED"
    | "WRONG_NUMBER"
    | "DND";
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

  if (input.disposition === "DND") {
    nextStatus = "DND";
  } else if (input.disposition === "WRONG_NUMBER") {
    nextStatus = "UNREACHABLE";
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
  categoryTags?: {
    food?: string[];
    service?: string[];
    ambience?: string[];
    voiceNoteUrl?: string | null;
    discoverySource?: string | null;
  };
  itemRatings?: { itemName: string; quantity: string; rating: number }[];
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
      categoryTags: input.categoryTags ?? {},
      itemRatings: input.itemRatings ?? [],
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
