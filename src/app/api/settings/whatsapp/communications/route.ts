import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { whatsappCommunications, customers, vendors } from "@/db/schema";
import { eq, desc, and, or, gte, sql } from "drizzle-orm";
import {
  sendWhatsAppTextMessage,
  sendWhatsAppTemplate,
  sendWhatsAppMediaMessage,
  type WhatsAppMediaType,
} from "@/lib/whatsapp";

const DEFAULT_WINDOW_DAYS = 180; // 6 months

/**
 * WhatsApp Communications Real-time Query & Reply API
 * 
 * GET:
 *  - mode=threads: Server-side grouped conversation threads over a configurable window (default 180 days),
 *    with pagination (limit/offset), server-side search, and inbound-only filter.
 *  - phone=...: Paginated message history for a single contact thread (default limit=50, days=180).
 *  - default: Flat list of latest communications (up to 100) for settings/log previews.
 * POST: Sends an outbound response (text message, media, or template) and logs it in real-time.
 */

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId");
    const mode = searchParams.get("mode");
    const customerId = searchParams.get("customerId");
    const vendorId = searchParams.get("vendorId");
    const phone = searchParams.get("phone");
    const search = (searchParams.get("search") || "").trim();
    const filter = (searchParams.get("filter") || "all").toLowerCase();

    const daysParam = searchParams.get("days");
    const days = daysParam === "0"
      ? 0
      : Math.min(Math.max(Number(daysParam || DEFAULT_WINDOW_DAYS) || DEFAULT_WINDOW_DAYS, 1), 3650);
    const sinceDate = days > 0 ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;

    if (!organizationId) {
      return NextResponse.json({ error: "organizationId is required" }, { status: 400 });
    }

    if (mode === "threads") {
      const limit = Math.min(Math.max(Number(searchParams.get("limit") || 40) || 40, 1), 100);
      const offset = Math.max(Number(searchParams.get("offset") || 0) || 0, 0);
      const sinceIso = (sinceDate || new Date(0)).toISOString();
      const pattern = `%${search}%`;

      const searchJoin = search
        ? sql`INNER JOIN (
            SELECT DISTINCT contact_key
            FROM non_empty
            WHERE raw_phone ILIKE ${pattern}
               OR contact_key ILIKE ${pattern}
               OR COALESCE(customer_name, '') ILIKE ${pattern}
               OR COALESCE(vendor_name, '') ILIKE ${pattern}
               OR COALESCE(metadata->>'senderName', '') ILIKE ${pattern}
               OR COALESCE(content, '') ILIKE ${pattern}
          ) mk ON mk.contact_key = ne.contact_key`
        : sql``;

      const havingClause = filter === "inbound"
        ? sql`HAVING BOOL_OR(direction = 'INBOUND') = true`
        : sql``;

      const result = await db.execute(sql`
        WITH scoped AS (
          SELECT
            wc.id,
            wc.direction,
            wc.status,
            wc.message_type,
            wc.content,
            wc.media_url,
            wc.metadata,
            wc.sender_number,
            wc.recipient_number,
            wc.meta_message_id,
            wc.created_at,
            c.name AS customer_name,
            c.phone AS customer_phone,
            v.name AS vendor_name,
            CASE WHEN wc.direction = 'INBOUND' THEN wc.sender_number ELSE wc.recipient_number END AS raw_phone,
            RIGHT(
              REGEXP_REPLACE(
                CASE WHEN wc.direction = 'INBOUND' THEN wc.sender_number ELSE wc.recipient_number END,
                '\\D',
                '',
                'g'
              ),
              10
            ) AS contact_key
          FROM whatsapp_communications wc
          LEFT JOIN customers c ON c.id = wc.customer_id
          LEFT JOIN vendors v ON v.id = wc.vendor_id
          WHERE wc.organization_id = ${organizationId}::uuid
            AND wc.created_at >= ${sinceIso}::timestamptz
        ),
        non_empty AS (
          SELECT * FROM scoped WHERE contact_key <> ''
        ),
        filtered AS (
          SELECT ne.*
          FROM non_empty ne
          ${searchJoin}
        ),
        agg AS (
          SELECT
            contact_key,
            COUNT(*)::int AS message_count,
            BOOL_OR(direction = 'INBOUND') AS has_inbound,
            MAX(created_at) FILTER (WHERE direction = 'INBOUND') AS last_inbound_at,
            MAX(created_at) AS latest_at,
            MAX(COALESCE(NULLIF(customer_name, ''), NULLIF(vendor_name, ''), NULLIF(metadata->>'senderName', ''))) AS resolved_name
          FROM filtered
          GROUP BY contact_key
          ${havingClause}
        ),
        latest_msg AS (
          SELECT DISTINCT ON (contact_key)
            contact_key,
            id,
            direction,
            status,
            message_type,
            content,
            media_url,
            metadata,
            sender_number,
            recipient_number,
            meta_message_id,
            created_at,
            raw_phone,
            customer_name,
            customer_phone,
            vendor_name
          FROM filtered
          ORDER BY contact_key, created_at DESC
        )
        SELECT
          a.contact_key,
          lm.raw_phone AS contact_phone,
          COALESCE(
            NULLIF(lm.customer_name, ''),
            NULLIF(lm.vendor_name, ''),
            NULLIF(lm.metadata->>'senderName', ''),
            a.resolved_name,
            lm.raw_phone
          ) AS contact_name,
          a.message_count,
          a.has_inbound,
          a.last_inbound_at,
          lm.id AS latest_id,
          lm.direction AS latest_direction,
          lm.status AS latest_status,
          lm.message_type AS latest_message_type,
          lm.content AS latest_content,
          lm.media_url AS latest_media_url,
          lm.metadata AS latest_metadata,
          lm.sender_number AS latest_sender_number,
          lm.recipient_number AS latest_recipient_number,
          lm.meta_message_id AS latest_meta_message_id,
          lm.created_at AS latest_created_at,
          lm.customer_name AS latest_customer_name,
          lm.customer_phone AS latest_customer_phone,
          lm.vendor_name AS latest_vendor_name
        FROM agg a
        JOIN latest_msg lm ON lm.contact_key = a.contact_key
        ORDER BY a.latest_at DESC
        LIMIT ${limit + 1} OFFSET ${offset}
      `);

      const rows: any[] = (result as any).rows ?? (Array.isArray(result) ? result : []);
      const hasMore = rows.length > limit;
      const sliced = hasMore ? rows.slice(0, limit) : rows;

      const threads = sliced.map((r) => ({
        contactKey: r.contact_key,
        contactPhone: r.contact_phone,
        contactName: r.contact_name,
        messageCount: Number(r.message_count || 0),
        hasInbound: Boolean(r.has_inbound),
        lastInboundAt: r.last_inbound_at ? new Date(r.last_inbound_at).toISOString() : null,
        latestMessage: {
          id: r.latest_id,
          direction: r.latest_direction,
          status: r.latest_status,
          messageType: r.latest_message_type,
          content: r.latest_content,
          mediaUrl: r.latest_media_url,
          metadata: r.latest_metadata,
          senderNumber: r.latest_sender_number,
          recipientNumber: r.latest_recipient_number,
          metaMessageId: r.latest_meta_message_id,
          createdAt: new Date(r.latest_created_at).toISOString(),
          customerName: r.latest_customer_name,
          customerPhone: r.latest_customer_phone,
          vendorName: r.latest_vendor_name,
        },
      }));

      return NextResponse.json({
        success: true,
        data: threads,
        hasMore,
        windowDays: days,
      });
    }

    const defaultLimit = phone ? 50 : 50;
    const maxLimit = phone ? 200 : 100;
    const limit = Math.min(Math.max(Number(searchParams.get("limit") || defaultLimit) || defaultLimit, 1), maxLimit);
    const offset = Math.max(Number(searchParams.get("offset") || 0) || 0, 0);

    const conditions = [eq(whatsappCommunications.organizationId, organizationId)];

    if (phone && sinceDate) {
      conditions.push(gte(whatsappCommunications.createdAt, sinceDate));
    }
    if (customerId) {
      conditions.push(eq(whatsappCommunications.customerId, customerId));
    }
    if (vendorId) {
      conditions.push(eq(whatsappCommunications.vendorId, vendorId));
    }
    if (phone) {
      const cleanDigits = phone.replace(/\D/g, "");
      const phoneKey = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;
      conditions.push(
        or(
          sql`${whatsappCommunications.senderNumber} LIKE ${`%${phoneKey}%`}`,
          sql`${whatsappCommunications.recipientNumber} LIKE ${`%${phoneKey}%`}`
        )!
      );
    }

    const logs = await db
      .select({
        id: whatsappCommunications.id,
        direction: whatsappCommunications.direction,
        status: whatsappCommunications.status,
        messageType: whatsappCommunications.messageType,
        content: whatsappCommunications.content,
        mediaUrl: whatsappCommunications.mediaUrl,
        metadata: whatsappCommunications.metadata,
        senderNumber: whatsappCommunications.senderNumber,
        recipientNumber: whatsappCommunications.recipientNumber,
        metaMessageId: whatsappCommunications.metaMessageId,
        createdAt: whatsappCommunications.createdAt,
        customerId: whatsappCommunications.customerId,
        customerName: customers.name,
        customerPhone: customers.phone,
        vendorId: whatsappCommunications.vendorId,
        vendorName: vendors.name,
      })
      .from(whatsappCommunications)
      .leftJoin(customers, eq(whatsappCommunications.customerId, customers.id))
      .leftJoin(vendors, eq(whatsappCommunications.vendorId, vendors.id))
      .where(and(...conditions))
      .orderBy(desc(whatsappCommunications.createdAt))
      .limit(limit + 1)
      .offset(offset);

    const hasMore = logs.length > limit;
    const data = hasMore ? logs.slice(0, limit) : logs;

    return NextResponse.json({
      success: true,
      data,
      hasMore,
    });
  } catch (err: any) {
    console.error("[WhatsApp Logs API Error]:", err);
    return NextResponse.json({ error: err?.message || "Failed to fetch communications" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const organizationId = String(form.get("organizationId") || "").trim();
      const to = String(form.get("to") || "").trim();
      const caption = String(form.get("text") || form.get("caption") || "").trim();
      const file = form.get("file");

      if (!organizationId || !to || !(file instanceof File)) {
        return NextResponse.json(
          { error: "organizationId, 'to' recipient number, and 'file' are required." },
          { status: 400 }
        );
      }

      const mimeType = file.type || "application/octet-stream";
      const mediaType: WhatsAppMediaType = mimeType.startsWith("image/")
        ? "image"
        : mimeType.startsWith("audio/")
        ? "audio"
        : mimeType.startsWith("video/")
        ? "video"
        : "document";

      const buffer = Buffer.from(await file.arrayBuffer());
      const result = await sendWhatsAppMediaMessage(
        to,
        buffer,
        file.name || "attachment",
        mimeType,
        mediaType,
        caption || undefined,
        organizationId
      );

      if (!result.success) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        messageId: result.messageId,
        mediaType,
      });
    }

    const body = await req.json();
    const { organizationId, to, text, templateName, templateParams, templateLanguage } = body;

    if (!organizationId || !to) {
      return NextResponse.json({ error: "organizationId and 'to' recipient number are required." }, { status: 400 });
    }

    let result;
    if (templateName) {
      result = await sendWhatsAppTemplate(to, templateName, templateParams || [], organizationId, templateLanguage);
    } else if (text) {
      result = await sendWhatsAppTextMessage(to, text, organizationId);
    } else {
      return NextResponse.json({ error: "Either 'text', 'templateName', or 'file' must be provided." }, { status: 400 });
    }

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      messageId: result.messageId,
    });
  } catch (err: any) {
    console.error("[WhatsApp Outbound API Error]:", err);
    return NextResponse.json({ error: err?.message || "Failed to dispatch message" }, { status: 500 });
  }
}
