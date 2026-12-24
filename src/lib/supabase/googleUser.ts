import { createSupabaseServerClient } from "./server";

/** How long a Google sign-in counts as proof that the owner is at the screen. */
export const GOOGLE_PROOF_MS = 10 * 60_000;

export interface GoogleUser {
  id: string;
  email: string;
  /** When this browser last went through Google, in milliseconds. 0 when unknown. */
  signedInAt: number;
  metadata: Record<string, string | undefined>;
}

/** Reads a token that Supabase has already checked. */
function readSignInMethods(token: string): Array<{ method?: string; timestamp?: number }> {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return Array.isArray(claims.amr) ? claims.amr : [];
  } catch {
    return [];
  }
}

/**
 * The person signed in with Google, or null.
 *
 * Email-and-password users of Supabase are ignored on purpose: anyone can create
 * one for an address they do not own. Those people sign in through Feriapass's own
 * password check, which sets its own cookie.
 */
export async function getGoogleUser(): Promise<GoogleUser | null> {
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return null;
    const { data: current } = await supabase.auth.getSession();
    const token = current.session?.access_token;
    if (!token) return null;
    // Supabase checks the token here. Nothing from getSession is trusted before that.
    const { data, error } = await supabase.auth.getUser(token);
    const user = data?.user;
    if (error || !user?.email) return null;
    const providers = [
      user.app_metadata?.provider,
      ...((user.app_metadata?.providers as string[] | undefined) || []),
    ];
    if (!providers.includes("google")) return null;
    // A Google user can also have a Supabase password. Only a sign-in that really went
    // through Google counts, or an old password would still open the account.
    const methods = readSignInMethods(token);
    const viaGoogle = methods.filter((m) => m.method === "oauth");
    if (methods.length > 0 && viaGoogle.length === 0) return null;
    return {
      id: user.id,
      email: user.email.toLowerCase(),
      signedInAt: Math.max(0, ...viaGoogle.map((m) => Number(m.timestamp) || 0)) * 1000,
      metadata: (user.user_metadata || {}) as Record<string, string | undefined>,
    };
  } catch {
    return null;
  }
}

/** The address that Google confirmed in this browser within the last few minutes. */
export async function recentGoogleEmail(): Promise<string | null> {
  const google = await getGoogleUser();
  return google && Date.now() - google.signedInAt < GOOGLE_PROOF_MS ? google.email : null;
}
