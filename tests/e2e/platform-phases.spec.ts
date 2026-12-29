import { expect, test } from "@playwright/test";

test.describe("Phase 1-5 UI & API Auth Boundaries", () => {
  test("unauthenticated access to new Phase 1-5 pages redirects to login", async ({ page }) => {
    for (const path of ["/approvals", "/reports", "/crm/pipeline", "/me/expenses"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login\?next=/);
      await expect(page.getByRole("heading", { name: "Sign in to Kalki BOS" })).toBeVisible();
    }
  });

  test("unauthenticated API calls to Phase 1-5 endpoints return 401", async ({ request }) => {
    const getEndpoints = [
      "/api/search?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000&q=test",
      "/api/approvals?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
      "/api/reports/saved?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
      "/api/finance/periods?organizationId=00000000-0000-0000-0000-000000000000",
      "/api/inventory/barcodes?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
      "/api/crm/deals?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
      "/api/hr/expenses?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
      "/api/hr/assets?organizationId=00000000-0000-0000-0000-000000000000&locationId=00000000-0000-0000-0000-000000000000",
    ];
    for (const url of getEndpoints) {
      const res = await request.get(url);
      expect(res.status()).toBe(401);
    }
  });
});
