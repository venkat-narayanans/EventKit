import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient, WorkspaceStorageError } from "./workspaceDb";
import { isHosted, place } from "./place";

/**
 * The only way to the tables of people, sessions, codes, staff and logs. Each call runs
 * one function from supabase/migrations/003_accounts_and_sessions.sql, so every rule that
 * must hold when two servers act at once is kept by the database.
 */

type Args = Record<string, unknown>;
export type AccountsDb = (name: string, args: Args) => Promise<unknown>;

const holder = globalThis as typeof globalThis & { __festraAccountsDb?: Promise<AccountsDb> };

function overApi(client: SupabaseClient): AccountsDb {
  return async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  };
}

/** Live, preview and local rows never meet, although previews use the live database. */
export function accountsSpace(): "live" | "preview" | "local" {
  if (place() === "production") return "live";
  return place() === "preview" ? "preview" : "local";
}

async function connect(): Promise<AccountsDb> {
  const client = process.env.VITEST ? null : getSupabaseAdminClient();
  if (client) return overApi(client);
  if (isHosted()) throw new Error("The database settings are missing.");
  // On a computer without Supabase, and in the tests: a real Postgres inside this process.
  const { openLocalAccountsDb } = await import("./localAccountsDb");
  return openLocalAccountsDb();
}

export async function callAccounts<T>(name: string, args: Args): Promise<T> {
  try {
    holder.__festraAccountsDb ??= connect();
    const db = await holder.__festraAccountsDb;
    return (await db(name, { p_space: accountsSpace(), ...args })) as T;
  } catch (error) {
    holder.__festraAccountsDb = undefined;
    // The message names the function, never its values, which can hold hashes.
    console.error("[ACCOUNTS_DB]", name, (error as Error)?.message);
    throw new WorkspaceStorageError();
  }
}

/** Test hook: use this database, or a fresh local one. */
export function setAccountsDb(db: AccountsDb | null): void {
  holder.__festraAccountsDb = db ? Promise.resolve(db) : undefined;
}
