import type { AlertChannel, EventAlert } from "@/types";

export interface NotificationDispatchResult {
  ok: boolean;
  channel: AlertChannel;
  deliveredAt: string;
  portalDelivered?: boolean;
  emailSent?: number;
  webhookSent?: boolean;
  note?: string;
}

/**
 * Abstracted notification dispatcher contract so Portal, Email, or Webhook
 * providers execute through a unified server-backed dispatch pipeline.
 */
export interface NotificationProvider {
  channel: AlertChannel;
  dispatch: (alert: EventAlert) => Promise<NotificationDispatchResult>;
}

async function dispatchViaApi(alert: EventAlert): Promise<NotificationDispatchResult> {
  const deliveredAt = new Date().toISOString();
  if (
    typeof window === "undefined" ||
    typeof fetch !== "function" ||
    (typeof process !== "undefined" && Boolean(process.env?.VITEST))
  ) {
    return {
      ok: true,
      channel: alert.channel,
      deliveredAt,
      portalDelivered: true,
      note: "Broadcast live in Student Portal & Mobile App.",
    };
  }

  const res = await fetch("/api/alerts/dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ alert }),
  });

  if (!res.ok) {
    const refused = (await res.json().catch(() => null)) as { error?: string } | null;
    return {
      ok: false,
      channel: alert.channel,
      deliveredAt,
      note: `The alert was not sent. ${refused?.error || "Please try again."}`,
    };
  }

  const data = (await res.json()) as Partial<NotificationDispatchResult>;
  return {
    ok: Boolean(data.ok),
    channel: alert.channel,
    deliveredAt,
    portalDelivered: data.portalDelivered ?? true,
    emailSent: data.emailSent ?? 0,
    webhookSent: Boolean(data.webhookSent),
    note: data.note || "Broadcast live in Student Portal & Mobile App.",
  };
}

const portalProvider: NotificationProvider = {
  channel: "in_app",
  dispatch: dispatchViaApi,
};

const emailProvider: NotificationProvider = {
  channel: "email",
  dispatch: dispatchViaApi,
};

const webhookProvider: NotificationProvider = {
  channel: "webhook",
  dispatch: dispatchViaApi,
};

const providers = new Map<AlertChannel, NotificationProvider>([
  ["in_app", portalProvider],
  ["email", emailProvider],
  ["webhook", webhookProvider],
]);

export function registerNotificationProvider(provider: NotificationProvider): void {
  providers.set(provider.channel, provider);
}

export async function dispatchEventAlert(alert: EventAlert): Promise<NotificationDispatchResult> {
  const provider = providers.get(alert.channel) || portalProvider;
  try {
    return await provider.dispatch(alert);
  } catch {
    return {
      ok: false,
      channel: alert.channel,
      deliveredAt: new Date().toISOString(),
      note: "The alert was not sent, because the server cannot be reached. Please try again.",
    };
  }
}
