import crypto from "crypto";
import type { NextResponse } from "next/server";
import { callAccounts } from "./accountsDb";
import { getClientIp } from "./security";

/**
 * Logins. The browser holds a long random token in a cookie that scripts cannot read.
 * The database holds only a hash of it, so it can end a login at any time.
 */

export type SessionKind = "organizer" | "participant" | "staff";
export type StaffRole = "platform_admin" | "support";

export const SESSION_COOKIE_NAME = "festra_session";
/** Separate from the organizer cookie, so one browser can hold both sign-ins. */
export const PARTICIPANT_COOKIE_NAME = "festra_participant_session";
export const STAFF_COOKIE_NAME = "festra_staff_session";
export const ROLE_COOKIE_NAME = "festra_auth_role";

const COOKIE: Record<SessionKind, string> = {
  organizer: SESSION_COOKIE_NAME,
  participant: PARTICIPANT_COOKIE_NAME,
  staff: STAFF_COOKIE_NAME,
};
const LIFETIME_SECONDS: Record<SessionKind, number> = {
  organizer: 14 * 24 * 3600,
  participant: 14 * 24 * 3600,
  staff: 8 * 3600,
};
/** How long a Google sign-in, an email code or a second step counts as fresh proof. */
export const PROOF_MS = 10 * 60_000;

export interface Session {
  id: string;
  /** The person, across all their accounts. */
  personId: string;
  email: string;
  kind: SessionKind;
  /** The organizer or student account this login opens. Empty for staff. */
  userId: string;
  /** When it began, in milliseconds. */
  iat: number;
  confirmedAt: number;
  secondStepAt: number;
  role: StaffRole | null;
}

interface FoundRow {
  id: string;
  userId: string;
  email: string;
  kind: SessionKind;
  accountId: string | null;
  signedInAt: string;
  confirmedAt: string | null;
  secondStepAt: string | null;
  role: StaffRole | null;
}

const newToken = () => crypto.randomBytes(32).toString("base64url");
export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const time = (value: string | null) => (value ? Date.parse(value) : 0);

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

/** The open logins of this browser, looked up in the database on every request. */
export async function findSessions<K extends SessionKind>(
  request: Request,
  kinds: readonly K[]
): Promise<Record<K, Session | null>> {
  const found = Object.fromEntries(kinds.map((kind) => [kind, null])) as Record<K, Session | null>;
  const hashes = new Map<string, K>();
  for (const kind of kinds) {
    const token = readCookieValue(COOKIE[kind], request);
    if (token && /^[\w-]{43}$/.test(token)) hashes.set(hashToken(token), kind);
  }
  if (hashes.size === 0) return found;
  const rows = await callAccounts<FoundRow[]>("app_session_find", {
    p_hashes: Array.from(hashes.keys()),
  });
  for (const row of rows) {
    // A token works only in the cookie it was made for.
    const kind = Array.from(hashes.values()).find((k) => k === row.kind);
    if (!kind) continue;
    found[kind] = {
      id: row.id,
      personId: row.userId,
      email: row.email,
      kind: row.kind,
      userId: row.accountId || "",
      iat: time(row.signedInAt),
      confirmedAt: time(row.confirmedAt),
      secondStepAt: time(row.secondStepAt),
      role: row.role,
    };
  }
  return found;
}

/** The person at the screen has shown within the last few minutes that this is them. */
export const isFresh = (session: Pick<Session, "confirmedAt"> | null) =>
  Boolean(session && Date.now() - session.confirmedAt < PROOF_MS);

/** "Chrome on Android", for the list of devices. Unknown browsers are named as such. */
export function describeDevice(userAgent: string | null): string {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
    ? "Opera"
    : /SamsungBrowser/.test(ua)
    ? "Samsung Internet"
    : /Firefox\/|FxiOS/.test(ua)
    ? "Firefox"
    : /Chrome\/|CriOS/.test(ua)
    ? "Chrome"
    : /Safari\//.test(ua)
    ? "Safari"
    : "Unknown browser";
  const system = /Android/.test(ua)
    ? "Android"
    : /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
    ? "iPad"
    : /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X/.test(ua)
    ? "Mac"
    : /Linux/.test(ua)
    ? "Linux"
    : "";
  return system ? `${browser} on ${system}` : browser;
}

export function sessionCookieOptions(kind: SessionKind) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: LIFETIME_SECONDS[kind],
  };
}

export type StartResult =
  | { ok: true; token: string; sessionId: string; personId: string }
  | { ok: false; reason: "suspended" | "not_staff" };

/** Makes a new login. Call it after the person has proved who they are, never before. */
export async function startSession(
  request: Request,
  login: {
    kind: SessionKind;
    email: string;
    accountId?: string;
    /** True after Google or an email code, which prove that the address is theirs. */
    provedEmail?: boolean;
    googleId?: string;
  }
): Promise<StartResult> {
  const token = newToken();
  const res = await callAccounts<
    { ok: true; sessionId: string; userId: string } | { ok: false; reason: "suspended" | "not_staff" }
  >("app_session_start", {
    p_email: login.email.trim().toLowerCase(),
    p_kind: login.kind,
    p_account_id: login.accountId || null,
    p_token_hash: hashToken(token),
    p_signed_in_at: new Date().toISOString(),
    p_lifetime_seconds: LIFETIME_SECONDS[login.kind],
    p_proved_email: Boolean(login.provedEmail),
    p_google_id: login.googleId || null,
    p_device: describeDevice(request.headers.get("user-agent")),
    p_ip: getClientIp(request),
  });
  return res.ok
    ? { ok: true, token, sessionId: res.sessionId, personId: res.userId }
    : { ok: false, reason: res.reason };
}

export function setSessionCookie(response: NextResponse, kind: SessionKind, token: string): void {
  response.cookies.set(COOKIE[kind], token, sessionCookieOptions(kind));
  if (kind !== "staff") {
    response.cookies.set(ROLE_COOKIE_NAME, kind, sessionCookieOptions(kind));
  }
}

export { newToken };

export async function endSessions(which: {
  personId: string;
  kind?: SessionKind;
  sessionId?: string;
  exceptId?: string;
  reason: string;
}): Promise<number> {
  const res = await callAccounts<{ ended: number }>("app_session_end", {
    p_user: which.personId,
    p_kind: which.kind || null,
    p_session: which.sessionId || null,
    p_except: which.exceptId || null,
    p_reason: which.reason,
  });
  return res.ended;
}

export interface DeviceRow {
  id: string;
  device: string;
  signedInAt: string;
  lastUsedAt: string;
}

export const listSessions = (session: Session) =>
  callAccounts<DeviceRow[]>("app_session_list", { p_user: session.personId, p_kind: session.kind });
