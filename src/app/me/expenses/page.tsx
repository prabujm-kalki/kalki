import { AppShell } from "@/components/AppShell";
import { ExpenseAndAssetPanel } from "@/components/hr/ExpenseAndAssetPanel";

export default function MyExpensesPage() {
  return (
    <AppShell>
      <div style={{ padding: "1.5rem 2rem" }}>
        <ExpenseAndAssetPanel />
      </div>
    </AppShell>
  );
}
