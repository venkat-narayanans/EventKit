import type { GatewayId } from "./info";
import { razorpay } from "./razorpay";
import type { Gateway } from "./types";

/** Server only. */
const ALL: Record<GatewayId, Gateway> = { razorpay };

export const getGateway = (id: GatewayId): Gateway => ALL[id];

export function readWebhookOrderId(event: unknown): string | null {
  for (const gateway of Object.values(ALL)) {
    const id = gateway.webhookOrderId(event);
    if (id && /^[\w-]{6,64}$/.test(id)) return id;
  }
  return null;
}
