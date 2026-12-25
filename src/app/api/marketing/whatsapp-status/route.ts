import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { organizations, marketingCampaigns, campaignAudiences } from "@/db/schema";
import { eq, and, gte, sql } from "drizzle-orm";
import { getWhatsAppCredentials } from "@/lib/whatsapp";

const META_BILLING_HUB_URL = "https://business.facebook.com/billing_hub/accounts";

function formatTierLabel(tier?: string | null): string {
  if (!tier) return "Unknown";
  switch (tier.toUpperCase()) {
    case "TIER_250":
      return "250 / 24h";
    case "TIER_2K":
    case "TIER_1K":
      return tier.replace("TIER_", "").replace("K", ",000") + " / 24h";
    case "TIER_10K":
      return "10,000 / 24h";
    case "TIER_100K":
      return "100,000 / 24h";
    case "TIER_UNLIMITED":
      return "Unlimited";
    default:
      return tier.replace("TIER_", "");
  }
}

async function computeWalletState(organizationId: string, cfg: any) {
  const baselineAmount =
    typeof cfg?.walletBaselineAmount === "number" && Number.isFinite(cfg.walletBaselineAmount)
      ? cfg.walletBaselineAmount
      : null;
  const baselineUpdatedAt: string | null =
    typeof cfg?.walletBaselineUpdatedAt === "string" ? cfg.walletBaselineUpdatedAt : null;
  const lastTopUpAmount =
    typeof cfg?.walletLastTopUpAmount === "number" && Number.isFinite(cfg.walletLastTopUpAmount)
      ? cfg.walletLastTopUpAmount
      : null;

  let spendSinceBaseline = 0;
  if (baselineAmount !== null && baselineUpdatedAt) {
    const sinceDate = new Date(baselineUpdatedAt);
    if (!Number.isNaN(sinceDate.getTime())) {
      const [row] = await db
        .select({
          totalSpend: sql<string>`COALESCE(SUM(${marketingCampaigns.estimatedApiCost}), 0)`,
        })
        .from(marketingCampaigns)
        .where(
          and(
            eq(marketingCampaigns.organizationId, organizationId),
            gte(marketingCampaigns.createdAt, sinceDate)
          )
        );
      spendSinceBaseline = Number(row?.totalSpend || 0);
    }
  }

  const estimatedRemaining =
    baselineAmount !== null
      ? Math.max(0, Number((baselineAmount - spendSinceBaseline).toFixed(2)))
      : null;

  return {
    baselineAmount,
    baselineUpdatedAt,
    lastTopUpAmount,
    spendSinceBaseline: Number(spendSinceBaseline.toFixed(2)),
    estimatedRemaining,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId");
    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    const [org] = await db
      .select({ whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const cfg: any = org?.whatsappConfig || {};
    const wallet = await computeWalletState(organizationId, cfg);

    // Check if any campaign audience failed with Meta payment/balance error 131042 in last 7 days
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [paymentErr] = await db
      .select({ id: campaignAudiences.id })
      .from(campaignAudiences)
      .innerJoin(marketingCampaigns, eq(campaignAudiences.campaignId, marketingCampaigns.id))
      .where(
        and(
          eq(marketingCampaigns.organizationId, organizationId),
          eq(campaignAudiences.deliveryStatus, "FAILED"),
          gte(campaignAudiences.createdAt, sevenDaysAgo),
          sql`${campaignAudiences.errorMessage} ILIKE '%131042%'`
        )
      )
      .limit(1);

    // Fetch live Meta Messaging Tier & Quality Rating
    const { phoneNumberId, businessAccountId, apiToken } = await getWhatsAppCredentials(organizationId);
    let metaStatus: {
      connected: boolean;
      displayPhoneNumber?: string;
      verifiedName?: string;
      qualityRating?: string;
      messagingLimitTier?: string;
      messagingLimitLabel?: string;
      throughputLevel?: string;
      error?: string;
    } = { connected: false };

    if (phoneNumberId && apiToken) {
      try {
        const res = await fetch(
          `https://graph.facebook.com/v21.0/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier,throughput`,
          {
            headers: { Authorization: `Bearer ${apiToken}` },
            signal: AbortSignal.timeout(4000),
          }
        );
        const data = await res.json();
        if (res.ok && !data.error) {
          let resolvedTier: string | undefined = data.messaging_limit_tier || undefined;

          // Meta moved portfolio-level messaging limits to the WABA node
          // (`whatsapp_business_manager_messaging_limit`) and omits `messaging_limit_tier`
          // on the phone number node. Fall back to the WABA endpoint when omitted.
          const wabaId = (businessAccountId || "").trim();
          if (!resolvedTier && wabaId) {
            try {
              const wabaRes = await fetch(
                `https://graph.facebook.com/v21.0/${wabaId}?fields=whatsapp_business_manager_messaging_limit`,
                {
                  headers: { Authorization: `Bearer ${apiToken}` },
                  signal: AbortSignal.timeout(4000),
                }
              );
              const wabaData = await wabaRes.json();
              if (wabaRes.ok && !wabaData.error && wabaData.whatsapp_business_manager_messaging_limit) {
                resolvedTier = wabaData.whatsapp_business_manager_messaging_limit;
              }
            } catch {
              // Ignore WABA fallback timeout/error and keep phone-level status
            }
          }

          metaStatus = {
            connected: true,
            displayPhoneNumber: data.display_phone_number,
            verifiedName: data.verified_name,
            qualityRating: data.quality_rating || "UNKNOWN",
            messagingLimitTier: resolvedTier || "UNKNOWN",
            messagingLimitLabel: formatTierLabel(resolvedTier),
            throughputLevel: data.throughput?.level || undefined,
          };
        } else {
          metaStatus = {
            connected: false,
            error: data?.error?.message || "Unable to fetch Meta phone status",
          };
        }
      } catch (err: any) {
        metaStatus = {
          connected: false,
          error: err?.message || "Meta status check timed out",
        };
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        metaStatus,
        wallet: {
          ...wallet,
          hasPaymentError131042: Boolean(paymentErr),
        },
        billingUrl: META_BILLING_HUB_URL,
      },
    });
  } catch (err: any) {
    console.error("[WhatsApp Status API GET Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to fetch WhatsApp account status" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { organizationId, action = "SET_BALANCE", amount } = body;

    const numericAmount = Number(amount);
    if (!organizationId || !Number.isFinite(numericAmount) || numericAmount < 0) {
      return NextResponse.json(
        { error: "organizationId and a valid non-negative amount are required." },
        { status: 400 }
      );
    }

    if (action === "TOP_UP" && numericAmount <= 0) {
      return NextResponse.json(
        { error: "Top-up amount must be greater than 0." },
        { status: 400 }
      );
    }

    const [org] = await db
      .select({ whatsappConfig: organizations.whatsappConfig })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const cfg: any = org.whatsappConfig || {};
    const currentWallet = await computeWalletState(organizationId, cfg);

    const newBaseline =
      action === "TOP_UP"
        ? Number(((currentWallet.estimatedRemaining ?? 0) + numericAmount).toFixed(2))
        : Number(numericAmount.toFixed(2));

    const updatedConfig = {
      ...cfg,
      walletBaselineAmount: newBaseline,
      walletBaselineUpdatedAt: new Date().toISOString(),
      ...(action === "TOP_UP" ? { walletLastTopUpAmount: numericAmount } : {}),
    };

    await db
      .update(organizations)
      .set({
        whatsappConfig: updatedConfig,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, organizationId));

    const updatedWallet = await computeWalletState(organizationId, updatedConfig);

    return NextResponse.json({
      success: true,
      data: updatedWallet,
    });
  } catch (err: any) {
    console.error("[WhatsApp Status API POST Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to update wallet balance" },
      { status: 500 }
    );
  }
}
