import { NextResponse } from "next/server";
import { errorResponse, readSessions, resolveActor } from "@/lib/apiSession";
import { buildCertificateVerifyUrl } from "@/lib/qr";
import { canSendNow } from "@/lib/mail";
import { sendEmails, type OutgoingEmail } from "@/lib/resend";
import {
  checkRateLimit,
  escapeHtml,
  getClientIp,
  isValidEmail,
  stripControlChars,
  validateSafeOrigin,
  verifySameOrigin,
} from "@/lib/security";
import { getServerWorkspace, readWorkspace } from "@/lib/serverStore";
import { checkStaffAccess } from "@/lib/workspaceActions";
import type { CertificateVerificationRecord } from "@/types";

interface DispatchCertItem {
  id: string;
  recipientEmail: string;
  certificateCode: string;
}

interface TeamLeadDispatchBatch {
  leaderName: string;
  leaderEmail: string;
  certificates: Array<{ id: string; certificateCode: string }>;
}

interface PlannedEmail extends OutgoingEmail {
  certIds: string[];
}

const MAX_DISPATCH_BATCH = 500;

const refuse = (status: number, error: string) =>
  NextResponse.json({ ok: false, error }, { status });

function teamLeadEmail(
  batch: TeamLeadDispatchBatch,
  certs: CertificateVerificationRecord[],
  origin: string,
  subject?: string
): PlannedEmail {
  const [first] = certs;
  const isWinner = first.batchType === "winner";
  const cell = "padding:10px 12px;border-bottom:1px solid #e2e8f0";
  const rows = certs
    .map((m) => {
      const href = escapeHtml(buildCertificateVerifyUrl(m.certificateCode, origin));
      return `
        <tr>
          <td style="${cell};font-weight:700;color:#0f172a">${escapeHtml(m.recipientName)}</td>
          <td style="${cell};color:#475569">${escapeHtml(m.leaderboardPlace || m.awardRole)}</td>
          <td style="${cell};font-family:monospace;color:#0b6070">${escapeHtml(m.certificateCode)}</td>
          <td style="${cell};text-align:right">
            <a href="${href}" style="display:inline-block;padding:6px 12px;background:#0b6070;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:12px">Download</a>
          </td>
        </tr>`;
    })
    .join("");
  const title = isWinner ? "Winner Certificates" : "Team Certificates";
  return {
    to: stripControlChars(batch.leaderEmail, 160),
    certIds: batch.certificates.map((c) => c.id),
    subject: stripControlChars(
      subject || `${title} for ${first.teamName} — ${first.eventTitle}`,
      180
    ),
    html: `
      <div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
        <div style="font-size:12px;font-weight:700;color:#0b6070;letter-spacing:0.08em;text-transform:uppercase">FEZTRA SQUAD CREDENTIALS</div>
        <h2 style="margin:8px 0 10px;color:#0f172a">${title} for ${escapeHtml(first.teamName)}</h2>
        <p style="color:#475569;font-size:14px;line-height:1.6">
          Dear <strong>${escapeHtml(batch.leaderName || "Team Lead")}</strong>, here are all <strong>${certs.length}</strong> official certificates for your squad members from <strong>${escapeHtml(first.eventTitle)}</strong>. Share each download link below with your teammates.
        </p>
        <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:13px">
          <thead>
            <tr style="background:#f8fafc;text-align:left;color:#64748b;font-size:11px;text-transform:uppercase">
              <th style="padding:8px 12px">Member</th>
              <th style="padding:8px 12px">Award / Role</th>
              <th style="padding:8px 12px">Cert ID</th>
              <th style="padding:8px 12px;text-align:right">Credential</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`,
  };
}

