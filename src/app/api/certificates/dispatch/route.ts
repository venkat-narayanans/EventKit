import { NextResponse } from "next/server";
import { buildCertificateVerifyUrl } from "@/lib/qr";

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

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      subject?: string;
      origin?: string;
      certificates?: DispatchCertItem[];
    };

    const certs = Array.isArray(body.certificates) ? body.certificates : [];
    if (certs.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No certificates provided for dispatch" },
        { status: 400 }
      );
    }

    const resendKey = process.env.RESEND_API_KEY;
    const fromAddr =
      process.env.EMAIL_FROM_ADDRESS || "FESTRA Credentials <noreply@festra.app>";

    if (resendKey) {
      const results = await Promise.all(
        certs.map(async (c) => {
          const verifyUrl = buildCertificateVerifyUrl(c.certificateCode, body.origin);
          const isWinner = c.batchType === "winner";
          const html = `
            <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
              <div style="font-size:12px;font-weight:700;color:#2563eb;letter-spacing:0.08em;text-transform:uppercase">FESTRA VERIFIED CREDENTIAL</div>
              <h2 style="margin:8px 0 12px;color:#0f172a">${
                isWinner
                  ? `Congratulations, ${c.recipientName}!`
                  : `Thank you for participating, ${c.recipientName}!`
              }</h2>
              <p style="color:#475569;font-size:14px;line-height:1.6">
                Your official <strong>${c.leaderboardPlace || c.awardRole}</strong> certificate for <strong>${c.eventTitle}</strong> is ready.
                ${c.projectTitle ? `<br/>Project: <strong>${c.projectTitle}</strong>` : ""}
              </p>
              <a href="${verifyUrl}" style="display:inline-block;margin-top:16px;padding:12px 20px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px">
                View &amp; Download Certificate
              </a>
              <p style="margin-top:16px;font-size:11px;color:#94a3b8;font-family:monospace">
                Certificate ID: ${c.certificateCode}
              </p>
            </div>
          `;

          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromAddr,
              to: [c.recipientEmail],
              subject:
                body.subject ||
                (isWinner
                  ? `Winner Certificate — ${c.leaderboardPlace || c.awardRole} (${c.eventTitle})`
                  : `Certificate of Participation — ${c.eventTitle}`),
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
      sentCount: certs.length,
      sentIds: certs.map((c) => c.id),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid email dispatch request" },
      { status: 400 }
    );
  }
}
