import crypto from "crypto";
import { NextResponse } from "next/server";
import { generateSecret, generateURI, verify } from "otplib";
import { callAccounts } from "./accountsDb";
import { errorResponse, NO_STORE } from "./apiSession";
import { getClientIp } from "./security";
import { decryptSecret, encryptSecret, keyedHash } from "./serverKeys";
import { auditSecurityEvent, maskEmail } from "./serverSecurity";
import { checkSharedRateLimit } from "./sharedRateLimit";
import {
  describeDevice,
  findSessions,
  hashToken,
  isFresh,
  newToken,
  setSessionCookie,
  type Session,
  type StaffRole,
} from "./sessions";

/** Who may do what in the admin panel. Every admin address checks this list on the server. */
export const STAFF_PERMISSIONS = {
  "panel.open": ["platform_admin", "support"],
  "staff.manage": ["platform_admin"],
  "users.suspend": ["platform_admin"],
} as const satisfies Record<string, readonly StaffRole[]>;
export type StaffPermission = keyof typeof STAFF_PERMISSIONS;

export type StaffSession = Session & { role: StaffRole };

const refuse = (status: number, code: string, error: string) =>
  NextResponse.json({ ok: false, code, error }, { status, headers: NO_STORE });

/** Stricter than elsewhere: a change must name the very site it was sent to. */
function isFromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  try {
    return Boolean(origin && host) && new URL(origin!).host.toLowerCase() === host!.toLowerCase();
  } catch {
    return false;
  }
}

export async function findStaff(request: Request): Promise<StaffSession | null> {
  const { staff } = await findSessions(request, ["staff"]);
  return staff?.role ? (staff as StaffSession) : null;
}

/**
 * Wraps one admin address. It runs only for staff who passed the second step and hold the
 * permission. With `confirm`, the second step must also be recent.
 */
export function adminRoute(
  permission: StaffPermission,
  handler: (request: Request, staff: StaffSession) => Promise<NextResponse>,
  options: { confirm?: boolean } = {}
) {
  return async (request: Request): Promise<NextResponse> => {
    try {
      if (request.method !== "GET" && !isFromThisSite(request)) {
        return refuse(403, "origin", "Invalid request origin.");
      }
      const staff = await findStaff(request);
      if (!staff) return refuse(401, "signed_out", "Please sign in to the admin panel again.");
      if (!staff.secondStepAt) return refuse(401, "second_step", "Enter the code from your authenticator app first.");
      const allowed: readonly StaffRole[] = STAFF_PERMISSIONS[permission];
      if (!allowed.includes(staff.role)) {
        auditSecurityEvent("staff_blocked", {
          permission,
          email: maskEmail(staff.email),
          ip: getClientIp(request),
        });
        return refuse(403, "forbidden", "Your role does not allow this.");
      }
      if (options.confirm && !isFresh(staff)) {
        return refuse(403, "confirm", "Enter a new code from your authenticator app to go on.");
      }
      return await handler(request, staff);
    } catch (error) {
      return errorResponse(error, "Invalid request.");
    }
  };
}

/** For addresses used before the second step, such as entering the code itself. */
export function staffRoute(handler: (request: Request, staff: StaffSession) => Promise<NextResponse>) {
  return async (request: Request): Promise<NextResponse> => {
    try {
      if (!isFromThisSite(request)) return refuse(403, "origin", "Invalid request origin.");
      const staff = await findStaff(request);
      if (!staff) return refuse(401, "signed_out", "Please sign in to the admin panel again.");
      return await handler(request, staff);
    } catch (error) {
      return errorResponse(error, "Invalid request.");
    }
  };
}

export const whereFrom = (request: Request) => ({
  p_ip: getClientIp(request),
  p_device: describeDevice(request.headers.get("user-agent")),
});

/** Writes to the audit log. Never pass codes, tokens or payment details. */
export const writeAudit = (
  request: Request,
  staff: StaffSession,
  entry: { action: string; recordType?: string; recordId?: string; before?: object; after?: object }
) =>
  callAccounts("app_audit_add", {
    p_actor: staff.personId,
    p_action: entry.action,
    p_record_type: entry.recordType || "",
    p_record_id: entry.recordId || "",
    p_before: entry.before || null,
    p_after: entry.after || null,
    ...whereFrom(request),
  });

// ---------------------------------------------------------------------------
// The second step
// ---------------------------------------------------------------------------

