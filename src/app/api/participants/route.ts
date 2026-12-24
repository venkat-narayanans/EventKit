import { NextResponse } from "next/server";
import {
  errorResponse,
  NO_STORE,
  readSessions,
  resolveActor,
  signIn,
  SUSPENDED,
} from "@/lib/apiSession";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import {
  getStudentWorkspaceSnapshot,
  loginServerParticipant,
  readWorkspace,
  registerServerParticipant,
  runWorkspaceTransaction,
} from "@/lib/serverStore";
import { checkLoginLimit, checkSharedRateLimit } from "@/lib/sharedRateLimit";
import { answerIfChanged } from "@/lib/unchanged";

export const dynamic = "force-dynamic";

interface ParticipantBody {
  action?: string;
  email?: string;
  password?: string;
  name?: string;
  college?: string;
  passes?: Array<{ teamId?: string; ticketId?: string }>;
  orgId?: string;
  known?: string;
}

function tooMany(seconds: number, error: string) {
  return NextResponse.json(
    { ok: false, retry: true, error },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}

/** The signed-in student's own squads. Who they are comes only from their cookie. */
export async function GET(request: Request) {
  try {
    const sessions = await readSessions(request);
    const result = await readWorkspace(() => {
      const { participant } = resolveActor(sessions);
      return participant && { participant, ...getStudentWorkspaceSnapshot(participant) };
    });
    if (!result) {
      return NextResponse.json(
        { ok: false, error: "Please sign in as a student." },
        { status: 401, headers: NO_STORE }
      );
    }
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("participant_auth_csrf_blocked", { ip });
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json()) as ParticipantBody;

    if (body.action === "sync") {
      // Refreshing is cheap and a whole campus can share one address.
      const rate = checkRateLimit(`student-sync:${ip}`, 3000, 60_000);
      if (!rate.allowed) return tooMany(rate.retryAfterSeconds, "Too many requests.");
      const sessions = await readSessions(request);
      const passes = (Array.isArray(body.passes) ? body.passes : []).slice(0, 50);
      const orgId = typeof body.orgId === "string" ? body.orgId : undefined;
      const snapshot = await readWorkspace(() => {
        const { participant } = resolveActor(sessions);
        return { participant, ...getStudentWorkspaceSnapshot(participant, passes, orgId) };
      });
      return answerIfChanged({ ok: true, ...snapshot }, body.known);
    }

    const rate = checkRateLimit(`participant-auth:${ip}`, 120, 60_000);
    if (!rate.allowed) {
      return tooMany(
        rate.retryAfterSeconds,
        "Too many authentication requests. Please wait a minute."
      );
    }

    if (body.action !== "register" && body.action !== "login") {
      return NextResponse.json(
        { ok: false, error: "Unsupported participant action." },
        { status: 400 }
      );
    }

    const isLogin = body.action === "login";
    const email = String(body.email || "").trim().toLowerCase();
    if (isLogin) {
      const limit = await checkLoginLimit("part", ip, email);
      if (!limit.allowed) {
        auditSecurityEvent("participant_login_locked", { ip, email: maskEmail(email) });
        return tooMany(
          limit.retryAfterSeconds,
          "Too many failed login attempts. Please wait a minute before trying again."
        );
      }
    } else {
      // A whole campus can share one address, so this is wide. It stops a script, not a class.
      const limit = await checkSharedRateLimit(`part-register:${ip}`, 300, 10 * 60_000);
      if (!limit.allowed) {
        auditSecurityEvent("participant_register_rate_limited", { ip });
        return tooMany(limit.retryAfterSeconds, "Too many new accounts from your network. Please wait a few minutes.");
      }
    }

    const res = await runWorkspaceTransaction(() =>
      isLogin
        ? loginServerParticipant(email, String(body.password || ""))
        : registerServerParticipant({
            email,
            password: String(body.password || ""),
            name: String(body.name || ""),
            college: String(body.college || ""),
          })
    );
    if (!res.ok) {
      if (isLogin) {
        auditSecurityEvent("participant_login_failed", { ip, email: maskEmail(email) });
      }
      return NextResponse.json(
        { ok: false, error: res.error },
        { status: isLogin ? 401 : 400 }
      );
    }

    auditSecurityEvent(isLogin ? "participant_login_success" : "participant_registered", {
      email: maskEmail(res.participant.email),
    });
    const response = NextResponse.json(res, { headers: NO_STORE });
    const { participant: previous } = await readSessions(request);
    if (!(await signIn(request, response, res.participant, "participant", { previous }))) {
      return NextResponse.json({ ok: false, error: SUSPENDED }, { status: 403 });
    }
    return response;
  } catch (error) {
    return errorResponse(error, "Malformed request payload.");
  }
}
