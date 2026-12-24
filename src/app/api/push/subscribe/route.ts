import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/apiSession";
import { newId } from "@/lib/ids";
import { checkSharedRateLimit } from "@/lib/sharedRateLimit";
import { runWorkspaceTransaction, upsertServerPushSubscription } from "@/lib/serverStore";
import {
  getClientIp,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";
import type { PushSubscriptionRecord } from "@/types";

export const dynamic = "force-dynamic";

// Alerts are posted to these addresses, so only real browser push services are allowed.
const PUSH_HOSTS = [
  "googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

function isPushServiceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  try {
    const rate = await checkSharedRateLimit(`push-sub:${ip}`, 1000, 10 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many subscription requests." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = (await request.json()) as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      orgId?: string;
      eventIds?: string[];
    };

    const sub = body.subscription;
    if (
      !sub?.endpoint ||
      !isPushServiceUrl(sub.endpoint) ||
      !sub.keys?.p256dh ||
      !sub.keys?.auth
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid Web Push subscription payload." },
        { status: 400 }
      );
    }

    const record: PushSubscriptionRecord = {
      id: newId("push"),
      endpoint: sub.endpoint.slice(0, 1024),
      keys: {
        p256dh: stripControlChars(sub.keys.p256dh, 256),
        auth: stripControlChars(sub.keys.auth, 128),
      },
      orgId: body.orgId ? stripControlChars(String(body.orgId), 40) : undefined,
      eventIds: (Array.isArray(body.eventIds) ? body.eventIds : [])
        .slice(0, 50)
        .map((id) => stripControlChars(String(id), 120)),
      createdAt: new Date().toISOString(),
    };

    await runWorkspaceTransaction(() => upsertServerPushSubscription(record));

    return NextResponse.json({
      ok: true,
      vapidConfigured: Boolean(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ),
    });
  } catch (error) {
    return errorResponse(error, "Invalid Web Push subscription payload.");
  }
}
