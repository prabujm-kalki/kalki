"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Leaf,
  Lock,
  User,
} from "lucide-react";
import { BRANDING_CONFIG } from "@/lib/branding";
import "../login/login.css";

type Step = "request" | "verify" | "done";

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>("request");
  const [identifier, setIdentifier] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleRequestOtp(event?: FormEvent) {
    if (event) event.preventDefault();
    setPending(true);
    setError(null);
    setInfoMessage(null);

    try {
      const res = await fetch("/api/auth/forgot-password/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Unable to send WhatsApp OTP.");
        setPending(false);
        return;
      }

      setInfoMessage(
        data.message || "A 6-digit OTP has been sent to your WhatsApp.",
      );
      setStep("verify");
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setPending(true);
    try {
      const res = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          otp: otp.trim(),
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Unable to reset password.");
        setPending(false);
        return;
      }

      setInfoMessage(
        data.message || "Your password has been reset successfully.",
      );
      setStep("done");
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setPending(false);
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

        {/* RIGHT PANEL */}
        <div className="kalki-login-right">
          <div className="kalki-login-right-inner">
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
              </div>
            </div>

            <div className="kalki-login-title">
              <h2>Reset Password</h2>
              <p>
                {step === "request" && "Receive a 6-digit OTP on your registered WhatsApp"}
                {step === "verify" && "Enter the WhatsApp OTP and choose a new password"}
                {step === "done" && "Your password has been updated"}
              </p>
            </div>

            {error && <div className="kalki-login-error">{error}</div>}

            {infoMessage && (
              <div
                style={{
                  width: "100%",
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  color: "#065f46",
                  padding: "0.75rem 0.9rem",
                  borderRadius: "10px",
                  fontSize: "0.85rem",
                  marginBottom: "1rem",
                  boxSizing: "border-box",
                }}
              >
                {infoMessage}
              </div>
            )}

            {step === "request" && (
              <form className="kalki-login-form" onSubmit={handleRequestOtp}>
                <div className="kalki-login-input-group">
                  <User size={18} className="kalki-login-input-icon" />
                  <input
                    type="text"
                    className="kalki-login-input"
                    placeholder="Mobile number or email"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="kalki-login-btn" disabled={pending}>
                  {pending ? "Sending OTP..." : "Send WhatsApp OTP"}
                  <ArrowRight size={18} />
                </button>
              </form>
            )}

            {step === "verify" && (
              <form className="kalki-login-form" onSubmit={handleResetPassword}>
                <div className="kalki-login-input-group">
                  <KeyRound size={18} className="kalki-login-input-icon" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className="kalki-login-input"
                    placeholder="Enter 6-digit OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    required
                  />
                </div>

                <div className="kalki-login-input-group">
                  <Lock size={18} className="kalki-login-input-icon" />
                  <input
                    type={showPassword ? "text" : "password"}
                    className="kalki-login-input"
                    placeholder="New password (min 8 characters)"
                    autoComplete="new-password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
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

                <div className="kalki-login-input-group">
                  <Lock size={18} className="kalki-login-input-icon" />
                  <input
                    type={showPassword ? "text" : "password"}
                    className="kalki-login-input"
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="kalki-login-btn" disabled={pending}>
                  {pending ? "Resetting Password..." : "Reset Password"}
                  <ArrowRight size={18} />
                </button>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    width: "100%",
                    marginTop: "0.75rem",
                    fontSize: "0.82rem",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => void handleRequestOtp()}
                    disabled={pending}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "#836336",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    Resend OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep("request");
                      setOtp("");
                      setError(null);
                      setInfoMessage(null);
                    }}
                    disabled={pending}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "#6b7280",
                      cursor: "pointer",
                    }}
                  >
                    Change mobile / email
                  </button>
                </div>
              </form>
            )}

            {step === "done" && (
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "1rem",
                  marginTop: "0.5rem",
                }}
              >
                <CheckCircle2 size={44} color="#16a34a" />
                <Link
                  href="/login"
                  className="kalki-login-btn"
                  style={{ textDecoration: "none", justifyContent: "center" }}
                >
                  Go to Login
                  <ArrowRight size={18} />
                </Link>
              </div>
            )}

            <div style={{ marginTop: "1.25rem", textAlign: "center" }}>
              <Link
                href="/login"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  fontSize: "0.85rem",
                  color: "#836336",
                  textDecoration: "none",
                  fontWeight: 500,
                }}
              >
                <ArrowLeft size={15} />
                Back to Login
              </Link>
            </div>
          </div>
        </div>
      </div>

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
