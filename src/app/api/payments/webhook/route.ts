import { NextResponse } from "next/server";
import { verifyRazorpaySignature } from "@/lib/payments";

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
          };
        };
      };
    };

    return NextResponse.json({
      ok: true,
      receivedEvent: event.event || "unknown",
      paymentId: event.payload?.payment?.entity?.id || null,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed webhook JSON" },
      { status: 400 }
    );
  }
}
