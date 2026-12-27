import { NextResponse } from "next/server";
import { linkTo } from "@/lib/privateFiles";
import { getServerWorkspace, readWorkspace } from "@/lib/serverStore";
import { adminRoute, writeAudit } from "@/lib/staff";
import { originOf } from "@/lib/place";

export const dynamic = "force-dynamic";

/** Opens a squad's file through a link that soon stops working. Who opened it is written down. */
export const GET = adminRoute("registrations.read", async (request, staff) => {
  const id = new URL(request.url).searchParams.get("id");
  const file = await readWorkspace(() => getServerWorkspace().storedFiles.find((f) => f.id === id));
  if (!file) return NextResponse.json({ ok: false, error: "This file was not found." }, { status: 404 });
  await writeAudit(request, staff, { action: "file.open", recordType: "file", recordId: file.id });
  return NextResponse.redirect(new URL(await linkTo(file), originOf(request)), { status: 303, headers: { "Cache-Control": "no-store" } });
});
