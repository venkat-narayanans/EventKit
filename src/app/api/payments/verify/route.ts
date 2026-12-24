import { NextResponse } from "next/server";
import { errorResponse, readSessions, resolveActor } from "@/lib/apiSession";
import {
  fetchRazorpayOrder,
  PLAN_CATALOG,
  PlanTier,
  readPaidOrder,
  verifyRazorpayCheckoutSignature,
  verifySandboxCheckoutSignature,
} from "@/lib/payments";
import {
  checkRateLimit,
  getClientIp,
  stripControlChars,
  verifySameOrigin,
} from "@/lib/security";
import {
  auditSecurityEvent,
  maskEmail,
} from "@/lib/serverSecurity";
import {
  runWorkspaceTransaction,
  readWorkspace,
  verifyServerOrganizerSubscription,
} from "@/lib/serverStore";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("payment_verify_csrf_blocked", { ip: getClientIp(request) });
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`verify-payment:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    auditSecurityEvent("payment_verify_rate_limited", { ip });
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

    if (!body.plan || !Object.prototype.hasOwnProperty.call(PLAN_CATALOG, body.plan)) {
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
    let verifiedMode: "razorpay" | "sandbox" = "razorpay";
    let finalPaymentId = paymentId;

    const allowTestSandbox =
      process.env.NODE_ENV !== "production" ||
      process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true";
    if (!keySecret && !allowTestSandbox) {
      return NextResponse.json(
        {
          ok: false,
          error: "Payment verification secret (RAZORPAY_KEY_SECRET) is not configured.",
        },
        { status: 503 }
      );
    }

    const sessions = await readSessions(request);
    const { organizer } = await readWorkspace(() => resolveActor(sessions));
    if (!organizer) {
      return NextResponse.json(
        { ok: false, error: "Please sign in as the organizer who paid." },
        { status: 401 }
      );
    }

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
        auditSecurityEvent("payment_verify_bad_signature", { ip, plan: planKey });
        return NextResponse.json(
          { ok: false, error: "Invalid Razorpay payment signature." },
          { status: 401 }
        );
      }
      // The signature proves a payment, not what it was for. The order says that.
      const paid = readPaidOrder(await fetchRazorpayOrder(orderId));
      if (!paid || paid.plan !== planKey || paid.organizerId !== organizer.id) {
        auditSecurityEvent("payment_verify_order_mismatch", { ip, plan: planKey });
        return NextResponse.json(
          { ok: false, error: "This payment was made for a different plan or account." },
          { status: 403 }
        );
      }
      verifiedMode = "razorpay";
    } else {
      if (
        !orderId.startsWith("order_sandbox_") ||
        !verifySandboxCheckoutSignature(orderId, planKey, sandboxToken, organizer.id)
      ) {
        auditSecurityEvent("payment_verify_bad_sandbox_token", { ip, plan: planKey });
        return NextResponse.json(
          { ok: false, error: "Invalid local test payment verification token." },
          { status: 401 }
        );
      }
      verifiedMode = "sandbox";
      finalPaymentId = paymentId || `pay_sandbox_${Date.now()}`;
    }

    const verifiedAt = new Date().toISOString();

    // Saved before responding, so a paid plan is never lost.
    const updatedOrganizer = await runWorkspaceTransaction(() =>
      verifyServerOrganizerSubscription({
        organizerId: organizer.id,
        email: organizer.email,
        plan: planKey,
        orderId,
        paymentId: finalPaymentId,
        paidAt: verifiedAt,
      })
    );

    auditSecurityEvent("payment_verified", {
      mode: verifiedMode,
      plan: planKey,
      email: maskEmail(organizer.email),
      persisted: Boolean(updatedOrganizer),
    });

    return NextResponse.json({
      ok: true,
      verified: true,
      mode: verifiedMode,
      plan: planKey,
      orderId,
      paymentId: finalPaymentId,
      verifiedAt,
      organizer: updatedOrganizer,
    });
  } catch (error) {
    return errorResponse(error, "Invalid verification request payload.");
  }
}
