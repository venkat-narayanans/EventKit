/**
 * Every change is written to a saved queue first and leaves it only after the
 * server accepted or refused it. These are the pure rules for that queue.
 */

export type QueuedChange = Record<string, unknown> & {
  action?: string;
  /** Unique per change, so a finished one can be removed safely. */
  _op?: string;
  /** Organizer who made the change. Absent for students. */
  _by?: string;
  _tries?: number;
};

export interface SyncOutcome {
  status: "saved" | "queued" | "refused";
  error?: string;
  body?: Record<string, unknown>;
}

export interface SyncNotice {
  id: string;
  kind: "refused" | "signed_out" | "unsaved";
  message: string;
}

const ID_FIELDS = [
  "eventId",
  "teamId",
  "rubricId",
  "checkpointId",
  "requestId",
  "bountyId",
] as const;
const RECORD_FIELDS = [
  "event",
  "team",
  "submission",
  "rubric",
  "judgeScore",
  "checkpoint",
  "ticket",
  "profile",
  "joinRequest",
  "bounty",
] as const;

/**
 * Ids of records with changes still on their way. A refresh from the server must
 * leave these alone, or a change would flicker away until it is saved.
 */
export function collectPendingIds(changes: QueuedChange[]): Set<string> {
  const ids = new Set<string>();
  for (const change of changes) {
    for (const field of RECORD_FIELDS) {
      const id = (change[field] as { id?: string } | undefined)?.id;
      if (id) ids.add(id);
    }
    for (const field of ID_FIELDS) {
      const id = change[field];
      if (typeof id !== "string") continue;
      // These two carry an event id without changing the event itself.
      if (field === "eventId" && change.action !== "deleteEvent") {
        ids.add(`${change.action}:${id}`);
      } else {
        ids.add(id);
      }
    }
    for (const scan of [change.scan, ...((change.scans as unknown[]) || [])]) {
      const id = (scan as { clientScanId?: string } | undefined)?.clientScanId;
      if (id) ids.add(id);
    }
  }
  return ids;
}

/**
 * Combines the server's list with this device's list. The server decides, except
 * for records in `keepLocal`: pending changes, and records outside its view.
 */
export function combineWithServer<T>(
  server: T[],
  local: T[],
  key: (item: T) => string,
  keepLocal: (item: T) => boolean,
  isPending: (key: string) => boolean
): T[] {
  const localKeys = new Set(local.map(key));
  const fromServer = new Map(server.map((item) => [key(item), item]));
  const kept: T[] = [];
  for (const item of local) {
    const k = key(item);
    if (isPending(k)) {
      kept.push(item);
      fromServer.delete(k);
    } else if (!fromServer.has(k) && keepLocal(item)) {
      kept.push(item);
    }
  }
  // A pending delete: the server still has it, this device no longer does.
  const rest = Array.from(fromServer.entries())
    .filter(([k]) => localKeys.has(k) || !isPending(k))
    .map(([, item]) => item);
  return [...kept, ...rest];
}

/** What to do with a queued change after the server answered. */
export function classifyResponse(
  status: number,
  isStaffChange: boolean,
  tries: number
): "saved" | "refused" | "signed_out" | "retry" {
  if (status >= 200 && status < 300) return "saved";
  if (status === 401 && isStaffChange) return "signed_out";
  if (status === 408 || status === 429 || status === 502 || status === 503 || status === 504) {
    return "retry";
  }
  // The same unexpected error five times will not fix itself. Do not block the rest.
  if (status >= 500) return tries >= 5 ? "refused" : "retry";
  return "refused";
}
