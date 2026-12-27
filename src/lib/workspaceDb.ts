import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ServerWorkspaceState } from "./serverStore";
import {
  applyRecordsToWorkspace,
  diffWorkspace,
  mergeEdit,
  type RecordChange,
  type StoredRecord,
} from "./workspaceRecords";
import { place } from "./place";

/**
 * Database access for the workspace.
 *
 * Every record is its own row in `app_workspace_state`, with an id such as
 * `rec:teams:tm-123`. A save writes only the rows it changed and checks that
 * each one is still the version it read. If another server changed it first,
 * the edit is re-applied on top of the newer version.
 *
 * The two old rows (`default` and `auth_accounts`) are copied into records once
 * and then left untouched as a backup.
 */

const TABLE = "app_workspace_state";
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 200;
const MAX_ATTEMPTS = 6;
/** Changes arrive row by row. Reading everything again is only a safety net, and it uses up the free database traffic. */
const FULL_RELOAD_MS = 60 * 60_000;
/** Re-reads a little of the past, so rows saved at the same moment are not missed. */
const REFRESH_OVERLAP_MS = 60_000;
/** A database that does not answer must not hold up everyone who is waiting. */
const READ_TIMEOUT_MS = 8_000;
const SAVE_TIMEOUT_MS = 20_000;
const READ_CHUNK = 100;

export class WorkspaceStorageError extends Error {
  constructor(message = "The database could not be reached. Nothing was saved.") {
    super(message);
    this.name = "WorkspaceStorageError";
  }
}

export class WorkspaceConflictError extends Error {
  constructor(message = "Someone else just saved the same record. Please try again.") {
    super(message);
    this.name = "WorkspaceConflictError";
  }
}

interface Row {
  id: string;
  payload: StoredRecord;
  updated_at: string;
}

interface Job {
  run: () => unknown;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  maxAgeMs: number;
}

interface Engine {
  rows: Map<string, Row>;
  loaded: boolean;
  loadedAt: number;
  refreshedAt: number;
  cursor: number;
  queue: Job[];
  running: boolean;
}

const holder = globalThis as typeof globalThis & {
  __festraDbEngine?: Engine;
  __festraDbClient?: { key: string; client: SupabaseClient };
  __festraTestDbClient?: SupabaseClient | null;
};

function engine(): Engine {
  if (!holder.__festraDbEngine) {
    holder.__festraDbEngine = {
      rows: new Map(),
      loaded: false,
      loadedAt: 0,
      refreshedAt: 0,
      cursor: 0,
      queue: [],
      running: false,
    };
  }
  return holder.__festraDbEngine;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (process.env?.VITEST) return holder.__festraTestDbClient || null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const key = `${url}|${serviceKey}`;
  if (holder.__festraDbClient?.key !== key) {
    holder.__festraDbClient = {
      key,
      client: createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          // Next.js caches fetch by default. Database reads must be live.
          fetch: async (input, init) => {
            const limit = AbortSignal.timeout(init?.method === "GET" ? READ_TIMEOUT_MS : SAVE_TIMEOUT_MS);
            const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
            try {
              return await fetch(input, { ...init, cache: "no-store", signal });
            } catch (error) {
              // The client library tries again after any other error, which would double the wait.
              throw limit.aborted ? new DOMException("The database did not answer in time.", "AbortError") : error;
            }
          },
        },
      }),
    };
  }
  return holder.__festraDbClient!.client;
}

/** Test hooks: use a stand-in database, and forget cached rows like a new server. */
export function setTestDbClient(client: SupabaseClient | null): void {
  holder.__festraTestDbClient = client;
  holder.__festraDbEngine = undefined;
}

/**
 * Preview deployments share the production database settings, so they get their
 * own rows and can never change live data.
 */
function rowPrefix(): string {
  return place() === "preview" ? "preview-rec:" : "rec:";
}

function rowId(collection: string, key: string): string {
  return `${rowPrefix()}${collection}:${key}`;
}

function markerId(): string {
  return `${rowPrefix()}meta:imported`;
}

