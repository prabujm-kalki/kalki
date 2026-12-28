export type BrandingModuleIcon =
  | "users"
  | "receipt"
  | "package"
  | "megaphone"
  | "wallet";

export interface BrandingModuleBadge {
  id: string;
  label: string;
  icon: BrandingModuleIcon;
}

export interface BrandingFooterLink {
  label: string;
  href: string;
}

export interface BrandingConfig {
  productName: string;
  fullName: string;
  tagline: string;
  pageTitle: string;
  pageDescription: string;
  heroImagePath: string;
  heroHeadlineLines: readonly [string, string, string];
  heroSubcopy: string;
  welcomeHeading: string;
  welcomeSubtitle: string;
  modulesDivider: string;
  modules: readonly BrandingModuleBadge[];
  footerProductLabel: string;
  version: string;
  footerLinks: readonly BrandingFooterLink[];
}

/**
 * Centralized branding and copy configuration for the login screen and app metadata.
 * Update these values to customize the deployment for a specific tenant or business.
 */
export const BRANDING_CONFIG: BrandingConfig = {
  productName: "Kalki BOS",
  fullName: "Kalki Business Operating System",
  tagline: "OPERATE | GROW | TOGETHER",
  pageTitle: "Kalki BOS — Business Operating System",
  pageDescription: "Kalki Business Operating System",
  heroImagePath: "/images/login-hero.jpg",
  heroHeadlineLines: [
    "Run Everything.",
    "From One",
    "Operating System.",
  ],
  heroSubcopy:
    "HRMS, Sales, Purchase, Marketing, Accounts & Reporting — configured for the way your business works.",
  welcomeHeading: "Welcome Back!",
  welcomeSubtitle: "Log in to your Kalki Business Operating System",
  modulesDivider: "ONE PLATFORM • EVERY MODULE",
  modules: [
    { id: "hrms", label: "HRMS", icon: "users" },
    { id: "sales", label: "SALES", icon: "receipt" },
    { id: "purchase", label: "PURCHASE", icon: "package" },
    { id: "marketing", label: "MARKETING", icon: "megaphone" },
    { id: "accounts", label: "ACCOUNTS", icon: "wallet" },
  ],
  footerProductLabel: "Kalki BOS",
  version: "1.0.0",
  footerLinks: [
    { label: "Help", href: "#" },
    { label: "Support", href: "#" },
    { label: "Privacy", href: "#" },
    { label: "Terms", href: "#" },
  ],
};
