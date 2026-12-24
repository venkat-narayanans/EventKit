import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AccountsDb } from "./accountsDb";

/** Postgres inside this process, for tests and for running the app without Supabase. */
export async function startLocalPostgres() {
  // Named through a variable, so that this development tool is never packed for the live site.
  const tool = "@electric-sql/pglite";
  const { PGlite } = (await import(/* webpackIgnore: true */ tool)) as typeof import("@electric-sql/pglite");
  const pg = new PGlite();
  // What Supabase provides and the migrations expect.
  await pg.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to service_role;
  `);
  const folder = path.join(process.cwd(), "supabase", "migrations");
  for (const file of ["002_workspace_sync_state.sql", "003_accounts_and_sessions.sql", "004_admin_panel.sql"]) {
    await pg.exec(await readFile(path.join(folder, file), "utf8"));
  }
  return pg;
}

export const openLocalAccountsDb = async () => openAccountsDbFor(await startLocalPostgres());

export async function openAccountsDbFor(pg: Awaited<ReturnType<typeof startLocalPostgres>>): Promise<AccountsDb> {
  await pg.exec("set role service_role");
  return async (name, args) => {
    if (!/^app_[a-z_]+$/.test(name)) throw new Error("Unknown function");
    const keys = Object.keys(args);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
    const values = keys.map((key) => {
      const value = args[key];
      const isJson = value !== null && typeof value === "object" && !Array.isArray(value);
      return isJson ? JSON.stringify(value) : value;
    });
    const { rows } = await pg.query<{ result: unknown }>(`select public.${name}(${list}) as result`, values);
    return rows[0]?.result;
  };
}
