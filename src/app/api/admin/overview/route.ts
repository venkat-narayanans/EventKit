import { NextResponse } from "next/server";
import { loadOverview } from "@/lib/admin/overview";
import { NO_STORE } from "@/lib/apiSession";
import { adminRoute } from "@/lib/staff";

export const dynamic = "force-dynamic";

export const GET = adminRoute("panel.open", async (_request, staff) =>
  NextResponse.json({ ok: true, overview: await loadOverview(staff) }, { headers: NO_STORE })
);