interface SecondStepRow {
  confirmed: { secret: string } | null;
  pending: { secret: string } | null;
  recoveryCodesLeft: number;
}
export const readSecondStep = (staff: StaffSession) =>
  callAccounts<SecondStepRow>("app_staff_state", { p_user: staff.personId });

/** Letters and digits that nobody mixes up on paper. */
const PAPER = "abcdefghjkmnpqrstuvwxyz23456789";
const newRecoveryCode = () => {
  const text = Array.from({ length: 12 }, () => PAPER[crypto.randomInt(PAPER.length)]).join("");
  return text.match(/.{4}/g)!.join("-");
};
const hashRecovery = (staff: StaffSession, code: string) =>
  keyedHash("recovery", `${staff.personId}|${code.toLowerCase().replace(/[^a-z0-9]/g, "")}`);

/** Makes a secret for a new authenticator app. Null when a recent code is needed first. */
export async function beginAuthenticator(staff: StaffSession, issuer: string) {
  const secret = generateSecret();
  const res = await callAccounts<{ ok: boolean }>("app_authenticator_begin", {
    p_session: staff.id,
    p_secret: encryptSecret("authenticator", secret),
  });
  return res.ok ? { secret, uri: generateURI({ issuer, label: staff.email, secret }) } : null;
}

export type StepResult =
  | { ok: true; token: string; recoveryCodes?: string[] }
  | { ok: false; reason: "wrong" | "confirm" | "signed_out" | "too_many" };

async function isGuessing(request: Request, staff: StaffSession): Promise<boolean> {
  const limit = await checkSharedRateLimit(`staff-step:${staff.personId}`, 6, 15 * 60_000);
  if (limit.allowed) return false;
  auditSecurityEvent("staff_code_locked", { email: maskEmail(staff.email), ip: getClientIp(request) });
  return true;
}

/** Checks a code from the authenticator app. `isNew` confirms the app that was just added. */
export async function passAuthenticator(
  request: Request,
  staff: StaffSession,
  code: string,
  isNew: boolean
): Promise<StepResult> {
  if (await isGuessing(request, staff)) return { ok: false, reason: "too_many" };
  const state = await readSecondStep(staff);
  const stored = isNew ? state.pending : state.confirmed;
  const digits = code.replace(/\s/g, "");
  if (!stored || !/^\d{6}$/.test(digits)) return { ok: false, reason: "wrong" };
  // One step of 30 seconds either way, for phones whose clock is a little off.
  const checked = await verify({
    secret: decryptSecret("authenticator", stored.secret),
    token: digits,
    epochTolerance: 30,
  });
  if (!checked.valid || !("timeStep" in checked)) {
    auditSecurityEvent("staff_code_failed", { email: maskEmail(staff.email), ip: getClientIp(request) });
    return { ok: false, reason: "wrong" };
  }
  const token = newToken();
  const recoveryCodes = isNew ? Array.from({ length: 10 }, newRecoveryCode) : undefined;
  // The database refuses a time step it has seen, so a code works only once.
  const res = await callAccounts<{ ok: true } | { ok: false; reason: "wrong" | "confirm" | "signed_out" }>(
    "app_authenticator_accept",
    {
      p_session: staff.id,
      p_step: checked.timeStep,
      p_token_hash: hashToken(token),
      p_recovery_hashes: recoveryCodes?.map((c) => hashRecovery(staff, c)) || null,
    }
  );
  return res.ok ? { ok: true, token, recoveryCodes } : res;
}

export async function passRecoveryCode(request: Request, staff: StaffSession, code: string): Promise<StepResult> {
  if (await isGuessing(request, staff)) return { ok: false, reason: "too_many" };
  const token = newToken();
  const res = await callAccounts<{ ok: true } | { ok: false; reason: "wrong" | "signed_out" }>("app_recovery_use", {
    p_session: staff.id,
    p_code_hash: hashRecovery(staff, code),
    p_token_hash: hashToken(token),
  });
  if (!res.ok) auditSecurityEvent("staff_code_failed", { email: maskEmail(staff.email), ip: getClientIp(request) });
  return res.ok ? { ok: true, token } : res;
}

/** The second step gives the browser a new token, so one stolen before it stays useless. */
export const withStaffCookie = (response: NextResponse, token: string) => {
  setSessionCookie(response, "staff", token);
  return response;
};
