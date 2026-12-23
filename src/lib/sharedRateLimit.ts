import { checkRateLimit, sha256Hex } from "./security";
import { getSupabaseAdminClient, WorkspaceStorageError } from "./workspaceDb";

const TABLE = "app_workspace_state";
const DAY_MS = 24 * 60 * 60_000;

interface Counter {
  count: number;
  resetAt: number;
}

/**
 * A limit counted in the database, so it holds across all servers. Used for
 * password attempts, where a per-server count would multiply the guesses.
 */
export async function checkSharedRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const local = checkRateLimit(key, limit, windowMs);
  const client = getSupabaseAdminClient();
  if (!local.allowed || !client) return local;

  // Hashed, so the table does not list who tried to sign in.
  const id = `rate:${sha256Hex(key)}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now();
    const { data, error } = await client.from(TABLE).select("id, payload, updated_at").in("id", [id]);
    if (error || !Array.isArray(data)) throw new WorkspaceStorageError();
    const row = data[0] as { payload: Counter; updated_at: string } | undefined;
    const active = row && row.payload.resetAt > now ? row.payload : null;
    if (active && active.count >= limit) {
      return { allowed: false, retryAfterSeconds: Math.ceil((active.resetAt - now) / 1000) };
    }
    const payload: Counter = active
      ? { count: active.count + 1, resetAt: active.resetAt }
      : { count: 1, resetAt: now + windowMs };
    const updated_at = new Date(
      Math.max(now, row ? Date.parse(row.updated_at) + 1 : 0)
    ).toISOString();
    const saved = row
      ? await client
          .from(TABLE)
          .update({ payload, updated_at })
          .eq("id", id)
          .eq("updated_at", row.updated_at)
          .select("id")
      : await client
          .from(TABLE)
          .upsert([{ id, payload, updated_at }], { onConflict: "id", ignoreDuplicates: true })
          .select("id");
    if (saved.error) throw new WorkspaceStorageError();
    if (saved.data?.length) {
      if (Math.random() < 0.02) {
        await client
          .from(TABLE)
          .delete()
          .like("id", "rate:%")
          .lt("updated_at", new Date(now - DAY_MS).toISOString());
      }
      return { allowed: true, retryAfterSeconds: 0 };
    }
  }
  // Many attempts for one account at the same instant is itself a reason to stop.
  return { allowed: false, retryAfterSeconds: 5 };
}

/**
 * Password attempts for one account: few from one address, and a larger number
 * from everywhere, so that changing addresses does not allow endless guessing.
 */
export async function checkLoginLimit(
  kind: "org" | "part",
  ip: string,
  email: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const fromHere = await checkSharedRateLimit(`login-${kind}:${ip}:${email}`, 8, 60_000);
  if (!fromHere.allowed) return fromHere;
  return checkSharedRateLimit(`login-${kind}-all:${email}`, 100, 60 * 60_000);
}
