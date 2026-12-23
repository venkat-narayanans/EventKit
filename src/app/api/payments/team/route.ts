import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { GatewayKeysError, GatewayUnavailableError } from "@/lib/gateways/types";
import { checkRateLimit, getClientIp, stripControlChars, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import { checkTeamPayment, startTeamPayment } from "@/lib/teamPayments";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string, retry = false) =>
  NextResponse.json({ ok: false, error, ...(retry ? { retry } : {}) }, { status, headers: NO_STORE });

/** A squad pays its entry fee. The caller must be on the squad or hold its pass number. */
export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return refuse(403, "Invalid request origin.");
  const ip = getClientIp(request);
  // A whole campus can share one address, so the tight limit is per squad.
  if (!checkRateLimit(`team-pay:${ip}`, 600, 60_000).allowed) {
    return refuse(429, "Too many requests. Please wait a minute.", true);
  }

  try {
    const body = (await request.json()) as Record<string, unknown> | null;
    const read = (key: string, max = 128) => stripControlChars(body?.[key] as string, max);
    const teamId = read("teamId", 160);
    if (!teamId) return refuse(400, "Missing squad.");
    if (!checkRateLimit(`team-pay:${teamId}:${ip}`, 30, 60_000).allowed) {
      return refuse(429, "Too many requests. Please wait a minute.", true);
    }
    const sessions = readSessions(request);
    const access = { teamId, ticketId: read("ticketId", 40), actor: () => resolveActor(sessions) };

    if (body?.action !== "start" && body?.action !== "check") {
      return refuse(400, "Unsupported payment action.");
    }
    const orderId = read("orderId");
    const result =
      body.action === "start"
        ? await startTeamPayment(access)
        : await checkTeamPayment(
            access,
            orderId ? { orderId, paymentId: read("paymentId"), signature: read("signature", 256) } : undefined
          );
    if (!result.ok) {
      if (result.status === 401) auditSecurityEvent("team_payment_bad_signature", { ip, teamId });
      return refuse(result.status, result.error);
    }
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GatewayKeysError) {
      return refuse(409, "The organiser's payment account needs attention. Please tell them.");
    }
    if (error instanceof GatewayUnavailableError) {
      return refuse(502, "The payment service is not answering. Please try again in a moment.", true);
    }
    return errorResponse(error, "Malformed payment request.");
  }
}
