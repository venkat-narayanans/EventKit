import { NextResponse } from "next/server";
import { callAccounts } from "@/lib/accountsDb";
import { NO_STORE } from "@/lib/apiSession";
import { stripControlChars } from "@/lib/security";
import { adminRoute, whereFrom } from "@/lib/staff";

export const dynamic = "force-dynamic";

const WHY_NOT: Record<string, [number, string]> = {
  forbidden: [403, "Your role does not allow this."],
  not_found: [404, "Nobody with that email has an account."],
  is_staff: [409, "Remove this person's staff role first."],
};

/** Suspends a person, which signs them out everywhere, or lets them back in. */
export const POST = adminRoute(
  "users.suspend",
  async (request, staff) => {
    const body = (await request.json()) as Record<string, unknown> | null;
    const status = body?.status;
    const reason = stripControlChars(String(body?.reason || ""), 300).trim();
    if (status !== "suspended" && status !== "active") {
      return NextResponse.json({ ok: false, error: "Unknown status." }, { status: 400 });
    }
    if (!reason) return NextResponse.json({ ok: false, error: "Write down the reason." }, { status: 400 });
    const res = await callAccounts<{ ok: boolean; reason?: string }>("app_user_status_set", {
      p_actor: staff.personId,
      p_email: String(body?.email || "").trim().toLowerCase(),
      p_status: status,
      p_reason: reason,
      ...whereFrom(request),
    });
    if (!res.ok) {
      const [code, error] = WHY_NOT[res.reason || ""] || [400, "That did not work."];
      return NextResponse.json({ ok: false, code: res.reason, error }, { status: code, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  },
  { confirm: true }
);
