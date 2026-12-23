import { NextResponse } from "next/server";
import * as webpush from "web-push";
import { errorResponse, readSessions, resolveActor } from "@/lib/apiSession";
import { sendEmails } from "@/lib/resend";
import {
  getServerPushSubscriptions,
  getServerWorkspace,
  removeServerPushSubscriptions,
  runWorkspaceTransaction,
} from "@/lib/serverStore";
import {
  checkRateLimit,
  escapeHtml,
  getClientIp,
  isValidEmail,
  verifySameOrigin,
} from "@/lib/security";
import { performWorkspaceAction } from "@/lib/workspaceActions";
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
    const body = (await request.json()) as { alert?: EventAlert };
    const sessions = readSessions(request);

    // Checks sign-in, role and event ownership, then saves it for the Student Portal.
    const saved = await runWorkspaceTransaction(() => {
      const result = performWorkspaceAction(
        { action: "broadcastEventAlert", alert: body.alert },
        resolveActor(sessions)
      );
      const alert = result.body.alert as EventAlert | undefined;
      if (result.status !== 200 || !alert) return { result };
      const ws = getServerWorkspace();
      return {
        result,
        alert,
        event: ws.events.find((e) => e.id === alert.eventId),
        eventTeams: ws.teams.filter((t) => t.eventId === alert.eventId),
        subscribers: getServerPushSubscriptions().filter(
          (s) => !s.eventId || s.eventId === alert.eventId
        ),
      };
    });
    if (!saved.alert) {
      return NextResponse.json(saved.result.body, { status: saved.result.status });
    }
    const { alert: cleanAlert, event, eventTeams, subscribers } = saved;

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
          // Cleaning up is optional. The alert itself is already saved and sent.
          await runWorkspaceTransaction(() =>
            removeServerPushSubscriptions(expiredEndpoints)
          ).catch(() => {});
        }
      }
    }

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

        const html = `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
            <p style="font-size:12px;font-weight:700;color:#1d4ed8;text-transform:uppercase;margin:0 0 8px">${safeEventTitle} &middot; Live Alert</p>
            <h2 style="margin:0 0 12px;color:#0b1120;font-size:20px">${safeTitle}</h2>
            <p style="color:#334155;font-size:14px;line-height:1.6">${safeMessage}</p>
            <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0"/>
            <p style="font-size:12px;color:#64748b">Open your FESTRA Student Portal or Mobile App to track schedules, passes, and submissions.</p>
          </div>
        `;
        const sent = await sendEmails(
          resendKey,
          fromAddr,
          uniqueEmails.map((to) => ({
            to,
            subject: `[${event?.title || "FESTRA"}] ${cleanAlert.title}`,
            html,
          }))
        );
        emailSent = sent.filter(Boolean).length;
        emailFailed = sent.length - emailSent;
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
  } catch (error) {
    return errorResponse(error, "Invalid event alert payload.");
  }
}
