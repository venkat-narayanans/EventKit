import crypto from "crypto";
import { place } from "./place";

export type PlanTier = "single" | "pro" | "enterprise";

export interface PlanSpec {
  id: PlanTier;
  name: string;
  amountPaise: number;
  displayPrice: string;
  billingCycle: string;
}

export const PLAN_CATALOG: Record<PlanTier, PlanSpec> = {
  single: {
    id: "single",
    name: "Single Event Pass",
    amountPaise: 299900,
    displayPrice: "₹2,999",
    billingCycle: "per event",
  },
  pro: {
    id: "pro",
    name: "Campus Pro",
    amountPaise: 999900,
    displayPrice: "₹9,999",
    billingCycle: "per semester",
  },
  enterprise: {
    id: "enterprise",
    name: "University License",
    amountPaise: 2499900,
    displayPrice: "₹24,999",
    billingCycle: "per year",
  },
};

/**
 * Verifies a Razorpay webhook or checkout HMAC-SHA256 signature using timing-safe comparison.
 */
export function verifyRazorpaySignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  if (!payload || !signature || !secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Verifies a Razorpay Checkout response signature (`order_id|payment_id`).
 */
export function verifyRazorpayCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  if (!orderId || !paymentId || !signature || !secret) return false;
  return verifyRazorpaySignature(`${orderId}|${paymentId}`, signature, secret);
}

const globalForSandbox = globalThis as typeof globalThis & {
  __festraSandboxSecret?: string;
};

function getSandboxSigningSecret(): string {
  if (process.env.FESTRA_SIGNING_SECRET) {
    return process.env.FESTRA_SIGNING_SECRET;
  }
  if (!globalForSandbox.__festraSandboxSecret) {
    globalForSandbox.__festraSandboxSecret = crypto.randomBytes(32).toString("hex");
  }
  return globalForSandbox.__festraSandboxSecret;
}

/** What our own server wrote on the order, as Razorpay stored it. */
export interface RazorpayOrder {
  id: string;
  amount: number;
  status?: string;
  notes?: { plan?: string; organizerId?: string };
}

export async function fetchRazorpayOrder(orderId: string): Promise<RazorpayOrder | null> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  try {
    const res = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      }
    );
    return res.ok ? ((await res.json()) as RazorpayOrder) : null;
  } catch {
    return null;
  }
}

/** Returns the plan and buyer only when the amount matches that plan's price. */
export function readPaidOrder(
  order: RazorpayOrder | null | undefined
): { plan: PlanTier; organizerId: string } | null {
  const plan = order?.notes?.plan;
  const organizerId = order?.notes?.organizerId;
  if (!plan || !organizerId || !Object.prototype.hasOwnProperty.call(PLAN_CATALOG, plan)) {
    return null;
  }
  if (order.amount !== PLAN_CATALOG[plan as PlanTier].amountPaise) return null;
  return { plan: plan as PlanTier, organizerId };
}

/** Pretend payments for organiser plans. Never on the live site, whatever the settings say. */
export const allowsTestCheckout = (): boolean =>
  place() !== "production" &&
  (process.env.NODE_ENV !== "production" || process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true");

export function createSandboxCheckoutSignature(
  orderId: string,
  plan: PlanTier,
  organizerId = ""
): string {
  return crypto
    .createHmac("sha256", getSandboxSigningSecret())
    .update(`sandbox:${orderId}:${plan}:${organizerId}`)
    .digest("hex");
}

export function verifySandboxCheckoutSignature(
  orderId: string,
  plan: PlanTier,
  token: string,
  organizerId = ""
): boolean {
  if (!orderId || !plan || !token) return false;
  const expected = createSandboxCheckoutSignature(orderId, plan, organizerId);
  const tokBuf = Buffer.from(token, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (tokBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(tokBuf, expBuf);
}
