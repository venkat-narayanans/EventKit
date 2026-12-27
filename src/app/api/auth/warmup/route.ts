import { NextResponse } from "next/server";
import { googleReturnsTo } from "@/lib/googleReturn";
import { readWorkspace } from "@/lib/serverStore";
import { place } from "@/lib/place";

export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1100;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function GET(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    return NextResponse.json(
      {
        ok: false,
        error: "Supabase authentication is not configured for this environment.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Warm Postgres workspace hydration alongside Supabase GoTrue
  void readWorkspace(() => null).catch(() => {});

  let lastStatus = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        method: "GET",
        headers: { apikey: anonKey },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      });
      lastStatus = res.status;

      if (res.ok) {
        const settings = (await res.json().catch(() => null)) as {
          external?: { google?: boolean };
        } | null;

        if (settings?.external?.google === false) {
          return NextResponse.json(
            {
              ok: false,
              googleEnabled: false,
              error:
                "Google Sign-In provider is disabled in Supabase Auth settings.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } }
          );
        }

        // A preview has other data and other code than the live site, so nobody may land there unasked.
        if (
          place() === "preview" &&
          !(await googleReturnsTo(supabaseUrl, `https://${request.headers.get("host")}`))
        ) {
          return NextResponse.json(
            {
              ok: false,
              error:
                "This is a test copy of Feztra, and Google would take you to the live site. Sign in below with your email and password.",
            },
            { status: 400, headers: { "Cache-Control": "no-store" } }
          );
        }

        return NextResponse.json(
          {
            ok: true,
            googleEnabled: Boolean(settings?.external?.google ?? true),
            attempts: attempt,
          },
          { status: 200, headers: { "Cache-Control": "no-store" } }
        );
      }
    } catch {
      lastStatus = 504;
    }

    if (attempt < MAX_ATTEMPTS) {
      await sleep(RETRY_DELAY_MS);
    }
  }

  return NextResponse.json(
    {
      ok: false,
      waking: true,
      upstreamStatus: lastStatus,
      error:
        lastStatus === 526
          ? "Authentication server is waking up from idle sleep (SSL handshake). Please wait 3 seconds and click Continue with Google again."
          : "Authentication server is temporarily unavailable. Please retry in a few seconds.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}
