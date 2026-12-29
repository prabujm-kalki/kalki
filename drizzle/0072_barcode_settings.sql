ALTER TABLE "inventory_settings"
  ADD COLUMN IF NOT EXISTS "barcode_prefix" text NOT NULL DEFAULT 'ITM',
  ADD COLUMN IF NOT EXISTS "barcode_separator" text NOT NULL DEFAULT '-',
  ADD COLUMN IF NOT EXISTS "barcode_digits" integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "barcode_next_number" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "auto_generate_barcode" boolean NOT NULL DEFAULT true;
