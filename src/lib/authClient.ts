import { createSupabaseBrowserClient, isSupabaseConfigured } from "./supabase/client";
import { isNativeMobileApp, openExternalUrlNatively } from "./mobileNative";

/** Remembers who is signing in, for a return that lost its role parameter. */
export const OAUTH_ROLE_COOKIE = "festra_oauth_role";

/** Set while someone proves who they are to change their account, not to sign in. */
export const OAUTH_CONFIRM_COOKIE = "festra_oauth_confirm";

export async function startGoogleOAuth(
  role: "organizer" | "participant" | "staff",
  plan: "single" | "pro" | "enterprise" = "pro",
  confirmEmail?: string
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Google Sign-In must run in the browser." };
  }
  // Google returns only to the addresses Supabase knows, so from a preview it would
  // open the live site without a word, with other data and an older version.
  if (/-git-.*\.vercel\.app$/.test(window.location.hostname)) {
    return {
      ok: false,
      error: "This is a test copy of Feztra, and Google would take you to the live site. Sign in below with your email and password.",
    };
  }
  const supabase = createSupabaseBrowserClient();
  if (!supabase || !isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Supabase authentication is not configured for this environment.",
    };
  }

  const nativeApp = isNativeMobileApp();
  const redirectTo = nativeApp
    ? `app.festra.campus://auth/callback?role=${encodeURIComponent(role)}&plan=${encodeURIComponent(plan)}`
    : `${window.location.origin}/auth/callback?role=${encodeURIComponent(role)}&plan=${encodeURIComponent(plan)}`;

  // Pre-warm Supabase GoTrue before navigating away so idle hibernation (e.g. Cloudflare 526)
  // wakes cleanly and never dumps the user onto a raw Cloudflare HTML error page.
  try {
    const warmRes = await fetch("/api/auth/warmup", { cache: "no-store" });
    if (!warmRes.ok) {
      const warmData = (await warmRes.json().catch(() => null)) as {
        error?: string;
        waking?: boolean;
      } | null;
      if (warmRes.status === 400 || warmData?.waking) {
        return {
          ok: false,
          error:
            warmData?.error ||
            "Google Sign-In service is waking up. Please try again in a few seconds.",
        };
      }
    }
  } catch {
    // Proceed cleanly if warmup endpoint itself wasn't reachable (e.g. standalone tests)
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: "select_account",
        ...(confirmEmail ? { login_hint: confirmEmail } : {}),
      },
    },
  });

  if (!error && data?.url) {
    document.cookie = `${OAUTH_ROLE_COOKIE}=${role}; path=/; max-age=600; samesite=lax`;
    document.cookie = `${OAUTH_CONFIRM_COOKIE}=${confirmEmail ? "1" : ""}; path=/; max-age=${
      confirmEmail ? 600 : 0
    }; samesite=lax`;
    if (nativeApp) {
      await openExternalUrlNatively(data.url);
    } else {
      window.location.assign(data.url);
    }
    return { ok: true };
  }

  if (error) {
    const msg = error.message || "Google Sign-In failed.";
    if (/unsupported provider|provider is not enabled/i.test(msg)) {
      return {
        ok: false,
        error:
          "Google Sign-In is not enabled yet in Supabase (Authentication -> Providers -> Google). Enable it with your Google Client ID & Secret to continue.",
      };
    }
    return { ok: false, error: msg };
  }

  return { ok: true };
}
