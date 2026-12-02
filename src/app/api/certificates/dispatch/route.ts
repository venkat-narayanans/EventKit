import { NextResponse } from "next/server";
import { buildCertificateVerifyUrl } from "@/lib/qr";
import {
  checkRateLimit,
  escapeHtml,
  getClientIp,
  isValidEmail,
  stripControlChars,
  validateSafeOrigin,
  verifySameOrigin,
} from "@/lib/security";

interface DispatchCertItem {
  id: string;
  recipientEmail: string;
  recipientName: string;
  eventTitle: string;
  certificateCode: string;
  awardRole: string;
  batchType: "participation" | "winner";
  leaderboardPlace?: string;
  projectTitle?: string;
}

interface TeamLeadMemberCertItem {
  id: string;
  recipientName: string;
  certificateCode: string;
  awardRole: string;
  leaderboardPlace?: string;
  projectTitle?: string;
}

interface TeamLeadDispatchBatch {
  teamName: string;
  leaderName: string;
  leaderEmail: string;
  eventTitle: string;
  batchType: "participation" | "winner";
  certificates: TeamLeadMemberCertItem[];
}

const MAX_DISPATCH_BATCH = 500;

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`dispatch:${ip}`, 20, 60_000);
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

    const safeOrigin = validateSafeOrigin(
      body.origin,
      request.headers.get("x-forwarded-host") || request.headers.get("host")
    );
    const resendKey = process.env.RESEND_API_KEY;
    const fromAddr =
      process.env.EMAIL_FROM_ADDRESS || "FESTRA Credentials <noreply@festra.app>";

    // =========================================================================
    // MODE A: 1-CLICK TEAM LEAD BATCH DISPATCH (All Members -> Team Lead Email)
    // =========================================================================
    if (body.dispatchMode === "team_leads" || Array.isArray(body.teamBatches)) {
      const batches = Array.isArray(body.teamBatches) ? body.teamBatches : [];
      if (batches.length === 0) {
        return NextResponse.json(
          { ok: false, error: "No team certificate batches provided for dispatch." },
          { status: 400 }
        );
      }

      const validBatches = batches.filter(
        (b) =>
          b &&
          isValidEmail(b.leaderEmail) &&
          Array.isArray(b.certificates) &&
          b.certificates.length > 0
      );

      if (validBatches.length === 0) {
        return NextResponse.json(
          { ok: false, error: "No valid team lead emails found in squad batches." },
          { status: 400 }
        );
      }

      const totalMemberCerts = validBatches.reduce(
        (sum, b) => sum + b.certificates.length,
        0
      );
      if (totalMemberCerts > MAX_DISPATCH_BATCH) {
        return NextResponse.json(
          { ok: false, error: `Maximum ${MAX_DISPATCH_BATCH} member certificates per dispatch.` },
          { status: 400 }
        );
      }

      if (resendKey) {
        const results = await Promise.all(
          validBatches.map(async (batch) => {
            const safeLeader = escapeHtml(batch.leaderName || "Team Lead");
            const safeTeam = escapeHtml(batch.teamName);
            const safeEventTitle = escapeHtml(batch.eventTitle);
            const isWinner = batch.batchType === "winner";

            const memberRowsHtml = batch.certificates
              .map((m) => {
                const verifyUrl = buildCertificateVerifyUrl(
                  m.certificateCode,
                  safeOrigin
                );
                const safeName = escapeHtml(m.recipientName);
                const safeRole = escapeHtml(m.leaderboardPlace || m.awardRole);
                const safeCode = escapeHtml(m.certificateCode);
                const safeHref = escapeHtml(verifyUrl);
                return `
                  <tr>
                    <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a">${safeName}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#475569">${safeRole}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-family:monospace;color:#2563eb">${safeCode}</td>
                    <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right">
                      <a href="${safeHref}" style="display:inline-block;padding:6px 12px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:12px">Download</a>
                    </td>
                  </tr>
                `;
              })
              .join("");

            const html = `
              <div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
                <div style="font-size:12px;font-weight:700;color:#2563eb;letter-spacing:0.08em;text-transform:uppercase">FESTRA SQUAD CREDENTIALS</div>
                <h2 style="margin:8px 0 10px;color:#0f172a">
                  ${
                    isWinner
                      ? `Winner Certificates for ${safeTeam}`
                      : `Team Certificates for ${safeTeam}`
                  }
                </h2>
                <p style="color:#475569;font-size:14px;line-height:1.6">
                  Dear <strong>${safeLeader}</strong>, here are all <strong>${batch.certificates.length}</strong> official certificates for your squad members from <strong>${safeEventTitle}</strong>. Share each download link below with your teammates.
                </p>
                <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:13px">
                  <thead>
                    <tr style="background:#f8fafc;text-align:left;color:#64748b;font-size:11px;text-transform:uppercase">
                      <th style="padding:8px 12px;border-bottom:1px solid #e2e8f0">Member</th>
                      <th style="padding:8px 12px;border-bottom:1px solid #e2e8f0">Award / Role</th>
                      <th style="padding:8px 12px;border-bottom:1px solid #e2e8f0">Cert ID</th>
                      <th style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right">Credential</th>
                    </tr>
                  </thead>
                  <tbody>${memberRowsHtml}</tbody>
                </table>
              </div>
            `;

            const emailSubject = stripControlChars(
              body.subject ||
                (isWinner
                  ? `Winner Certificates for Team ${batch.teamName} — ${batch.eventTitle}`
                  : `Team Certificates (${batch.certificates.length} Members) — ${batch.teamName}`),
              180
            );

            const res = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${resendKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: fromAddr,
                to: [stripControlChars(batch.leaderEmail, 160)],
                subject: emailSubject,
                html,
              }),
            });
            return {
              ok: res.ok,
              certIds: batch.certificates.map((c) => c.id),
            };
          })
        );

        const sentIds = results.filter((r) => r.ok).flatMap((r) => r.certIds);
        const teamsSentCount = results.filter((r) => r.ok).length;
        return NextResponse.json({
          ok: true,
          mode: "resend",
          dispatchMode: "team_leads",
          teamsCount: teamsSentCount,
          sentCount: sentIds.length,
          sentIds,
        });
      }

      const allCertIds = validBatches.flatMap((b) =>
        b.certificates.map((c) => c.id)
      );
      return NextResponse.json({
        ok: true,
        mode: "local-preview",
        dispatchMode: "team_leads",
        teamsCount: validBatches.length,
        sentCount: allCertIds.length,
        sentIds: allCertIds,
      });
    }

    // =========================================================================
    // MODE B: INDIVIDUAL STUDENT DISPATCH
    // =========================================================================
    const certs = Array.isArray(body.certificates) ? body.certificates : [];
    if (certs.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No certificates provided for dispatch" },
        { status: 400 }
      );
    }
    if (certs.length > MAX_DISPATCH_BATCH) {
      return NextResponse.json(
        { ok: false, error: `Maximum ${MAX_DISPATCH_BATCH} certificates per dispatch batch.` },
        { status: 400 }
      );
    }

    const validCerts = certs.filter(
      (c) =>
        c &&
        typeof c.id === "string" &&
        typeof c.certificateCode === "string" &&
        isValidEmail(c.recipientEmail)
    );
    if (validCerts.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No valid recipient emails found in batch." },
        { status: 400 }
      );
    }

    if (resendKey) {
      const results = await Promise.all(
        validCerts.map(async (c) => {
          const verifyUrl = buildCertificateVerifyUrl(c.certificateCode, safeOrigin);
          const isWinner = c.batchType === "winner";
          const safeRecipient = escapeHtml(c.recipientName);
          const safeRole = escapeHtml(c.leaderboardPlace || c.awardRole);
          const safeEventTitle = escapeHtml(c.eventTitle);
          const safeProject = escapeHtml(c.projectTitle);
          const safeCode = escapeHtml(c.certificateCode);
          const safeVerifyHref = escapeHtml(verifyUrl);

          const html = `
            <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
              <div style="font-size:12px;font-weight:700;color:#2563eb;letter-spacing:0.08em;text-transform:uppercase">FESTRA VERIFIED CREDENTIAL</div>
              <h2 style="margin:8px 0 12px;color:#0f172a">${
                isWinner
                  ? `Congratulations, ${safeRecipient}!`
                  : `Thank you for participating, ${safeRecipient}!`
              }</h2>
              <p style="color:#475569;font-size:14px;line-height:1.6">
                Your official <strong>${safeRole}</strong> certificate for <strong>${safeEventTitle}</strong> is ready.
                ${safeProject ? `<br/>Project: <strong>${safeProject}</strong>` : ""}
              </p>
              <a href="${safeVerifyHref}" style="display:inline-block;margin-top:16px;padding:12px 20px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px">
                View &amp; Download Certificate
              </a>
              <p style="margin-top:16px;font-size:11px;color:#94a3b8;font-family:monospace">
                Certificate ID: ${safeCode}
              </p>
            </div>
          `;

          const emailSubject = stripControlChars(
            body.subject ||
              (isWinner
                ? `Winner Certificate — ${c.leaderboardPlace || c.awardRole} (${c.eventTitle})`
                : `Certificate of Participation — ${c.eventTitle}`),
            180
          );

          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromAddr,
              to: [stripControlChars(c.recipientEmail, 160)],
              subject: emailSubject,
              html,
            }),
          });
          return { id: c.id, ok: res.ok };
        })
      );

      const sentIds = results.filter((r) => r.ok).map((r) => r.id);
      return NextResponse.json({
        ok: true,
        mode: "resend",
        sentCount: sentIds.length,
        sentIds,
      });
    }

    // Local preview fallback when RESEND_API_KEY is not configured
    return NextResponse.json({
      ok: true,
      mode: "local-preview",
      sentCount: validCerts.length,
      sentIds: validCerts.map((c) => c.id),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid email dispatch request" },
      { status: 400 }
    );
  }
}
