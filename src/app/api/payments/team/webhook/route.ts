import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/apiSession";
import { readWebhookOrderId } from "@/lib/gateways";
import { GatewayKeysError, GatewayUnavailableError } from "@/lib/gateways/types";
import { checkRateLimit } from "@/lib/security";
import { settleByOrderId } from "@/lib/teamPayments";

export const dynamic = "force-dynamic";

const MAX_BYTES = 262_144;

/**
 * A payment gateway calls this when a payment goes through, for every college. It takes
 * only an order number from the message and then asks the gateway itself, so a
 * forged message can do nothing and colleges have no webhook secret to manage.
 */
export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    const orderId = readWebhookOrderId(JSON.parse(raw));
    if (!orderId) return NextResponse.json({ ok: true });
    if (!checkRateLimit(`fee-webhook:${orderId}`, 10, 60_000).allowed) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }
    await settleByOrderId(orderId);
    // The same answer for known and unknown orders.
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GatewayUnavailableError || error instanceof GatewayKeysError) {
      // Gateways send the message again later when the answer is an error.
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    return errorResponse(error, "Malformed webhook JSON");
  }
}
