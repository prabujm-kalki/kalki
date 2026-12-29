"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, useEffect, type FormEvent } from "react";
import { StatusMessage } from "@/components/StatusMessage";
import { authClient } from "@/lib/auth-client";
import {
  User,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Leaf,
  Users,
  Receipt,
  Package,
  Megaphone,
  Wallet,
} from "lucide-react";
import { BRANDING_CONFIG, type BrandingModuleIcon } from "@/lib/branding";
import "./login.css";
import Link from "next/link";

const MODULE_ICON_MAP: Record<BrandingModuleIcon, typeof Users> = {
  users: Users,
  receipt: Receipt,
  package: Package,
  megaphone: Megaphone,
  wallet: Wallet,
};

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Initialize native mobile push on mount
  useEffect(() => {
    import("@/lib/mobileNative").then(({ initializeNativeMobile }) => {
      initializeNativeMobile();
    });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);

    // .trim() prevents mobile autocomplete from injecting trailing spaces
    const loginInput = phone.trim();
    const email = loginInput.includes('@') ? loginInput : `${loginInput}@kalki.internal`;

    try {
      const result = await authClient.signIn.email({ email, password });
      
      if (result.error) {
        setPending(false);
        setError(result.error.message ?? "Sign-in failed");
        return;
      }

      // Verify that the employee is active and check location scopes
      let sessionData: any = null;
      try {
        const res = await fetch("/api/session-context?t=" + Date.now());
        if (!res.ok) {
          throw new Error("Account is no longer active.");
        }
        sessionData = await res.json();
      } catch (err) {
        await authClient.signOut();
        setPending(false);
        setError("Your account is no longer active.");
        return;
      }

      // Trigger Native Push token registration immediately upon successful sign-in
      try {
        const { initializeNativeMobile } = await import("@/lib/mobileNative");
        await initializeNativeMobile();
      } catch (nativeErr) {
        // Non-blocking for web
      }

      setPending(false);
      
      const nextParam = searchParams.get("next");
      const scopes = sessionData?.session?.scopes || [];
      const isOwner = sessionData?.session?.isOwner || false;

      // If user has a single location, append organizationId and locationId automatically
      if (scopes.length === 1) {
        const singleScope = scopes[0];
        const target = nextParam && nextParam !== "/" ? nextParam : "/";
        const url = new URL(target, window.location.origin);
        if (!url.searchParams.has("organizationId")) {
          url.searchParams.set("organizationId", singleScope.organizationId);
        }
        if (!url.searchParams.has("locationId")) {
          url.searchParams.set("locationId", singleScope.locationId);
        }
        window.location.href = url.pathname + url.search;
      } else {
        // Global User (multiple locations or no fixed default locationId)
        // Safely redirect to root global dashboard ("/") or "/work" to prevent 404s on un-scoped module routes
        if (nextParam && (nextParam === "/" || nextParam === "/work")) {
          window.location.href = nextParam;
        } else {
          window.location.href = "/";
        }
      }
    } catch (err) {
      setPending(false);
      // If a network crash happens, this will display the red error box instead of reloading!
      setError(err instanceof Error ? err.message : "A network error occurred.");
    }
  }


  return (
    <div className="kalki-login-wrapper">
      <div className="kalki-login-main">
        {/* LEFT PANEL (Desktop hero) */}
        <div className="kalki-login-left">
          <img
            src={BRANDING_CONFIG.heroImagePath}
            alt=""
            aria-hidden="true"
            className="kalki-hero-bg-img"
          />
          <div className="kalki-hero-scrim" aria-hidden="true" />

          <div className="kalki-login-left-content">
            <div className="kalki-brand-logo">
              <Leaf size={34} color="#d4af37" strokeWidth={1.75} aria-hidden="true" />
              <div className="kalki-brand-text">
                <h1>{BRANDING_CONFIG.productName}</h1>
                <div className="kalki-brand-sub">{BRANDING_CONFIG.tagline}</div>
              </div>
            </div>

            <div className="kalki-hero-text">
              <h2>
                {BRANDING_CONFIG.heroHeadlineLines[0]}
                <br />
                {BRANDING_CONFIG.heroHeadlineLines[1]}
                <br />
                {BRANDING_CONFIG.heroHeadlineLines[2]}
              </h2>
              <p>{BRANDING_CONFIG.heroSubcopy}</p>
            </div>

            <div />
          </div>
        </div>

        {/* RIGHT PANEL (Auth Card) */}
        <div className="kalki-login-right">
          <div className="kalki-login-right-inner">
            {/* Centered Header Stack */}
            <div className="kalki-login-header-stack">
              <Leaf size={38} color="#a4814d" strokeWidth={1.75} aria-hidden="true" />
              <div className="kalki-brand-text" style={{ textAlign: "center" }}>
                <h1>{BRANDING_CONFIG.productName}</h1>
                <div
                  className="kalki-brand-sub"
                  style={{ fontSize: "0.62rem", color: "#6b7280", letterSpacing: "2.4px" }}
                >
                  {BRANDING_CONFIG.fullName}
                </div>
                <div
                  className="kalki-brand-sub"
                  style={{ marginTop: "6px", color: "#836336" }}
                >
                  {BRANDING_CONFIG.tagline}
                </div>
              </div>
            </div>

            <div className="kalki-login-title">
              <h2>{BRANDING_CONFIG.welcomeHeading}</h2>
              <p>{BRANDING_CONFIG.welcomeSubtitle}</p>
            </div>

            {error && <div className="kalki-login-error">{error}</div>}

            <form className="kalki-login-form" onSubmit={submit}>
              <div className="kalki-login-input-group">
                <User size={18} className="kalki-login-input-icon" />
                <input
                  type="text"
                  className="kalki-login-input"
                  placeholder="Mobile number or email"
                  autoComplete="username"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>

              <div className="kalki-login-input-group">
                <Lock size={18} className="kalki-login-input-icon" />
                <input
                  type={showPassword ? "text" : "password"}
                  className="kalki-login-input"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="kalki-login-input-eye"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              <div className="kalki-login-options">
                <label>
                  <input type="checkbox" style={{ accentColor: "#a4814d" }} /> Remember me
                </label>
                <Link href="/forgot-password">Forgot password?</Link>
              </div>

              <button type="submit" className="kalki-login-btn" disabled={pending}>
                {pending ? "Authenticating..." : "Login"}
                <ArrowRight size={18} />
              </button>
            </form>

            <div className="kalki-login-footer">
              <div className="kalki-login-footer-divider">
                {BRANDING_CONFIG.modulesDivider}
              </div>

              <div className="kalki-footer-icons">
                {BRANDING_CONFIG.modules.map((mod) => {
                  const IconComponent = MODULE_ICON_MAP[mod.icon];
                  return (
                    <div key={mod.id} className="kalki-footer-icon-item">
                      <IconComponent size={24} strokeWidth={1.6} />
                      <span>{mod.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM BAR */}
      <footer className="kalki-bottom-bar">
        <div>
          <span style={{ color: "#ffffff", fontWeight: 600 }}>
            {BRANDING_CONFIG.footerProductLabel}
          </span>{" "}
          &nbsp;|&nbsp; Version {BRANDING_CONFIG.version}
        </div>
        <div className="kalki-bottom-bar-links">
          {BRANDING_CONFIG.footerLinks.map((link) => (
            <Link key={link.label} href={link.href}>
              {link.label}
            </Link>
          ))}
        </div>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center', background: '#1a1a1a', color: 'white' }}>Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
