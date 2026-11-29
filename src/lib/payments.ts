import crypto from "crypto";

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
