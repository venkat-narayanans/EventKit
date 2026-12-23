import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";

interface Row {
  id: string;
  payload: unknown;
  updated_at: string;
}
type Filter = (row: Row) => boolean;

const copy = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
/** Postgres answers with "+00:00", not with the "Z" that JavaScript writes. */
const pgTime = (value: string) => new Date(value).toISOString().replace("Z", "+00:00");
const compare = (row: Row, column: string, value: unknown) =>
  column === "updated_at"
    ? new Date(row.updated_at).getTime() - new Date(String(value)).getTime()
    : row.id < String(value)
    ? -1
    : row.id > String(value)
    ? 1
    : 0;

/** An in-memory stand-in for the one Supabase table, with real waiting between calls. */
export class FakeSupabase {
  rows = new Map<string, Row>();
  /** Set to make reads or writes fail, like a database outage. */
  failReads = false;
  failWrites = false;
  delayMs = 1;

  get client(): SupabaseClient {
    return { from: () => new Query(this) } as unknown as SupabaseClient;
  }
}

class Query implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
  private filters: Filter[] = [];
  private max = Infinity;
  private write: (() => Row[]) | null = null;
  private returnsRows = false;

  constructor(private db: FakeSupabase) {}

  select() {
    this.returnsRows = true;
    return this;
  }
  like(_column: string, pattern: string) {
    const prefix = pattern.replace(/%$/, "");
    this.filters.push((r) => r.id.startsWith(prefix));
    return this;
  }
  in(_column: string, ids: string[]) {
    this.filters.push((r) => ids.includes(r.id));
    return this;
  }
  gt(column: string, value: unknown) {
    this.filters.push((r) => compare(r, column, value) > 0);
    return this;
  }
  lt(column: string, value: unknown) {
    this.filters.push((r) => compare(r, column, value) < 0);
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((r) => compare(r, column, value) === 0);
    return this;
  }
  order() {
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  upsert(rows: Row[]) {
    const incoming = copy(rows);
    this.write = () => {
      const added = incoming.filter((r) => !this.db.rows.has(r.id));
      for (const r of added) this.db.rows.set(r.id, { ...r, updated_at: pgTime(r.updated_at) });
      return added;
    };
    return this;
  }
  update(values: Partial<Row>) {
    const change = copy(values);
    this.write = () => {
      const hit = this.matching();
      for (const r of hit) {
        Object.assign(r, change, { updated_at: pgTime(change.updated_at || r.updated_at) });
      }
      return hit;
    };
    return this;
  }
  delete() {
    this.write = () => {
      const hit = this.matching();
      for (const r of hit) this.db.rows.delete(r.id);
      return hit;
    };
    return this;
  }

  private matching(): Row[] {
    return Array.from(this.db.rows.values())
      .filter((r) => this.filters.every((f) => f(r)))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  private async run() {
    await new Promise((r) => setTimeout(r, Math.random() * this.db.delayMs));
    if (this.write ? this.db.failWrites : this.db.failReads) {
      return { data: null, error: { message: "database is down" } };
    }
    const rows = this.write ? this.write() : this.matching();
    const data = copy(rows.slice(0, this.max));
    await new Promise((r) => setTimeout(r, Math.random() * this.db.delayMs));
    return { data: this.write && !this.returnsRows ? null : data, error: null };
  }

  then<A, B>(
    done?: ((v: { data: unknown; error: { message: string } | null }) => A | PromiseLike<A>) | null,
    failed?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): Promise<A | B> {
    return this.run().then(done, failed);
  }
}

const GLOBALS = ["__festraDbEngine", "__festraServerWorkspace"] as const;
const current = new AsyncLocalStorage<Record<string, unknown>>();

/**
 * Lets one test process act as several servers: inside `onServer(memory, ...)`
 * the app sees that server's own memory, while all of them share one database.
 */
export function separateServerMemory(): () => void {
  const shared: Record<string, unknown> = {};
  for (const name of GLOBALS) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => (current.getStore() || shared)[name],
      set: (value) => {
        (current.getStore() || shared)[name] = value;
      },
    });
  }
  return () => {
    for (const name of GLOBALS) {
      delete (globalThis as unknown as Record<string, unknown>)[name];
    }
  };
}

export const newServer = (): Record<string, unknown> => ({});
export const onServer = <T,>(memory: Record<string, unknown>, run: () => Promise<T>): Promise<T> =>
  current.run(memory, run);
