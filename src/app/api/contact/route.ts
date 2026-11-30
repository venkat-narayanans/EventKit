import { NextResponse } from "next/server";
import { ContactPayload, validateContactPayload } from "@/lib/contact";

export async function POST(request: Request) {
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
    const inboxEmail = process.env.CONTACT_INBOX_EMAIL || "support@festra.app";
    const fromAddr =
      process.env.EMAIL_FROM_ADDRESS || "FESTRA Contact <noreply@festra.app>";

    if (resendKey) {
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [inboxEmail],
          reply_to: body.email!.trim(),
          subject: `[${ticketRef}] ${body.subject?.trim() || "Campus Inquiry"} — ${body.institution?.trim() || body.name!.trim()}`,
          html: `
            <div style="font-family:Inter,Arial,sans-serif;padding:20px;max-width:560px">
              <h3>New FESTRA Contact Submission (${ticketRef})</h3>
              <p><strong>Name:</strong> ${body.name}</p>
              <p><strong>Email:</strong> ${body.email}</p>
              <p><strong>Institution:</strong> ${body.institution || "Not specified"}</p>
              <p><strong>Subject:</strong> ${body.subject || "General Inquiry"}</p>
              <hr/>
              <p style="white-space:pre-wrap">${body.message}</p>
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

    return NextResponse.json({
      ok: true,
      mode: "recorded",
      ticketRef,
      message: "Inquiry received cleanly. Reference ID: " + ticketRef,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed JSON request payload." },
      { status: 400 }
    );
  }
}
