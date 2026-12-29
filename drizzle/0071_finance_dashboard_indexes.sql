CREATE INDEX IF NOT EXISTS "journal_entries_org_status_date_idx" ON "journal_entries" ("organization_id", "status", "entry_date");
CREATE INDEX IF NOT EXISTS "journal_line_items_entry_acc_loc_idx" ON "journal_line_items" ("journal_entry_id", "account_id", "location_id");
