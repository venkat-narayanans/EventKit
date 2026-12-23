import type { GatewayId, GatewayMode } from "./info";

export interface GatewayKeys {
  keyId: string;
  keySecret: string;
}

/** What the browser hands back after paying. Not every gateway sends a signature. */
export interface CheckoutReturn {
  orderId: string;
  paymentId: string;
  signature: string;
}

export interface CapturedPayment {
  id: string;
  method?: string;
  /** What the gateway kept, GST included, in paise. Missing when it does not say. */
  chargePaise?: number;
}

/**
 * One payment company. Fees, orders and registration only use this, so another
 * company is one more file here, an entry in info.ts and a window in checkout.ts.
 */
export interface Gateway {
  id: GatewayId;
  /** The mode these keys belong to, or a message that says what is wrong with them. */
  readKeys(keys: GatewayKeys): { mode: GatewayMode } | { error: string };
  /** Throws GatewayKeysError when the pair is wrong. Creates nothing. */
  checkKeys(keys: GatewayKeys): Promise<void>;
  createOrder(
    keys: GatewayKeys,
    order: {
      amountPaise: number;
      eventId: string;
      teamId: string;
      customer: { name: string; email: string };
    }
  ): Promise<{ id: string; /** Extra values its payment window needs. */ session?: string }>;
  /** The payment that settled this order, or null. Asks the gateway's own server. */
  findPayment(
    keys: GatewayKeys,
    order: { id: string; amountPaise: number }
  ): Promise<CapturedPayment | null>;
  /** False only when the browser's answer is provably not from this gateway. */
  verifyReturn(keys: GatewayKeys, answer: CheckoutReturn): boolean;
  /** The order a webhook is about. It is only a hint, so it needs no secret. */
  webhookOrderId(event: unknown): string | null;
}

/** The gateway did not answer, or answered with an error of its own. Safe to try again. */
export class GatewayUnavailableError extends Error {}
/** The gateway does not accept these keys. */
export class GatewayKeysError extends Error {}