function stamp(previous?: string): string {
  const min = previous ? new Date(previous).getTime() + 1 : 0;
  return new Date(Math.max(Date.now(), min)).toISOString();
}

function fail(error: unknown): never {
  console.error("[WORKSPACE_DB]", (error as { message?: string })?.message || error);
  throw new WorkspaceStorageError();
}

async function readRows(client: SupabaseClient): Promise<Row[]> {
  const out: Row[] = [];
  let lastId: string | null = null;
  for (;;) {
    let query = client
      .from(TABLE)
      .select("id, payload, updated_at")
      .like("id", `${rowPrefix()}%`)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) fail(error || "No data returned");
    const page = data as Row[];
    out.push(...page);
    if (page.length < PAGE_SIZE) return out;
    lastId = page[page.length - 1].id;
  }
}

/** The rows saved since then that this server does not hold yet. Only those are downloaded. */
async function readChangedRows(client: SupabaseClient, sinceMs: number, held: Map<string, Row>): Promise<Row[]> {
  const ids: string[] = [];
  let lastId: string | null = null;
  for (;;) {
    let query = client
      .from(TABLE)
      .select("id, updated_at")
      .like("id", `${rowPrefix()}%`)
      .gt("updated_at", new Date(sinceMs).toISOString())
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    if (lastId !== null) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) fail(error || "No data returned");
    const page = data as Array<Pick<Row, "id" | "updated_at">>;
    for (const row of page) if (!isSameVersion(held.get(row.id), row)) ids.push(row.id);
    if (page.length < PAGE_SIZE) break;
    lastId = page[page.length - 1].id;
  }
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += READ_CHUNK) {
    const { data, error } = await client
      .from(TABLE)
      .select("id, payload, updated_at")
      .in("id", ids.slice(i, i + READ_CHUNK));
    if (error || !Array.isArray(data)) fail(error || "No data returned");
    out.push(...(data as Row[]));
  }
  return out;
}

const isSameVersion = (held: Row | undefined, row: Pick<Row, "updated_at">) =>
  held?.updated_at === row.updated_at;

async function insertRows(client: SupabaseClient, rows: Row[]): Promise<Map<string, string>> {
  const inserted = new Map<string, string>();
  for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
    const { data, error } = await client
      .from(TABLE)
      .upsert(rows.slice(i, i + WRITE_CHUNK), {
        onConflict: "id",
        ignoreDuplicates: true,
      })
      .select("id, updated_at");
    if (error || !Array.isArray(data)) fail(error || "No data returned");
    for (const r of data as Array<{ id: string; updated_at: string }>) {
      inserted.set(r.id, r.updated_at);
    }
  }
  return inserted;
}

/** Copies the two old all-in-one rows into one row per record, once. */
async function importLegacyRows(
  client: SupabaseClient,
  normalize: (raw: Partial<ServerWorkspaceState>) => ServerWorkspaceState
): Promise<void> {
  const { data, error } = await client
    .from(TABLE)
    .select("id, payload")
    .in("id", ["default", "auth_accounts"]);
  if (error || !Array.isArray(data)) fail(error || "No data returned");
  const find = (id: string) =>
    ((data as Array<{ id: string; payload: unknown }>).find((r) => r.id === id)?.payload ||
      {}) as Partial<ServerWorkspaceState>;
  const base = find("default");
  const auth = find("auth_accounts");
  const legacy = normalize({
    ...base,
    organizers: Array.isArray(auth.organizers) ? auth.organizers : base.organizers,
    participants: Array.isArray(auth.participants) ? auth.participants : base.participants,
  });

  const now = stamp();
  const rows = diffWorkspace(normalize({}), legacy).map((c) => ({
    id: rowId(c.collection, c.key),
    payload: { c: c.collection, k: c.key, n: c.order || 0, d: c.next },
    updated_at: now,
  }));
  await insertRows(client, rows);
  // Written last: if anything above fails, the import simply runs again.
  await insertRows(client, [
    { id: markerId(), payload: { c: "meta", k: "imported", n: 0, d: now }, updated_at: now },
  ]);
}

