import type { AlertChannel, EventAlert } from "@/types";

export interface NotificationDispatchResult {
  ok: boolean;
  channel: AlertChannel;
  deliveredAt: string;
}

/**
 * Abstracted notification dispatcher contract so Email, WhatsApp, or Webhook
 * providers can be plugged in without touching event operations logic.
 */
export interface NotificationProvider {
  channel: AlertChannel;
  dispatch: (alert: EventAlert) => Promise<NotificationDispatchResult>;
}

const defaultInAppProvider: NotificationProvider = {
  channel: "in_app",
  dispatch: async () => ({
    ok: true,
    channel: "in_app",
    deliveredAt: new Date().toISOString(),
  }),
};

const providers = new Map<AlertChannel, NotificationProvider>([
  ["in_app", defaultInAppProvider],
]);

export function registerNotificationProvider(provider: NotificationProvider): void {
  providers.set(provider.channel, provider);
}

export async function dispatchEventAlert(alert: EventAlert): Promise<NotificationDispatchResult> {
  const provider = providers.get(alert.channel) || defaultInAppProvider;
  try {
    return await provider.dispatch(alert);
  } catch {
    return {
      ok: false,
      channel: alert.channel,
      deliveredAt: new Date().toISOString(),
    };
  }
}
