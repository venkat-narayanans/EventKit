import { verifyRazorpayCheckoutSignature } from "@/lib/payments";
import { GatewayKeysError, GatewayUnavailableError, type Gateway, type GatewayKeys } from "./types";

interface RazorpayPayment {
  id: string;
  amount: number;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  method?: string;
  /** GST included, in paise. Null until the payment is captured. */
  fee?: number | null;
}

function apiBase(): string {
  // Lets a developer use a stand-in for Razorpay. Never possible on a deployed site.
  const standIn = process.env.NODE_ENV !== "production" && process.env.RAZORPAY_API_BASE;
  return standIn || "https://api.razorpay.com";
}

async function call<T>(keys: GatewayKeys, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/v1/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GatewayUnavailableError("Razorpay did not answer.");
  }
  if (res.status === 401) throw new GatewayKeysError("Razorpay did not accept these keys.");
  if (!res.ok) throw new GatewayUnavailableError(`Razorpay answered ${res.status}.`);
  return (await res.json()) as T;
}

export const razorpay: Gateway = {
  id: "razorpay",

  readKeys({ keyId, keySecret }) {
    const mode = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.exec(keyId)?.[1] as "test" | "live" | undefined;
    if (!mode) return { error: "A Razorpay key ID starts with rzp_test_ or rzp_live_." };
    if (!/^[A-Za-z0-9]{8,80}$/.test(keySecret)) return { error: "Paste the whole key secret." };
    return { mode };
  },

  async checkKeys(keys) {
    await call(keys, "orders?count=1");
  },

  async createOrder(keys, { amountPaise, eventId, teamId }) {
    const order = await call<{ id: string }>(keys, "orders", {
      amount: amountPaise,
      currency: "INR",
      // At most 40 characters, and different each time.
      receipt: `${teamId.slice(0, 30)}-${Date.now().toString(36)}`,
      notes: { event: eventId, squad: teamId },
      // Overrides the college's own dashboard setting, so money is never left uncollected.
      payment: {
        capture: "automatic",
        capture_options: {
          automatic_expiry_period: 7200,
          manual_expiry_period: 7200,
          refund_speed: "normal",
        },
      },
    });
    return { id: order.id };
  },

  async findPayment(keys, order) {
    const { items } = await call<{ items?: RazorpayPayment[] }>(
      keys,
      `orders/${encodeURIComponent(order.id)}/payments`
    );
    const matching = (items || []).filter((p) => p.amount === order.amountPaise);
    let payment = matching.find((p) => p.status === "captured");
    if (!payment) {
      // Approved by the bank but not collected yet. Razorpay returns it if nobody collects.
      const approved = matching.find((p) => p.status === "authorized");
      if (!approved) return null;
      payment = await call<RazorpayPayment>(keys, `payments/${encodeURIComponent(approved.id)}/capture`, {
        amount: order.amountPaise,
        currency: "INR",
      });
      if (payment.status !== "captured") return null;
    }
    return {
      id: payment.id,
      ...(payment.method ? { method: payment.method } : {}),
      ...(typeof payment.fee === "number" ? { chargePaise: payment.fee } : {}),
    };
  },

  verifyReturn: (keys, answer) =>
    verifyRazorpayCheckoutSignature(answer.orderId, answer.paymentId, answer.signature, keys.keySecret),

  webhookOrderId(event) {
    const payload = (event as { payload?: Record<string, { entity?: Record<string, unknown> }> } | null)?.payload;
    const id = payload?.payment?.entity?.order_id ?? payload?.order?.entity?.id;
    return typeof id === "string" ? id : null;
  },
};
