import { Suspense } from "react";
import { EodReconciliationClient } from "@/components/inventory/EodReconciliationClient";
import { StatusMessage } from "@/components/StatusMessage";

export default function InventoryEodCountPage() {
  return (
    <Suspense fallback={<StatusMessage tone="loading">Loading EOD Stock Close…</StatusMessage>}>
      <EodReconciliationClient />
    </Suspense>
  );
}
