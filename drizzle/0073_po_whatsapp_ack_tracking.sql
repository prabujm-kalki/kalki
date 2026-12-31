ALTER TABLE "purchase_orders"
  ADD COLUMN IF NOT EXISTS "whatsapp_message_id" text,
  ADD COLUMN IF NOT EXISTS "whatsapp_delivery_status" text,
  ADD COLUMN IF NOT EXISTS "whatsapp_sent_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "whatsapp_read_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "vendor_ack_status" text,
  ADD COLUMN IF NOT EXISTS "vendor_ack_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "vendor_ack_note" text,
  ADD COLUMN IF NOT EXISTS "vendor_ack_source" text;

CREATE INDEX IF NOT EXISTS "purchase_orders_whatsapp_message_id_idx"
  ON "purchase_orders" ("whatsapp_message_id");
