import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/apiSession";
import { getGateway, readWebhookOrderId } from "@/lib/gateways";
import { DEFAULT_GATEWAY } from "@/lib/gateways/info";
import { GatewayRefusedError, GatewayUnavailableError } from "@/lib/gateways/types";
import { checkRateLimit } from "@/lib/security";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import { settleByOrderId } from "@/lib/teamPayments";
import { oncePerWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

const MAX_BYTES = 262_144;

/**
 * A payment gateway calls this when a payment goes through, for every college. The signature
 * is checked on the message exactly as it arrived, each message counts once, and even then
 * only the order number is used: whether it is paid is asked from the gateway itself.
 */
export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    if (!getGateway(DEFAULT_GATEWAY).isGenuineWebhook(raw, request.headers)) {
      auditSecurityEvent("webhook_invalid_signature", { provider: DEFAULT_GATEWAY });
      return NextResponse.json({ ok: false }, { status: 401 });
    }
    const event = JSON.parse(raw) as { type?: unknown } | null;
    const orderId = readWebhookOrderId(event);
    if (!orderId) return NextResponse.json({ ok: true });
    if (!checkRateLimit(`fee-webhook:${orderId}`, 30, 60_000).allowed) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }
    await oncePerWebhook(
      DEFAULT_GATEWAY,
      { id: request.headers.get("x-idempotency-header"), type: String(event?.type || ""), rawBody: raw },
      () => settleByOrderId(orderId)
    );
    // The same answer for known and unknown orders.
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GatewayUnavailableError || error instanceof GatewayRefusedError) {
      // Gateways send the message again later when the answer is an error.
      auditSecurityEvent("webhook_failed", { provider: DEFAULT_GATEWAY });
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    return errorResponse(error, "Malformed webhook JSON");
  }
}
