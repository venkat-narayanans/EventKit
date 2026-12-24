import { ADMISSION_LABELS, admissionOf, isAdmitted } from "./eventStage";
import type {
  CheckpointScan,
  CheckpointType,
  EventCheckpoint,
  QueuedOfflineScan,
  RegisteredTeam,
} from "@/types";
import { newId } from "./ids";
import { verifyTicketQrPayload } from "./qr";

export const CHECKPOINT_TYPE_LABELS: Record<CheckpointType, string> = {
  entry: "Entry",
  meal: "Meal",
  swag: "Swag",
  mentor: "Mentor session",
  hardware: "Hardware desk",
  custom: "Other",
};

export interface CheckpointScanEvaluation {
  status: "success" | "already_claimed" | "payment_pending" | "inactive" | "invalid";
  message: string;
  team?: RegisteredTeam;
  checkpoint?: EventCheckpoint;
  previousScannedAt?: string;
  scanRecord?: CheckpointScan;
}

export function createClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `scan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildDefaultCheckpointsForEvent(eventId: string): EventCheckpoint[] {
  const now = new Date().toISOString();
  return [
    {
      id: `cp-${eventId}-entry`,
      eventId,
      name: "Main Entry",
      type: "entry",
      maxScansPerAttendee: 1,
      isActive: true,
      createdAt: now,
    },
    {
      id: `cp-${eventId}-lunch`,
      eventId,
      name: "Day 1 Lunch",
      type: "meal",
      maxScansPerAttendee: 1,
      isActive: true,
      createdAt: now,
    },
    {
      id: `cp-${eventId}-swag`,
      eventId,
      name: "Swag Kit",
      type: "swag",
      maxScansPerAttendee: 1,
      isActive: true,
      createdAt: now,
    },
  ];
}

/**
 * Evaluates a QR or manual ticket payload against a specific checkpoint and
 * enforces maxScansPerAttendee duplicate protection independently per checkpoint.
 */
export function evaluateCheckpointScan(params: {
  rawPayload: string;
  checkpoint: EventCheckpoint;
  teams: RegisteredTeam[];
  existingScans: CheckpointScan[];
  scannedByUserId?: string;
  nowIso?: string;
}): CheckpointScanEvaluation {
  const { rawPayload, checkpoint, teams, existingScans, scannedByUserId } = params;
  const nowIso = params.nowIso || new Date().toISOString();

  if (!checkpoint.isActive) {
    return {
      status: "inactive",
      checkpoint,
      message: `${checkpoint.name} is paused.`,
    };
  }

  const parsed = verifyTicketQrPayload(rawPayload);
  if (!parsed.valid) {
    return {
      status: "invalid",
      checkpoint,
      message: parsed.reason || "This QR code is not a Feztra pass.",
    };
  }

  if (parsed.eventId && parsed.eventId !== checkpoint.eventId) {
    return {
      status: "invalid",
      checkpoint,
      message: "This pass is for a different event.",
    };
  }

  const matched = teams.find((team) => {
    if (team.eventId !== checkpoint.eventId) return false;
    if (parsed.teamId && team.id !== parsed.teamId) return false;
    return team.ticketId.toUpperCase() === (parsed.ticketId || "").toUpperCase();
  });

  if (!matched) {
    return {
      status: "invalid",
      checkpoint,
      message: `No squad in this event has that pass number.`,
    };
  }

  if (!isAdmitted(matched)) {
    return {
      status: "invalid",
      team: matched,
      checkpoint,
      message: `${matched.teamName} has no place: ${ADMISSION_LABELS[admissionOf(matched)].toLowerCase()}.`,
    };
  }

  if (matched.paymentStatus === "pending") {
    return {
      status: "payment_pending",
      team: matched,
      checkpoint,
      message: `Confirm the payment for ${matched.teamName} first.`,
    };
  }

  const attendeeId = matched.ticketId;
  const priorScans = existingScans
    .filter(
      (s) =>
        s.checkpointId === checkpoint.id &&
        (s.teamId === matched.id || s.attendeeId.toUpperCase() === attendeeId.toUpperCase())
    )
    .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));

  const limit = Math.max(1, checkpoint.maxScansPerAttendee || 1);
  if (priorScans.length >= limit) {
    const latest = priorScans[0];
    return {
      status: "already_claimed",
      team: matched,
      checkpoint,
      previousScannedAt: latest.scannedAt,
      message: `Scanned at ${checkpoint.name} on ${new Date(
        latest.scannedAt
      ).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. It counts once.`,
    };
  }

  const scanRecord: CheckpointScan = {
    id: newId("cscan"),
    checkpointId: checkpoint.id,
    eventId: checkpoint.eventId,
    teamId: matched.id,
    attendeeId,
    attendeeName: matched.leaderName,
    teamName: matched.teamName,
    scannedByUserId,
    scannedAt: nowIso,
    clientScanId: createClientUuid(),
  };

  return {
    status: "success",
    team: matched,
    checkpoint,
    scanRecord,
    message: `Checked in at ${checkpoint.name}.`,
  };
}

/**
 * Merges incoming or offline-queued checkpoint scans into the canonical list
 * with idempotent `clientScanId` deduplication and per-checkpoint single-claim guard.
 */
export function deduplicateAndMergeCheckpointScans(
  existingScans: CheckpointScan[],
  incomingScans: Array<CheckpointScan | QueuedOfflineScan>,
  checkpoints: EventCheckpoint[],
  syncedAtIso?: string
): { merged: CheckpointScan[]; addedCount: number; skippedDuplicates: number } {
  const checkpointMap = new Map(checkpoints.map((cp) => [cp.id, cp]));
  const existingByClientId = new Set(existingScans.map((s) => s.clientScanId));
  const next = [...existingScans];
  let addedCount = 0;
  let skippedDuplicates = 0;
  const syncTimestamp = syncedAtIso || new Date().toISOString();

  for (const item of incomingScans) {
    if (existingByClientId.has(item.clientScanId)) {
      skippedDuplicates += 1;
      continue;
    }

    const attendeeId = "attendeeId" in item ? item.attendeeId : item.ticketId;
    const cp = checkpointMap.get(item.checkpointId);
    const limit = Math.max(1, cp?.maxScansPerAttendee ?? 1);

    const priorCount = next.filter(
      (s) =>
        s.checkpointId === item.checkpointId &&
        (s.teamId === item.teamId ||
          s.attendeeId.toUpperCase() === attendeeId.toUpperCase())
    ).length;

    if (priorCount >= limit) {
      skippedDuplicates += 1;
      continue;
    }

    const normalized: CheckpointScan = {
      id: "id" in item ? item.id : `cscan-${item.clientScanId}`,
      checkpointId: item.checkpointId,
      eventId: item.eventId,
      teamId: item.teamId,
      attendeeId,
      attendeeName: "attendeeName" in item ? item.attendeeName : undefined,
      teamName: item.teamName,
      scannedByUserId: item.scannedByUserId,
      scannedAt: item.scannedAt,
      clientScanId: item.clientScanId,
      syncedAt: "syncedAt" in item && item.syncedAt ? item.syncedAt : syncTimestamp,
    };

    existingByClientId.add(normalized.clientScanId);
    next.unshift(normalized);
    addedCount += 1;
  }

  return { merged: next, addedCount, skippedDuplicates };
}
