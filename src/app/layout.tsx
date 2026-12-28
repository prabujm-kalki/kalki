import type { ReactNode } from "react";
import "./globals.css";
import { GlobalAlert } from "@/components/GlobalAlert";
import { BRANDING_CONFIG } from "@/lib/branding";

export const metadata = {
  title: BRANDING_CONFIG.pageTitle,
  description: BRANDING_CONFIG.pageDescription,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <GlobalAlert />
        {children}
      </body>
    </html>
  );
}
