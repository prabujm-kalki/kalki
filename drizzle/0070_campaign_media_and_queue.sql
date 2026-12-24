-- Add media header & queued template params support to marketing_campaigns
ALTER TABLE "marketing_campaigns"
  ADD COLUMN IF NOT EXISTS "header_media_type" varchar(20),
  ADD COLUMN IF NOT EXISTS "header_media_id" text,
  ADD COLUMN IF NOT EXISTS "header_media_url" text,
  ADD COLUMN IF NOT EXISTS "template_params" jsonb DEFAULT '[]'::jsonb;

-- Speed up batched queue claiming on large campaigns (thousands of recipients)
CREATE INDEX IF NOT EXISTS "idx_campaign_audiences_queue"
  ON "campaign_audiences" ("campaign_id", "delivery_status", "created_at");
