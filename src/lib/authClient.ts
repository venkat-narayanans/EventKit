import { createSupabaseBrowserClient, isSupabaseConfigured } from "./supabase/client";
import { isNativeMobileApp, openExternalUrlNatively } from "./mobileNative";

/** Remembers who is signing in, for a return that lost its role parameter. */
export const OAUTH_ROLE_COOKIE = "festra_oauth_role";

/** Set while someone proves who they are to change their account, not to sign in. */
export const OAUTH_CONFIRM_COOKIE = "festra_oauth_confirm";

export async function startGoogleOAuth(
  role: "organizer" | "participant",
  plan: "single" | "pro" | "enterprise" = "pro",
  confirmEmail?: string
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Google Sign-In must run in the browser." };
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

export async function syncSupabaseEmailSignup(params: {
  email: string;
  password: string;
  name: string;
  institution: string;
  role: "organizer" | "participant";
}): Promise<void> {
  if (typeof window === "undefined") return;
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;

  try {
    await supabase.auth.signUp({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      options: {
        data: {
          full_name: params.name.trim(),
          institution: params.institution.trim(),
          festra_role: params.role,
        },
      },
    });
  } catch {
    // Non-fatal: server Postgres auth remains active even if Supabase email confirmation is pending
  }
}

export async function syncSupabaseEmailLogin(
  email: string,
  password: string
): Promise<void> {
  if (typeof window === "undefined") return;
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;

  try {
    await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
  } catch {
    // Non-fatal: server Postgres auth has already verified credentials
  }
}
