import { createSupabaseServerClient } from "./server";

export interface GoogleUser {
  id: string;
  /** Google's own number for this person, which never changes. */
  googleId?: string;
  email: string;
  metadata: Record<string, string | undefined>;
}

/** Reads a token that Supabase has already checked. */
function readSignInMethods(token: string): Array<{ method?: string }> {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return Array.isArray(claims.amr) ? claims.amr : [];
  } catch {
    return [];
  }
}

/**
 * The person who has just come back from Google, or null. Supabase runs the secure code
 * flow with Google and checks its ID token.
 *
 * Email-and-password users of Supabase are ignored on purpose: anyone can create
 * one for an address they do not own. Those people sign in through Feztra's own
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
    const email = user.email.toLowerCase();
    // Google itself must say that the address is checked and belongs to this account.
    const google = user.identities?.find(
      (i) =>
        i.provider === "google" &&
        i.identity_data?.email_verified === true &&
        String(i.identity_data?.email || "").toLowerCase() === email
    );
    if (!google) return null;
    // A Google user can also have a Supabase password. Only a sign-in that really went
    // through Google counts, or an old password would still open the account.
    const methods = readSignInMethods(token);
    const viaGoogle = methods.filter((m) => m.method === "oauth");
    if (viaGoogle.length === 0) return null;
    return {
      id: user.id,
      googleId: google.identity_data?.sub,
      email,
      metadata: (user.user_metadata || {}) as Record<string, string | undefined>,
    };
  } catch {
    return null;
  }
}
