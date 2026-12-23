import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: null }) },
  }),
}));

describe("Google sign-in return", () => {
  it("sends a code that lands on the home page to the callback", () => {
    const res = middleware(new NextRequest("https://festra.test/?code=abc"));
    expect(res.headers.get("location")).toBe("https://festra.test/auth/callback?code=abc");
  });

  it("leaves ordinary pages alone", () => {
    for (const path of ["/", "/?view=dashboard", "/scanner?code=abc"]) {
      expect(middleware(new NextRequest(`https://festra.test${path}`)).headers.get("location")).toBeNull();
    }
  });

  it("explains a sign-in that started on another address", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const res = await GET(new NextRequest("https://festra.test/auth/callback?code=abc"));
    const target = new URL(res.headers.get("location")!);
    expect(target.pathname).toBe("/");
    expect(target.searchParams.get("auth_error")).toContain("different address");
  });
});
