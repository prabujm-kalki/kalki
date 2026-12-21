-- Kalki BOS Inventory Full Module Migration (Idempotent & Non-Destructive)
-- Preserves all existing inventory_ledger, items, vendor_items, and purchase_orders rows.

-- 1. Extend inventory_ledger with business_date, unit_cost, source_type, reason_code
ALTER TABLE IF EXISTS inventory_ledger
  ADD COLUMN IF NOT EXISTS business_date date,
  ADD COLUMN IF NOT EXISTS unit_cost numeric,
  ADD COLUMN IF NOT EXISTS source_type text,
  ADD COLUMN IF NOT EXISTS reason_code text;

CREATE INDEX IF NOT EXISTS inventory_ledger_org_loc_item_recorded_idx
  ON inventory_ledger (organization_id, location_id, vendor_item_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS inventory_ledger_ref_event_idx
  ON inventory_ledger (organization_id, location_id, reference_id, event_type);

CREATE INDEX IF NOT EXISTS inventory_ledger_business_date_idx
  ON inventory_ledger (organization_id, location_id, business_date);

-- 2. Create item_recipes (was missing from migrations!)
-- location_id NULL = organization-wide template; non-NULL = branch-specific override.
CREATE TABLE IF NOT EXISTS item_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid,
  sellable_item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  output_item_id uuid REFERENCES items(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT 'Standard Recipe',
  yield_quantity numeric NOT NULL DEFAULT 1,
  is_sub_recipe boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  notes text,
  created_by text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT item_recipes_organization_location_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

-- Ensure columns exist if table was partially created elsewhere
ALTER TABLE item_recipes
  ADD COLUMN IF NOT EXISTS output_item_id uuid REFERENCES items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_sub_recipe boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS created_by text;

ALTER TABLE item_recipes ALTER COLUMN location_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS item_recipes_sellable_item_idx
  ON item_recipes (sellable_item_id);

CREATE INDEX IF NOT EXISTS item_recipes_org_loc_active_idx
  ON item_recipes (organization_id, location_id, is_active);

-- 3. Create item_recipe_lines (was missing from migrations!)
CREATE TABLE IF NOT EXISTS item_recipe_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES item_recipes(id) ON DELETE CASCADE,
  ingredient_item_id uuid NOT NULL REFERENCES items(id),
  vendor_item_id uuid REFERENCES vendor_items(id),
  quantity numeric NOT NULL,
  unit text NOT NULL,
  wastage_percent numeric NOT NULL DEFAULT 0,
  notes text
);

CREATE INDEX IF NOT EXISTS item_recipe_lines_recipe_idx
  ON item_recipe_lines (recipe_id);

CREATE INDEX IF NOT EXISTS item_recipe_lines_ingredient_idx
  ON item_recipe_lines (ingredient_item_id);

-- 4. Create pos_item_mappings (TM Bill / POS Dish -> RECIPE | DIRECT | NONE)
CREATE TABLE IF NOT EXISTS pos_item_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid,
  provider_name text NOT NULL DEFAULT 'TMBILL',
  external_item_id text,
  external_title text NOT NULL,
  normalized_title text NOT NULL,
  product_group_name text,
  internal_item_id uuid REFERENCES items(id) ON DELETE SET NULL,
  vendor_item_id uuid REFERENCES vendor_items(id) ON DELETE SET NULL,
  stock_mode text NOT NULL DEFAULT 'UNMAPPED',
  is_manual boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  last_price numeric,
  sold_qty_30d numeric NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pos_item_mappings_org_loc_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS pos_item_mappings_unique_idx
  ON pos_item_mappings (
    organization_id,
    COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid),
    provider_name,
    COALESCE(external_item_id, ''),
    normalized_title
  );

CREATE INDEX IF NOT EXISTS pos_item_mappings_org_mode_idx
  ON pos_item_mappings (organization_id, stock_mode, is_active);

CREATE INDEX IF NOT EXISTS pos_item_mappings_internal_item_idx
  ON pos_item_mappings (internal_item_id);

CREATE INDEX IF NOT EXISTS pos_item_mappings_norm_title_idx
  ON pos_item_mappings (organization_id, normalized_title);

