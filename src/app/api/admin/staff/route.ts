import { NextResponse } from "next/server";
import { callAccounts } from "@/lib/accountsDb";
import { NO_STORE } from "@/lib/apiSession";
import { isValidEmail } from "@/lib/security";
import { adminRoute, whereFrom } from "@/lib/staff";

export const dynamic = "force-dynamic";

export const GET = adminRoute("staff.manage", async () =>
  NextResponse.json({ ok: true, staff: await callAccounts("app_staff_list", {}) }, { headers: NO_STORE })
);

const WHY_NOT: Record<string, [number, string]> = {
  forbidden: [403, "Your role does not allow this."],
  last_admin: [409, "This is the only admin. Make someone else an admin first."],
};

/** Gives a role to an email address, or removes it with a null role. */
export const POST = adminRoute(
  "staff.manage",
  async (request, staff) => {
    const body = (await request.json()) as { email?: unknown; role?: unknown } | null;
    const email = String(body?.email || "").trim().toLowerCase();
    const role = body?.role ?? null;
    if (!isValidEmail(email) || email.length > 160) {
      return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
    }
    if (role !== null && role !== "platform_admin" && role !== "support") {
      return NextResponse.json({ ok: false, error: "Unknown role." }, { status: 400 });
    }
    // The database writes the audit log in the same step.
    const res = await callAccounts<{ ok: boolean; reason?: string }>("app_staff_role_set", {
      p_actor: staff.personId,
      p_email: email,
      p_role: role,
      ...whereFrom(request),
    });
    if (!res.ok) {
      const [status, error] = WHY_NOT[res.reason || ""] || [400, "That did not work."];
      return NextResponse.json({ ok: false, code: res.reason, error }, { status, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  },
  { confirm: true }
);
