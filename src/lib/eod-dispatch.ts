import { db } from "@/db";
import { sql } from "drizzle-orm";

export interface EodDispatchStatus {
  pdfSent: boolean;
  excelSent: boolean;
  ownerPhone: string | null;
  deliveryMode: string | null;
  sentAt: string | null;
}

export async function ensureEodDispatchesTable(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS eod_report_dispatches (
      organization_id UUID NOT NULL,
      location_id UUID NOT NULL,
      date DATE NOT NULL,
      pdf_sent BOOLEAN NOT NULL DEFAULT FALSE,
      excel_sent BOOLEAN NOT NULL DEFAULT FALSE,
      owner_phone TEXT,
      delivery_mode TEXT,
      sent_by_user_id TEXT,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (organization_id, location_id, date)
    )
  `);
}

export async function recordEodReportDispatch(params: {
  organizationId: string;
  locationId: string;
  date: string;
  pdfSent: boolean;
  excelSent: boolean;
  ownerPhone: string;
  deliveryMode: string;
  sentByUserId?: string | null;
}): Promise<void> {
  await ensureEodDispatchesTable();
  await db.execute(sql`
    INSERT INTO eod_report_dispatches (
      organization_id,
      location_id,
      date,
      pdf_sent,
      excel_sent,
      owner_phone,
      delivery_mode,
      sent_by_user_id,
      sent_at
    )
    VALUES (
      ${params.organizationId}::uuid,
      ${params.locationId}::uuid,
      ${params.date}::date,
      ${params.pdfSent},
      ${params.excelSent},
      ${params.ownerPhone},
      ${params.deliveryMode},
      ${params.sentByUserId ?? null},
      NOW()
    )
    ON CONFLICT (organization_id, location_id, date)
    DO UPDATE SET
      pdf_sent = eod_report_dispatches.pdf_sent OR EXCLUDED.pdf_sent,
      excel_sent = eod_report_dispatches.excel_sent OR EXCLUDED.excel_sent,
      owner_phone = COALESCE(EXCLUDED.owner_phone, eod_report_dispatches.owner_phone),
      delivery_mode = EXCLUDED.delivery_mode,
      sent_by_user_id = COALESCE(EXCLUDED.sent_by_user_id, eod_report_dispatches.sent_by_user_id),
      sent_at = NOW()
  `);
}

export async function getEodDispatchStatus(params: {
  organizationId: string;
  locationId: string;
  date: string;
}): Promise<EodDispatchStatus> {
  try {
    await ensureEodDispatchesTable();
    const res = await db.execute(sql`
      SELECT pdf_sent, excel_sent, owner_phone, delivery_mode, sent_at
      FROM eod_report_dispatches
      WHERE organization_id = ${params.organizationId}::uuid
        AND location_id = ${params.locationId}::uuid
        AND date = ${params.date}::date
      LIMIT 1
    `);
    const row = res.rows?.[0] as Record<string, unknown> | undefined;
    if (!row) {
      return {
        pdfSent: false,
        excelSent: false,
        ownerPhone: null,
        deliveryMode: null,
        sentAt: null,
      };
    }
    return {
      pdfSent: Boolean(row.pdf_sent),
      excelSent: Boolean(row.excel_sent),
      ownerPhone: row.owner_phone ? String(row.owner_phone) : null,
      deliveryMode: row.delivery_mode ? String(row.delivery_mode) : null,
      sentAt: row.sent_at ? String(row.sent_at) : null,
    };
  } catch {
    return {
      pdfSent: false,
      excelSent: false,
      ownerPhone: null,
      deliveryMode: null,
      sentAt: null,
    };
  }
}
