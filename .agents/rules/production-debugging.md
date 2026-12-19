# Production Debugging & Root-Cause Verification Rule

When a user reports a production bug or unexpected behavior, follow these mandatory checkpoints before proposing a cause or fix:

1. **Inspect Production Logs & DB First**:
   - Check `/home/ubuntu/.pm2/logs/kalki-web-error.log` (and `kalki-cron` logs if relevant) via SSH (`$HOME/.ssh/oracle_kalki.key`) for actual runtime errors.
   - Run read-only `SELECT` queries on the production database for the specific location, user, or record reported.
   - Never ask the user to check configuration or guess causes that can be verified directly in the database or logs.

2. **Verify Actual Schema Columns**:
   - Always verify exact column names in `src/db/schema.ts` (or via a `SELECT` on the live table) before writing Drizzle queries. Never assume column names like `parLevel` or `businessRoleId` exist without checking.

3. **Restart Both `kalki-web` and `kalki-cron` When Needed**:
   - When deploying changes that affect scheduled/background jobs (e.g. `src/domains/purchasing/purchaseScheduleTasks.ts` or cron handlers), verify `kalki-cron` is also restarted alongside `kalki-web`.
