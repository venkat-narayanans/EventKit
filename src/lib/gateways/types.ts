import type { GatewayId } from "./info";

export interface CapturedPayment {
  id: string;
  method?: string;
}

/** A bank account that should receive a college's share. */
export interface NewPayee {
  id: string;
  name: string;
  email: string;
  phone: string;
  ownedBy: "organisation" | "person";
  pan: string;
  holder: string;
  accountNumber: string;
  ifsc: string;
}
export type PayeeStatus = "active" | "checking" | "problem";

/**
 * One payment company, used with Feztra's own account. Fees, orders and registration
 * only use this, so another company is one more file here, an entry in info.ts and a
 * window in checkout.ts.
 */
export interface Gateway {
  id: GatewayId;
  /** Whether Feztra's own keys are set on this server. */
  isReady(): boolean;
  addPayee(payee: NewPayee): Promise<PayeeStatus>;
  payeeStatus(payeeId: string): Promise<PayeeStatus>;
  /** The gateway pays `collegePaise` of it straight to the payee. */
  createOrder(order: {
    id: string;
    amountPaise: number;
    collegePaise: number;
    payeeId: string;
    teamId: string;
    customer: { name: string; email: string; phone: string };
    /** This site's address, for the gateway to come back to. */
    origin: string;
  }): Promise<{ session: string }>;
  /** The payment that settled this order, or null. Asks the gateway's own server. */
  findPayment(order: { id: string; amountPaise: number }): Promise<CapturedPayment | null>;
  /** True when the gateway's own signature fits the message exactly as it arrived. */
  isGenuineWebhook(rawBody: string, headers: Headers): boolean;
  /** The order a webhook is about. It is only a hint, so it needs no secret. */
  webhookOrderId(event: unknown): string | null;
}

/** The gateway did not answer, or answered with an error of its own. Safe to try again. */
export class GatewayUnavailableError extends Error {}
/** The gateway looked at what someone typed and said no. The message is safe to show. */
export class GatewayRefusedError extends Error {}
