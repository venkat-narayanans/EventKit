import { NextResponse } from "next/server";
import { errorResponse, readSessions, resolveActor } from "@/lib/apiSession";
import { readWorkspace } from "@/lib/serverStore";
import {
  PLAN_CATALOG,
  PlanTier,
  createSandboxCheckoutSignature,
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
  const rate = checkRateLimit(`checkout:${ip}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many checkout attempts. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const body = (await request.json()) as {
      plan?: string;
    };

    if (!body.plan || !Object.prototype.hasOwnProperty.call(PLAN_CATALOG, body.plan)) {
      return NextResponse.json(
        { ok: false, error: "Invalid subscription plan tier." },
        { status: 400 }
      );
    }

    const planKey = body.plan as PlanTier;
    const planSpec = PLAN_CATALOG[planKey];

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const allowTestSandbox =
      process.env.NODE_ENV !== "production" ||
      process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true";

    // Fail closed in production if live Razorpay credentials are not configured
    if (!(keyId && keySecret) && !allowTestSandbox) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Payment gateway credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on this server.",
        },
        { status: 503 }
      );
    }

    const sessions = await readSessions(request);
    const { organizer } = await readWorkspace(() => resolveActor(sessions));
    if (!organizer || organizer.accountRole === "volunteer") {
      return NextResponse.json(
        { ok: false, error: "Sign in as the organizer who owns the workspace to buy a plan." },
        { status: organizer ? 403 : 401 }
      );
    }

    if (keyId && keySecret) {
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: planSpec.amountPaise,
          currency: "INR",
          receipt: `festra_${planSpec.id}_${Date.now()}`,
          notes: {
            plan: planSpec.id,
            organizerId: organizer.id,
            email: organizer.email,
            institution: stripControlChars(organizer.institution, 160),
          },
        }),
      });

      if (!rzpRes.ok) {
        return NextResponse.json(
          { ok: false, error: "Payment gateway order creation failed." },
          { status: 502 }
        );
      }

      const order = await rzpRes.json();
      return NextResponse.json({
        ok: true,
        mode: "razorpay",
        keyId,
        orderId: order.id,
        amountPaise: order.amount,
        currency: order.currency,
        plan: planSpec,
      });
    }

    // Local development / automated test checkout mode when Razorpay keys are absent
    const sandboxOrderId = `order_sandbox_${Date.now()}`;
    return NextResponse.json({
      ok: true,
      mode: "sandbox",
      orderId: sandboxOrderId,
      sandboxToken: createSandboxCheckoutSignature(sandboxOrderId, planKey, organizer.id),
      amountPaise: planSpec.amountPaise,
      currency: "INR",
      plan: planSpec,
    });
  } catch (error) {
    return errorResponse(error, "Invalid checkout payload");
  }
}
