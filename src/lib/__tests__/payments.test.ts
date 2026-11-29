import { describe, it, expect } from "vitest";
import crypto from "crypto";
import { PLAN_CATALOG, verifyRazorpaySignature } from "../payments";

describe("Razorpay Billing & Signature Verification", () => {
  it("defines valid paise amounts for all subscription tiers", () => {
    expect(PLAN_CATALOG.single.amountPaise).toBe(299900);
    expect(PLAN_CATALOG.pro.amountPaise).toBe(999900);
    expect(PLAN_CATALOG.enterprise.amountPaise).toBe(2499900);
  });

  it("verifies authentic HMAC-SHA256 webhook signatures and rejects tampered payloads", () => {
    const secret = "test_webhook_secret_2026";
    const payload = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_123", amount: 999900 } } },
    });

    const validSignature = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("hex");

    expect(verifyRazorpaySignature(payload, validSignature, secret)).toBe(true);
    expect(verifyRazorpaySignature(payload + " ", validSignature, secret)).toBe(false);
    expect(verifyRazorpaySignature(payload, validSignature, "wrong_secret")).toBe(false);
    expect(verifyRazorpaySignature(payload, "deadbeef", secret)).toBe(false);
  });
});
