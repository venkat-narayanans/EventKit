import crypto from "crypto";
import { after } from "next/server";
import { callAccounts } from "./accountsDb";
import { alertFor } from "./alerts";
import { verifyPassword as verifyLegacyClientPassword } from "./security";

const SCRYPT_PREFIX = "festra$scrypt$";
const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password1",
  "12345678",
  "123456789",
  "qwerty123",
  "admin123",
  "letmein1",
  "welcome1",
]);

/**
 * OWASP A02: Memory-hard scrypt password hashing with 16-byte CSPRNG salt.
 */
export function hashServerPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

/**
 * Verifies both scrypt hashes and legacy SHA-256 hashes in constant time.
 */
export function verifyServerPassword(password: string, stored: string): boolean {
  if (!password || !stored) return false;
  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.slice(SCRYPT_PREFIX.length).split("$");
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;

    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return verifyLegacyClientPassword(password, stored);
}

export function needsPasswordRehash(stored: string): boolean {
  return Boolean(stored) && !stored.startsWith(SCRYPT_PREFIX);
}

/**
 * OWASP A07: Strong password complexity validation.
 */
export function validatePasswordStrength(
  password: string,
  email?: string
): { valid: boolean; error?: string } {
  if (!password || password.length < 8 || password.length > 128) {
    return {
      valid: false,
      error: "Password must be between 8 and 128 characters.",
    };
  }
  const lowered = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lowered)) {
    return {
      valid: false,
      error: "Please choose a stronger, non-common password.",
    };
  }
  if (email) {
    const localPart = email.trim().toLowerCase().split("@")[0];
    if (localPart && localPart.length >= 4 && lowered.includes(localPart)) {
      return {
        valid: false,
        error: "Password should not contain your email username.",
      };
    }
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      valid: false,
      error: "Password must include at least one letter and one number.",
    };
  }
  return { valid: true };
}

/**
 * OWASP A03: Rejects javascript:, data:, vbscript:, and non-HTTP(S) links.
 */
export function isSafeHttpUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * OWASP A09: Masks sensitive PII before writing structured security events to server logs.
 */
export function maskEmail(email: string | undefined | null): string {
  const clean = (email || "").trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return "unknown";
  return `${local.slice(0, 2)}***@${domain}`;
}

/** Events worth keeping for the security screen. The rest go only to the server log. */
const KEPT_EVENTS =
  /failed|locked|blocked|rate_limited|wrong_password|other_account|^staff_|^code_(limit|too_many)|suspended|^webhook_|^large_export|^unusual_refund|^payment_mismatch|^server_error/;

export function auditSecurityEvent(
  event: string,
  details: Record<string, string | number | boolean | undefined>
): void {
  if (!process.env?.VITEST) {
    console.info("[SECURITY_AUDIT]", JSON.stringify({ ts: new Date().toISOString(), event, ...details }));
  }
  if (!KEPT_EVENTS.test(event)) return;
  const { ip, email, ...rest } = details;
  const save = () =>
    callAccounts("app_security_event_add", {
      p_type: event,
      p_email: String(email || ""),
      p_ip: String(ip || ""),
      p_details: rest,
    })
      .then(() => alertFor(event, { ...rest, ...(email ? { email } : {}) }))
      .catch(() => undefined);
  try {
    // After the answer is sent, so that writing it down never slows anyone.
    after(save);
  } catch {
    // Outside a request, such as in a test.
  }
}
