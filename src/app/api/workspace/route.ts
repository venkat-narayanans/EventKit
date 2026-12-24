import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor, type RequestSessions } from "@/lib/apiSession";
import { sendDueMail } from "@/lib/background";
import { canSendNow } from "@/lib/mail";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import {
  getOrganizerWorkspaceSnapshot,
  getPortalSnapshot,
  getPublicCertificate,
  readWorkspace,
  runWorkspaceTransaction,
} from "@/lib/serverStore";
import { checkSharedRateLimit } from "@/lib/sharedRateLimit";
import { answerIfChanged } from "@/lib/unchanged";
import { readSettings } from "@/lib/siteSettings";
import {
  performWorkspaceAction,
  type WorkspaceActionBody,
} from "@/lib/workspaceActions";

export const dynamic = "force-dynamic";

/**
 * Published events are the same for everyone, so the hosting network answers most students
 * itself. Browsers keep nothing. A change shows after about ten seconds.
 */
const SHARED_FOR_SECONDS = { "Cache-Control": "public, max-age=0, s-maxage=10, stale-while-revalidate=20" };

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const verifyCode = searchParams.get("verifyCode")?.trim();

    if (verifyCode) {
      const limit = await checkSharedRateLimit(`verify:${getClientIp(request)}`, 60, 60_000);
      if (!limit.allowed) {
        return NextResponse.json(
          { ok: false, error: "Too many checks. Please wait a minute." },
          { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfterSeconds) } }
        );
      }
      const certificate = await readWorkspace(() => getPublicCertificate(verifyCode.slice(0, 120)));
      return NextResponse.json(
        { ok: Boolean(certificate), certificate },
        { headers: NO_STORE }
      );
    }

    if (searchParams.get("scope") === "organizer") {
      const sessions = await readSessions(request);
      const snapshot = await readWorkspace(() => {
        const { organizer } = resolveActor(sessions);
        return organizer
          ? { organizer, ...getOrganizerWorkspaceSnapshot(organizer.id) }
          : null;
      });
      if (!snapshot) {
        return NextResponse.json(
          { ok: false, error: "Please sign in again to load your workspace." },
          { status: 401, headers: NO_STORE }
        );
      }
      sendDueMail();
      return answerIfChanged(
        { ok: true, scope: "organizer", ...snapshot, emailsOn: await canSendNow() },
        searchParams.get("known")
      );
    }

    // One organisation at a time, named by the code a student scanned. Without a
    // code there is no list: Feztra is not a directory of every college's events.
    const portal = await readWorkspace(() =>
      getPortalSnapshot({ eventId: searchParams.get("event"), orgId: searchParams.get("org") })
    );
    return NextResponse.json(
      { ok: true, scope: "portal", ...portal },
      { headers: portal.org ? SHARED_FOR_SECONDS : NO_STORE }
    );
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

const LIMITS: Record<string, { max: number; minutes: number }> = {
  // A whole college may register from one address in the same hour.
  registerTeam: { max: 300, minutes: 10 },
  checkCoupon: { max: 20, minutes: 10 },
  readInvite: { max: 60, minutes: 10 },
  joinWithInvite: { max: 60, minutes: 10 },
};

/** Counted in the database, so the limits hold across all servers. Staff at the desk are not limited. */
async function checkLimits(body: WorkspaceActionBody, sessions: RequestSessions, ip: string): Promise<NextResponse | null> {
  const name = String(body?.action || "");
  const limit = Object.prototype.hasOwnProperty.call(LIMITS, name) ? LIMITS[name] : null;
  if (!limit || (sessions.organizer && !body.asStudent)) return null;
  if (name === "registerTeam" && !(await readSettings()).registrations) {
    return NextResponse.json({ ok: false, error: "Registration is switched off for a short time. Please try again later." }, { status: 403, headers: NO_STORE });
  }
  const counted = await checkSharedRateLimit(`${name}:${ip}`, limit.max, limit.minutes * 60_000);
  if (counted.allowed) return null;
  auditSecurityEvent("action_rate_limited", { ip, action: name });
  return NextResponse.json(
    { ok: false, error: "Too many tries from your network. Please wait a few minutes." },
    { status: 429, headers: { ...NO_STORE, "Retry-After": String(counted.retryAfterSeconds) } }
  );
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  // A whole venue often shares one address, so signed-in staff are counted by account.
  const sessions = await readSessions(request);
  const rateKey = sessions.organizer
    ? `workspace:org:${sessions.organizer.userId}:${getClientIp(request)}`
    : `workspace:ip:${getClientIp(request)}`;
  const rate = checkRateLimit(rateKey, sessions.organizer ? 600 : 120, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, retry: true, error: "Rate limit exceeded. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await request.json()) as WorkspaceActionBody;
    const refused = await checkLimits(body, sessions, getClientIp(request));
    if (refused) return refused;
    let result = await runWorkspaceTransaction(() =>
      performWorkspaceAction(body, resolveActor(sessions))
    );
    if (result.status === 200 && result.recheck) {
      const { recheck } = result;
      result = (await runWorkspaceTransaction(recheck)) || result;
    }
    sendDueMail();
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Malformed JSON body.");
  }
}
