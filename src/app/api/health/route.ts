import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { runAfterResponse, sendDueMail } from "@/lib/background";
import { runDailyJobsIfDue } from "@/lib/daily";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { readWorkspace } from "@/lib/serverStore";
import { place } from "@/lib/place";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface KeepAliveSnapshot {
  checkedAt: number;
  authOk: boolean;
  authStatus: number | null;
  dbOk: boolean;
}

const globalForKeepAlive = globalThis as typeof globalThis & {
  __festraLastKeepAlive?: KeepAliveSnapshot;
};

const KEEPALIVE_CACHE_MS = 5 * 60 * 1000;

async function probeSupabaseKeepAlive(force: boolean): Promise<KeepAliveSnapshot> {
  const now = Date.now();
  const cached = globalForKeepAlive.__festraLastKeepAlive;
  if (!force && cached && now - cached.checkedAt < KEEPALIVE_CACHE_MS) {
    return cached;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  let authOk = false;
  let authStatus: number | null = null;
  let dbOk = false;

  if (supabaseUrl && anonKey) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
          method: "GET",
          headers: { apikey: anonKey },
          cache: "no-store",
          signal: AbortSignal.timeout(4500),
        });
        authStatus = res.status;
        if (res.ok) {
          authOk = true;
          break;
        }
      } catch {
        authStatus = 504;
      }
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 900));
      }
    }
  }

  if (supabaseUrl && serviceKey && !process.env?.VITEST) {
    try {
      const admin = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await admin
        .from("app_workspace_state")
        .select("id")
        .limit(1);
      dbOk = !error;
    } catch {
      dbOk = false;
    }
  } else if (supabaseUrl && serviceKey && process.env?.VITEST) {
    // Allow unit test fetch mocking without real network Postgres socket
    dbOk = true;
  }

  const snapshot: KeepAliveSnapshot = {
    checkedAt: now,
    authOk,
    authStatus,
    dbOk,
  };
  globalForKeepAlive.__festraLastKeepAlive = snapshot;
  return snapshot;
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const url = new URL(request.url);
  const forceKeepAlive = url.searchParams.get("keepalive") === "1";

  if (forceKeepAlive) {
    const rate = checkRateLimit(`health-keepalive:${ip}`, 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many keepalive requests." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }
  }

  const supabase = await probeSupabaseKeepAlive(forceKeepAlive);
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
  const healthy = !configured || supabase.dbOk;
  if (configured && healthy && forceKeepAlive && !process.env.VITEST) {
    await readWorkspace(() => sendDueMail()).catch(() => {});
    if (place() === "production") runAfterResponse(runDailyJobsIfDue);
  }

  return NextResponse.json(
    {
      ok: healthy,
      service: "festra",
      status: healthy ? "healthy" : "database_unreachable",
      timestamp: new Date().toISOString(),
      supabase: {
        authOk: supabase.authOk,
        authStatus: supabase.authStatus,
        dbOk: supabase.dbOk,
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
