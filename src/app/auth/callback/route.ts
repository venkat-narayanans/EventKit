import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const roleParam = searchParams.get("role") === "participant" ? "participant" : "organizer";
  const planParam = searchParams.get("plan");
  const plan: "single" | "pro" | "enterprise" =
    planParam === "single" || planParam === "enterprise" ? planParam : "pro";
  const oauthError = searchParams.get("error_description") || searchParams.get("error");

  if (oauthError) {
    const failUrl = new URL("/", origin);
    failUrl.searchParams.set("auth_error", oauthError);
    return NextResponse.redirect(failUrl);
  }

  const supabase = createSupabaseServerClient();
  if (!supabase || !code) {
    const failUrl = new URL("/", origin);
    failUrl.searchParams.set("auth_error", "Missing authentication code or Supabase session.");
    return NextResponse.redirect(failUrl);
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    const failUrl = new URL("/", origin);
    failUrl.searchParams.set("auth_error", error.message || "Google authentication failed.");
    return NextResponse.redirect(failUrl);
  }

  const { data: userRes } = await supabase.auth.getUser();
  const user = userRes?.user;

  if (user?.email) {
    await ensureServerWorkspaceHydrated();
    const meta = (user.user_metadata || {}) as Record<string, string | undefined>;
    const fullName = meta.full_name || meta.name || user.email.split("@")[0];

    if (roleParam === "participant") {
      upsertOAuthServerParticipant({
        email: user.email,
        name: fullName,
        college: meta.institution || meta.college,
        supabaseUserId: user.id,
      });
    } else {
      upsertOAuthServerOrganizer({
        email: user.email,
        name: fullName,
        institution: meta.institution,
        plan,
        supabaseUserId: user.id,
        authProvider: "google",
      });
    }
    await flushServerWorkspaceToRemote();
  }

  const targetUrl = new URL("/", origin);
  targetUrl.searchParams.set("view", roleParam === "participant" ? "portal" : "dashboard");
  targetUrl.searchParams.set("oauth", roleParam);

  const response = NextResponse.redirect(targetUrl);
  response.cookies.set("festra_auth_role", roleParam, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}
