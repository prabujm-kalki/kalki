import { ArrangeVendorItemsClient } from "@/components/purchasing/ArrangeVendorItemsClient";

export default async function ArrangeVendorItemsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ArrangeVendorItemsClient vendorId={id} />;
}
