import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { marketingCampaigns, campaignAudiences, customers, salesInvoices } from "@/db/schema";
import { eq, desc, sql, and, inArray } from "drizzle-orm";
import { runCampaignQueueInBackground } from "@/domains/marketing/campaignDispatcher";
import { isTrafficRecoverableError } from "@/domains/marketing/failureClassification";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await Promise.resolve(context.params);
    const campaignId = resolvedParams?.id;

    if (!campaignId) {
      return NextResponse.json({ error: "Campaign ID is required" }, { status: 400 });
    }

    const [campaign] = await db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const audiences = await db
      .select({
        id: campaignAudiences.id,
        campaignId: campaignAudiences.campaignId,
        customerId: campaignAudiences.customerId,
        recipientPhone: campaignAudiences.recipientPhone,
        metaMessageId: campaignAudiences.metaMessageId,
        deliveryStatus: campaignAudiences.deliveryStatus,
        errorMessage: campaignAudiences.errorMessage,
        sentAt: campaignAudiences.sentAt,
        deliveredAt: campaignAudiences.deliveredAt,
        readAt: campaignAudiences.readAt,
        isConverted: campaignAudiences.isConverted,
        convertedInvoiceId: campaignAudiences.convertedInvoiceId,
        conversionWindow: campaignAudiences.conversionWindow,
        conversionAmount: campaignAudiences.conversionAmount,
        convertedAt: campaignAudiences.convertedAt,
        createdAt: campaignAudiences.createdAt,
        customerName: customers.name,
        customerEmail: customers.email,
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceGrandTotal: salesInvoices.grandTotal,
        invoiceDate: salesInvoices.invoiceDate,
      })
      .from(campaignAudiences)
      .leftJoin(customers, eq(campaignAudiences.customerId, customers.id))
      .leftJoin(salesInvoices, eq(campaignAudiences.convertedInvoiceId, salesInvoices.id))
      .where(eq(campaignAudiences.campaignId, campaignId))
      .orderBy(desc(campaignAudiences.createdAt));

    return NextResponse.json({
      success: true,
      data: {
        campaign,
        audiences,
      },
    });
  } catch (err: any) {
    console.error("[Campaign Details API Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to fetch campaign details" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await Promise.resolve(context.params);
    const campaignId = resolvedParams?.id;
    const body = await req.json();
    const action = String(body?.action || "").toUpperCase();

    if (
      !campaignId ||
      ![
        "PAUSE",
        "RESUME",
        "CANCEL",
        "RETRY_RATE_LIMITED",
        "RETRY_RECOVERABLE",
        "RETRY_SELECTED",
      ].includes(action)
    ) {
      return NextResponse.json(
        {
          error:
            "Valid campaignId and action (PAUSE | RESUME | CANCEL | RETRY_RATE_LIMITED | RETRY_RECOVERABLE | RETRY_SELECTED) are required.",
        },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId));

    if (!existing) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    if (
      action === "RETRY_RATE_LIMITED" ||
      action === "RETRY_RECOVERABLE" ||
      action === "RETRY_SELECTED"
    ) {
      let targetRows: Array<{ id: string; metaMessageId: string | null }> = [];

      if (action === "RETRY_SELECTED") {
        const requestedIds: string[] = Array.isArray(body?.audienceIds)
          ? Array.from(
              new Set(
                body.audienceIds.filter(
                  (id: unknown): id is string => typeof id === "string" && id.trim().length > 0
                )
              )
            )
          : [];

        if (requestedIds.length === 0) {
          return NextResponse.json(
            { error: "Please select at least one failed recipient to resend." },
            { status: 400 }
          );
        }

        targetRows = await db
          .select({
            id: campaignAudiences.id,
            metaMessageId: campaignAudiences.metaMessageId,
          })
          .from(campaignAudiences)
          .where(
            and(
              eq(campaignAudiences.campaignId, campaignId),
              eq(campaignAudiences.deliveryStatus, "FAILED"),
              inArray(campaignAudiences.id, requestedIds)
            )
          );
      } else {
        const failedRows = await db
          .select({
            id: campaignAudiences.id,
            errorMessage: campaignAudiences.errorMessage,
            metaMessageId: campaignAudiences.metaMessageId,
          })
          .from(campaignAudiences)
          .where(
            and(
              eq(campaignAudiences.campaignId, campaignId),
              eq(campaignAudiences.deliveryStatus, "FAILED")
            )
          );

        targetRows = failedRows
          .filter((r) => isTrafficRecoverableError(r.errorMessage))
          .map(({ id, metaMessageId }) => ({ id, metaMessageId }));
      }

      const requeuedCount = targetRows.length;
      if (requeuedCount === 0) {
        return NextResponse.json(
          {
            error:
              action === "RETRY_SELECTED"
                ? "None of the selected recipients are in FAILED state."
                : "No traffic or recoverable failed recipients found to retry.",
          },
          { status: 400 }
        );
      }

      const targetIds = targetRows.map((r) => r.id);
      const sentDelta = targetRows.filter((r) => Boolean(r.metaMessageId)).length;

      await db
        .update(campaignAudiences)
        .set({
          deliveryStatus: "PENDING",
          metaMessageId: null,
          sentAt: null,
          errorMessage: null,
        })
        .where(
          and(
            eq(campaignAudiences.campaignId, campaignId),
            eq(campaignAudiences.deliveryStatus, "FAILED"),
            inArray(campaignAudiences.id, targetIds)
          )
        );

      const [updated] = await db
        .update(marketingCampaigns)
        .set({
          status: "RUNNING",
          completedAt: null,
          sentCount: sql`GREATEST(sent_count - ${sentDelta}::integer, 0)`,
          failedCount: sql`GREATEST(failed_count - ${requeuedCount}::integer, 0)`,
          estimatedApiCost: sql`ROUND((GREATEST(GREATEST(sent_count - ${sentDelta}::integer, 0) - GREATEST(failed_count - ${requeuedCount}::integer, 0), 0) * 0.86::numeric), 2)`,
          updatedAt: new Date(),
        })
        .where(eq(marketingCampaigns.id, campaignId))
        .returning();

      void runCampaignQueueInBackground(campaignId);

      return NextResponse.json({
        success: true,
        requeuedCount,
        data: updated,
      });
    }

    const nextStatus =
      action === "PAUSE" ? "PAUSED" : action === "RESUME" ? "RUNNING" : "CANCELLED";

    const [updated] = await db
      .update(marketingCampaigns)
      .set({
        status: nextStatus,
        ...(nextStatus === "CANCELLED" ? { completedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(marketingCampaigns.id, campaignId))
      .returning();

    if (nextStatus === "RUNNING") {
      void runCampaignQueueInBackground(campaignId);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    console.error("[Campaign PATCH Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to update campaign status" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await Promise.resolve(context.params);
    const campaignId = resolvedParams?.id;

    if (!campaignId) {
      return NextResponse.json({ error: "Campaign ID is required" }, { status: 400 });
    }

    // 1. Dry run / safety check first: ensure record exists
    const [existing] = await db
      .select({ id: marketingCampaigns.id, name: marketingCampaigns.name })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId));

    if (!existing) {
      return NextResponse.json({ error: "Campaign not found or already deleted" }, { status: 404 });
    }

    // 2. Cascade delete audiences first (safe explicit targeting)
    await db
      .delete(campaignAudiences)
      .where(eq(campaignAudiences.campaignId, campaignId));

    // 3. Delete campaign record
    await db
      .delete(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId));

    return NextResponse.json({
      success: true,
      message: `Campaign "${existing.name}" deleted successfully.`,
    });
  } catch (err: any) {
    console.error("[Campaign DELETE Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to delete campaign" },
      { status: 500 }
    );
  }
}