export interface WorkspaceBinding {
  getState: () => ServerWorkspaceState;
  setState: (state: ServerWorkspaceState) => void;
  normalize: (raw: Partial<ServerWorkspaceState>) => ServerWorkspaceState;
}

function rebuild(binding: WorkspaceBinding, touched?: Set<string>): void {
  const records = Array.from(engine().rows.values(), (r) => r.payload);
  const base = touched ? binding.getState() : binding.normalize({});
  binding.setState(applyRecordsToWorkspace(base, records, touched));
}

async function refresh(client: SupabaseClient, binding: WorkspaceBinding): Promise<void> {
  const e = engine();
  const startedAt = Date.now();
  const full = !e.loaded || startedAt - e.loadedAt > FULL_RELOAD_MS;

  if (full) {
    let rows = await readRows(client);
    if (!rows.some((r) => r.id === markerId())) {
      await importLegacyRows(client, binding.normalize);
      rows = await readRows(client);
    }
    e.rows = new Map(rows.map((r) => [r.id, r]));
    e.cursor = rows.reduce((max, r) => Math.max(max, new Date(r.updated_at).getTime()), 0);
    e.loaded = true;
    e.loadedAt = startedAt;
    e.refreshedAt = startedAt;
    rebuild(binding);
    return;
  }

  const changed = await readChangedRows(client, Math.max(1, e.cursor - REFRESH_OVERLAP_MS), e.rows);
  const touched = new Set<string>();
  for (const row of changed) {
    e.cursor = Math.max(e.cursor, new Date(row.updated_at).getTime());
    if (isSameVersion(e.rows.get(row.id), row)) continue;
    e.rows.set(row.id, row);
    touched.add(row.payload.c);
  }
  e.refreshedAt = startedAt;
  if (touched.size > 0) rebuild(binding, touched);
}

interface PendingWrite extends RecordChange {
  id: string;
}

/** Saves the changes. Returns ids that could not be created because they already exist. */
async function commit(
  client: SupabaseClient,
  changes: Map<string, PendingWrite>
): Promise<Set<string>> {
  const e = engine();
  const taken = new Set<string>();
  let pending = Array.from(changes.values());

  for (let attempt = 0; pending.length > 0; attempt++) {
    if (attempt >= MAX_ATTEMPTS) {
      throw new WorkspaceConflictError();
    }
    const creates: Row[] = [];
    const updates: Array<{ write: PendingWrite; row: Row; expected: string }> = [];

    for (const write of pending) {
      const current = e.rows.get(write.id);
      if (write.next === undefined && (!current || current.payload.del)) continue;
      const payload: StoredRecord = {
        c: write.collection,
        k: write.key,
        n: current && !current.payload.del ? current.payload.n : write.order ?? Date.now() * 1000,
        ...(write.next === undefined ? { del: true } : { d: write.next }),
      };
      const row: Row = { id: write.id, payload, updated_at: stamp(current?.updated_at) };
      if (current) updates.push({ write, row, expected: current.updated_at });
      else creates.push(row);
    }

    const conflicted: PendingWrite[] = [];
    const creating = creates.length > 0 ? await insertRows(client, creates) : new Map();
    for (const row of creates) {
      const version = creating.get(row.id);
      if (version) e.rows.set(row.id, { ...row, updated_at: version });
      else conflicted.push(changes.get(row.id)!);
    }

    for (let i = 0; i < updates.length; i += 20) {
      const results = await Promise.all(
        updates.slice(i, i + 20).map(async ({ write, row, expected }) => {
          const { data, error } = await client
            .from(TABLE)
            .update({ payload: row.payload, updated_at: row.updated_at })
            .eq("id", row.id)
            .eq("updated_at", expected)
            .select("id, updated_at");
          if (error || !Array.isArray(data)) fail(error || "No data returned");
          return { write, row, version: (data as Row[])[0]?.updated_at };
        })
      );
      for (const { write, row, version } of results) {
        if (version) e.rows.set(row.id, { ...row, updated_at: version });
        else conflicted.push(write);
      }
    }

    if (conflicted.length === 0) break;

    const fresh = new Map<string, Row>();
    for (let i = 0; i < conflicted.length; i += 50) {
      const { data, error } = await client
        .from(TABLE)
        .select("id, payload, updated_at")
        .in("id", conflicted.slice(i, i + 50).map((c) => c.id));
      if (error || !Array.isArray(data)) fail(error || "No data returned");
      for (const row of data as Row[]) fresh.set(row.id, row);
    }

    pending = [];
    for (const write of conflicted) {
      const row = fresh.get(write.id);
      if (!row) {
        e.rows.delete(write.id);
        pending.push(write);
        continue;
      }
      const wasDeletedHere = e.rows.get(write.id)?.payload.del;
      e.rows.set(write.id, row);
      if (row.payload.del) {
        // Deleted elsewhere: a delete wins over an edit, but a new record may be created.
        if (write.base === undefined) pending.push(write);
        continue;
      }
      if (write.base === undefined || wasDeletedHere) {
        taken.add(write.id);
        continue;
      }
      pending.push({
        ...write,
        base: row.payload.d,
        next:
          write.next === undefined
            ? undefined
            : mergeEdit(write.base, write.next, row.payload.d),
      });
    }
    await new Promise((r) => setTimeout(r, Math.random() * 40 * (attempt + 1)));
  }
  return taken;
}

