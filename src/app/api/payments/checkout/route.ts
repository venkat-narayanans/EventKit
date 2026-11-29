import { NextResponse } from "next/server";
import { PLAN_CATALOG, PlanTier } from "@/lib/payments";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      plan?: PlanTier;
      email?: string;
      institution?: string;
    };

    const planKey: PlanTier =
      body.plan && body.plan in PLAN_CATALOG ? body.plan : "pro";
    const planSpec = PLAN_CATALOG[planKey];

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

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
            email: body.email || "",
            institution: body.institution || "",
          },
        }),
      });

      if (!rzpRes.ok) {
        const errText = await rzpRes.text();
        return NextResponse.json(
          { ok: false, error: "Gateway order creation failed", details: errText },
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

    // Local/sandbox fallback when Razorpay keys are not configured
    return NextResponse.json({
      ok: true,
      mode: "sandbox",
      orderId: `order_sandbox_${Date.now()}`,
      amountPaise: planSpec.amountPaise,
      currency: "INR",
      plan: planSpec,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid checkout payload" },
      { status: 400 }
    );
  }
}
