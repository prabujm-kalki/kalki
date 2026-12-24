import { NextRequest, NextResponse } from "next/server";
import { getWhatsAppCredentials } from "@/lib/whatsapp";

/**
 * Proxies Meta WhatsApp Cloud API media downloads so the browser can render
 * inbound images, audio voice notes, videos, and documents without exposing the API token.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  try {
    const { mediaId } = await context.params;
    const organizationId = req.nextUrl.searchParams.get("organizationId") || undefined;

    if (!mediaId || !/^[a-zA-Z0-9_-]+$/.test(mediaId)) {
      return NextResponse.json({ error: "Invalid mediaId" }, { status: 400 });
    }

    const { apiToken } = await getWhatsAppCredentials(organizationId);
    if (!apiToken) {
      return NextResponse.json({ error: "WhatsApp credentials not configured" }, { status: 400 });
    }

    // 1. Resolve temporary download URL from Meta Graph API
    const metaRes = await fetch(`https://graph.facebook.com/v19.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    const metaData = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !metaData?.url) {
      return NextResponse.json(
        { error: metaData?.error?.message || "Failed to resolve WhatsApp media URL" },
        { status: metaRes.status || 502 }
      );
    }

    // 2. Fetch binary media stream from Meta CDN using Bearer token
    const mediaRes = await fetch(metaData.url, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    if (!mediaRes.ok || !mediaRes.body) {
      return NextResponse.json(
        { error: `Failed to download media (HTTP ${mediaRes.status})` },
        { status: mediaRes.status || 502 }
      );
    }

    const contentType =
      mediaRes.headers.get("content-type") || metaData.mime_type || "application/octet-stream";

    return new NextResponse(mediaRes.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err: any) {
    console.error("[WhatsApp Media Proxy Error]:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to proxy WhatsApp media" },
      { status: 500 }
    );
  }
}
