import { createHmac, timingSafeEqual } from "node:crypto";
import { GatewayKeysError, GatewayRefusedError, GatewayUnavailableError, type Gateway, type GatewayKeys } from "./types";

interface RazorpayPayment {
  id: string;
  amount: number;
  currency?: string;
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
  if (res.ok) {
    // A proxy in between can answer with a page. That says nothing about the payment.
    const data: unknown = await res.json().catch(() => null);
    if (!data || typeof data !== "object") throw new GatewayUnavailableError("Razorpay sent no readable answer.");
    return data as T;
  }
  // Only the kind of request goes into the log, never what was in it.
  console.error(`Razorpay answered ${res.status} for ${path.split(/[/?]/)[0]}`);
  if (res.status === 401) throw new GatewayKeysError("Razorpay did not accept these keys.");
  if (res.status === 400 || res.status === 404) throw new GatewayRefusedError("Razorpay refused this.");
  throw new GatewayUnavailableError(`Razorpay answered ${res.status}.`);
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
    const order = await call<{ id?: string }>(keys, "orders", {
      amount: amountPaise,
      currency: "INR",
      // At most 40 characters, and different each time.
      receipt: `${teamId.slice(0, 30)}-${Date.now().toString(36)}`,
      notes: { event: eventId, squad: teamId },
      // Overrides the college's own dashboard setting, so money is never left uncollected.
      payment: {
        capture: "automatic",
        capture_options: { automatic_expiry_period: 7200, manual_expiry_period: 7200, refund_speed: "normal" },
      },
    });
    if (!order.id) throw new GatewayUnavailableError("Razorpay sent no order.");
    return { id: order.id };
  },

  async findPayment(keys, order) {
    let items: RazorpayPayment[];
    try {
      items = (await call<{ items?: RazorpayPayment[] }>(keys, `orders/${encodeURIComponent(order.id)}/payments`)).items || [];
    } catch (error) {
      // An order of an account that this college used before.
      if (error instanceof GatewayRefusedError) return null;
      throw error;
    }
    if (!Array.isArray(items)) throw new GatewayUnavailableError("Razorpay sent no list of payments.");
    const matching = items.filter((p) => p.amount === order.amountPaise && (p.currency || "INR") === "INR");
    let payment = matching.find((p) => p.status === "captured");
    if (!payment) {
      // Approved by the bank but not collected yet. Razorpay returns it if nobody collects.
      const approved = matching.find((p) => p.status === "authorized");
      if (!approved) return null;
      try {
        payment = await call<RazorpayPayment>(keys, `payments/${encodeURIComponent(approved.id)}/capture`, {
          amount: order.amountPaise,
          currency: "INR",
        });
      } catch (error) {
        // Razorpay collected it by itself a moment ago. The next look finds it.
        if (error instanceof GatewayRefusedError) return null;
        throw error;
      }
      if (payment.status !== "captured") return null;
    }
    return {
      id: payment.id,
      ...(payment.method ? { method: payment.method } : {}),
      ...(typeof payment.fee === "number" ? { chargePaise: payment.fee } : {}),
    };
  },

  isGenuineWebhook(rawBody, headers, secret) {
    const given = Buffer.from(headers.get("x-razorpay-signature") || "");
    const wanted = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  },

  webhookOrderId(event) {
    const payload = (event as { payload?: Record<string, { entity?: Record<string, unknown> }> } | null)?.payload;
    const id = payload?.payment?.entity?.order_id ?? payload?.order?.entity?.id;
    return typeof id === "string" && /^[\w-]{6,64}$/.test(id) ? id : null;
  },
};
