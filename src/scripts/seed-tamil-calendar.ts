import { db } from "../db";
import { sql } from "drizzle-orm";
import { syncTamilCalendarRange } from "../services/tamilCalendarSync";

async function ensureTables() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tamil_calendar_days (
      gregorian_date date PRIMARY KEY,
      tamil_month varchar(40) NOT NULL,
      tamil_day integer NOT NULL,
      tamil_year varchar(60) NOT NULL,
      thithi varchar(60) NOT NULL,
      paksham varchar(20) NOT NULL,
      nakshatram varchar(60) NOT NULL,
      nalla_neram jsonb NOT NULL,
      gowri_nalla_neram jsonb NOT NULL,
      rahu_kalam varchar(40) NOT NULL,
      yamagandam varchar(40) NOT NULL,
      kuligai varchar(40) NOT NULL,
      is_kari_naal boolean NOT NULL DEFAULT false,
      is_muhurtham boolean NOT NULL DEFAULT false,
      muhurtham_type varchar(20),
      is_manual_override boolean NOT NULL DEFAULT false,
      is_festival boolean NOT NULL DEFAULT false,
      festival_name_en varchar(160),
      festival_name_ta varchar(160),
      demand_score integer NOT NULL DEFAULT 0,
      demand_tier varchar(20) NOT NULL DEFAULT 'NORMAL',
      demand_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS calendar_demand_config (
      id serial PRIMARY KEY,
      allowed_weekdays jsonb NOT NULL DEFAULT '[0,1,3,4,5]'::jsonb,
      excluded_tamil_months jsonb NOT NULL DEFAULT '["Aadi","Purattasi","Margazhi"]'::jsonb,
      auspicious_thithis jsonb NOT NULL DEFAULT '["Dwitiya","Tritiya","Panchami","Saptami","Dashami","Ekadashi","Dwadashi","Trayodashi"]'::jsonb,
      auspicious_nakshatrams jsonb NOT NULL DEFAULT '["Rohini","Mrigashirsha","Magha","Uttara Phalguni","Hasta","Swati","Anuradha","Moola","Uttara Ashadha","Uttara Bhadrapada","Revati"]'::jsonb,
      peak_tamil_months jsonb NOT NULL DEFAULT '["Thai","Maasi","Panguni","Vaikasi","Aani","Aavani","Karthigai"]'::jsonb,
      low_tamil_months jsonb NOT NULL DEFAULT '["Aadi","Purattasi","Margazhi"]'::jsonb,
      valarpirai_muhurtham_weight integer NOT NULL DEFAULT 55,
      theipirai_muhurtham_weight integer NOT NULL DEFAULT 35,
      weekend_weight integer NOT NULL DEFAULT 20,
      peak_tamil_month_weight integer NOT NULL DEFAULT 15,
      low_tamil_month_penalty integer NOT NULL DEFAULT -25,
      festival_weight integer NOT NULL DEFAULT 10,
      peak_threshold integer NOT NULL DEFAULT 75,
      high_threshold integer NOT NULL DEFAULT 50,
      medium_threshold integer NOT NULL DEFAULT 25,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function main() {
  console.log("Ensuring Tamil Calendar tables exist...");
  await ensureTables();
  console.log("Seeding Tamil Calendar & Demand Engine (2026–2036) for Erode, TN...");
  const start = Date.now();
  const result = await syncTamilCalendarRange(2026, 2036);
  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(
    `Done in ${elapsed}s: ${result.upserted} days upserted, ${result.skippedManualOverrides} manual overrides preserved (total: ${result.totalProcessed}).`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Failed to seed Tamil Calendar:", err);
  process.exit(1);
});
