import { createHmac, timingSafeEqual } from "node:crypto";
import { GatewayRefusedError, GatewayUnavailableError, type Gateway, type PayeeStatus } from "./types";

/** Real money stays off until the site owner turns it on. */
export const realPaymentsAllowed = () => process.env.FESTRA_ALLOW_LIVE_FEES === "true";

interface CashfreePayment {
  cf_payment_id: string | number;
  payment_status: string;
  order_amount: number;
  order_currency?: string;
  payment_group?: string;
}

function apiBase(): string {
  // Lets a developer use a stand-in for Cashfree. Never possible on a deployed site.
  const standIn = process.env.NODE_ENV !== "production" && process.env.CASHFREE_API_BASE;
  return standIn || (realPaymentsAllowed() ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg");
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "x-client-id": process.env.CASHFREE_APP_ID || "",
        "x-client-secret": process.env.CASHFREE_SECRET_KEY || "",
        "x-api-version": "2026-01-01",
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GatewayUnavailableError("Cashfree did not answer.");
  }
  if (res.ok) return (await res.json()) as T;
  const answer = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
  // The message can repeat what someone typed, so only the code goes into the log.
  console.error(`Cashfree answered ${res.status} ${String(answer?.code || "").slice(0, 60)} for ${path.split("/")[0]}`);
  if (res.status === 400 && answer?.message) throw new GatewayRefusedError(answer.message.slice(0, 200));
  throw new GatewayUnavailableError(`Cashfree answered ${res.status}.`);
}

function readStatus(status: string | undefined): PayeeStatus {
  if (status === "ACTIVE") return "active";
  return status && /FAILED|ACTION_REQUIRED|ON_HOLD|BLOCKED|DELETED/.test(status) ? "problem" : "checking";
}

const METHODS: Array<[RegExp, string]> = [
  [/^upi/, "upi"],
  [/card/, "card"],
  [/net_banking/, "netbanking"],
  [/wallet/, "wallet"],
];

export const cashfree: Gateway = {
  id: "cashfree",
  isReady: () => Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY),

  // Cashfree takes new payees only from server addresses listed in its dashboard.
  async addPayee(payee) {
    const vendor = await call<{ status?: string }>("easy-split/vendors", {
      vendor_id: payee.id,
      status: "ACTIVE",
      name: payee.name,
      email: payee.email,
      phone: payee.phone,
      verify_account: true,
      dashboard_access: false,
      schedule_option: 1,
      bank: { account_number: payee.accountNumber, account_holder: payee.holder, ifsc: payee.ifsc },
      kyc_details: {
        account_type: payee.ownedBy === "person" ? "INDIVIDUAL" : "BUSINESS",
        business_type: "Education",
        pan: payee.pan,
      },
    });
    return readStatus(vendor.status);
  },

  async payeeStatus(payeeId) {
    const vendor = await call<{ status?: string }>(`easy-split/vendors/${encodeURIComponent(payeeId)}`);
    return readStatus(vendor.status);
  },

  async createOrder(order) {
    const isPublic = order.origin.startsWith("https://");
    const made = await call<{ payment_session_id?: string }>("orders", {
      order_id: order.id,
      order_amount: order.amountPaise / 100,
      order_currency: "INR",
      customer_details: {
        // Letters and digits only.
        customer_id: order.teamId.replace(/[^A-Za-z0-9]/g, "").slice(-50).padStart(3, "0"),
        customer_name: order.customer.name.slice(0, 100).padEnd(3, "."),
        customer_email: order.customer.email,
        customer_phone: order.customer.phone,
      },
      ...(isPublic
        ? {
            order_meta: {
              return_url: `${order.origin}/?view=portal`,
              notify_url: `${order.origin}/api/payments/team/webhook`,
            },
          }
        : {}),
      order_splits: [{ vendor_id: order.payeeId, amount: order.collegePaise / 100 }],
    });
    if (!made.payment_session_id) throw new GatewayUnavailableError("Cashfree sent no payment session.");
    return { session: made.payment_session_id };
  },

  async findPayment(order) {
    const payments = await call<CashfreePayment[]>(`orders/${encodeURIComponent(order.id)}/payments`);
    const paid = (Array.isArray(payments) ? payments : []).find(
      (p) =>
        p.payment_status === "SUCCESS" &&
        Math.round(p.order_amount * 100) === order.amountPaise &&
        (p.order_currency || "INR") === "INR"
    );
    if (!paid) return null;
    const method = METHODS.find(([group]) => group.test(paid.payment_group || ""))?.[1];
    return { id: String(paid.cf_payment_id), ...(method ? { method } : {}) };
  },

  isGenuineWebhook(rawBody, headers) {
    const given = Buffer.from(headers.get("x-webhook-signature") || "");
    const time = headers.get("x-webhook-timestamp") || "";
    const secret = process.env.CASHFREE_SECRET_KEY;
    if (!secret || !time) return false;
    const wanted = Buffer.from(createHmac("sha256", secret).update(time + rawBody).digest("base64"));
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  },

  webhookOrderId(event) {
    const id = (event as { data?: { order?: { order_id?: unknown } } } | null)?.data?.order?.order_id;
    return typeof id === "string" ? id : null;
  },
};
