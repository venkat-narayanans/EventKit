import { createSupabaseBrowserClient, isSupabaseConfigured } from "./supabase/client";
import { isNativeMobileApp, openExternalUrlNatively } from "./mobileNative";

export async function startGoogleOAuth(
  role: "organizer" | "participant",
  plan: "single" | "pro" | "enterprise" = "pro"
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

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: nativeApp,
      queryParams: {
        prompt: "select_account",
      },
    },
  });

  if (nativeApp && !error && data?.url) {
    await openExternalUrlNatively(data.url);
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
