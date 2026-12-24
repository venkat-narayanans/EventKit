import { NextResponse } from "next/server";
import { raiseAlert } from "@/lib/alerts";
import { errorResponse, NO_STORE } from "@/lib/apiSession";
import { runDailyJobs } from "@/lib/daily";
import { constantTimeEqual } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called once a day by the host, which sends CRON_SECRET. Nobody else can start it. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !constantTimeEqual(request.headers.get("authorization") || "", `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, report: await runDailyJobs("daily") }, { headers: NO_STORE });
  } catch (error) {
    await raiseAlert("daily_failed", "serious", "The daily jobs stopped with an error");
    return errorResponse(error, "The daily jobs failed.");
  }
}