-- 5. Create inventory_settings (location override -> org default)
CREATE TABLE IF NOT EXISTS inventory_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid,
  auto_deduct_on_sale boolean NOT NULL DEFAULT true,
  inventory_start_date date,
  allow_negative_stock boolean NOT NULL DEFAULT true,
  blind_eod_count boolean NOT NULL DEFAULT false,
  variance_tolerance_pct numeric NOT NULL DEFAULT 2,
  variance_alert_amount numeric NOT NULL DEFAULT 500,
  auto_post_eod_adjustment boolean NOT NULL DEFAULT false,
  require_waste_approval_above_amount numeric NOT NULL DEFAULT 500,
  default_wastage_reason text NOT NULL DEFAULT 'SPOILAGE',
  business_day_start_time text NOT NULL DEFAULT '06:00',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_settings_org_loc_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS inventory_settings_unique_scope_idx
  ON inventory_settings (
    organization_id,
    COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- 6. Create stock_count_sessions & stock_count_lines (Unified EOD Closing Stock & Reconciliation)
CREATE TABLE IF NOT EXISTS stock_count_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid NOT NULL,
  business_date date NOT NULL,
  session_type text NOT NULL DEFAULT 'EOD',
  status text NOT NULL DEFAULT 'SUBMITTED',
  submitted_by_user_id text REFERENCES "user"(id),
  submitted_by_employee_id uuid REFERENCES employees(id),
  approved_by_user_id text REFERENCES "user"(id),
  approved_at timestamptz,
  rejection_reason text,
  task_instance_id uuid,
  total_items integer NOT NULL DEFAULT 0,
  matched_items integer NOT NULL DEFAULT 0,
  shortage_count integer NOT NULL DEFAULT 0,
  surplus_count integer NOT NULL DEFAULT 0,
  total_shortage_value numeric NOT NULL DEFAULT 0,
  total_surplus_value numeric NOT NULL DEFAULT 0,
  unmapped_sales_count integer NOT NULL DEFAULT 0,
  blind_count boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_count_sessions_org_loc_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

CREATE INDEX IF NOT EXISTS stock_count_sessions_org_loc_date_idx
  ON stock_count_sessions (organization_id, location_id, business_date DESC);

CREATE TABLE IF NOT EXISTS stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES stock_count_sessions(id) ON DELETE CASCADE,
  item_id uuid REFERENCES items(id),
  vendor_item_id uuid NOT NULL REFERENCES vendor_items(id),
  item_name text NOT NULL,
  stock_mode text NOT NULL DEFAULT 'RAW_MATERIAL',
  unit_of_measure text NOT NULL,
  prep_unit text,
  prep_unit_conversion numeric,
  opening_qty numeric NOT NULL DEFAULT 0,
  receipt_qty numeric NOT NULL DEFAULT 0,
  transfer_in_qty numeric NOT NULL DEFAULT 0,
  transfer_out_qty numeric NOT NULL DEFAULT 0,
  waste_qty numeric NOT NULL DEFAULT 0,
  sale_deduction_qty numeric NOT NULL DEFAULT 0,
  expected_qty numeric NOT NULL DEFAULT 0,
  physical_raw_qty numeric NOT NULL DEFAULT 0,
  physical_prep_qty numeric NOT NULL DEFAULT 0,
  physical_qty numeric NOT NULL DEFAULT 0,
  variance_qty numeric NOT NULL DEFAULT 0,
  variance_pct numeric NOT NULL DEFAULT 0,
  unit_cost numeric NOT NULL DEFAULT 0,
  variance_value numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'MATCHED',
  reason_code text,
  notes text,
  ledger_entry_id uuid REFERENCES inventory_ledger(id)
);

CREATE INDEX IF NOT EXISTS stock_count_lines_session_idx
  ON stock_count_lines (session_id);

CREATE INDEX IF NOT EXISTS stock_count_lines_vendor_item_idx
  ON stock_count_lines (vendor_item_id);

