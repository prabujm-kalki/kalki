import { Suspense } from "react";
import { RecipeManager } from "@/components/inventory/RecipeManager";
import { StatusMessage } from "@/components/StatusMessage";

export default function InventoryRecipesPage() {
  return (
    <Suspense fallback={<StatusMessage tone="loading">Loading Recipe / BOM Builder…</StatusMessage>}>
      <RecipeManager />
    </Suspense>
  );
}
