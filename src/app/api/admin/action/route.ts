import { NextResponse } from "next/server";
import { actionRule, isAction, runAction } from "@/lib/admin/actions";
import { NO_STORE } from "@/lib/apiSession";
import { adminRoute, checkStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

/** Everything staff can change. Each action has its own permission, and risky ones need a fresh code. */
export const POST = adminRoute("panel.open", async (request, staff) => {
  const body = (await request.json()) as { name?: unknown; target?: unknown; values?: unknown } | null;
  const name = String(body?.name || "");
  if (!isAction(name)) return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  const { permission, confirm } = actionRule(name);
  const denied = checkStaff(request, staff, permission, { confirm });
  if (denied) return denied;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(body?.values && typeof body.values === "object" ? body.values : {})) {
    if (typeof value === "string") values[key] = value.slice(0, 4000);
  }
  const done = await runAction(name, { target: String(body?.target || "").slice(0, 200), values }, staff, request);
  return done.ok
    ? NextResponse.json({ ok: true, message: done.message }, { headers: NO_STORE })
    : NextResponse.json({ ok: false, error: done.error }, { status: done.status || 400, headers: NO_STORE });
});
