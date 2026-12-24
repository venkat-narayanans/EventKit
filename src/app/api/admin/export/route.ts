import { NextResponse } from "next/server";
import { readTableQuery, toCsv } from "@/lib/admin/table";
import { isTable, loadForExport, tablePermission } from "@/lib/admin/tables";
import { getClientIp } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import { adminRoute, checkStaff, writeAudit } from "@/lib/staff";

export const dynamic = "force-dynamic";

const LARGE = 500;

/** A table as a CSV file, with the same search and filters. Needs a fresh code and is written down. */
export const POST = adminRoute(
  "data.export",
  async (request, staff) => {
    const body = (await request.json()) as { name?: unknown; query?: unknown } | null;
    const name = String(body?.name || "");
    if (!isTable(name)) return NextResponse.json({ ok: false, error: "This table does not exist." }, { status: 404 });
    const denied = checkStaff(request, staff, tablePermission(name));
    if (denied) return denied;
    const query = readTableQuery(new URLSearchParams(String(body?.query || "").slice(0, 2000)));
    const { columns, rows } = await loadForExport(name, query, staff);
    await writeAudit(request, staff, { action: "export.csv", recordType: "table", recordId: name, after: { rows: rows.length, search: query.search, ...query.filters } });
    if (rows.length >= LARGE) auditSecurityEvent("large_export", { email: maskEmail(staff.email), ip: getClientIp(request), table: name, rows: rows.length });
    return new NextResponse(toCsv(columns, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  },
  { confirm: true }
);
