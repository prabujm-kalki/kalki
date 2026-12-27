import { describe, it, expect } from "vitest";
import { classifyWhatsAppConsentKeyword } from "../whatsappConsent";

describe("classifyWhatsAppConsentKeyword", () => {
  it("detects standard STOP and opt-out keywords case-insensitively", () => {
    expect(classifyWhatsAppConsentKeyword("STOP")).toBe("OPT_OUT");
    expect(classifyWhatsAppConsentKeyword("  stop! ")).toBe("OPT_OUT");
    expect(classifyWhatsAppConsentKeyword("Stop promotions")).toBe("OPT_OUT");
    expect(classifyWhatsAppConsentKeyword("Unsubscribe")).toBe("OPT_OUT");
    expect(classifyWhatsAppConsentKeyword("opt out")).toBe("OPT_OUT");
    expect(classifyWhatsAppConsentKeyword("DND")).toBe("OPT_OUT");
  });

  it("detects START and opt-in keywords", () => {
    expect(classifyWhatsAppConsentKeyword("START")).toBe("OPT_IN");
    expect(classifyWhatsAppConsentKeyword("unstop")).toBe("OPT_IN");
    expect(classifyWhatsAppConsentKeyword("Subscribe")).toBe("OPT_IN");
  });

  it("does not trigger on normal conversational sentences containing stop/start", () => {
    expect(classifyWhatsAppConsentKeyword("Can you stop by at 5pm?")).toBeNull();
    expect(classifyWhatsAppConsentKeyword("When does the buffet start?")).toBeNull();
    expect(classifyWhatsAppConsentKeyword("")).toBeNull();
    expect(classifyWhatsAppConsentKeyword(null)).toBeNull();
  });
});
