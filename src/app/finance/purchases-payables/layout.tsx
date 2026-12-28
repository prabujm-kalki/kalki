import type { ReactNode } from "react";
import { PurchasesSubNav } from "./PurchasesSubNav";

export default function PurchasesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, width: "100%" }}>
      <PurchasesSubNav />
      <div style={{ flex: 1, minWidth: 0, overflow: "auto", paddingTop: "0.75rem" }}>
        {children}
      </div>
    </div>
  );
}
