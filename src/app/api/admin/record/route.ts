import { NextResponse } from "next/server";
import { isRecord, loadRecord, recordPermission } from "@/lib/admin/records";
import { NO_STORE } from "@/lib/apiSession";
import { adminRoute, checkStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export const GET = adminRoute("panel.open", async (request, staff) => {
  const params = new URL(request.url).searchParams;
  const area = params.get("area") || "";
  const notFound = () => NextResponse.json({ ok: false, code: "not_found", error: "This record was not found. It may have been deleted." }, { status: 404 });
  if (!isRecord(area)) return notFound();
  const denied = checkStaff(request, staff, recordPermission(area));
  if (denied) return denied;
  const record = await loadRecord(area, (params.get("id") || "").slice(0, 200), staff);
  return record ? NextResponse.json({ ok: true, record }, { headers: NO_STORE }) : notFound();
});
