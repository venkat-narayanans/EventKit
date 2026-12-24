/**
 * Supabase sends people back only to the addresses on its own list, and to the live
 * site from everywhere else, without saying so. This asks where a Google sign-in that
 * starts at `origin` would end, by cancelling one before anybody signs in.
 */
export async function googleReturnsTo(supabaseUrl: string, origin: string): Promise<boolean> {
  const look = async (path: string, query: Record<string, string>) => {
    const res = await fetch(`${supabaseUrl}/auth/v1/${path}?${new URLSearchParams(query)}`, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    return new URL(res.headers.get("location") || "");
  };
  try {
    const toGoogle = await look("authorize", {
      provider: "google",
      redirect_to: `${origin}/auth/callback?role=organizer&plan=pro`,
    });
    const back = await look("callback", {
      error: "access_denied",
      error_description: "return address check",
      state: toGoogle.searchParams.get("state") || "",
    });
    return back.origin === origin && back.pathname === "/auth/callback";
  } catch {
    return false;
  }
}
