import { AppShell } from "@/components/AppShell";

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <div className="kalki-main-content">
        {children}
      </div>
    </AppShell>
  );
}
