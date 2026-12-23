import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getGoogleUser } from "@/lib/supabase/googleUser";
import {
  runWorkspaceTransaction,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";
import { OAUTH_CONFIRM_COOKIE, OAUTH_ROLE_COOKIE } from "@/lib/authClient";
import {
  auditSecurityEvent,
  maskEmail,
  readVerifiedCookieSession,
  setSessionCookies,
} from "@/lib/serverSecurity";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // The role is missing from the address when Supabase fell back to the home page.
  const wantedRole = searchParams.get("role") || request.cookies.get(OAUTH_ROLE_COOKIE)?.value;
  const role = wantedRole === "participant" ? "participant" : "organizer";
  const oauthError = searchParams.get("error_description") || searchParams.get("error");

  // The person came from their account page to prove who they are, and returns to it.
  const isConfirming = request.cookies.get(OAUTH_CONFIRM_COOKIE)?.value === "1";
  const accountPage = (outcome: "done" | "failed" | "other") => {
    const url = new URL("/", origin);
    url.searchParams.set("view", role === "participant" ? "portal" : "dashboard");
    url.searchParams.set(role === "participant" ? "tab" : "section", "account");
    url.searchParams.set("confirm", outcome);
    return url;
  };
  const leave = (url: URL) => {
    const response = NextResponse.redirect(url);
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.cookies.delete(OAUTH_CONFIRM_COOKIE);
    return response;
  };

  const fail = (message: string) => {
    if (isConfirming) return leave(accountPage("failed"));
    const failUrl = new URL("/", origin);
    failUrl.searchParams.set("auth_error", message);
    return NextResponse.redirect(failUrl);
  };
  if (oauthError) return fail(oauthError);

  const supabase = await createSupabaseServerClient();
  if (!supabase || !code) return fail("Missing authentication code or Supabase session.");

  // The other half of this code is a cookie on the address where sign-in started.
  if (!request.cookies.getAll().some((c) => c.name.includes("code-verifier"))) {
    return fail("That sign-in started on a different address. Please continue with Google again here.");
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail(error.message || "Google authentication failed.");

  const user = await getGoogleUser();
  if (!user) return fail("Google did not confirm your email address. Please try again.");

  if (isConfirming) {
    const current = readVerifiedCookieSession(role, request);
    if (current && current.email !== user.email) {
      // Another Google account proves nothing, and must not replace who is signed in.
      await supabase.auth.signOut({ scope: "local" });
      auditSecurityEvent("google_confirm_other_account", { role, email: maskEmail(current.email) });
      return leave(accountPage("other"));
    }
  }

  const meta = user.metadata;
  const name = meta.full_name || meta.name || user.email.split("@")[0];
  let account: { id: string; email: string; active?: boolean };
  try {
    account = await runWorkspaceTransaction(() =>
      role === "participant"
        ? upsertOAuthServerParticipant({
            email: user.email,
            name,
            college: meta.institution || meta.college,
            supabaseUserId: user.id,
          }).participant
        : upsertOAuthServerOrganizer({
            email: user.email,
            name,
            institution: meta.institution,
            supabaseUserId: user.id,
            authProvider: "google",
          })
    );
  } catch {
    return fail("We could not reach the database. Please try signing in again.");
  }
  if (account.active === false) {
    return fail("This volunteer account has been deactivated by the organizer.");
  }
  auditSecurityEvent("google_oauth_callback", { role, email: maskEmail(user.email) });

  const targetUrl = isConfirming ? accountPage("done") : new URL("/", origin);
  targetUrl.searchParams.set("view", role === "participant" ? "portal" : "dashboard");
  targetUrl.searchParams.set("oauth", role);
  const response = leave(targetUrl);
  setSessionCookies(response, { userId: account.id, email: account.email, role });
  return response;
}
