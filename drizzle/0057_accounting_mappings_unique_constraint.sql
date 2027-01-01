-- Migration 0057: Ensure accounting_mappings_unique constraint and org index exist
-- Fixes PostgreSQL 42P10 ("there is no unique or exclusion constraint matching the ON CONFLICT specification")
-- on databases where accounting_mappings was created prior to migration 0028.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'accounting_mappings_unique'
      AND conrelid = 'public.accounting_mappings'::regclass
  ) THEN
    ALTER TABLE "accounting_mappings"
      ADD CONSTRAINT "accounting_mappings_unique"
      UNIQUE ("organization_id", "source_module", "mapping_type", "source_reference_id");
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "accounting_mappings_org_idx"
  ON "accounting_mappings" USING btree ("organization_id");
