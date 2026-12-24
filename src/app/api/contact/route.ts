import { NextResponse } from "next/server";
import { ContactPayload, validateContactPayload } from "@/lib/contact";
import { raiseAlert } from "@/lib/alerts";
import { readSettings } from "@/lib/siteSettings";
import { checkSharedRateLimit } from "@/lib/sharedRateLimit";
import {
  escapeHtml,
  getClientIp,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  // Each message is kept in the database, so the limit holds across all servers.
  const rate = await checkSharedRateLimit(`contact:${ip}`, 10, 10 * 60_000).catch(() => null);
  if (!rate) {
    return NextResponse.json({ ok: false, error: "We could not take your message. Please try again." }, { status: 503 });
  }
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many submissions. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await request.json()) as Partial<ContactPayload>;
    const check = validateContactPayload(body);
    if (!check.valid) {
      return NextResponse.json(
        { ok: false, error: check.error },
        { status: 400 }
      );
    }

    const ticketRef = `MSG-${Date.now().toString(36).toUpperCase()}`;
    const resendKey = process.env.RESEND_API_KEY;
    const inboxEmail = (await readSettings()).supportEmail || process.env.CONTACT_INBOX_EMAIL;
    const fromAddr = process.env.EMAIL_FROM_ADDRESS;

    const safeName = escapeHtml(body.name?.trim());
    const safeEmail = escapeHtml(body.email?.trim());
    const safeInstitution = escapeHtml(body.institution?.trim() || "Not specified");
    const safeSubject = escapeHtml(body.subject?.trim() || "General Inquiry");
    const safeMessage = escapeHtml(body.message?.trim());
    const headerSubject = stripControlChars(
      `[${ticketRef}] ${body.subject?.trim() || "Campus Inquiry"} — ${
        body.institution?.trim() || body.name!.trim()
      }`,
      180
    );
    const replyTo = stripControlChars(body.email, 160);

    if (resendKey && inboxEmail && fromAddr) {
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [inboxEmail],
          reply_to: replyTo,
          subject: headerSubject,
          html: `
            <div style="font-family:Inter,Arial,sans-serif;padding:20px;max-width:560px">
              <h3>New Feztra Contact Submission (${escapeHtml(ticketRef)})</h3>
              <p><strong>Name:</strong> ${safeName}</p>
              <p><strong>Email:</strong> ${safeEmail}</p>
              <p><strong>Institution:</strong> ${safeInstitution}</p>
              <p><strong>Subject:</strong> ${safeSubject}</p>
              <hr/>
              <p style="white-space:pre-wrap">${safeMessage}</p>
            </div>
          `,
        }),
      });

      if (!emailRes.ok) {
        return NextResponse.json(
          { ok: false, error: "Unable to relay inquiry to support inbox." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: "resend",
        ticketRef,
        message: "Thank you! Your inquiry has been sent to our team.",
      });
    }

    // Without an email service, the message waits for the admins in the panel.
    await raiseAlert(`contact:${ticketRef}`, "info", `Contact form: ${headerSubject}`, {
      name: body.name!.trim().slice(0, 120),
      email: replyTo,
      message: body.message!.trim().slice(0, 4000),
    });
    return NextResponse.json({
      ok: true,
      mode: "recorded",
      ticketRef,
      message: "Your message is saved. Reference: " + ticketRef,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed JSON request payload." },
      { status: 400 }
    );
  }
}
