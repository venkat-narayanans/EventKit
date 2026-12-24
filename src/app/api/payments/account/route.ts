import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { getWorkspaceOwnerId, hasPermission } from "@/lib/permissions";
import type { OwnerProof } from "@/lib/accountSettings";
import { GatewayRefusedError, GatewayUnavailableError } from "@/lib/gateways/types";
import {
  activateUpiId,
  addUpiId,
  getPayeeSummary,
  refreshBank,
  removeBank,
  removeUpiId,
  setBank,
  usableBank,
  type PaymentRefusal,
} from "@/lib/payees";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import { readWorkspace, runWorkspaceTransaction } from "@/lib/serverStore";
import { checkLoginLimit } from "@/lib/sharedRateLimit";
import { recentGoogleEmail } from "@/lib/supabase/googleUser";
import { applyStatement, cleanUpload, waitingReferences } from "@/lib/statementMatch";
import { settleOpenOrders } from "@/lib/teamPayments";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string, code?: string) =>
  NextResponse.json({ ok: false, error, code }, { status, headers: NO_STORE });

const SIGN_IN_AGAIN = "Your session has ended. Please sign in again.";

type Owner = { id: string; email: string };
type Result = { ok: true } | PaymentRefusal;

/** Which ways to pay are set up. The payments themselves are only for the owner. */
export async function GET(request: Request) {
  try {
    const sessions = readSessions(request);
    const summary = await readWorkspace(() => {
      const me = resolveActor(sessions).organizer;
      if (!me) return null;
      const isOwner = me.accountRole !== "volunteer";
      if (!isOwner && !hasPermission(me, "manage_events")) return "forbidden" as const;
      return getPayeeSummary(getWorkspaceOwnerId(me) as string, isOwner);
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
      const bank = await readWorkspace(() => usableBank(me.id));
      await refreshBank(me.id, bank, runWorkspaceTransaction);
      const found = await settleOpenOrders(me.id);
      const summary = await readWorkspace(() => getPayeeSummary(me.id, true));
      return NextResponse.json({ ok: true, found, summary }, { headers: NO_STORE });
    }

    if (body.action === "waitingReferences") {
      const references = await readWorkspace(() => waitingReferences(me.id));
      return NextResponse.json({ ok: true, references }, { headers: NO_STORE });
    }
    if (body.action === "statement") {
      const upload = cleanUpload(body);
      const report = await runWorkspaceTransaction(() => {
        const current = owner();
        return current ? applyStatement(current.id, current.name, upload) : null;
      });
      if (!report) return refuse(401, SIGN_IN_AGAIN);
      auditSecurityEvent("payment_statement", { ip, email: maskEmail(me.email), ok: true });
      return NextResponse.json({ ok: true, report }, { headers: NO_STORE });
    }

    const upiId = read("upiId");
    const changes: Record<string, (owner: Owner, proof: OwnerProof) => Result> = {
      addUpi: (o, proof) => addUpiId(o, { upiId, name: read("name"), makeActive: body.makeActive === true }, proof),
      activateUpi: (o, proof) => activateUpiId(o, upiId, proof),
      removeUpi: (o, proof) => removeUpiId(o, upiId, proof),
      removeBank: (o, proof) => removeBank(o, proof),
    };
    const action = String(body.action || "");
    const change = Object.prototype.hasOwnProperty.call(changes, action) ? changes[action] : null;
    if (!change && action !== "setBank") return refuse(400, "Unsupported payment action.");

    const email = me.email.toLowerCase();
    const google = (await recentGoogleEmail()) === email;
    const password = read("currentPassword");
    if (!google && password) {
      // The same count as the login form, so this is not a second place to guess.
      const limit = await checkLoginLimit("org", ip, email);
      if (!limit.allowed) return refuse(429, "Too many attempts. Please wait a minute and try again.");
    }
    const proof = { password, google };
    const result: Result = change
      ? await runWorkspaceTransaction(() => {
          const current = owner();
          return current ? change(current, proof) : { ok: false as const, status: 401, error: SIGN_IN_AGAIN };
        })
      : await setBank(
          owner,
          {
            name: read("name"),
            phone: read("phone"),
            ownedBy: body.ownedBy === "person" ? "person" : "organisation",
            pan: read("pan"),
            holder: read("holder"),
            accountNumber: read("accountNumber"),
            ifsc: read("ifsc"),
          },
          proof,
          runWorkspaceTransaction
        );
    auditSecurityEvent(`payee_${action}`, { ip, email: maskEmail(email), ok: result.ok });
    if (!result.ok) return refuse(result.status, result.error, result.code);
    const summary = await readWorkspace(() => getPayeeSummary(me.id, true));
    return NextResponse.json({ ok: true, summary }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof GatewayRefusedError) {
      return refuse(400, `Cashfree did not accept these details. It said: ${error.message}`);
    }
    if (error instanceof GatewayUnavailableError) {
      return refuse(502, "Cashfree did not take this right now. Nothing was changed. Please try again later.");
    }
    return errorResponse(error, "Malformed payment request.");
  }
}
