import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getGoogleUser } from "@/lib/supabase/googleUser";
import {
  runWorkspaceTransaction,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";
import { OAUTH_ROLE_COOKIE } from "@/lib/authClient";
import { auditSecurityEvent, maskEmail, setSessionCookies } from "@/lib/serverSecurity";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // The role is missing from the address when Supabase fell back to the home page.
  const wantedRole = searchParams.get("role") || request.cookies.get(OAUTH_ROLE_COOKIE)?.value;
  const role = wantedRole === "participant" ? "participant" : "organizer";
  const oauthError = searchParams.get("error_description") || searchParams.get("error");

  const fail = (message: string) => {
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

  const targetUrl = new URL("/", origin);
  targetUrl.searchParams.set("view", role === "participant" ? "portal" : "dashboard");
  targetUrl.searchParams.set("oauth", role);
  const response = NextResponse.redirect(targetUrl);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  setSessionCookies(response, { userId: account.id, email: account.email, role });
  return response;
}