async function processBatch(
  client: SupabaseClient,
  binding: WorkspaceBinding,
  batch: Job[]
): Promise<void> {
  const e = engine();
  const finished: Array<{ job: Job; value: unknown; ids: string[] }> = [];
  try {
    const maxAge = Math.min(...batch.map((j) => j.maxAgeMs));
    if (!e.loaded || Date.now() - e.refreshedAt >= maxAge) {
      await refresh(client, binding);
    }

    const changes = new Map<string, PendingWrite>();
    for (const job of batch) {
      const before = binding.getState();
      let value: unknown;
      try {
        value = job.run();
      } catch (err) {
        binding.setState(before);
        job.reject(err);
        continue;
      }
      const ids: string[] = [];
      for (const change of diffWorkspace(before, binding.getState())) {
        const id = rowId(change.collection, change.key);
        ids.push(id);
        const earlier = changes.get(id);
        changes.set(id, {
          ...change,
          id,
          base: earlier ? earlier.base : change.base,
          order: earlier?.order ?? change.order,
        });
      }
      finished.push({ job, value, ids });
    }

    if (changes.size > 0) {
      const taken = await commit(client, changes);
      rebuild(binding, new Set(Array.from(changes.values(), (c) => c.collection)));
      for (const { job, value, ids } of finished) {
        if (ids.some((id) => taken.has(id))) job.reject(new WorkspaceConflictError());
        else job.resolve(value);
      }
      return;
    }
    for (const { job, value } of finished) job.resolve(value);
  } catch (err) {
    // Memory may now hold changes that were not saved. Start again from the database.
    e.loaded = false;
    if (e.rows.size > 0) rebuild(binding);
    for (const job of batch) job.reject(err);
  }
}

async function drain(client: SupabaseClient, binding: WorkspaceBinding): Promise<void> {
  const e = engine();
  if (e.running) return;
  e.running = true;
  try {
    while (e.queue.length > 0) {
      await processBatch(client, binding, e.queue.splice(0, 100));
    }
  } finally {
    e.running = false;
  }
}

/**
 * Reads the latest data, runs `run` against it, and saves what it changed.
 * Requests that arrive together share one read and one save. The promise
 * resolves only after the database has accepted the changes.
 */
export function runInWorkspace<T>(
  client: SupabaseClient,
  binding: WorkspaceBinding,
  run: () => T,
  maxAgeMs = 0
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    engine().queue.push({
      run,
      resolve: resolve as (value: unknown) => void,
      reject,
      maxAgeMs,
    });
    void drain(client, binding);
  });
}
