import { syncTamilCalendarRange } from "../services/tamilCalendarSync";

async function main() {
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
