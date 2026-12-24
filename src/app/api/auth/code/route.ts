import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, signIn, SUSPENDED } from "@/lib/apiSession";
import { canEmailCodes, checkCode, sendCode } from "@/lib/emailCodes";
import { getClientIp, isValidEmail, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import {
  getOrganizerWorkspaceSnapshot,
  runWorkspaceTransaction,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";
import { checkSharedRateLimit } from "@/lib/sharedRateLimit";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string, more: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, error, ...more }, { status, headers: NO_STORE });

const WHY_NOT = {
  wrong: "That code is not right. Check the email and try again.",
  expired: "That code no longer works. Ask for a new one.",
  too_many: "Too many wrong tries. Ask for a new code.",
};
const HOUR = 60 * 60_000;

/** Whether the sign-in screen should offer codes at all. */
export async function GET() {
  return NextResponse.json({ enabled: canEmailCodes() }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  try {
    if (!verifySameOrigin(request)) return refuse(403, "Invalid request origin.");
    if (!canEmailCodes()) return refuse(404, "Email codes are not switched on.");
    const body = (await request.json()) as Record<string, unknown> | null;
    const email = String(body?.email || "").trim().toLowerCase();
    if (!isValidEmail(email) || email.length > 160) return refuse(400, "Enter a valid email address.");
    const ip = getClientIp(request);

    if (body?.action === "send") {
      // A whole campus can share one address, so this limit is wide. Each email has its own.
      const limit = await checkSharedRateLimit(`code-send:${ip}`, 100, HOUR);
      if (!limit.allowed) {
        auditSecurityEvent("code_limit", { ip });
        return refuse(429, "Too many codes were asked for from this network. Try again later.", {
          retryAfterSeconds: limit.retryAfterSeconds,
        });
      }
      const sent = await sendCode(email, ip);
      if (!sent.ok && sent.reason === "failed") return refuse(502, "The email could not be sent. Please try again.");
      if (!sent.ok) {
        if (sent.reason === "limit") auditSecurityEvent("code_limit", { ip, email: maskEmail(email) });
        const { retryAfterSeconds } = sent;
        return refuse(429, "Please wait before asking for another code.", { retryAfterSeconds });
      }
      // The same words whether or not the address has an account.
      return NextResponse.json(
        { ok: true, message: "We sent a 6-digit code to that address.", retryAfterSeconds: 60 },
        { headers: NO_STORE }
      );
    }

    if (body?.action !== "verify") return refuse(400, "Unsupported action.");
    const code = String(body.code || "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return refuse(400, "Enter the 6 digits from the email.");
    const tries = await checkSharedRateLimit(`code-try:${ip}`, 300, HOUR);
    if (!tries.allowed) return refuse(429, "Too many tries from this network. Try again later.");
    const checked = await checkCode(email, code);
    if (!checked.ok) {
      auditSecurityEvent(`code_${checked.reason}`, { ip, email: maskEmail(email) });
      return refuse(checked.reason === "wrong" ? 401 : 410, WHY_NOT[checked.reason], { reason: checked.reason });
    }

    const role = body.role === "participant" ? "participant" : "organizer";
    const previous = (await readSessions(request))[role];
    const person = {
      email,
      name: email.split("@")[0],
      authProvider: "email" as const,
      knowsPassword: previous?.email === email,
    };
    const { account, data } = await runWorkspaceTransaction(() => {
      if (role === "participant") {
        const found = upsertOAuthServerParticipant(person);
        return { account: found.participant, data: found };
      }
      const organizer = upsertOAuthServerOrganizer(person);
      return {
        account: organizer,
        data: { organizer, workspace: getOrganizerWorkspaceSnapshot(organizer.id) },
      };
    });
    if ("active" in account && account.active === false) {
      return refuse(403, "This volunteer account has been deactivated by the organizer.");
    }
    const response = NextResponse.json({ ok: true, ...data }, { headers: NO_STORE });
    const isIn = await signIn(request, response, account, role, { previous, provedEmail: true });
    return isIn ? response : refuse(403, SUSPENDED);
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}
