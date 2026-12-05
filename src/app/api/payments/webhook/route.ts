import { NextResponse } from "next/server";
import { PlanTier, verifyRazorpaySignature } from "@/lib/payments";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  verifyServerOrganizerSubscription,
} from "@/lib/serverStore";

const MAX_WEBHOOK_BYTES = 262_144;

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Webhook payload exceeds maximum allowed size" },
      { status: 413 }
    );
  }

  const signature = request.headers.get("x-razorpay-signature") || "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "";

  if (!webhookSecret) {
    return NextResponse.json(
      { ok: false, error: "RAZORPAY_WEBHOOK_SECRET is not configured" },
      { status: 503 }
    );
  }

  if (!verifyRazorpaySignature(rawBody, signature, webhookSecret)) {
    auditSecurityEvent("webhook_invalid_signature", {});
    return NextResponse.json(
      { ok: false, error: "Invalid webhook signature" },
      { status: 401 }
    );
  }

  try {
    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            status?: string;
            notes?: {
              email?: string;
              plan?: PlanTier;
              organizerId?: string;
            };
          };
        };
      };
    };

    const paymentEntity = event.payload?.payment?.entity;
    const isPaidEvent =
      event.event === "payment.captured" || event.event === "order.paid";
    if (isPaidEvent && paymentEntity?.id && paymentEntity?.order_id) {
      const notes = paymentEntity.notes || {};
      if (notes.email || notes.organizerId) {
        await ensureServerWorkspaceHydrated();
        verifyServerOrganizerSubscription({
          organizerId: notes.organizerId,
          email: notes.email,
          plan: notes.plan,
          orderId: paymentEntity.order_id,
          paymentId: paymentEntity.id,
        });
        await flushServerWorkspaceToRemote();
        auditSecurityEvent("webhook_payment_captured", {
          email: maskEmail(notes.email),
          event: event.event,
        });
      }
    }

    return NextResponse.json({
      ok: true,
      receivedEvent: event.event || "unknown",
      paymentId: paymentEntity?.id || null,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed webhook JSON" },
      { status: 400 }
    );
  }
}
