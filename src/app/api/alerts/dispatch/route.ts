import { NextResponse } from "next/server";
import * as webpush from "web-push";
import {
  addServerEventAlert,
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getServerOrganizerByIdentity,
  getServerPushSubscriptions,
  getServerWorkspace,
  removeServerPushSubscriptions,
} from "@/lib/serverStore";
import {
  checkRateLimit,
  escapeHtml,
  getClientIp,
  isValidEmail,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";
import { readVerifiedCookieSession } from "@/lib/serverSecurity";
import { hasPermission } from "@/lib/permissions";
import type { EventAlert } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`alert-dispatch:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded for alert broadcasts." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();

    const body = (await request.json()) as { alert?: EventAlert };
    const rawAlert = body.alert;
    if (!rawAlert?.id || !rawAlert?.eventId || !rawAlert?.title || !rawAlert?.message) {
      return NextResponse.json(
        { ok: false, error: "Invalid event alert payload." },
        { status: 400 }
      );
    }

    const cookieSession = readVerifiedCookieSession();
    const actingOrganizer =
      cookieSession?.role === "organizer"
        ? getServerOrganizerByIdentity({
            organizerId: cookieSession.userId,
            email: cookieSession.email,
          })
        : null;

    if (
      actingOrganizer?.accountRole === "volunteer" &&
      !hasPermission(actingOrganizer, "sponsor_portal") &&
      !hasPermission(actingOrganizer, "manage_events")
    ) {
      return NextResponse.json(
        { ok: false, error: "Forbidden for current volunteer role." },
        { status: 403 }
      );
    }

    const cleanAlert: EventAlert = {
      id: stripControlChars(rawAlert.id, 120),
      eventId: stripControlChars(rawAlert.eventId, 120),
      title: stripControlChars(rawAlert.title, 160),
      message: stripControlChars(rawAlert.message, 1200),
      category: rawAlert.category || "general",
      channel: rawAlert.channel || "in_app",
      createdAt: rawAlert.createdAt || new Date().toISOString(),
      createdBy: stripControlChars(rawAlert.createdBy || "Organizer Desk", 120),
    };

    // Always persist so every Student Portal & Mobile App receives it immediately on sync
    addServerEventAlert(cleanAlert);

    // Send true background Web Push notifications to all subscribed phones/browsers (Android & iOS PWA)
    const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
    const vapidSubject = process.env.VAPID_SUBJECT || "mailto:support@festra.app";

    let pushSent = 0;
    const expiredEndpoints: string[] = [];

    if (
      vapidPublic &&
      vapidPrivate &&
      !(typeof process !== "undefined" && Boolean(process.env?.VITEST))
    ) {
      const subscribers = getServerPushSubscriptions().filter(
        (s) => !s.eventId || s.eventId === cleanAlert.eventId
      );
      if (subscribers.length > 0) {
        webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
        const pushPayload = JSON.stringify({
          title: cleanAlert.title,
          body: cleanAlert.message,
          url: `/?view=portal&event=${encodeURIComponent(cleanAlert.eventId)}`,
          tag: cleanAlert.id,
        });

        await Promise.all(
          subscribers.map(async (sub) => {
            try {
              await webpush.sendNotification(
                { endpoint: sub.endpoint, keys: sub.keys },
                pushPayload,
                { TTL: 3600 }
              );
              pushSent++;
            } catch (err: unknown) {
              const statusCode =
                typeof err === "object" && err !== null && "statusCode" in err
                  ? Number((err as { statusCode?: number }).statusCode)
                  : 0;
              if (statusCode === 404 || statusCode === 410) {
                expiredEndpoints.push(sub.endpoint);
              }
            }
          })
        );

        if (expiredEndpoints.length > 0) {
          removeServerPushSubscriptions(expiredEndpoints);
        }
      }
    }

    await flushServerWorkspaceToRemote();

    const ws = getServerWorkspace();
    const event = ws.events.find((e) => e.id === cleanAlert.eventId);
    const eventTeams = ws.teams.filter((t) => t.eventId === cleanAlert.eventId);

    const uniqueEmails = Array.from(
      new Set(
        eventTeams
          .flatMap((t) => [t.leaderEmail, ...(t.members || []).map((m) => m.email)])
          .map((em) => (em || "").trim().toLowerCase())
          .filter((em) => isValidEmail(em))
      )
    );

    let emailSent = 0;
    let emailFailed = 0;
    let webhookSent = false;
    let detailNote = `Broadcast live in Student Portal & App (${eventTeams.length} squad${
      eventTeams.length === 1 ? "" : "s"
    }${pushSent > 0 ? `, ${pushSent} background push sent` : ""}).`;

    // Optional external email delivery via Resend
    if (cleanAlert.channel === "email") {
      const resendKey = process.env.RESEND_API_KEY;
      const fromAddr =
        process.env.EMAIL_FROM_ADDRESS || "FESTRA Alerts <noreply@festra.app>";

      if (!resendKey) {
        detailNote =
          "Delivered to Student Portal & Mobile App. Set RESEND_API_KEY in Vercel to also send emails.";
      } else if (uniqueEmails.length === 0) {
        detailNote =
          "Delivered to Student Portal & Mobile App (no participant email addresses registered yet).";
      } else {
        const safeEventTitle = escapeHtml(event?.title || "Campus Event");
        const safeTitle = escapeHtml(cleanAlert.title);
        const safeMessage = escapeHtml(cleanAlert.message);

        await Promise.all(
          uniqueEmails.slice(0, 100).map(async (recipientEmail) => {
            try {
              const res = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${resendKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  from: fromAddr,
                  to: [recipientEmail],
                  subject: `[${event?.title || "FESTRA"}] ${cleanAlert.title}`,
                  html: `
                    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
                      <p style="font-size:12px;font-weight:700;color:#1d4ed8;text-transform:uppercase;margin:0 0 8px">${safeEventTitle} &middot; Live Alert</p>
                      <h2 style="margin:0 0 12px;color:#0b1120;font-size:20px">${safeTitle}</h2>
                      <p style="color:#334155;font-size:14px;line-height:1.6">${safeMessage}</p>
                      <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0"/>
                      <p style="font-size:12px;color:#64748b">Open your FESTRA Student Portal or Mobile App to track schedules, passes, and submissions.</p>
                    </div>
                  `,
                }),
              });
              if (res.ok) emailSent++;
              else emailFailed++;
            } catch {
              emailFailed++;
            }
          })
        );
        detailNote = `Delivered to Student Portal & App + emailed ${emailSent} participant${
          emailSent === 1 ? "" : "s"
        }${emailFailed > 0 ? ` (${emailFailed} failed)` : ""}.`;
      }
    }

    // Optional server-configured webhook delivery (Discord/Slack/n8n/custom)
    if (cleanAlert.channel === "webhook") {
      const webhookUrl = process.env.ALERT_WEBHOOK_URL;
      if (!webhookUrl) {
        detailNote =
          "Delivered to Student Portal & Mobile App. Set ALERT_WEBHOOK_URL in Vercel to also trigger webhook posts.";
      } else {
        try {
          const whRes = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              source: "festra",
              eventId: cleanAlert.eventId,
              eventTitle: event?.title || "",
              alert: cleanAlert,
            }),
            signal: AbortSignal.timeout(5000),
          });
          webhookSent = whRes.ok;
          detailNote = webhookSent
            ? "Delivered to Student Portal & App + triggered organizer webhook."
            : "Delivered to Student Portal & App (webhook endpoint returned non-200).";
        } catch {
          detailNote = "Delivered to Student Portal & App (webhook request timed out).";
        }
      }
    }

    return NextResponse.json({
      ok: true,
      portalDelivered: true,
      pushSent,
      emailSent,
      emailFailed,
      webhookSent,
      note: detailNote,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not dispatch event alert." },
      { status: 400 }
    );
  }
}
