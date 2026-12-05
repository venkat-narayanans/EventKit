import { NextResponse } from "next/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getParticipantWorkspaceSnapshot,
  loginServerParticipant,
  registerServerParticipant,
} from "@/lib/serverStore";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import {
  auditSecurityEvent,
  getSessionCookieOptions,
  maskEmail,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/serverSecurity";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureServerWorkspaceHydrated();
  const { searchParams } = new URL(request.url);
  const participantId = searchParams.get("participantId")?.trim() || undefined;
  const email = searchParams.get("email")?.trim() || undefined;

  if (!participantId && !email) {
    return NextResponse.json(
      { ok: false, error: "Missing participant identifier." },
      { status: 400 }
    );
  }

  const ws = getParticipantWorkspaceSnapshot(participantId, email);
  return NextResponse.json(
    { ok: true, ...ws },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("participant_auth_csrf_blocked", { ip: getClientIp(request) });
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`participant-auth:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many authentication requests. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();
    const body = (await request.json()) as {
      action?: string;
      email?: string;
      password?: string;
      name?: string;
      college?: string;
    };

    if (body.action === "register") {
      const res = registerServerParticipant({
        email: body.email || "",
        password: body.password || "",
        name: body.name || "",
        college: body.college || "",
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("participant_registered", { email: maskEmail(res.participant.email) });

      const response = NextResponse.json(res);
      response.cookies.set(
        SESSION_COOKIE_NAME,
        signSessionToken({
          userId: res.participant.id,
          email: res.participant.email,
          role: "participant",
        }),
        getSessionCookieOptions()
      );
      response.cookies.set("festra_auth_role", "participant", getSessionCookieOptions());
      return response;
    }

    if (body.action === "login") {
      const emailKey = (body.email || "").trim().toLowerCase();
      const loginLimit = checkRateLimit(`login-part:${ip}:${emailKey}`, 8, 60_000);
      if (!loginLimit.allowed) {
        auditSecurityEvent("participant_login_locked", { ip, email: maskEmail(emailKey) });
        return NextResponse.json(
          {
            ok: false,
            error: "Too many failed login attempts. Please wait a minute before trying again.",
          },
          { status: 429, headers: { "Retry-After": String(loginLimit.retryAfterSeconds) } }
        );
      }

      const res = loginServerParticipant(body.email || "", body.password || "");
      if (!res.ok) {
        auditSecurityEvent("participant_login_failed", { ip, email: maskEmail(emailKey) });
        return NextResponse.json({ ok: false, error: res.error }, { status: 401 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("participant_login_success", { email: maskEmail(res.participant.email) });

      const response = NextResponse.json(res);
      response.cookies.set(
        SESSION_COOKIE_NAME,
        signSessionToken({
          userId: res.participant.id,
          email: res.participant.email,
          role: "participant",
        }),
        getSessionCookieOptions()
      );
      response.cookies.set("festra_auth_role", "participant", getSessionCookieOptions());
      return response;
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported participant action." },
      { status: 400 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed request payload." },
      { status: 400 }
    );
  }
}
