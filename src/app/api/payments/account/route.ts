import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { getWorkspaceOwnerId, hasPermission } from "@/lib/permissions";
import { GatewayKeysError, GatewayUnavailableError } from "@/lib/gateways/types";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import { readWorkspace, runWorkspaceTransaction } from "@/lib/serverStore";
import { checkLoginLimit } from "@/lib/sharedRateLimit";
import { recentGoogleEmail } from "@/lib/supabase/googleUser";
import {
  connectPayoutAccount,
  disconnectPayoutAccount,
  getPayoutSummary,
  setPayoutCharge,
  settleOpenOrders,
} from "@/lib/teamPayments";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string, code?: string) =>
  NextResponse.json({ ok: false, error, code }, { status, headers: NO_STORE });

const SIGN_IN_AGAIN = "Your session has ended. Please sign in again.";

/** Whether online payment is set up. The payments themselves are only for the owner. */
export async function GET(request: Request) {
  try {
    const sessions = readSessions(request);
    const summary = await readWorkspace(() => {
      const me = resolveActor(sessions).organizer;
      if (!me) return null;
      const isOwner = me.accountRole !== "volunteer";
      if (!isOwner && !hasPermission(me, "manage_events")) return "forbidden" as const;
      return getPayoutSummary(getWorkspaceOwnerId(me) as string, isOwner);
    });
    if (!summary) return refuse(401, SIGN_IN_AGAIN);
    if (summary === "forbidden") return refuse(403, "Only the organiser can see payments.");
    return NextResponse.json({ ok: true, summary }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!verifySameOrigin(request)) return refuse(403, "Invalid request origin.");
  if (!checkRateLimit(`payout:${ip}`, 30, 60_000).allowed) {
    return refuse(429, "Too many requests. Please wait a minute.");
  }

  try {
    const body = ((await request.json()) || {}) as Record<string, unknown>;
    const read = (key: string) => (typeof body[key] === "string" ? (body[key] as string).slice(0, 200) : "");
    const sessions = readSessions(request);
    if (!sessions.organizer) return refuse(401, SIGN_IN_AGAIN);
    /** The signed-in owner. Volunteers never decide where the money goes. */
    const owner = () => {
      const me = resolveActor(sessions).organizer;
      return me && me.accountRole !== "volunteer" ? me : null;
    };
    const me = await readWorkspace(() => resolveActor(sessions).organizer);
    if (!me) return refuse(401, SIGN_IN_AGAIN);
    if (me.accountRole === "volunteer") return refuse(403, "Only the organiser can change payments.");

    if (body.action === "refresh") {
      const found = await settleOpenOrders(me.id);
      const summary = await readWorkspace(() => getPayoutSummary(me.id, true));
      return NextResponse.json({ ok: true, found, summary }, { headers: NO_STORE });
    }

    let result: { ok: true } | { ok: false; status: number; code?: string; error: string };
    if (body.action === "setCharge") {
      result = await runWorkspaceTransaction(() => setPayoutCharge(me.id, Number(body.chargePercent)));
    } else if (body.action === "connect" || body.action === "disconnect") {
      const email = me.email.toLowerCase();
      const google = (await recentGoogleEmail()) === email;
      const password = read("currentPassword");
      if (!google && password) {
        // The same count as the login form, so this is not a second place to guess.
        const limit = await checkLoginLimit("org", ip, email);
        if (!limit.allowed) return refuse(429, "Too many attempts. Please wait a minute and try again.");
      }
      const proof = { password, google };
      result =
        body.action === "connect"
          ? await connectPayoutAccount(
              owner,
              {
                gateway: read("gateway"),
                keyId: read("keyId"),
                keySecret: read("keySecret"),
                chargePercent: Number(body.chargePercent),
              },
              proof
            )
          : await runWorkspaceTransaction(() => {
              const current = owner();
              return current
                ? disconnectPayoutAccount(current, proof)
                : { ok: false as const, status: 401, error: SIGN_IN_AGAIN };
            });
      auditSecurityEvent(`payout_${body.action}`, { ip, email: maskEmail(email), ok: result.ok });
    } else {
      return refuse(400, "Unsupported payment action.");
    }
    if (!result.ok) return refuse(result.status, result.error, result.code);
    const summary = await readWorkspace(() => getPayoutSummary(me.id, true));
    return NextResponse.json({ ok: true, summary }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GatewayKeysError) {
      return refuse(400, "These two keys do not match. Copy both again.");
    }
    if (error instanceof GatewayUnavailableError) {
      return refuse(502, "The payment service is not answering. Please try again in a moment.");
    }
    return errorResponse(error, "Malformed payment request.");
  }
}
