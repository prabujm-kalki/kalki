import { Suspense } from "react";
import AdvanceDisbursementsClient from "./AdvanceDisbursementsClient";

export default function AdvanceDisbursementsPage() {
  return (
    <Suspense fallback={<div style={{ padding: "1.5rem", color: "#64748b" }}>Loading advance disbursements...</div>}>
      <AdvanceDisbursementsClient />
    </Suspense>
  );
}
