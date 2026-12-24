import { callAccounts } from "./accountsDb";
import { checkRateLimit } from "./security";
import { keyedHash } from "./serverKeys";

export interface LimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * A limit counted in the database, so it holds across all servers. Used where a
 * per-server count would multiply the guesses, such as passwords and codes.
 */
export async function checkSharedRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<LimitAnswer> {
  const local = checkRateLimit(key, limit, windowMs);
  if (!local.allowed) return local;
  return callAccounts<LimitAnswer>("app_rate_hit", {
    // Hashed, so the table does not list who tried to sign in.
    p_key_hash: keyedHash("limits", key),
    p_limit: limit,
    p_window_seconds: Math.ceil(windowMs / 1000),
  });
}

/**
 * Password attempts for one account: few from one address, and a larger number
 * from everywhere, so that changing addresses does not allow endless guessing.
 */
export async function checkLoginLimit(
  kind: "org" | "part",
  ip: string,
  email: string
): Promise<LimitAnswer> {
  const fromHere = await checkSharedRateLimit(`login-${kind}:${ip}:${email}`, 8, 60_000);
  if (!fromHere.allowed) return fromHere;
  return checkSharedRateLimit(`login-${kind}-all:${email}`, 100, 60 * 60_000);
}
