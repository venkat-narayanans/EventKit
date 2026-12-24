import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import {
  getOrganizerWorkspaceSnapshot,
  getPortalSnapshot,
  lookupServerCertificateByCode,
  readWorkspace,
  runWorkspaceTransaction,
} from "@/lib/serverStore";
import {
  performWorkspaceAction,
  type WorkspaceActionBody,
} from "@/lib/workspaceActions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const verifyCode = searchParams.get("verifyCode")?.trim();

    if (verifyCode) {
      const certificate = await readWorkspace(() => lookupServerCertificateByCode(verifyCode));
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
      return NextResponse.json(
        { ok: true, scope: "organizer", ...snapshot },
        { headers: NO_STORE }
      );
    }

    // One organisation at a time, named by the code a student scanned. Without a
    // code there is no list: Festra is not a directory of every college's events.
    const portal = await readWorkspace(() =>
      getPortalSnapshot({ eventId: searchParams.get("event"), orgId: searchParams.get("org") })
    );
    return NextResponse.json({ ok: true, scope: "portal", ...portal }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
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
    let result = await runWorkspaceTransaction(() =>
      performWorkspaceAction(body, resolveActor(sessions))
    );
    if (result.status === 200 && result.recheck) {
      const { recheck } = result;
      result = (await runWorkspaceTransaction(recheck)) || result;
    }
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Malformed JSON body.");
  }
}
