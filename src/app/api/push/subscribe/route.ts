import { NextResponse } from "next/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  upsertServerPushSubscription,
} from "@/lib/serverStore";
import {
  checkRateLimit,
  getClientIp,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";
import type { PushSubscriptionRecord } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`push-sub:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many subscription requests." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();

    const body = (await request.json()) as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      eventId?: string;
    };

    const sub = body.subscription;
    if (
      !sub?.endpoint ||
      !sub.endpoint.startsWith("https://") ||
      !sub.keys?.p256dh ||
      !sub.keys?.auth
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid Web Push subscription payload." },
        { status: 400 }
      );
    }

    const record: PushSubscriptionRecord = {
      id: `push-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      endpoint: sub.endpoint.slice(0, 1024),
      keys: {
        p256dh: stripControlChars(sub.keys.p256dh, 256),
        auth: stripControlChars(sub.keys.auth, 128),
      },
      eventId: body.eventId ? stripControlChars(body.eventId, 120) : undefined,
      createdAt: new Date().toISOString(),
    };

    upsertServerPushSubscription(record);
    await flushServerWorkspaceToRemote();

    return NextResponse.json({
      ok: true,
      vapidConfigured: Boolean(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Failed to save Web Push subscription." },
      { status: 400 }
    );
  }
}
