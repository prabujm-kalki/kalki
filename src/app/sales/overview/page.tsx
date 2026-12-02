import { SalesOverview } from "@/components/sales/SalesOverview";
import { fetchSalesDashboardMetrics } from "@/app/sales/dashboard-actions";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    organizationId?: string;
    locationId?: string;
  }>;
}

export default async function Page(props: PageProps) {
  const searchParams = await props.searchParams;
  const organizationId = searchParams.organizationId;
  const locationId = searchParams.locationId || "ALL";

  let initialMetrics = undefined;
  if (organizationId) {
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 30);
    const prevEndDate = new Date(startDate);
    prevEndDate.setDate(prevEndDate.getDate() - 1);
    const prevStartDate = new Date(prevEndDate);
    prevStartDate.setDate(prevStartDate.getDate() - 30);

    initialMetrics = await fetchSalesDashboardMetrics(organizationId, locationId, {
      startDate: startDate.toISOString().slice(0, 10),
      endDate: today.toISOString().slice(0, 10),
      prevStartDate: prevStartDate.toISOString().slice(0, 10),
      prevEndDate: prevEndDate.toISOString().slice(0, 10),
      viewType: "Daily",
    });
  }

  return (
    <div className="p-6">
      <SalesOverview initialMetrics={initialMetrics} />
    </div>
  );
}
