import { NextResponse } from "next/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  loginServerOrganizer,
  registerServerOrganizer,
  updateServerOrganizerPlan,
  verifyServerOrganizerSubscription,
} from "@/lib/serverStore";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`organizer-auth:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many authentication attempts. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();
    const body = (await request.json()) as {
      action?: string;
      id?: string;
      organizerId?: string;
      email?: string;
      password?: string;
      name?: string;
      institution?: string;
      plan?: "single" | "pro" | "enterprise";
      orderId?: string;
      paymentId?: string;
      paidAt?: string;
    };

    if (body.action === "register") {
      const res = registerServerOrganizer({
        id: body.id,
        email: body.email || "",
        password: body.password || "",
        name: body.name || "",
        institution: body.institution || "",
        plan: body.plan || "pro",
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      return NextResponse.json(res);
    }

    if (body.action === "login") {
      const res = loginServerOrganizer(body.email || "", body.password || "");
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 401 });
      }
      return NextResponse.json(res);
    }

    if (body.action === "updatePlan") {
      if (!body.plan) {
        return NextResponse.json({ ok: false, error: "Missing plan." }, { status: 400 });
      }
      const updated = updateServerOrganizerPlan({
        organizerId: body.organizerId,
        email: body.email,
        plan: body.plan,
      });
      await flushServerWorkspaceToRemote();
      return NextResponse.json({ ok: Boolean(updated), organizer: updated });
    }

    if (body.action === "verifySubscription") {
      if (!body.orderId || !body.paymentId) {
        return NextResponse.json(
          { ok: false, error: "Missing payment confirmation details." },
          { status: 400 }
        );
      }
      const updated = verifyServerOrganizerSubscription({
        organizerId: body.organizerId,
        email: body.email,
        plan: body.plan,
        orderId: body.orderId,
        paymentId: body.paymentId,
        paidAt: body.paidAt,
      });
      await flushServerWorkspaceToRemote();
      return NextResponse.json({ ok: Boolean(updated), organizer: updated });
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported organizer action." },
      { status: 400 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed organizer auth payload." },
      { status: 400 }
    );
  }
}
