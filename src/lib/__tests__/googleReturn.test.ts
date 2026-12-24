import { describe, expect, it, vi } from "vitest";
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
