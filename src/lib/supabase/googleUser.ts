import { createSupabaseServerClient } from "./server";

export interface GoogleUser {
  id: string;
  email: string;
  metadata: Record<string, string | undefined>;
}

/**
 * The person signed in with Google, or null.
 *
 * Email-and-password users of Supabase are ignored on purpose: anyone can create
 * one for an address they do not own. Those people sign in through FESTRA's own
 * password check, which sets its own cookie.
 */
export async function getGoogleUser(): Promise<GoogleUser | null> {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getUser();
    const user = data?.user;
    if (error || !user?.email) return null;
    const providers = [
      user.app_metadata?.provider,
      ...((user.app_metadata?.providers as string[] | undefined) || []),
    ];
    if (!providers.includes("google")) return null;
    return {
      id: user.id,
      email: user.email.toLowerCase(),
      metadata: (user.user_metadata || {}) as Record<string, string | undefined>,
    };
  } catch {
    return null;
  }
}
