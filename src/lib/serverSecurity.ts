import crypto from "crypto";
import type { NextResponse } from "next/server";
import { verifyPassword as verifyLegacyClientPassword } from "./security";

const SCRYPT_PREFIX = "festra$scrypt$";
export const SESSION_COOKIE_NAME = "festra_session";
/** Separate from the organizer cookie, so one browser can hold both sign-ins. */
export const PARTICIPANT_COOKIE_NAME = "festra_participant_session";
export const ROLE_COOKIE_NAME = "festra_auth_role";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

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

const globalSecretHolder = globalThis as typeof globalThis & {
  __festraServerSessionSecret?: string;
};

function getSessionSecret(): string {
  const configured =
    process.env.FESTRA_SIGNING_SECRET || process.env.TICKET_SIGNING_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!globalSecretHolder.__festraServerSessionSecret) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[SECURITY] FESTRA_SIGNING_SECRET is missing or shorter than 16 characters. Sign-ins will not work across servers."
      );
    }
    globalSecretHolder.__festraServerSessionSecret = crypto
      .randomBytes(32)
      .toString("hex");
  }
  return globalSecretHolder.__festraServerSessionSecret;
}

/** False when the secret would be lost at the next restart. */
export const hasLastingServerSecret = (): boolean =>
  (process.env.FESTRA_SIGNING_SECRET || process.env.TICKET_SIGNING_SECRET || "").length >= 16;

const sealingKey = () =>
  Buffer.from(crypto.hkdfSync("sha256", getSessionSecret(), "festra", "festra-sealed-value-v1", 32));

/**
 * Encrypts a value for storage. `context` ties it to one record, so a sealed value
 * copied into another account's record does not open there.
 */
export function sealValue(value: string, context: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", sealingKey(), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/** Null when the value was changed, or was sealed with another server secret. */
export function openSealedValue(sealed: string, context: string): string | null {
  try {
    const [version, iv, tag, body] = sealed.split(".");
    if (version !== "v1") return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", sealingKey(), Buffer.from(iv, "base64url"), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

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

export interface SignedSessionPayload {
  userId: string;
  email: string;
  role: "organizer" | "participant";
  iat: number;
  exp: number;
}

export function signSessionToken(
  payload: Omit<SignedSessionPayload, "iat" | "exp">
): string {
  const full: SignedSessionPayload = {
    ...payload,
    email: payload.email.trim().toLowerCase(),
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SignedSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SignedSessionPayload;
    if (!parsed?.userId || !parsed?.email || !parsed?.exp) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readCookieValue(name: string, request: Request): string | undefined {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** The signed-in person for one role, or null. Reads nothing the browser can forge. */
export function readVerifiedCookieSession(
  role: SignedSessionPayload["role"],
  request: Request
): SignedSessionPayload | null {
  // Students who signed in before the cookies were split still have the old one.
  const names =
    role === "participant"
      ? [PARTICIPANT_COOKIE_NAME, SESSION_COOKIE_NAME]
      : [SESSION_COOKIE_NAME];
  for (const name of names) {
    const session = verifySessionToken(readCookieValue(name, request));
    if (session?.role === role) return session;
  }
  return null;
}

export function setSessionCookies(
  response: NextResponse,
  session: Omit<SignedSessionPayload, "iat" | "exp">
): void {
  response.cookies.set(
    session.role === "participant" ? PARTICIPANT_COOKIE_NAME : SESSION_COOKIE_NAME,
    signSessionToken(session),
    getSessionCookieOptions()
  );
  response.cookies.set(ROLE_COOKIE_NAME, session.role, getSessionCookieOptions());
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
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

export function auditSecurityEvent(
  event: string,
  details: Record<string, string | number | boolean | undefined>
): void {
  if (typeof process !== "undefined" && process.env?.VITEST) return;
  const safe = {
    ts: new Date().toISOString(),
    event,
    ...details,
  };
  console.info("[SECURITY_AUDIT]", JSON.stringify(safe));
}
