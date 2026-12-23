import { NextResponse } from "next/server";
import {
  editAccount,
  getAccountSettings,
  GOOGLE_PROOF_MS,
  type AccountEdit,
  type AccountRole,
} from "@/lib/accountSettings";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail, setSessionCookies } from "@/lib/serverSecurity";
import { readWorkspace, runWorkspaceTransaction } from "@/lib/serverStore";
import { checkLoginLimit } from "@/lib/sharedRateLimit";
import { getGoogleUser } from "@/lib/supabase/googleUser";

export const dynamic = "force-dynamic";

const SIGN_IN_AGAIN = "Your session has ended. Please sign in again.";

function refuse(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status, headers: NO_STORE });
}

const toRole = (value: unknown): AccountRole =>
  value === "participant" ? "participant" : "organizer";

/** The address that Google confirmed in this browser within the last few minutes. */
async function recentGoogleEmail(): Promise<string | null> {
  const google = await getGoogleUser();
  return google && Date.now() - google.signedInAt < GOOGLE_PROOF_MS ? google.email : null;
}

function toEdit(body: Record<string, unknown>): AccountEdit | null {
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  switch (body.action) {
    case "updateDetails":
      return { action: "updateDetails", name: text("name"), organisation: text("organisation") };
    case "changePassword":
      return { action: "changePassword", newPassword: text("newPassword") };
    case "signOutOthers":
      return { action: "signOutOthers" };
    default:
      return null;
  }
}

/** A person's own account settings. Whose they are comes only from the login cookie. */
export async function GET(request: Request) {
  try {
    const role = toRole(new URL(request.url).searchParams.get("role"));
    const sessions = readSessions(request);
    if (!sessions[role]) return refuse(401, SIGN_IN_AGAIN);
    const googleEmail = await recentGoogleEmail();
    const settings = await readWorkspace(() => {
      const me = resolveActor(sessions)[role];
      return me && getAccountSettings(role, me);
    });
    if (!settings) return refuse(401, SIGN_IN_AGAIN);
    return NextResponse.json(
      { ok: true, settings, googleConfirmed: googleEmail === settings.email.toLowerCase() },
      { headers: NO_STORE }
    );
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("account_csrf_blocked", { ip });
    return refuse(403, "Invalid request origin.");
  }
  const rate = checkRateLimit(`account:${ip}`, 120, 60_000);
  if (!rate.allowed) return refuse(429, "Too many requests. Please wait a minute.");

  try {
    const body = (await request.json()) as Record<string, unknown> | null;
    const edit = body && toEdit(body);
    if (!body || !edit) return refuse(400, "Unsupported account action.");

    const role = toRole(body.role);
    const sessions = readSessions(request);
    const session = sessions[role];
    if (!session) return refuse(401, SIGN_IN_AGAIN);
    const email = session.email.toLowerCase();

    const google = (await recentGoogleEmail()) === email;
    const password =
      typeof body.currentPassword === "string" ? body.currentPassword.slice(0, 200) : "";
    if (!google && password) {
      // The same count as the login form, so this is not a second place to guess.
      const limit = await checkLoginLimit(role === "organizer" ? "org" : "part", ip, email);
      if (!limit.allowed) {
        auditSecurityEvent("account_edit_locked", { ip, role, email: maskEmail(email) });
        return refuse(429, "Too many attempts. Please wait a minute and try again.");
      }
    }

    const result = await runWorkspaceTransaction(() => {
      const me = resolveActor(sessions)[role];
      return me
        ? editAccount(role, me, edit, { password, google })
        : { ok: false as const, status: 401, code: undefined, error: SIGN_IN_AGAIN };
    });
    if (!result.ok) {
      if (result.code === "wrong_password") {
        auditSecurityEvent("account_edit_wrong_password", { ip, role, email: maskEmail(email) });
      }
      return refuse(result.status, result.error, { code: result.code });
    }

    auditSecurityEvent("account_edited", {
      ip,
      role,
      action: edit.action,
      email: maskEmail(email),
    });
    const response = NextResponse.json(
      { ok: true, account: result.account },
      { headers: NO_STORE }
    );
    // The other devices are signed out. This one gets a new login.
    if (result.signedOutOthers) {
      setSessionCookies(response, { userId: result.id, email: result.email, role });
    }
    return response;
  } catch (error) {
    return errorResponse(error, "Malformed account request.");
  }
}
