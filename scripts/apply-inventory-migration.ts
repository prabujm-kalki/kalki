import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const sqlPath = path.join(process.cwd(), "drizzle", "0067_inventory_full_module.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  const client = new Client({ connectionString });
  await client.connect();
  try {
    console.log("Applying drizzle/0067_inventory_full_module.sql ...");
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
    console.log("Migration applied successfully.");

    const check = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'item_recipes',
          'item_recipe_lines',
          'pos_item_mappings',
          'inventory_settings',
          'stock_count_sessions',
          'stock_count_lines',
          'wastage_logs',
          'stock_transfers',
          'stock_transfer_lines',
          'production_batches',
          'production_batch_lines'
        )
      ORDER BY table_name
    `);
    console.log("Verified tables:", check.rows.map((r) => r.table_name));
    if (check.rows.length !== 11) {
      throw new Error(`Expected 11 tables, found ${check.rows.length}`);
    }

    const colCheck = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'inventory_ledger'
        AND column_name IN ('business_date', 'unit_cost', 'source_type', 'reason_code')
      ORDER BY column_name
    `);
    console.log("Verified inventory_ledger columns:", colCheck.rows.map((r) => r.column_name));
    if (colCheck.rows.length !== 4) {
      throw new Error(`Expected 4 new columns on inventory_ledger, found ${colCheck.rows.length}`);
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
