import { NextResponse } from "next/server";
import { readTableQuery } from "@/lib/admin/table";
import { isTable, loadTable, tablePermission } from "@/lib/admin/tables";
import { NO_STORE } from "@/lib/apiSession";
import { adminRoute, checkStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

/** One page of one table. Each table has its own permission. */
export const GET = adminRoute("panel.open", async (request, staff) => {
  const params = new URL(request.url).searchParams;
  const name = params.get("name") || "";
  if (!isTable(name)) return NextResponse.json({ ok: false, error: "This table does not exist." }, { status: 404 });
  const denied = checkStaff(request, staff, tablePermission(name));
  if (denied) return denied;
  const { page } = await loadTable(name, readTableQuery(params), staff);
  return NextResponse.json({ ok: true, table: page }, { headers: NO_STORE });
});
