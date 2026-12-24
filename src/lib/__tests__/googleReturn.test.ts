import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import nextConfig from "../../../next.config.mjs";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: null }) },
  }),
}));

describe("Google sign-in return", () => {
  it("sends only a code that lands on the home page to the callback", async () => {
    const rules = (await nextConfig.redirects!()).filter((r) => r.destination === "/auth/callback");
    // Next.js keeps the rest of the address, so the code arrives with it.
    expect(rules).toEqual([
      { source: "/", has: [{ type: "query", key: "code" }], destination: "/auth/callback", permanent: false },
    ]);
  });

  it("explains a sign-in that started on another address", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const res = await GET(new NextRequest("https://festra.test/auth/callback?code=abc"));
    const target = new URL(res.headers.get("location")!);
    expect(target.pathname).toBe("/");
    expect(target.searchParams.get("auth_error")).toContain("different address");
  });
});

describe("Google sign-in on a preview", () => {
  const PREVIEW = "eventkit-git-some-branch-venkat-f04f.vercel.app";
  /** A stand-in for Supabase, which falls back to the live site for an address it does not know. */
  const supabase = (allowed: string[]) => {
    let wanted = "";
    return vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/settings")) return Response.json({ external: { google: true } });
      if (url.pathname.endsWith("/authorize")) {
        wanted = url.searchParams.get("redirect_to")!;
        return new Response(null, { status: 302, headers: { location: "https://accounts.google.com/auth?state=abc" } });
      }
      const target = allowed.includes(new URL(wanted).host) && url.searchParams.get("state") === "abc" ? wanted : "https://live.test";
      return new Response(null, { status: 302, headers: { location: target } });
    });
  };
  const warm = async (allowed: string[], env = "preview") => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("VERCEL_ENV", env);
    const fetcher = supabase(allowed);
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("@/app/api/auth/warmup/route");
    const res = await GET(new Request(`https://${PREVIEW}/api/auth/warmup`, { headers: { host: PREVIEW } }));
    return { status: res.status, data: await res.json(), asked: fetcher.mock.calls.map(([u]) => new URL(String(u)).pathname) };
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does not start when Google would end on the live site", async () => {
    const { status, data } = await warm([]);
    expect(status).toBe(400);
    expect(data.error).toContain("test copy");
  });

  it("starts once the preview's address is allowed", async () => {
    expect((await warm([PREVIEW])).status).toBe(200);
  });

  it("asks nothing extra on the live site", async () => {
    const { status, asked } = await warm([], "production");
    expect(status).toBe(200);
    expect(asked.some((p) => p.endsWith("/authorize"))).toBe(false);
  });
});