-- 7. Create wastage_logs (Spoilage, Damage, Expiry, Kitchen Error, Staff Meals)
CREATE TABLE IF NOT EXISTS wastage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid NOT NULL,
  business_date date NOT NULL,
  item_id uuid REFERENCES items(id),
  vendor_item_id uuid NOT NULL REFERENCES vendor_items(id),
  item_name text NOT NULL,
  unit_of_measure text NOT NULL,
  quantity numeric NOT NULL,
  unit_cost numeric NOT NULL DEFAULT 0,
  total_value numeric NOT NULL DEFAULT 0,
  reason_code text NOT NULL DEFAULT 'SPOILAGE',
  notes text,
  evidence_url text,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL',
  recorded_by_employee_id uuid NOT NULL REFERENCES employees(id),
  recorded_by_user_id text REFERENCES "user"(id),
  approved_by_user_id text REFERENCES "user"(id),
  approved_at timestamptz,
  rejection_reason text,
  ledger_entry_id uuid REFERENCES inventory_ledger(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wastage_logs_org_loc_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

CREATE INDEX IF NOT EXISTS wastage_logs_org_loc_date_idx
  ON wastage_logs (organization_id, location_id, business_date DESC);

-- 8. Create stock_transfers & stock_transfer_lines (Inter-Branch Transfers)
CREATE TABLE IF NOT EXISTS stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  transfer_number text NOT NULL,
  from_location_id uuid NOT NULL,
  to_location_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'REQUESTED',
  requested_by_user_id text REFERENCES "user"(id),
  dispatched_by_user_id text REFERENCES "user"(id),
  received_by_user_id text REFERENCES "user"(id),
  dispatched_at timestamptz,
  received_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_transfers_from_loc_fk
    FOREIGN KEY (organization_id, from_location_id) REFERENCES locations(organization_id, id),
  CONSTRAINT stock_transfers_to_loc_fk
    FOREIGN KEY (organization_id, to_location_id) REFERENCES locations(organization_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS stock_transfers_org_number_idx
  ON stock_transfers (organization_id, transfer_number);

CREATE TABLE IF NOT EXISTS stock_transfer_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  item_id uuid REFERENCES items(id),
  from_vendor_item_id uuid NOT NULL REFERENCES vendor_items(id),
  to_vendor_item_id uuid REFERENCES vendor_items(id),
  item_name text NOT NULL,
  unit_of_measure text NOT NULL,
  requested_qty numeric NOT NULL,
  dispatched_qty numeric,
  received_qty numeric,
  unit_cost numeric NOT NULL DEFAULT 0,
  notes text
);

CREATE INDEX IF NOT EXISTS stock_transfer_lines_transfer_idx
  ON stock_transfer_lines (transfer_id);

-- 9. Create production_batches & production_batch_lines (Sub-Recipe / Batch Prep)
CREATE TABLE IF NOT EXISTS production_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  location_id uuid NOT NULL,
  batch_number text NOT NULL,
  business_date date NOT NULL,
  recipe_id uuid NOT NULL REFERENCES item_recipes(id),
  output_item_id uuid NOT NULL REFERENCES items(id),
  output_vendor_item_id uuid REFERENCES vendor_items(id),
  output_item_name text NOT NULL,
  planned_yield numeric NOT NULL,
  actual_yield numeric NOT NULL,
  unit_of_measure text NOT NULL,
  total_input_cost numeric NOT NULL DEFAULT 0,
  unit_output_cost numeric NOT NULL DEFAULT 0,
  recorded_by_employee_id uuid NOT NULL REFERENCES employees(id),
  recorded_by_user_id text REFERENCES "user"(id),
  output_ledger_entry_id uuid REFERENCES inventory_ledger(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT production_batches_org_loc_fk
    FOREIGN KEY (organization_id, location_id) REFERENCES locations(organization_id, id)
);

CREATE INDEX IF NOT EXISTS production_batches_org_loc_date_idx
  ON production_batches (organization_id, location_id, business_date DESC);

CREATE TABLE IF NOT EXISTS production_batch_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
  ingredient_item_id uuid NOT NULL REFERENCES items(id),
  vendor_item_id uuid REFERENCES vendor_items(id),
  item_name text NOT NULL,
  unit_of_measure text NOT NULL,
  quantity_used numeric NOT NULL,
  unit_cost numeric NOT NULL DEFAULT 0,
  total_cost numeric NOT NULL DEFAULT 0,
  ledger_entry_id uuid REFERENCES inventory_ledger(id)
);

CREATE INDEX IF NOT EXISTS production_batch_lines_batch_idx
  ON production_batch_lines (batch_id);
