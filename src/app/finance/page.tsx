import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { AccountsDashboardClient } from "@/components/accounts/DashboardClient";
import { getFinanceDashboardMetrics } from "@/domains/finance/dashboard";
import { db } from "@/db";
import { locations } from "@/db/schema";
import { eq } from "drizzle-orm";

export const metadata = {
  title: "Accounts Dashboard | Kalki BOS",
};

export default async function AccountsDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ organizationId?: string; locationId?: string }>;
}) {
  const [reqHeaders, resolvedParams] = await Promise.all([
    headers(),
    searchParams ?? Promise.resolve({} as { organizationId?: string; locationId?: string }),
  ]);

  const session = await auth.api.getSession({ headers: reqHeaders });

  if (!session?.user) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-900 text-white">
        Authentication required.
      </div>
    );
  }

  const orgId = typeof resolvedParams?.organizationId === "string" ? resolvedParams.organizationId : undefined;
  const locId = typeof resolvedParams?.locationId === "string" && resolvedParams.locationId ? resolvedParams.locationId : "ALL";

  let initialMetrics: any = null;
  let initialLocations: any[] = [];
  let initialScopeKey: string | null = null;

  if (orgId) {
    const today = new Date();
    const startDate = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split("T")[0];
    const endDate = today.toISOString().split("T")[0];

    try {
      const [metricsResult, locsResult] = await Promise.all([
        getFinanceDashboardMetrics(session.user as any, orgId, locId, { startDate, endDate }),
        db.select().from(locations).where(eq(locations.organizationId, orgId)),
      ]);
      initialMetrics = metricsResult;
      initialLocations = locsResult;
      initialScopeKey = `${orgId}:${locId}:THIS_MONTH:2026-27`;
    } catch {
      // Fallback to client fetch if SSR preload fails (e.g. authorization mismatch)
    }
  }

  return (
    <AccountsDashboardClient
      initialMetrics={initialMetrics}
      initialLocations={initialLocations}
      initialScopeKey={initialScopeKey}
    />
  );
}
