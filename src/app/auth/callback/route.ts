import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";
import {
  auditSecurityEvent,
  getSessionCookieOptions,
  maskEmail,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/serverSecurity";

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

  let sessionToken: string | null = null;

  if (user?.email) {
    await ensureServerWorkspaceHydrated();
    const meta = (user.user_metadata || {}) as Record<string, string | undefined>;
    const fullName = meta.full_name || meta.name || user.email.split("@")[0];

    if (roleParam === "participant") {
      const ws = upsertOAuthServerParticipant({
        email: user.email,
        name: fullName,
        college: meta.institution || meta.college,
        supabaseUserId: user.id,
      });
      sessionToken = signSessionToken({
        userId: ws.participant.id,
        email: ws.participant.email,
        role: "participant",
      });
    } else {
      const org = upsertOAuthServerOrganizer({
        email: user.email,
        name: fullName,
        institution: meta.institution,
        plan,
        supabaseUserId: user.id,
        authProvider: "google",
      });
      sessionToken = signSessionToken({
        userId: org.id,
        email: org.email,
        role: "organizer",
      });
    }
    await flushServerWorkspaceToRemote();
    auditSecurityEvent("google_oauth_callback", {
      role: roleParam,
      email: maskEmail(user.email),
    });
  }

  const targetUrl = new URL("/", origin);
  targetUrl.searchParams.set("view", roleParam === "participant" ? "portal" : "dashboard");
  targetUrl.searchParams.set("oauth", roleParam);

  const response = NextResponse.redirect(targetUrl);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.cookies.set("festra_auth_role", roleParam, getSessionCookieOptions());
  if (sessionToken) {
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions());
  }
  return response;
}
