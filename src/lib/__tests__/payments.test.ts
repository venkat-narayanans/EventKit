import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "crypto";
import {
  PLAN_CATALOG,
  verifyRazorpaySignature,
  verifyRazorpayCheckoutSignature,
  createSandboxCheckoutSignature,
  verifySandboxCheckoutSignature,
} from "../payments";
import { POST as checkoutPost } from "@/app/api/payments/checkout/route";
import { POST as verifyPost } from "@/app/api/payments/verify/route";
import { resetServerWorkspace } from "../serverStore";
import { makeOrganizer } from "./support/api";

describe("Razorpay Billing & Signature Verification", () => {
  afterEach(() => {
    resetServerWorkspace();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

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

  it("verifies Razorpay checkout order_id|payment_id signatures and sandbox tokens", () => {
    const secret = "rzp_test_secret_abc";
    const orderId = "order_9A33XWu170gUtm";
    const paymentId = "pay_29QQoUBi66xm2f";
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(verifyRazorpayCheckoutSignature(orderId, paymentId, validSig, secret)).toBe(true);
    expect(verifyRazorpayCheckoutSignature(orderId, "pay_tampered", validSig, secret)).toBe(false);

    const sandboxOrderId = "order_sandbox_123456";
    const token = createSandboxCheckoutSignature(sandboxOrderId, "pro");
    expect(verifySandboxCheckoutSignature(sandboxOrderId, "pro", token)).toBe(true);
    expect(verifySandboxCheckoutSignature(sandboxOrderId, "enterprise", token)).toBe(false);
  });

  it("verifies valid Razorpay signatures in /api/payments/verify and rejects tampered ones", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "key_for_unit_test");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "live_secret_for_unit_test");
    const organizer = await makeOrganizer("buyer@nitt.edu");
    const headers = { "Content-Type": "application/json", cookie: organizer.cookie };
    // What Razorpay says about the order: a paid "pro" plan for this organizer.
    vi.stubGlobal("fetch", async () =>
      Response.json({
        id: "order_RzpLive1001",
        amount: PLAN_CATALOG.pro.amountPaise,
        notes: { plan: "pro", organizerId: organizer.id },
      })
    );

    const orderId = "order_RzpLive1001";
    const paymentId = "pay_RzpLive9001";
    const validSig = crypto
      .createHmac("sha256", "live_secret_for_unit_test")
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const goodReq = new Request("http://localhost:3001/api/payments/verify", {
      method: "POST",
      headers,
      body: JSON.stringify({
        plan: "pro",
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      }),
    });

    const goodRes = await verifyPost(goodReq);
    const goodData = await goodRes.json();
    expect(goodRes.status).toBe(200);
    expect(goodData.verified).toBe(true);
    expect(goodData.mode).toBe("razorpay");

    const badReq = new Request("http://localhost:3001/api/payments/verify", {
      method: "POST",
      headers,
      body: JSON.stringify({
        plan: "pro",
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: "invalid_signature_hex",
      }),
    });

    const badRes = await verifyPost(badReq);
    expect(badRes.status).toBe(401);

    // A real payment for a cheaper plan, or by someone else, does not unlock this plan.
    const claim = (plan: string, cookie: string) =>
      verifyPost(
        new Request("http://localhost:3001/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({
            plan,
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
            razorpaySignature: validSig,
          }),
        })
      );
    const other = await makeOrganizer("other@nitt.edu");
    expect((await claim("enterprise", organizer.cookie)).status).toBe(403);
    expect((await claim("pro", other.cookie)).status).toBe(403);
    expect((await claim("pro", "none=1")).status).toBe(401);
  });

  it("fails closed in production checkout/verify when Razorpay keys are not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");

    const checkoutReq = new Request("http://localhost:3001/api/payments/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: "pro" }),
    });
    const checkoutRes = await checkoutPost(checkoutReq);
    expect(checkoutRes.status).toBe(503);

    const verifyReq = new Request("http://localhost:3001/api/payments/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan: "pro", razorpayOrderId: "order_sandbox_1" }),
    });
    const verifyRes = await verifyPost(verifyReq);
    expect(verifyRes.status).toBe(503);
  });

  it("allows sandbox test checkout in production only when FESTRA_ALLOW_TEST_CHECKOUT=true", async () => {
    vi.stubEnv("FESTRA_SIGNING_SECRET", "signing_secret_for_unit_test");
    const organizer = await makeOrganizer("buyer@nitt.edu");
    const headers = { "Content-Type": "application/json", cookie: organizer.cookie };
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "");
    vi.stubEnv("FESTRA_ALLOW_TEST_CHECKOUT", "true");

    const checkoutReq = new Request("http://localhost:3001/api/payments/checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({ plan: "pro" }),
    });
    const checkoutAgain = checkoutReq.clone();
    const checkoutRes = await checkoutPost(checkoutReq);
    const checkoutData = await checkoutRes.json();
    expect(checkoutRes.status).toBe(200);
    expect(checkoutData.mode).toBe("sandbox");
    expect(checkoutData.orderId).toBeTruthy();
    expect(checkoutData.sandboxToken).toBeTruthy();

    const verifyReq = new Request("http://localhost:3001/api/payments/verify", {
      method: "POST",
      headers,
      body: JSON.stringify({
        plan: "pro",
        razorpayOrderId: checkoutData.orderId,
        sandboxToken: checkoutData.sandboxToken,
      }),
    });
    const verifyAgain = verifyReq.clone();
    const verifyRes = await verifyPost(verifyReq);
    const verifyData = await verifyRes.json();
    expect(verifyRes.status).toBe(200);
    expect(verifyData.verified).toBe(true);
    expect(verifyData.mode).toBe("sandbox");

    // On the live site the same request is refused, whatever the setting says.
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await checkoutPost(checkoutAgain)).status).toBe(503);
    expect((await verifyPost(verifyAgain)).status).toBe(503);
  });
});