function studentEmail(
  item: DispatchCertItem,
  cert: CertificateVerificationRecord,
  origin: string,
  subject?: string
): PlannedEmail {
  const isWinner = cert.batchType === "winner";
  const name = escapeHtml(cert.recipientName);
  const role = cert.leaderboardPlace || cert.awardRole;
  const href = escapeHtml(buildCertificateVerifyUrl(cert.certificateCode, origin));
  return {
    to: stripControlChars(item.recipientEmail, 160),
    certIds: [item.id],
    subject: stripControlChars(
      subject ||
        (isWinner
          ? `Winner Certificate — ${role} (${cert.eventTitle})`
          : `Certificate of Participation — ${cert.eventTitle}`),
      180
    ),
    html: `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
        <div style="font-size:12px;font-weight:700;color:#0b6070;letter-spacing:0.08em;text-transform:uppercase">FEZTRA VERIFIED CREDENTIAL</div>
        <h2 style="margin:8px 0 12px;color:#0f172a">${
          isWinner ? `Congratulations, ${name}!` : `Thank you for participating, ${name}!`
        }</h2>
        <p style="color:#475569;font-size:14px;line-height:1.6">
          Your official <strong>${escapeHtml(role)}</strong> certificate for <strong>${escapeHtml(cert.eventTitle)}</strong> is ready.
          ${cert.projectTitle ? `<br/>Project: <strong>${escapeHtml(cert.projectTitle)}</strong>` : ""}
        </p>
        <a href="${href}" style="display:inline-block;margin-top:16px;padding:12px 20px;background:#0b6070;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px">
          View &amp; Download Certificate
        </a>
        <p style="margin-top:16px;font-size:11px;color:#94a3b8;font-family:monospace">
          Certificate ID: ${escapeHtml(cert.certificateCode)}
        </p>
      </div>`,
  };
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return refuse(403, "Invalid request origin.");

  const rate = checkRateLimit(`dispatch:${getClientIp(request)}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded for certificate dispatch." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await request.json()) as {
      dispatchMode?: "individual" | "team_leads";
      subject?: string;
      origin?: string;
      certificates?: DispatchCertItem[];
      teamBatches?: TeamLeadDispatchBatch[];
    };
    const sessions = await readSessions(request);
    const teamMode = body.dispatchMode === "team_leads" || Array.isArray(body.teamBatches);

    const batches = (Array.isArray(body.teamBatches) ? body.teamBatches : []).filter(
      (b) =>
        b &&
        isValidEmail(String(b.leaderEmail || "")) &&
        Array.isArray(b.certificates) &&
        b.certificates.length > 0
    );
    const singles = (Array.isArray(body.certificates) ? body.certificates : []).filter(
      (c) => c && isValidEmail(String(c.recipientEmail || ""))
    );
    const codes = (teamMode ? batches.flatMap((b) => b.certificates) : singles).map((c) =>
      String(c?.certificateCode || "").trim().toUpperCase()
    );

    // Emails contain only what is registered on the server, never text from the browser.
    const checked = await readWorkspace(() => {
      const actor = resolveActor(sessions);
      if (!actor.organizer) {
        return { status: 401, error: "Please sign in as an organizer to do this." };
      }
      if (codes.length === 0) {
        return { status: 400, error: "No certificates with a valid email address to send." };
      }
      if (codes.length > MAX_DISPATCH_BATCH) {
        return { status: 400, error: `Maximum ${MAX_DISPATCH_BATCH} certificates per dispatch.` };
      }
      const index = new Map(
        getServerWorkspace().certificateIndex.map((c) => [c.certificateCode.toUpperCase(), c])
      );
      const found = new Map<string, CertificateVerificationRecord>();
      for (const code of codes) {
        const cert = index.get(code);
        if (!cert) {
          return {
            status: 409,
            error: "Some certificates are not registered yet. Generate the batch again while online.",
          };
        }
        if (cert.revokedAt) return { status: 409, error: `Certificate ${code} is revoked.` };
        found.set(code, cert);
      }
      for (const eventId of Array.from(new Set(Array.from(found.values(), (c) => c.eventId)))) {
        const denied = checkStaffAccess(actor, "syncCertificateIndex", eventId);
        if (denied) return { status: denied.status, error: denied.body.error || "Forbidden." };
      }
      return { status: 200, found };
    });
    if (!checked.found) return refuse(checked.status, checked.error || "Forbidden.");

    const { found } = checked;
    const lookup = (code: string) => found.get(String(code).trim().toUpperCase())!;
    const origin = validateSafeOrigin(
      body.origin,
      request.headers.get("x-forwarded-host") || request.headers.get("host")
    );
    const emails: PlannedEmail[] = teamMode
      ? batches.map((b) =>
          teamLeadEmail(b, b.certificates.map((c) => lookup(c.certificateCode)), origin, body.subject)
        )
      : singles.map((c) => studentEmail(c, lookup(c.certificateCode), origin, body.subject));

    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey || !(await canSendNow())) {
      return NextResponse.json({
        ok: true,
        mode: "not-configured",
        readyCount: codes.length,
        sentCount: 0,
        failedCount: 0,
        sentIds: [],
      });
    }

    const results = await sendEmails(
      resendKey,
      process.env.EMAIL_FROM_ADDRESS!,
      emails
    );
    const sentIds = emails.filter((_, i) => results[i]).flatMap((e) => e.certIds);
    return NextResponse.json({
      ok: sentIds.length > 0,
      mode: "resend",
      teamsCount: teamMode ? results.filter(Boolean).length : undefined,
      sentCount: sentIds.length,
      failedCount: codes.length - sentIds.length,
      sentIds,
      ...(sentIds.length === 0 ? { error: "The email service refused these emails." } : {}),
    });
  } catch (error) {
    return errorResponse(error, "Invalid email dispatch request");
  }
}
