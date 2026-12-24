import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/apiSession";
import {
  fetchRazorpayOrder,
  readPaidOrder,
  verifyRazorpaySignature,
  type RazorpayOrder,
} from "@/lib/payments";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import { oncePerWebhook } from "@/lib/webhooks";
import {
  runWorkspaceTransaction,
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
    auditSecurityEvent("webhook_invalid_signature", { provider: "razorpay" });
    return NextResponse.json(
      { ok: false, error: "Invalid webhook signature" },
      { status: 401 }
    );
  }

  try {
    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        order?: { entity?: RazorpayOrder };
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            status?: string;
          };
        };
      };
    };

    const paymentEntity = event.payload?.payment?.entity;
    const isPaidEvent =
      event.event === "payment.captured" || event.event === "order.paid";
    if (isPaidEvent && paymentEntity?.id && paymentEntity?.order_id) {
      // Notes on the payment can be set in the buyer's browser. Notes on the order cannot.
      const order =
        event.payload?.order?.entity || (await fetchRazorpayOrder(paymentEntity.order_id));
      const paid = readPaidOrder(order);
      if (!order) {
        // Razorpay sends the event again later when the answer is an error.
        return NextResponse.json({ ok: false, error: "Order lookup failed" }, { status: 503 });
      }
      if (paid && order.id === paymentEntity.order_id) {
        const { id: paymentId, order_id: orderId } = paymentEntity;
        const id = request.headers.get("x-razorpay-event-id");
        await oncePerWebhook("razorpay", { id, type: event.event || "", rawBody }, async () => {
          const saved = await runWorkspaceTransaction(() =>
            verifyServerOrganizerSubscription({
              organizerId: paid.organizerId,
              plan: paid.plan,
              orderId,
              paymentId,
            })
          );
          console.info("[PAYMENT] plan", paid.organizerId, Boolean(saved));
        });
      } else {
        auditSecurityEvent("webhook_payment_unmatched", { orderId: paymentEntity.order_id });
      }
    }

    return NextResponse.json({
      ok: true,
      receivedEvent: event.event || "unknown",
      paymentId: paymentEntity?.id || null,
    });
  } catch (error) {
    return errorResponse(error, "Malformed webhook JSON");
  }
}
