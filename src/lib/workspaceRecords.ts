import type { ServerWorkspaceState } from "./serverStore";

/**
 * Splits the in-memory workspace into one database row per record, so that two
 * servers saving different teams (or scans, scores, tickets...) never overwrite
 * each other. Pure functions only; the database calls live in workspaceDb.ts.
 */

type CollectionName = keyof ServerWorkspaceState;

interface CollectionSpec {
  name: CollectionName;
  kind: "list" | "ids" | "flags";
  /** Lists that show the newest record first. */
  newestFirst?: boolean;
  key?: (item: any) => string;
  /** Removes values that are derived on read and must not be stored. */
  clean?: (item: any) => any;
}

const byId = (item: any) => String(item?.id ?? "");
const byEmail = (item: any) => String(item?.email ?? "").trim().toLowerCase();

export function submissionKey(s: {
  teamId: string;
  phase: number;
  phaseId?: string;
  isDraft?: boolean;
}): string {
  // A draft lies next to the work that was handed in, and never replaces it.
  return `${s.teamId}|${s.phaseId || `phase-${s.phase}`}${s.isDraft ? "|draft" : ""}`;
}

export function judgeScoreKey(s: {
  eventId: string;
  teamId: string;
  judgeName: string;
  judgeId?: string;
}): string {
  // Two judges can share a name, so the account counts where it is known.
  return `${s.eventId}|${s.teamId}|${s.judgeId ? `id:${s.judgeId}` : (s.judgeName || "").trim().toLowerCase()}`;
}

export const COLLECTIONS: CollectionSpec[] = [
  {
    name: "events",
    kind: "list",
    newestFirst: true,
    key: byId,
    clean: ({ currentTeamsCount: _count, ...rest }) => rest,
  },
  { name: "deletedEventIds", kind: "ids" },
  { name: "deletedRecords", kind: "list", key: (r) => `${r.collection}|${r.id}` },
  { name: "teams", kind: "list", newestFirst: true, key: byId },
  { name: "submissions", kind: "list", newestFirst: true, key: submissionKey },
  { name: "rubrics", kind: "list", key: byId },
  { name: "judgeScores", kind: "list", newestFirst: true, key: judgeScoreKey },
  { name: "finalizedLeaderboards", kind: "flags" },
  { name: "frozenLeaderboards", kind: "flags" },
  { name: "organizers", kind: "list", key: byEmail },
  { name: "participants", kind: "list", key: byEmail },
  {
    name: "certificateIndex",
    kind: "list",
    key: (c) => String(c?.certificateCode ?? "").toUpperCase(),
  },
  { name: "checkpoints", kind: "list", key: byId },
  {
    name: "checkpointScans",
    kind: "list",
    newestFirst: true,
    key: (s) => String(s?.clientScanId || s?.id || ""),
  },
  { name: "judgeAssignments", kind: "list", key: byId },
  { name: "coiEnabledByEvent", kind: "flags" },
  { name: "mentorTickets", kind: "list", newestFirst: true, key: byId },
  { name: "matchmakingProfiles", kind: "list", newestFirst: true, key: byId },
  { name: "teamJoinRequests", kind: "list", newestFirst: true, key: byId },
  { name: "sponsorBounties", kind: "list", newestFirst: true, key: byId },
  { name: "eventAlerts", kind: "list", newestFirst: true, key: byId },
  {
    name: "pushSubscriptions",
    kind: "list",
    newestFirst: true,
    key: (s) => String(s?.endpoint ?? ""),
  },
  { name: "payeeDetails", kind: "list", key: (a) => String(a?.ownerId ?? "") },
  { name: "usedReferences", kind: "list", key: (u) => `${u?.ownerId ?? ""}|${u?.reference ?? ""}` },
  { name: "feeOrders", kind: "list", newestFirst: true, key: byId },
  { name: "refunds", kind: "list", newestFirst: true, key: byId },
  { name: "coupons", kind: "list", newestFirst: true, key: byId },
  { name: "paymentEvents", kind: "list", newestFirst: true, key: byId },
  { name: "messages", kind: "list", newestFirst: true, key: byId },
  { name: "deliveries", kind: "list", newestFirst: true, key: byId },
  { name: "resultChanges", kind: "list", newestFirst: true, key: byId },
  { name: "storedFiles", kind: "list", newestFirst: true, key: byId },
];

const SPEC_BY_NAME = new Map(COLLECTIONS.map((c) => [c.name as string, c]));

export interface RecordChange {
  collection: string;
  key: string;
  base: unknown;
  /** undefined means the record was deleted. */
  next: unknown;
  /** Position for newly created records. */
  order?: number;
}

export interface StoredRecord {
  /** collection */
  c: string;
  /** key inside the collection */
  k: string;
  /** sort position */
  n: number;
  /** the record itself */
  d?: unknown;
  /** set when the record was deleted */
  del?: boolean;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const key of Array.from(keys)) {
    if (!deepEqual(ao[key], bo[key])) return false;
  }
  return true;
}

