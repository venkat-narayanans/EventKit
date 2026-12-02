import { NextResponse } from "next/server";
import {
  PLAN_CATALOG,
  PlanTier,
  verifyRazorpayCheckoutSignature,
  verifySandboxCheckoutSignature,
} from "@/lib/payments";
import {
  checkRateLimit,
  getClientIp,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`verify-payment:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many verification attempts. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await request.json()) as {
      plan?: string;
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
      sandboxToken?: string;
    };

    if (!body.plan || !(body.plan in PLAN_CATALOG)) {
      return NextResponse.json(
        { ok: false, error: "Invalid subscription plan tier." },
        { status: 400 }
      );
    }

    const planKey = body.plan as PlanTier;
    const orderId = stripControlChars(body.razorpayOrderId, 128);
    const paymentId = stripControlChars(body.razorpayPaymentId, 128);
    const signature = stripControlChars(body.razorpaySignature, 256);
    const sandboxToken = stripControlChars(body.sandboxToken, 256);

    if (!orderId) {
      return NextResponse.json(
        { ok: false, error: "Missing payment order identifier." },
        { status: 400 }
      );
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET || "";

    // Live Razorpay signature verification
    if (keySecret) {
      if (!paymentId || !signature) {
        return NextResponse.json(
          {
            ok: false,
            error: "Missing Razorpay payment ID or cryptographic signature.",
          },
          { status: 400 }
        );
      }

      if (!verifyRazorpayCheckoutSignature(orderId, paymentId, signature, keySecret)) {
        return NextResponse.json(
          { ok: false, error: "Invalid Razorpay payment signature." },
          { status: 401 }
        );
      }

      return NextResponse.json({
        ok: true,
        verified: true,
        mode: "razorpay",
        plan: planKey,
        orderId,
        paymentId,
        verifiedAt: new Date().toISOString(),
      });
    }

    const allowTestSandbox =
      process.env.NODE_ENV !== "production" ||
      process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true";

    // Fail closed in production if secret key is missing
    if (!allowTestSandbox) {
      return NextResponse.json(
        {
          ok: false,
          error: "Payment verification secret (RAZORPAY_KEY_SECRET) is not configured.",
        },
        { status: 503 }
      );
    }

    // Non-production local test checkout verification
    if (
      !orderId.startsWith("order_sandbox_") ||
      !verifySandboxCheckoutSignature(orderId, planKey, sandboxToken)
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid local test payment verification token." },
        { status: 401 }
      );
    }

    return NextResponse.json({
      ok: true,
      verified: true,
      mode: "sandbox",
      plan: planKey,
      orderId,
      paymentId: paymentId || `pay_sandbox_${Date.now()}`,
      verifiedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid verification request payload." },
      { status: 400 }
    );
  }
}
