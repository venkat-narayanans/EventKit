import { describe, it, expect } from "vitest";
import {
  hashPassword,
  verifyPassword,
  isHashedPassword,
  escapeHtml,
  stripControlChars,
  validateSafeOrigin,
  verifySameOrigin,
  checkRateLimit,
  isValidEmail,
} from "../security";
import { SITE_URL } from "../seo";
import { useStore } from "../store";

describe("Production Security Controls", () => {
  it("hashes passwords with per-account salt and never exposes plaintext passwords in store", () => {
    const hash1 = hashPassword("StrongPass#2026");
    const hash2 = hashPassword("StrongPass#2026");
    expect(isHashedPassword(hash1)).toBe(true);
    expect(hash1).not.toBe(hash2); // Unique salt per hash
    expect(verifyPassword("StrongPass#2026", hash1)).toBe(true);
    expect(verifyPassword("WrongPass", hash1)).toBe(false);

    useStore.setState({ accounts: [], currentUser: null });
    const reg = useStore.getState().registerAccount({
      email: "sec-audit@college.edu",
      password: "MySecretPassword99!",
      name: "Sec Admin",
      institution: "NIT Trichy",
      plan: "pro",
    });
    expect(reg.ok).toBe(true);

    const savedAccount = useStore
      .getState()
      .accounts.find((a) => a.email === "sec-audit@college.edu")!;
    expect(isHashedPassword(savedAccount.password)).toBe(true);
    expect(savedAccount.password).not.toContain("MySecretPassword99!");

    const currentUser = useStore.getState().currentUser as Record<string, unknown>;
    expect("password" in currentUser).toBe(false);

    useStore.getState().logout();
    expect(useStore.getState().loginAccount("sec-audit@college.edu", "Wrong").ok).toBe(false);
    expect(
      useStore.getState().loginAccount("sec-audit@college.edu", "MySecretPassword99!").ok
    ).toBe(true);
  });

  it("neutralizes HTML/XSS injection and SMTP CRLF header injection", () => {
    const xss = escapeHtml(`<script>alert("xss")</script>`);
    expect(xss).not.toContain("<");
    expect(xss).not.toContain(">");
    expect(xss).toContain("&lt;script&gt;");

    const crlf = stripControlChars("Certificate\r\nBcc: attacker@evil.com\nFake");
    expect(crlf).not.toContain("\r");
    expect(crlf).not.toContain("\n");
  });

  it("blocks external phishing origins in certificate verification links", () => {
    expect(validateSafeOrigin("https://evil-phishing.com")).toBe(SITE_URL);
    expect(validateSafeOrigin("javascript:alert(1)")).toBe(SITE_URL);
    expect(validateSafeOrigin(SITE_URL)).toBe(SITE_URL);
  });

  it("enforces same-origin CSRF validation and per-IP rate limiting", () => {
    const crossSiteReq = new Request("https://festra.app/api/contact", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        host: "festra.app",
      },
    });
    expect(verifySameOrigin(crossSiteReq)).toBe(false);

    const sameSiteReq = new Request("https://festra.app/api/contact", {
      method: "POST",
      headers: {
        origin: "https://festra.app",
        host: "festra.app",
      },
    });
    expect(verifySameOrigin(sameSiteReq)).toBe(true);

    const bucket = `test-rate-${Date.now()}`;
    expect(checkRateLimit(bucket, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(bucket, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(bucket, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    expect(isValidEmail("dean@nit.edu")).toBe(true);
    expect(isValidEmail("bad-email")).toBe(false);
  });
});