function toEntries(spec: CollectionSpec, value: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (spec.kind === "flags") {
    for (const [k, v] of Object.entries((value || {}) as Record<string, unknown>)) {
      out.set(k, v);
    }
    return out;
  }
  for (const item of (value || []) as unknown[]) {
    if (spec.kind === "ids") {
      if (item) out.set(String(item), item);
      continue;
    }
    let key = spec.key!(item);
    if (!key) continue;
    // Old data may hold two accounts with one email. Keep both.
    const existing = out.get(key) as { id?: string } | undefined;
    if (
      existing &&
      (spec.name === "organizers" || spec.name === "participants") &&
      existing.id !== (item as { id?: string }).id
    ) {
      key = `${key}#${(item as { id?: string }).id}`;
    } else if (existing && spec.newestFirst) {
      continue;
    }
    out.set(key, item);
  }
  return out;
}

let lastOrder = 0;
function nextOrderBlock(size: number): number {
  const start = Math.max(Date.now() * 1000, lastOrder + 1);
  lastOrder = start + size;
  return start;
}

export function diffWorkspace(
  prev: ServerWorkspaceState,
  next: ServerWorkspaceState
): RecordChange[] {
  const changes: RecordChange[] = [];
  for (const spec of COLLECTIONS) {
    if (prev[spec.name] === next[spec.name]) continue;
    const before = toEntries(spec, prev[spec.name]);
    const after = toEntries(spec, next[spec.name]);
    const clean = spec.clean || ((x: unknown) => x);
    const created: RecordChange[] = [];

    after.forEach((item, key) => {
      if (!before.has(key)) {
        created.push({
          collection: spec.name,
          key,
          base: undefined,
          next: clean(item),
        });
        return;
      }
      const old = before.get(key);
      if (old === item) return;
      const cleanOld = clean(old);
      const cleanNew = clean(item);
      if (!deepEqual(cleanOld, cleanNew)) {
        changes.push({
          collection: spec.name,
          key,
          base: cleanOld,
          next: cleanNew,
        });
      }
    });

    const start = nextOrderBlock(created.length);
    created.forEach((change, i) => {
      change.order = spec.newestFirst ? start + created.length - i : start + i;
      changes.push(change);
    });

    before.forEach((old, key) => {
      if (!after.has(key)) {
        changes.push({
          collection: spec.name,
          key,
          base: clean(old),
          next: undefined,
        });
      }
    });
  }
  return changes;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isIdList(v: unknown): v is Array<{ id: string }> {
  return Array.isArray(v) && v.every((i) => isPlainObject(i) && Boolean(i.id));
}

/**
 * Re-applies one edit on top of a newer stored version. Fields this edit did
 * not touch keep the newer value, so two people editing one team both win.
 */
export function mergeEdit(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (deepEqual(base, theirs) || deepEqual(mine, theirs)) return mine;
  if (deepEqual(base, mine)) return theirs;

  if (isPlainObject(mine) && isPlainObject(theirs)) {
    const b = isPlainObject(base) ? base : {};
    const out: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
    for (const key of Array.from(keys)) {
      const merged = mergeEdit(b[key], mine[key], theirs[key]);
      if (merged !== undefined) out[key] = merged;
    }
    return out;
  }

  if (isIdList(mine) && isIdList(theirs)) {
    const baseList = isIdList(base) ? base : [];
    const baseById = new Map(baseList.map((i) => [i.id, i]));
    const mineById = new Map(mine.map((i) => [i.id, i]));
    const theirIds = new Set(theirs.map((i) => i.id));
    const out: unknown[] = [];
    for (const item of theirs) {
      const own = mineById.get(item.id);
      if (own) out.push(mergeEdit(baseById.get(item.id), own, item));
      else if (!baseById.has(item.id)) out.push(item);
    }
    for (const item of mine) {
      if (!theirIds.has(item.id) && !baseById.has(item.id)) out.push(item);
    }
    return out;
  }

  return mine;
}

/** Rebuilds the listed collections of the workspace from stored records. */
export function applyRecordsToWorkspace(
  state: ServerWorkspaceState,
  records: Iterable<StoredRecord>,
  touched?: Set<string>
): ServerWorkspaceState {
  const grouped = new Map<string, StoredRecord[]>();
  for (const rec of Array.from(records)) {
    if (rec.del || !SPEC_BY_NAME.has(rec.c)) continue;
    if (touched && !touched.has(rec.c)) continue;
    const list = grouped.get(rec.c);
    if (list) list.push(rec);
    else grouped.set(rec.c, [rec]);
  }

  const next = { ...state } as Record<string, unknown>;
  for (const spec of COLLECTIONS) {
    if (touched && !touched.has(spec.name)) continue;
    const list = grouped.get(spec.name) || [];
    if (spec.kind === "flags") {
      next[spec.name] = Object.fromEntries(list.map((r) => [r.k, r.d]));
      continue;
    }
    list.sort((a, b) => (spec.newestFirst ? b.n - a.n : a.n - b.n));
    next[spec.name] = list.map((r) => r.d);
  }
  return next as unknown as ServerWorkspaceState;
}
