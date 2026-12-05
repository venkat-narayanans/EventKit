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
import {
  auditSecurityEvent,
  maskEmail,
  readVerifiedCookieSession,
} from "@/lib/serverSecurity";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  verifyServerOrganizerSubscription,
} from "@/lib/serverStore";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
      organizerId?: string;
      email?: string;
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
    let verifiedMode: "razorpay" | "sandbox" = "razorpay";
    let finalPaymentId = paymentId;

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
      verifiedMode = "razorpay";
    } else {
      const allowTestSandbox =
        process.env.NODE_ENV !== "production" ||
        process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true";

      if (!allowTestSandbox) {
        return NextResponse.json(
          {
            ok: false,
            error: "Payment verification secret (RAZORPAY_KEY_SECRET) is not configured.",
          },
          { status: 503 }
        );
      }

      if (
        !orderId.startsWith("order_sandbox_") ||
        !verifySandboxCheckoutSignature(orderId, planKey, sandboxToken)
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

    // Persist verified status atomically on server Postgres BEFORE responding
    const cookieSession = readVerifiedCookieSession();
    let supabaseEmail: string | undefined;
    try {
      const sb = createSupabaseServerClient();
      if (sb) {
        const { data } = await sb.auth.getUser();
        supabaseEmail = data?.user?.email || undefined;
      }
    } catch {
      // Cookie context unavailable in unit tests
    }

    const targetOrganizerId =
      cookieSession?.role === "organizer"
        ? cookieSession.userId
        : stripControlChars(body.organizerId, 128) || undefined;
    const targetEmail =
      (cookieSession?.role === "organizer" ? cookieSession.email : undefined) ||
      supabaseEmail ||
      stripControlChars(body.email, 160) ||
      undefined;

    await ensureServerWorkspaceHydrated();
    const updatedOrganizer = verifyServerOrganizerSubscription({
      organizerId: targetOrganizerId,
      email: targetEmail,
      plan: planKey,
      orderId,
      paymentId: finalPaymentId,
      paidAt: verifiedAt,
    });
    await flushServerWorkspaceToRemote();

    auditSecurityEvent("payment_verified", {
      mode: verifiedMode,
      plan: planKey,
      email: maskEmail(targetEmail),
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid verification request payload." },
      { status: 400 }
    );
  }
}
