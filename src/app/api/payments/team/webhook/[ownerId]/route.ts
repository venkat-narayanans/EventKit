import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/apiSession";
import { getGateway } from "@/lib/gateways";
import { DEFAULT_GATEWAY } from "@/lib/gateways/info";
import { GatewayKeysError, GatewayRefusedError, GatewayUnavailableError } from "@/lib/gateways/types";
import { webhookSecret } from "@/lib/payees";
import { checkRateLimit } from "@/lib/security";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import { settleByOrderId } from "@/lib/teamPayments";
import { oncePerWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

const MAX_BYTES = 262_144;

/**
 * A college's gateway account calls this when a squad has paid. The signature is checked
 * on the message exactly as it arrived, each message counts once, and even then only the
 * order number is used: whether it is paid is asked from the gateway itself.
 */
export async function POST(request: Request, { params }: { params: Promise<{ ownerId: string }> }) {
  try {
    const { ownerId } = await params;
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    const gateway = getGateway(DEFAULT_GATEWAY);
    if (!gateway.isGenuineWebhook(raw, request.headers, webhookSecret(ownerId))) {
      auditSecurityEvent("webhook_invalid_signature", { provider: DEFAULT_GATEWAY });
      return NextResponse.json({ ok: false }, { status: 401 });
    }
    const event = JSON.parse(raw) as { event?: unknown } | null;
    const orderId = gateway.webhookOrderId(event);
    if (!orderId) return NextResponse.json({ ok: true });
    if (!checkRateLimit(`fee-webhook:${orderId}`, 30, 60_000).allowed) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }
    const eventId = request.headers.get("x-razorpay-event-id");
    await oncePerWebhook(
      `${DEFAULT_GATEWAY}-fees`,
      // Several colleges can have the same event number, so the owner is part of it.
      { id: eventId && `${ownerId}:${eventId}`, type: String(event?.event || ""), rawBody: raw },
      () => settleByOrderId(ownerId, orderId)
    );
    // The same answer for known and unknown orders.
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (
      error instanceof GatewayUnavailableError ||
      error instanceof GatewayRefusedError ||
      error instanceof GatewayKeysError
    ) {
      // The gateway sends the message again later when the answer is an error.
      auditSecurityEvent("webhook_failed", { provider: DEFAULT_GATEWAY });
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    return errorResponse(error, "Malformed webhook JSON");
  }
}
