import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  indexedDBStorage,
  normalizeCertificatesForStorage,
  hydrateCertificatesFromStorage,
  CompactCertificateRecord,
} from "./storage";
import {
  Event,
  EventPhase,
  EventCheckpoint,
  CheckpointScan,
  QueuedOfflineScan,
  RegisteredTeam,
  TeamMember,
  MilestoneSubmission,
  OrganizerAccount,
  ParticipantAccount,
  RubricDimension,
  JudgeScore,
  JudgeAssignment,
  MentorTicket,
  MatchmakingProfile,
  TeamJoinRequest,
  SponsorBounty,
  EventAlert,
  Coupon,
  PublicResult,
  Refund,
  ResultChange,
  StoredFile,
  OpenTeamSummary,
  PortalOrg,
  StandingRow,
  CertificateBatchType,
  CertificateConfig,
  CanvasElement,
  CertificateRecipient,
  GeneratedCertificate,
  CertificateVerificationRecord,
  VolunteerPermission,
  VolunteerRoleId,
} from "@/types";
import {
  buildDefaultCheckpointsForEvent,
  CheckpointScanEvaluation,
  deduplicateAndMergeCheckpointScans,
  evaluateCheckpointScan,
} from "./checkpoints";
import { canJudgeAccessTeam } from "./judgingAccess";
import { buildJoinedMemberFromRequest, canAcceptTeamJoinRequest } from "./matchmaking";
import { calculateWeightedScore } from "./normalization";
import { dispatchEventAlert } from "./notifications";
import {
  getDefaultSectionForUser,
  getWorkspaceOwnerId,
  hasPermission,
  VOLUNTEER_ROLE_PRESETS,
} from "./permissions";
import {
  CERTIFICATE_TEMPLATES,
  CERT_CANVAS_HEIGHT,
  CERT_CANVAS_WIDTH,
  buildHelperRecipients,
  buildHelperTemplate,
  buildWinnerRecipientsFromLeaderboard,
  buildWinnerTemplateFromBase,
  generateBulkCertificates,
  withHostCollege,
  withoutMadeUpDetails,
} from "./certificate";
import {
  hashPassword,
  verifyPassword,
  isHashedPassword,
  isValidEmail,
} from "./security";
import { newId, newTicketId } from "./ids";
import type { SentMessage } from "./serverStore";
import { getPortalRequest, loadPortalOrg, savePortalOrg, setManifestOrg } from "./portalScope";
import { buildEventStandings } from "./standings";
import { judgeScoreKey, submissionKey } from "./workspaceRecords";
import { mayEnter, paymentChange, type PaymentDecision } from "./teamFee";
import {
  classifyResponse,
  collectPendingIds,
  combineWithServer,
  type QueuedChange,
  type SyncNotice,
  type SyncOutcome,
} from "./syncQueue";

const INITIAL_EVENTS: Event[] = [];

const INITIAL_RUBRICS: RubricDimension[] = [];

export function canSyncWithServer(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof fetch === "function" &&
    !(typeof process !== "undefined" && Boolean(process.env?.VITEST))
  );
}

const waiters = new Map<string, (outcome: SyncOutcome) => void>();
const registrations = new Map<string, Promise<SyncOutcome>>();
let draining: Promise<number> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Saves the change on this device first, then sends it. Nothing is dropped silently. */
function syncToServer(payload: Record<string, unknown>, asStudent = false): Promise<SyncOutcome> {
  if (!canSyncWithServer()) return Promise.resolve({ status: "saved" });
  const op = newId("op");
  const by = asStudent ? undefined : useStore.getState().currentUser?.id;
  useStore.getState().enqueueOfflineWorkspaceOp({
    ...payload,
    _op: op,
    ...(by ? { _by: by } : {}),
  });
  if (isOffline()) return Promise.resolve({ status: "queued" });
  const outcome = new Promise<SyncOutcome>((resolve) => waiters.set(op, resolve));
  void useStore.getState().syncOfflineWorkspaceOps();
  return outcome;
}

function settle(change: QueuedChange, outcome: SyncOutcome): void {
  const op = change._op || "";
  waiters.get(op)?.(outcome);
  waiters.delete(op);
}

/** The server's answer to a registration made on this device. */
export function waitForRegistration(teamId: string): Promise<SyncOutcome> {
  return registrations.get(teamId) || Promise.resolve({ status: "saved" });
}

function notify(kind: SyncNotice["kind"], message: string): void {
  useStore.setState({ syncNotice: { id: newId("notice"), kind, message } });
}

/** Undoes the local copy of a registration or request that the server refused. */
function undoRefusedChange(change: QueuedChange): void {
  const teamId = (change.team as RegisteredTeam | undefined)?.id;
  const requestId = (change.joinRequest as TeamJoinRequest | undefined)?.id;
  const profileId = (change.profile as MatchmakingProfile | undefined)?.id;
  const ticketId = (change.ticket as MentorTicket | undefined)?.id;
  useStore.setState((state) => ({
    ...(change.action === "registerTeam"
      ? {
          teams: state.teams.filter((t) => t.id !== teamId),
          studentTeamIds: state.studentTeamIds.filter((id) => id !== teamId),
        }
      : {}),
    ...(change.action === "createJoinRequest"
      ? { teamJoinRequests: state.teamJoinRequests.filter((r) => r.id !== requestId) }
      : {}),
    ...(change.action === "upsertMatchmakingProfile"
      ? { matchmakingProfiles: state.matchmakingProfiles.filter((p) => p.id !== profileId) }
      : {}),
    ...(change.action === "createMentorTicket"
      ? { mentorTickets: state.mentorTickets.filter((t) => t.id !== ticketId) }
      : {}),
  }));
}

function refreshAfterRefusal(change: QueuedChange): void {
  const user = useStore.getState().currentUser;
  if (change._by && user) void fetchOrganizerWorkspaceFromServer(user.id);
  else void fetchStudentWorkspaceFromServer();
}

async function drainQueue(): Promise<number> {
  let saved = 0;
  const skipped = new Set<string>();
  for (;;) {
    const { offlineWorkspaceOps, currentUser } = useStore.getState();
    const change = (offlineWorkspaceOps as QueuedChange[]).find((c) => {
      if (skipped.has(c._op || "")) return false;
      // Changes by another organizer on this device wait until they sign in again.
      return !c._by || c._by === currentUser?.id;
    });
    if (!change || isOffline()) return saved;

    const { _op, _by, _tries = 0, ...payload } = change;
    const remove = () =>
      useStore.setState((state) => ({
        offlineWorkspaceOps: state.offlineWorkspaceOps.filter((c) => c._op !== _op),
      }));

    let status = 503;
    let body: Record<string, unknown> = {};
    try {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      status = res.status;
      body = ((await res.json().catch(() => null)) as Record<string, unknown>) || {};
    } catch {
      // Treated like a server that cannot be reached: keep the change and retry.
    }

    const error = typeof body.error === "string" ? body.error : undefined;
    const verdict = classifyResponse(status, Boolean(_by), _tries + 1);
    if (verdict === "saved") {
      saved++;
      remove();
      // The connection is back, so the warning about it is no longer true.
      if (useStore.getState().syncNotice?.kind === "unsaved") {
        useStore.setState({ syncNotice: null });
      }
      settle(change, { status: "saved", body });
      continue;
    }
    if (verdict === "refused") {
      remove();
      undoRefusedChange(change);
      settle(change, { status: "refused", error });
      // The registration form shows its own message.
      if (_by || change.action !== "registerTeam") {
        notify("refused", error || "The server did not accept your last change.");
      }
      refreshAfterRefusal(change);
      continue;
    }

    settle(change, { status: "queued", error });
    if (verdict === "signed_out") {
      notify(
        "signed_out",
        "Your session has ended. Sign in again to save the changes waiting on this device."
      );
      if (_by) {
        useStore
          .getState()
          .offlineWorkspaceOps.forEach((c) => c._by === _by && skipped.add(String(c._op)));
      }
      continue;
    }
    useStore.setState((state) => ({
      offlineWorkspaceOps: state.offlineWorkspaceOps.map((c) =>
        c._op === _op ? { ...c, _tries: _tries + 1 } : c
      ),
    }));
    if (_tries + 1 >= 2) {
      notify("unsaved", "The server cannot be reached. Changes are kept here and will be sent.");
    }
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void useStore.getState().syncOfflineWorkspaceOps();
      }, Math.min(60_000, 3000 * 2 ** Math.min(_tries, 5)));
    }
    return saved;
  }
}

/**
 * For steps that need the server's answer at once, such as joining a squad or publishing
 * results. Unlike syncToServer it is not kept for later when the device is offline.
 */
export async function askServer(
  payload: Record<string, unknown> & { action: string },
  asStudent = false
): Promise<{ ok: boolean; error?: string; [key: string]: unknown }> {
  const offline = { ok: false, error: "You are offline. Connect to the internet and try again." };
  if (isOffline()) return offline;
  // What was changed on this device before must reach the server first.
  if (canSyncWithServer()) await useStore.getState().syncOfflineWorkspaceOps();
  let answer: { ok: boolean; error?: string };
  try {
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, ...(asStudent ? { asStudent: true } : {}) }),
    });
    const body = await res.json().catch(() => null);
    answer = res.ok && body?.ok ? body : { ok: false, error: body?.error || "The server did not answer. Please try again." };
  } catch {
    return offline;
  }
  if (asStudent) await fetchStudentWorkspaceFromServer();
  else await fetchOrganizerWorkspaceFromServer(useStore.getState().currentUser?.id);
  return answer;
}

function endServerSession(): void {
  if (!canSyncWithServer()) return;
  void fetch("/api/auth/session", { method: "DELETE", keepalive: true }).catch(() => {});
}

/** Public copies of events leave some things out. Keep what this device knows about its own. */
function withLocalOwner(incoming: Event[], local: Event[]): Event[] {
  const known = new Map(local.map((e) => [e.id, e]));
  return incoming.map((e) => {
    const own = known.get(e.id);
    return {
      ...e,
      ownerId: own?.ownerId,
      onlineLink: e.onlineLink ?? own?.onlineLink,
      ...(own?.certificateSeed ? { certificateSeed: own.certificateSeed } : {}),
    };
  });
}

/** Results that were taken back must disappear here too. */
const withResults = (
  known: Record<string, PublicResult[]>,
  covered: Set<string>,
  fresh: Record<string, PublicResult[]>
): Record<string, PublicResult[]> => ({
  ...Object.fromEntries(Object.entries(known).filter(([id]) => !covered.has(id))),
  ...fresh,
});

type ServerWorkspaceData = Parameters<FestraStore["mergeServerWorkspace"]>[0];

/** The organizer whose device-only records were already offered to the server. */
let reconciledFor: string | null = null;

type OrganizerFetch = { data: ServerWorkspaceData | null; status: number };

type Versioned = { version?: string; unchanged?: boolean };
/** The last answers of the server. When nothing changed, it only says so. */
let lastOrganizerAnswer: (ServerWorkspaceData & Versioned) | null = null;
let lastStudentAnswer: (Record<string, unknown> & Versioned) | null = null;

async function requestOrganizerWorkspace(): Promise<OrganizerFetch> {
  const held = lastOrganizerAnswer;
  try {
    const known = held?.version ? `&known=${encodeURIComponent(held.version)}` : "";
    const res = await fetch(`/api/workspace?scope=organizer${known}`, { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { data: null, status: res.status };
    if (data.unchanged) return { data: held, status: res.status };
    lastOrganizerAnswer = data;
    return { data, status: res.status };
  } catch {
    return { data: null, status: 0 };
  }
}

/** Records in the signed-in organizer's events that only this device has. */
export function findDeviceOnlyRecords(
  state: FestraStore,
  server: ServerWorkspaceData
): Record<string, unknown> {
  const owned = new Set(getOrganizerEvents(state.events, state.currentUser).map((e) => e.id));
  const pending = collectPendingIds(state.offlineWorkspaceOps as QueuedChange[]);
  const missing = <T extends { eventId: string }>(
    local: T[],
    remote: T[] | undefined,
    key: (item: T) => string
  ): T[] | undefined => {
    const known = new Set((remote || []).map(key));
    const found = local.filter(
      (item) => owned.has(item.eventId) && !known.has(key(item)) && !pending.has(key(item))
    );
    return found.length > 0 ? found : undefined;
  };
  const byId = (item: { id: string }) => item.id;
  const serverEvents = new Map((server.events || []).map((e) => [e.id, e]));
  const events = state.events.filter((e) => {
    if (!owned.has(e.id) || pending.has(e.id)) return false;
    const remote = serverEvents.get(e.id);
    return !remote || Boolean(e.updatedAt && e.updatedAt > (remote.updatedAt || ""));
  });
  const flags = (local: Record<string, boolean>, remote?: Record<string, boolean>) => {
    const entries = Object.entries(local).filter(([id]) => owned.has(id) && !(id in (remote || {})));
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  };
  const found = {
    events: events.length > 0 ? events : undefined,
    teams: missing(state.teams, server.teams, byId),
    submissions: missing(state.submissions, server.submissions, submissionKey),
    rubrics: missing(state.rubrics, server.rubrics, byId),
    judgeScores: missing(state.judgeScores, server.judgeScores, judgeScoreKey),
    checkpoints: missing(state.checkpoints, server.checkpoints, byId),
    checkpointScans: missing(state.checkpointScans, server.checkpointScans, (s) => s.clientScanId),
    judgeAssignments: missing(state.judgeAssignments, server.judgeAssignments, byId),
    mentorTickets: missing(state.mentorTickets, server.mentorTickets, byId),
    sponsorBounties: missing(state.sponsorBounties, server.sponsorBounties, byId),
    eventAlerts: missing(state.eventAlerts, server.eventAlerts, byId),
    finalizedLeaderboards: flags(state.finalizedLeaderboards, server.finalizedLeaderboards),
    coiEnabledByEvent: flags(state.coiEnabledByEvent, server.coiEnabledByEvent),
  };
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined));
}

/**
 * Sends records that only this device has, in parts small enough for the server.
 * Until this has worked once, a refresh does not remove anything on the device.
 */
export async function pushWorkspaceToServer(): Promise<boolean> {
  if (!canSyncWithServer()) return false;
  const user = useStore.getState().currentUser;
  if (!user) return false;
  await useStore.getState().syncOfflineWorkspaceOps();
  const { data } = await requestOrganizerWorkspace();
  if (!data) return false;

  const extra = findDeviceOnlyRecords(useStore.getState(), data);
  const parts: Record<string, unknown>[] = [];
  for (const [name, value] of Object.entries(extra)) {
    if (!Array.isArray(value)) parts.push({ [name]: value });
    else for (let i = 0; i < value.length; i += 300) parts.push({ [name]: value.slice(i, i + 300) });
  }
  for (const workspace of parts) {
    try {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "syncWorkspace", workspace }),
      });
      if (!res.ok) return false;
    } catch {
      return false;
    }
  }
  if (useStore.getState().currentUser?.id !== user.id) return false;
  reconciledFor = user.id;
  return true;
}

/** The organisation the student portal should show now, as a query string. */
function portalQuery(): string | null {
  const { portalOrg, events, currentUser } = useStore.getState();
  const own = getOrganizerEvents(events, currentUser).find((e) => e.orgId)?.orgId;
  const wanted = getPortalRequest(window.location.search, portalOrg, own);
  return wanted && new URLSearchParams({ ...wanted }).toString();
}

/** Loads the events of the organisation whose code was scanned, and of no other. */
export async function fetchPortalEventsFromServer(): Promise<boolean> {
  if (!canSyncWithServer()) return false;
  const query = portalQuery();
  if (!query) {
    useStore.setState({ portalStatus: "no_code" });
    return true;
  }
  const failed = () => {
    useStore.setState((s) => (s.portalStatus === "loading" ? { portalStatus: "failed" } : {}));
    return false;
  };
  try {
    // The server's answer says that browsers must not keep it. Asking for "no-store" here
    // would also skip the copy that the hosting network keeps for a few seconds.
    const res = await fetch(`/api/workspace?scope=portal&${query}`);
    // Another poster was opened while this answer was on its way.
    if (portalQuery() !== query) return fetchPortalEventsFromServer();
    if (!res.ok) return failed();
    const data = (await res.json()) as {
      ok?: boolean;
      org?: PortalOrg | null;
      events?: Event[];
      sponsorBounties?: SponsorBounty[];
      eventAlerts?: EventAlert[];
      results?: Record<string, PublicResult[]>;
    };
    if (data?.ok && !data.org) {
      useStore.setState({ portalStatus: "missing" });
      return true;
    }
    if (data?.ok && data.org && Array.isArray(data.events)) {
      savePortalOrg(data.org);
      setManifestOrg(data.org.id);
      useStore.setState({ portalOrg: data.org, portalStatus: "ready" });
      useStore.getState().mergeServerWorkspace(
        {
          events: data.events,
          sponsorBounties: data.sponsorBounties,
          eventAlerts: data.eventAlerts,
          results: data.results,
        },
        "portal"
      );
      return true;
    }
    return failed();
  } catch {
    return failed();
  }
}

export async function fetchOrganizerWorkspaceFromServer(
  organizerId?: string
): Promise<boolean> {
  if (!canSyncWithServer() || !organizerId || isOffline()) return false;
  const { data, status } = await requestOrganizerWorkspace();
  const state = useStore.getState();
  if (state.currentUser?.id !== organizerId) return false;
  if (!data) {
    if (status === 401 && state.syncNotice?.kind !== "signed_out") {
      notify("signed_out", "Your session has ended. Sign in again to see live data and save changes.");
    }
    return false;
  }
  state.mergeServerWorkspace(data, "organizer");
  return true;
}

/** Squads this student may see: registered on this device, or listing their account. */
export function getMyTeams(
  state: Pick<FestraStore, "teams" | "studentTeamIds" | "currentParticipant">
): RegisteredTeam[] {
  const mine = new Set(state.studentTeamIds);
  const me = state.currentParticipant;
  const email = me?.email.trim().toLowerCase();
  return state.teams.filter(
    (t) =>
      mine.has(t.id) ||
      (me &&
        (t.participantId === me.id ||
          t.leaderEmail.trim().toLowerCase() === email ||
          t.members?.some((m) => m.email?.trim().toLowerCase() === email)))
  );
}

/** Loads the student's own squads, tickets and requests, and the matchmaking board. */
export async function fetchStudentWorkspaceFromServer(): Promise<boolean> {
  if (!canSyncWithServer() || isOffline()) return false;
  const { currentParticipant } = useStore.getState();
  const passes = getMyTeams(useStore.getState())
    .slice(0, 50)
    .map((t) => ({ teamId: t.id, ticketId: t.ticketId }));
  if (!currentParticipant && passes.length === 0) return false;
  const held = lastStudentAnswer;
  try {
    const res = await fetch("/api/participants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "sync",
        passes,
        orgId: useStore.getState().portalOrg?.id || "",
        known: held?.version,
      }),
    });
    const answer = await res.json().catch(() => null);
    if (!res.ok || !answer?.ok) return false;
    const data = answer.unchanged ? held : answer;
    lastStudentAnswer = data;
    if (currentParticipant && !data.participant) {
      notify("signed_out", "Your session has ended. Sign in again to see your squads.");
    }
    useStore.getState().mergeStudentWorkspace(data);
    return true;
  } catch {
    return false;
  }
}

function toLightweightCertIndex(
  certs: GeneratedCertificate[]
): CertificateVerificationRecord[] {
  return certs.map((c) => ({
    id: c.id,
    eventId: c.eventId,
    eventTitle: c.eventTitle,
    batchType: c.batchType,
    recipientName: c.recipient.name,
    teamName: c.recipient.teamName,
    collegeName: c.recipient.collegeName,
    awardRole: c.recipient.awardRole,
    projectTitle: c.recipient.projectTitle,
    leaderboardPlace: c.recipient.leaderboardPlace,
    certificateCode: c.recipient.certificateCode,
    verificationHash: c.recipient.verificationHash,
    issueDate: c.recipient.issueDate,
    revokedAt: c.revokedAt,
    revocationReason: c.revocationReason,
  }));
}

export function getEventPhases(event?: Event | null): EventPhase[] {
  if (!event?.phases || event.phases.length === 0) return [];
  return [...event.phases].sort((a, b) => a.order - b.order);
}

export function getOrganizerEvents(
  events: Event[],
  userOrId?: string | Omit<OrganizerAccount, "password"> | null
): Event[] {
  if (!userOrId) return [];
  if (typeof userOrId === "string") {
    return events.filter((e) => e.ownerId === userOrId);
  }
  const ownerId = getWorkspaceOwnerId(userOrId);
  if (!ownerId) return [];
  let list = events.filter((e) => e.ownerId === ownerId);
  if (
    userOrId.accountRole === "volunteer" &&
    userOrId.assignedEventIds &&
    userOrId.assignedEventIds.length > 0
  ) {
    const allowed = new Set(userOrId.assignedEventIds);
    list = list.filter((e) => allowed.has(e.id));
  }
  return list;
}

/**
 * Normalizes a registered team's roster so every team always yields at least
 * its Team Lead, and every member resolves a concrete boolean `present` flag.
 */
export function getNormalizedTeamMembers(team: RegisteredTeam): TeamMember[] {
  const fallbackPresent = Boolean(team.checkedIn);
  const raw: TeamMember[] =
    team.members && team.members.length > 0
      ? team.members
      : [
          {
            id: `lead-${team.id}`,
            name: team.leaderName,
            email: team.leaderEmail,
            college: team.collegeName,
            role: "lead",
          },
        ];

  return raw.map((m, idx) => ({
    ...m,
    id: m.id || `m-${team.id}-${idx + 1}`,
    present: m.present ?? fallbackPresent,
  }));
}

/** Making a batch again keeps what happened to each certificate: revoked, or sent by email. */
function keepMarks(batch: GeneratedCertificate[], before: GeneratedCertificate[]): GeneratedCertificate[] {
  const byCode = new Map(before.map((c) => [c.recipient.certificateCode, c]));
  return batch.map((c) => {
    const old = byCode.get(c.recipient.certificateCode);
    return old ? { ...c, emailSentAt: old.emailSentAt, revokedAt: old.revokedAt, revocationReason: old.revocationReason } : c;
  });
}

const DEFAULT_CERT_CONFIG: CertificateConfig = {
  eventId: "default",
  ...CERTIFICATE_TEMPLATES[0].config,
  elements: CERTIFICATE_TEMPLATES[0].config.elements.map((e) => ({ ...e })),
};

export type { OrganizerAccount };

interface FestraStore {
  // Authentication State (Organizer)
  accounts: OrganizerAccount[];
  currentUser: Omit<OrganizerAccount, "password"> | null;
  registerAccount: (data: {
    email: string;
    password: string;
    name: string;
    institution: string;
    plan: "single" | "pro" | "enterprise";
  }) => { ok: boolean; error?: string };
  loginAccount: (email: string, password: string) => { ok: boolean; error?: string };
  setOrganizerSession: (
    organizer: Omit<OrganizerAccount, "password">,
    workspace?: {
      events?: Event[];
      teams?: RegisteredTeam[];
      submissions?: MilestoneSubmission[];
      rubrics?: RubricDimension[];
      judgeScores?: JudgeScore[];
      finalizedLeaderboards?: Record<string, boolean>;
      volunteers?: Array<Omit<OrganizerAccount, "password">>;
    },
    navigateToDashboard?: boolean
  ) => void;
  volunteers: Array<Omit<OrganizerAccount, "password">>;
  setVolunteers: (volunteers: Array<Omit<OrganizerAccount, "password">>) => void;
  createVolunteerAccount: (data: {
    id?: string;
    email: string;
    password: string;
    name: string;
    volunteerRole: VolunteerRoleId;
    assignedPermissions?: VolunteerPermission[];
    assignedEventIds?: string[];
  }) => { ok: boolean; error?: string; volunteer?: Omit<OrganizerAccount, "password"> };
  updateVolunteerAccount: (data: {
    volunteerId: string;
    name?: string;
    password?: string;
    volunteerRole?: VolunteerRoleId;
    assignedPermissions?: VolunteerPermission[];
    assignedEventIds?: string[];
    active?: boolean;
  }) => { ok: boolean; error?: string; volunteer?: Omit<OrganizerAccount, "password"> };
  deleteVolunteerAccount: (volunteerId: string) => void;
  verifyAccountSubscription: (payload: {
    plan?: "single" | "pro" | "enterprise";
    orderId: string;
    paymentId: string;
    paidAt?: string;
  }) => void;
  logout: () => void;

  // Authentication State (Participant)
  currentParticipant: Omit<ParticipantAccount, "password"> | null;
  setParticipantSession: (
    participant: Omit<ParticipantAccount, "password"> | null,
    teams?: RegisteredTeam[],
    submissions?: MilestoneSubmission[]
  ) => void;
  logoutParticipant: () => void;

  // Navigation & Workspace State
  viewMode: "landing" | "dashboard" | "portal"; // landing = fortnite theme landing page; dashboard = organizer tool; portal = student participant view
  setViewMode: (mode: "landing" | "dashboard" | "portal") => void;

  /** The organisation whose poster was scanned last. The student portal shows only its events. */
  portalOrg: PortalOrg | null;
  portalStatus: "loading" | "ready" | "no_code" | "missing" | "failed";

  activeSection:
    | "events"
    | "scanner"
    | "submissions"
    | "mentors"
    | "judging"
    | "leaderboard"
    | "certificates"
    | "compliance"
    | "sponsors"
    | "volunteers"
    | "payments"
    | "messages"
    | "account";
  setActiveSection: (section: FestraStore["activeSection"]) => void;

  selectedEventId: string;
  setSelectedEventId: (id: string) => void;

  // Events CRUD
  events: Event[];
  createEvent: (event: Omit<Event, "id" | "currentTeamsCount">) => void;
  updateEvent: (id: string, updates: Partial<Event>) => void;
  setEventPhases: (eventId: string, phases: EventPhase[]) => void;
  deleteEvent: (id: string) => void;

  // Registered Teams & Attendance
  teams: RegisteredTeam[];
  registerTeam: (team: Omit<RegisteredTeam, "id" | "registeredAt" | "checkedIn" | "ticketId">) => RegisteredTeam;
  toggleCheckIn: (teamId: string) => void;
  checkInTeamMembers: (teamId: string, presentMemberIds?: string[]) => void;
  toggleMemberPresence: (teamId: string, memberId: string) => void;

  // Milestone Submissions
  submissions: MilestoneSubmission[];
  submitMilestone: (
    sub: Omit<MilestoneSubmission, "id" | "submittedAt">
  ) => Promise<SyncOutcome>;

  // Rubrics & Judging
  rubrics: RubricDimension[];
  addRubric: (rubric: Omit<RubricDimension, "id">) => void;
  updateRubric: (id: string, updates: Partial<RubricDimension>) => void;
  deleteRubric: (id: string) => void;

  judgeScores: JudgeScore[];
  submitScore: (score: Omit<JudgeScore, "id" | "evaluatedAt" | "totalRaw">) => void;

  // Leaderboard Finalization
  /** Copies of what only the server decides. Never changed on this device, never saved on it. */
  coupons: Coupon[];
  refunds: Refund[];
  storedFiles: StoredFile[];
  messages: SentMessage[];
  resultChanges: ResultChange[];
  emailsOn: boolean;
  /** Published results by event. */
  results: Record<string, PublicResult[]>;
  /** Takes a squad off this device, after the student left it. */
  forgetTeam: (teamId: string) => void;

  finalizedLeaderboards: Record<string, boolean>;
  toggleFinalizeLeaderboard: (eventId: string, finalized: boolean) => void;

  // Certificate Studio (Canva-Grade BYOD + Bulk Generation)
  certStudioView: "editor" | "gallery";
  setCertStudioView: (view: "editor" | "gallery") => void;
  certGalleryTab: CertificateBatchType;
  setCertGalleryTab: (tab: CertificateBatchType) => void;

  certConfig: CertificateConfig;
  updateCertConfig: (updates: Partial<CertificateConfig>) => void;
  applyCertTemplate: (config: CertificateConfig) => void;
  updateCertElement: (id: string, updates: Partial<CanvasElement>) => void;
  updateCertBackground: (dataUrl: string) => void;
  addCertElement: (el: Omit<CanvasElement, "id">) => string;
  deleteCertElement: (id: string) => void;
  duplicateCertElement: (id: string) => string | null;
  reorderCertElement: (id: string, direction: "up" | "down") => void;

  // Bulk Recipients & Generated Certificates (Participation + Winners)
  customRecipients: Record<string, CertificateRecipient[]>;
  addCustomRecipients: (eventId: string, recipients: CertificateRecipient[]) => void;
  replaceCustomRecipients: (eventId: string, recipients: CertificateRecipient[]) => void;
  clearCustomRecipients: (eventId: string) => void;
  generatedCertificates: GeneratedCertificate[];
  generateAllCertificates: (
    eventId: string,
    recipients: CertificateRecipient[],
    eventTitle: string
  ) => GeneratedCertificate[];
  /** For judges, mentors and volunteers. One person for each line: name, email. */
  generateHelperCertificates: (eventId: string, type: "judge" | "mentor" | "volunteer", lines: string) => GeneratedCertificate[];
  generateWinnerCertificatesFromLeaderboard: (eventId: string) => GeneratedCertificate[];
  markCertificateEmailsSent: (certIds: string[]) => void;
  revokeCertificate: (certificateCode: string, reason?: string) => void;
  reinstateCertificate: (certificateCode: string) => void;
  clearGeneratedCertificates: (eventId: string) => void;

  // Priority 1: Multi-Checkpoint QR Scanning + Offline Queue
  checkpoints: EventCheckpoint[];
  checkpointScans: CheckpointScan[];
  offlineScanQueue: QueuedOfflineScan[];
  ensureDefaultCheckpointsForEvent: (eventId: string) => EventCheckpoint[];
  upsertCheckpoint: (checkpoint: Omit<EventCheckpoint, "id" | "createdAt"> & { id?: string }) => EventCheckpoint;
  toggleCheckpointActive: (checkpointId: string) => void;
  deleteCheckpoint: (checkpointId: string) => void;
  recordCheckpointQrScan: (params: {
    checkpointId: string;
    rawPayload: string;
    isOnline: boolean;
  }) => CheckpointScanEvaluation & { queuedOffline?: boolean };
  syncOfflineScanQueue: () => { syncedCount: number; skippedDuplicates: number };
  offlineWorkspaceOps: Record<string, unknown>[];
  enqueueOfflineWorkspaceOp: (payload: Record<string, unknown>) => void;
  syncOfflineWorkspaceOps: () => Promise<number>;

  // Priority 2: Judge Assignments, Conflict-of-Interest & Leaderboard Freeze
  judgeAssignments: JudgeAssignment[];
  coiEnabledByEvent: Record<string, boolean>;
  frozenLeaderboardSnapshots: Record<string, StandingRow[]>;
  setEventJudgeAssignments: (
    eventId: string,
    assignments: JudgeAssignment[],
    coiEnabled?: boolean
  ) => void;
  toggleEventCoi: (eventId: string, enabled: boolean) => void;

  // Priority 6: Mentor Queue & Helpdesk Tickets
  mentorTickets: MentorTicket[];
  createMentorTicket: (ticket: {
    eventId: string;
    teamId: string;
    teamName: string;
    tableLocation: string;
    topicTag: string;
    description: string;
  }) => MentorTicket;
  claimMentorTicket: (ticketId: string, mentorId?: string, mentorName?: string) => void;
  resolveMentorTicket: (ticketId: string) => void;

  // Priority 7: Team Formation & Matchmaking Board
  matchmakingProfiles: MatchmakingProfile[];
  teamJoinRequests: TeamJoinRequest[];
  upsertMatchmakingProfile: (
    profile: Omit<MatchmakingProfile, "id" | "updatedAt"> & { id?: string }
  ) => MatchmakingProfile;
  sendTeamJoinRequest: (
    req: Omit<TeamJoinRequest, "id" | "status" | "createdAt">
  ) => TeamJoinRequest;
  respondTeamJoinRequest: (
    requestId: string,
    status: "ACCEPTED" | "DECLINED"
  ) => { ok: boolean; error?: string };

  // Priority 8: Sponsor Bounties & Event Alerts
  sponsorBounties: SponsorBounty[];
  eventAlerts: EventAlert[];
  upsertSponsorBounty: (
    bounty: Omit<SponsorBounty, "id" | "createdAt"> & { id?: string }
  ) => SponsorBounty;
  deleteSponsorBounty: (bountyId: string) => void;
  broadcastEventAlert: (
    alert: Omit<EventAlert, "id" | "createdAt">
  ) => EventAlert;

  // Students: squads registered on this device, and squads with free places
  studentTeamIds: string[];
  openTeams: OpenTeamSummary[];
  setPaymentStatus: (teamId: string, decision: PaymentDecision) => void;

  // Saving problems, shown as a banner
  syncNotice: SyncNotice | null;
  dismissSyncNotice: () => void;

  // Reset to initial clean state
  resetAll: () => void;

  // Cross-device server synchronization
  mergeServerWorkspace: (
    data: {
      events?: Event[];
      teams?: RegisteredTeam[];
      submissions?: MilestoneSubmission[];
      rubrics?: RubricDimension[];
      judgeScores?: JudgeScore[];
      finalizedLeaderboards?: Record<string, boolean>;
      checkpoints?: EventCheckpoint[];
      checkpointScans?: CheckpointScan[];
      frozenLeaderboards?: Record<string, StandingRow[]>;
      judgeAssignments?: JudgeAssignment[];
      coiEnabledByEvent?: Record<string, boolean>;
      mentorTickets?: MentorTicket[];
      matchmakingProfiles?: MatchmakingProfile[];
      teamJoinRequests?: TeamJoinRequest[];
      sponsorBounties?: SponsorBounty[];
      eventAlerts?: EventAlert[];
      volunteers?: Array<Omit<OrganizerAccount, "password">>;
      coupons?: Coupon[];
      refunds?: Refund[];
      storedFiles?: StoredFile[];
      messages?: SentMessage[];
      resultChanges?: ResultChange[];
      emailsOn?: boolean;
      results?: Record<string, PublicResult[]>;
    },
    mode: "portal" | "organizer"
  ) => void;
  mergeStudentWorkspace: (data: {
    teams?: RegisteredTeam[];
    submissions?: MilestoneSubmission[];
    mentorTickets?: MentorTicket[];
    matchmakingProfiles?: MatchmakingProfile[];
    teamJoinRequests?: TeamJoinRequest[];
    openTeams?: OpenTeamSummary[];
    events?: Event[];
    eventAlerts?: EventAlert[];
    storedFiles?: StoredFile[];
    results?: Record<string, PublicResult[]>;
  }) => void;
}

export const useStore = create<FestraStore>()(
  persist(
    (set, get) => ({
      accounts: [],
      currentUser: null,
      registerAccount: ({ email, password, name, institution, plan }) => {
        const normalizedEmail = email.trim().toLowerCase();
        if (!isValidEmail(normalizedEmail)) {
          return {
            ok: false,
            error: "Please enter a valid email address.",
          };
        }
        if (!password || password.length < 6 || password.length > 128) {
          return {
            ok: false,
            error: "Password must be between 6 and 128 characters.",
          };
        }
        const existing = get().accounts.find(
          (a) => a.email.toLowerCase() === normalizedEmail
        );
        if (existing) {
          return {
            ok: false,
            error: "An account with this email already exists. Please log in instead.",
          };
        }
        const newAccount: OrganizerAccount = {
          id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          email: normalizedEmail,
          password: hashPassword(password),
          name: name.trim().slice(0, 120),
          institution: institution.trim().slice(0, 160),
          plan,
          subscriptionStatus: "verified",
          authProvider: "email",
          passwordConfigured: true,
          createdAt: new Date().toISOString(),
        };
        const { password: _pw, ...safeUser } = newAccount;
        set((state) => ({
          accounts: [...state.accounts, newAccount],
          currentUser: safeUser,
          viewMode: "dashboard",
          activeSection: "events",
          selectedEventId: "",
        }));
        return { ok: true };
      },
      loginAccount: (email, password) => {
        const normalizedEmail = email.trim().toLowerCase();
        const match = get().accounts.find(
          (a) =>
            a.email.toLowerCase() === normalizedEmail &&
            verifyPassword(password, a.password)
        );
        if (!match) {
          return {
            ok: false,
            error: "Invalid email or password.",
          };
        }
        if (match.accountRole === "volunteer" && match.active === false) {
          return {
            ok: false,
            error: "This volunteer account has been deactivated by the organizer.",
          };
        }
        // Transparently upgrade any legacy unhashed local account password on login
        const normalizedMatch: OrganizerAccount = {
          ...match,
          subscriptionStatus: "verified",
          password: !isHashedPassword(match.password)
            ? hashPassword(password)
            : match.password,
        };
        const upgradedAccounts = get().accounts.map((a) =>
          a.id === match.id ? normalizedMatch : a
        );

        const { password: _pw, ...safeUser } = normalizedMatch;
        const ownedEvents = getOrganizerEvents(get().events, safeUser);
        const defaultSection =
          safeUser.accountRole === "volunteer"
            ? getDefaultSectionForUser(safeUser)
            : get().activeSection === "scanner"
            ? "scanner"
            : "events";
        set({
          accounts: upgradedAccounts,
          currentUser: safeUser,
          viewMode: "dashboard",
          activeSection: defaultSection,
          selectedEventId: ownedEvents[0]?.id || "",
        });
        return { ok: true };
      },
      setOrganizerSession: (organizer, workspace, navigateToDashboard = true) => {
        // An account first created on this device gets a new id from the server.
        const localId = get().accounts.find(
          (a) => a.email.toLowerCase() === organizer.email.toLowerCase()
        )?.id;
        if (localId && localId !== organizer.id && organizer.accountRole !== "volunteer") {
          set((state) => ({
            events: state.events.map((e) =>
              e.ownerId === localId ? { ...e, ownerId: organizer.id } : e
            ),
            offlineWorkspaceOps: state.offlineWorkspaceOps.map((c) =>
              c._by === localId ? { ...c, _by: organizer.id } : c
            ),
          }));
        }
        set((state) => ({
          currentUser: organizer,
          syncNotice: state.syncNotice?.kind === "signed_out" ? null : state.syncNotice,
        }));
        if (workspace) {
          get().mergeServerWorkspace(workspace, "organizer");
        }
        const currentEvents = get().events;
        const ownedEvents = getOrganizerEvents(currentEvents, organizer);
        set((state) => {
          const exists = state.accounts.some(
            (a) =>
              a.id === organizer.id ||
              a.email.toLowerCase() === organizer.email.toLowerCase()
          );
          const updatedAccounts = exists
            ? state.accounts.map((a) =>
                a.id === organizer.id ||
                a.email.toLowerCase() === organizer.email.toLowerCase()
                  ? { ...a, ...organizer }
                  : a
              )
            : [...state.accounts, { ...organizer, password: "" }];

          const targetSection =
            organizer.accountRole === "volunteer" && state.activeSection !== "account"
              ? getDefaultSectionForUser(organizer)
              : state.activeSection || ("events" as const);

          return {
            accounts: updatedAccounts,
            currentUser: organizer,
            ...(Array.isArray(workspace?.volunteers)
              ? { volunteers: workspace.volunteers }
              : {}),
            ...(navigateToDashboard
              ? {
                  viewMode: "dashboard" as const,
                  activeSection: targetSection,
                  selectedEventId: state.selectedEventId || ownedEvents[0]?.id || "",
                }
              : {}),
          };
        });
      },
      volunteers: [],
      setVolunteers: (volunteers) => set({ volunteers }),
      createVolunteerAccount: (data) => {
        const owner = get().currentUser;
        if (!owner || owner.accountRole === "volunteer") {
          return { ok: false, error: "Only the organizer owner can create volunteer accounts." };
        }
        const normalizedEmail = data.email.trim().toLowerCase();
        if (!isValidEmail(normalizedEmail)) {
          return { ok: false, error: "Please enter a valid volunteer email address." };
        }
        if (!data.password || data.password.length < 8) {
          return { ok: false, error: "Volunteer password must be at least 8 characters." };
        }
        const cleanName = data.name.trim().slice(0, 120);
        if (!cleanName) {
          return { ok: false, error: "Volunteer name is required." };
        }
        const exists = get().accounts.some(
          (a) => a.email.toLowerCase() === normalizedEmail
        );
        if (exists) {
          return { ok: false, error: "An account with this email already exists." };
        }
        const preset =
          VOLUNTEER_ROLE_PRESETS[data.volunteerRole] ||
          VOLUNTEER_ROLE_PRESETS.registration_desk;
        const permissions =
          data.assignedPermissions && data.assignedPermissions.length > 0
            ? Array.from(new Set(data.assignedPermissions))
            : preset.permissions;

        const vol: OrganizerAccount = {
          id: data.id?.trim() || `vol-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          email: normalizedEmail,
          password: hashPassword(data.password),
          name: cleanName,
          institution: owner.institution,
          plan: owner.plan,
          subscriptionStatus: "verified",
          authProvider: "email",
          passwordConfigured: true,
          createdAt: new Date().toISOString(),
          accountRole: "volunteer",
          parentOrganizerId: owner.id,
          volunteerRole: data.volunteerRole,
          assignedPermissions: permissions,
          ...(data.assignedEventIds && data.assignedEventIds.length > 0
            ? { assignedEventIds: data.assignedEventIds }
            : {}),
          active: true,
        };
        const { password: _pw, ...safeVol } = vol;
        set((state) => ({
          accounts: [...state.accounts, vol],
          volunteers: [...state.volunteers.filter((v) => v.id !== safeVol.id), safeVol],
        }));
        return { ok: true, volunteer: safeVol };
      },
      updateVolunteerAccount: (data) => {
        const owner = get().currentUser;
        if (!owner || owner.accountRole === "volunteer") {
          return { ok: false, error: "Only the organizer owner can update volunteer accounts." };
        }
        const target = get().volunteers.find(
          (v) => v.id === data.volunteerId && v.parentOrganizerId === owner.id
        );
        if (!target) {
          return { ok: false, error: "Volunteer account not found." };
        }
        const updatedSafe: Omit<OrganizerAccount, "password"> = {
          ...target,
          name: data.name?.trim().slice(0, 120) || target.name,
          volunteerRole: data.volunteerRole ?? target.volunteerRole,
          assignedPermissions:
            data.assignedPermissions && data.assignedPermissions.length > 0
              ? Array.from(new Set(data.assignedPermissions))
              : target.assignedPermissions,
          assignedEventIds:
            data.assignedEventIds !== undefined
              ? data.assignedEventIds.length > 0
                ? data.assignedEventIds
                : undefined
              : target.assignedEventIds,
          active: data.active !== undefined ? data.active : target.active !== false,
        };
        set((state) => ({
          volunteers: state.volunteers.map((v) =>
            v.id === updatedSafe.id ? updatedSafe : v
          ),
          accounts: state.accounts.map((a) =>
            a.id === updatedSafe.id
              ? {
                  ...a,
                  ...updatedSafe,
                  ...(data.password && data.password.trim().length >= 8
                    ? { password: hashPassword(data.password) }
                    : {}),
                }
              : a
          ),
        }));
        return { ok: true, volunteer: updatedSafe };
      },
      deleteVolunteerAccount: (volunteerId) => {
        set((state) => ({
          volunteers: state.volunteers.filter((v) => v.id !== volunteerId),
          accounts: state.accounts.filter((a) => a.id !== volunteerId),
        }));
      },
      verifyAccountSubscription: ({ plan, orderId, paymentId, paidAt }) => {
        const user = get().currentUser;
        if (!user) return;
        const verifiedAt = paidAt || new Date().toISOString();
        const updatedPlan = plan || user.plan;
        set((state) => ({
          currentUser: {
            ...user,
            plan: updatedPlan,
            subscriptionStatus: "verified",
            paymentOrderId: orderId,
            paymentId,
            paidAt: verifiedAt,
          },
          accounts: state.accounts.map((a) =>
            a.id === user.id
              ? {
                  ...a,
                  plan: updatedPlan,
                  subscriptionStatus: "verified",
                  paymentOrderId: orderId,
                  paymentId,
                  paidAt: verifiedAt,
                }
              : a
          ),
        }));
      },
      logout: () => {
        const user = get().currentUser;
        const isSaved = Boolean(user) && reconciledFor === user?.id && !isOffline();
        reconciledFor = null;
        set((state) => {
          const next = { currentUser: null, viewMode: "landing" as const, selectedEventId: "" };
          // Once everything is on the server, do not leave participants' details on a
          // shared device. Unsent changes and the student's own squads stay.
          if (!isSaved) return next;
          const pending = collectPendingIds(state.offlineWorkspaceOps as QueuedChange[]);
          const owned = new Set(getOrganizerEvents(state.events, user).map((e) => e.id));
          const mine = new Set(getMyTeams(state).map((t) => t.id));
          const keep = <T extends { id: string; eventId: string }>(items: T[]): T[] =>
            items.filter((i) => !owned.has(i.eventId) || pending.has(i.id));
          const keepOwn = <T extends { id: string; eventId: string; teamId: string }>(
            items: T[]
          ): T[] =>
            items.filter(
              (i) => !owned.has(i.eventId) || pending.has(i.id) || mine.has(i.teamId)
            );
          return {
            ...next,
            volunteers: [],
            teams: state.teams.filter(
              (t) => !owned.has(t.eventId) || pending.has(t.id) || mine.has(t.id)
            ),
            submissions: keepOwn(state.submissions),
            mentorTickets: keepOwn(state.mentorTickets),
            teamJoinRequests: keepOwn(state.teamJoinRequests),
            judgeScores: keep(state.judgeScores),
          };
        });
        endServerSession();
      },

      currentParticipant: null,
      setParticipantSession: (participant, serverTeams, serverSubmissions) => {
        set((state) => ({
          currentParticipant: participant,
          syncNotice: state.syncNotice?.kind === "signed_out" ? null : state.syncNotice,
        }));
        get().mergeStudentWorkspace({ teams: serverTeams, submissions: serverSubmissions });
      },
      logoutParticipant: () => {
        // The next person on this device must not see these squads.
        set((state) => {
          const mine = new Set(state.studentTeamIds);
          const pending = collectPendingIds(state.offlineWorkspaceOps as QueuedChange[]);
          return {
            currentParticipant: null,
            studentTeamIds: [],
            openTeams: [],
            teams: state.teams.filter((t) => !mine.has(t.id) || pending.has(t.id)),
            submissions: state.submissions.filter((x) => !mine.has(x.teamId)),
          };
        });
        endServerSession();
      },

      portalOrg: loadPortalOrg(),
      portalStatus: "loading",

      viewMode: "landing",
      setViewMode: (mode) => set({ viewMode: mode }),

      activeSection: "events",
      setActiveSection: (sec) => set({ activeSection: sec }),

      selectedEventId: "",
      setSelectedEventId: (id) => set({ selectedEventId: id }),

      events: INITIAL_EVENTS,
      createEvent: (eventData) => {
        if (
          get().currentUser?.accountRole === "volunteer" &&
          !hasPermission(get().currentUser, "manage_events")
        ) {
          return;
        }
        const eventId = newId("evt");
        const newEvent: Event = {
          ...eventData,
          id: eventId,
          timezoneOffsetMinutes: new Date().getTimezoneOffset(),
          ownerId: getWorkspaceOwnerId(get().currentUser),
          currentTeamsCount: 0,
          updatedAt: new Date().toISOString(),
        };
        const defaultCheckpoints = buildDefaultCheckpointsForEvent(eventId);
        set((state) => ({
          events: [newEvent, ...state.events],
          checkpoints: [...state.checkpoints, ...defaultCheckpoints],
          selectedEventId: eventId,
          activeSection: "events",
        }));
        syncToServer({ action: "upsertEvent", event: newEvent });
        defaultCheckpoints.forEach((cp) =>
          syncToServer({ action: "upsertCheckpoint", checkpoint: cp })
        );
      },
      updateEvent: (id, updates) => {
        if (
          get().currentUser?.accountRole === "volunteer" &&
          !hasPermission(get().currentUser, "manage_events")
        ) {
          return;
        }
        let updatedEvent: Event | undefined;
        const now = new Date().toISOString();
        set((state) => ({
          events: state.events.map((e) => {
            if (e.id !== id) return e;
            updatedEvent = {
              ...e,
              ...updates,
              timezoneOffsetMinutes: new Date().getTimezoneOffset(),
              updatedAt: now,
            };
            return updatedEvent;
          }),
        }));
        if (updatedEvent) {
          syncToServer({ action: "upsertEvent", event: updatedEvent });
        }
      },
      setEventPhases: (eventId, phases) => {
        if (
          get().currentUser?.accountRole === "volunteer" &&
          !hasPermission(get().currentUser, "manage_events")
        ) {
          return;
        }
        const normalizedPhases: EventPhase[] = phases.map((p, idx) => ({
          ...p,
          id: p.id || newId("phase"),
          order: idx + 1,
        }));
        let updatedEvent: Event | undefined;
        const now = new Date().toISOString();
        set((state) => ({
          events: state.events.map((e) => {
            if (e.id !== eventId) return e;
            updatedEvent = {
              ...e,
              phases: normalizedPhases,
              timezoneOffsetMinutes: new Date().getTimezoneOffset(),
              updatedAt: now,
            };
            return updatedEvent;
          }),
        }));
        if (updatedEvent) {
          syncToServer({ action: "upsertEvent", event: updatedEvent });
        }
      },
      deleteEvent: (id) => {
        if (
          get().currentUser?.accountRole === "volunteer" &&
          !hasPermission(get().currentUser, "manage_events")
        ) {
          return;
        }
        set((state) => {
          const remaining = state.events.filter((e) => e.id !== id);
          const remainingOwned = getOrganizerEvents(remaining, state.currentUser);
          return {
            events: remaining,
            selectedEventId: remainingOwned[0]?.id || "",
          };
        });
        syncToServer({ action: "deleteEvent", eventId: id });
      },

      teams: [],
      registerTeam: (teamData) => {
        const ticketId = newTicketId();
        const teamId = newId("tm");
        const isStudent = teamData.registrationSource !== "on_spot";
        const seededMembers: TeamMember[] =
          teamData.members && teamData.members.length > 0
            ? teamData.members.map((m, idx) => ({
                ...m,
                id: m.id || `m-${teamId}-${idx + 1}`,
                present: false,
              }))
            : [
                {
                  id: `lead-${teamId}`,
                  name: teamData.leaderName,
                  email: teamData.leaderEmail,
                  college: teamData.collegeName,
                  role: "lead",
                  present: false,
                },
              ];

        const newTeam: RegisteredTeam = {
          ...teamData,
          id: teamId,
          members: seededMembers,
          ticketId,
          registeredAt: new Date().toISOString(),
          checkedIn: false,
        };
        set((state) => ({
          teams: [newTeam, ...state.teams],
          events: state.events.map((e) =>
            e.id === teamData.eventId ? { ...e, currentTeamsCount: e.currentTeamsCount + 1 } : e
          ),
        }));
        if (isStudent) {
          set((state) => ({ studentTeamIds: [teamId, ...state.studentTeamIds] }));
        }
        const outcome = syncToServer({ action: "registerTeam", team: newTeam }, isStudent);
        registrations.set(teamId, outcome);
        void outcome.then(({ body }) => {
          // The server decides the pass number and the payment status.
          const saved = body?.team as RegisteredTeam | undefined;
          if (!saved) return;
          set((state) => ({
            teams: state.teams.map((t) =>
              t.id === teamId
                ? { ...t, ticketId: saved.ticketId, paymentStatus: saved.paymentStatus, admission: saved.admission, discount: saved.discount }
                : t
            ),
          }));
        });
        return newTeam;
      },
      toggleCheckIn: (teamId) => {
        const known = get().teams.find((t) => t.id === teamId);
        if (known && !mayEnter(known) && !known.checkedIn) return;
        const now = new Date().toISOString();
        set((state) => ({
          teams: state.teams.map((t) => {
            if (t.id !== teamId) return t;
            const nextCheckedIn = !t.checkedIn;
            const members = getNormalizedTeamMembers(t).map((m) => ({
              ...m,
              present: nextCheckedIn,
              checkedInAt: nextCheckedIn ? m.checkedInAt || now : undefined,
            }));
            return {
              ...t,
              checkedIn: nextCheckedIn,
              checkedInAt: nextCheckedIn ? now : undefined,
              members,
            };
          }),
        }));
        const team = get().teams.find((t) => t.id === teamId);
        // The wanted state, not "toggle": sending it twice must not undo it.
        if (team) syncToServer({ action: "setCheckIn", teamId, checkedIn: team.checkedIn });
      },
      checkInTeamMembers: (teamId, presentMemberIds) => {
        const known = get().teams.find((t) => t.id === teamId);
        if (known && !mayEnter(known) && presentMemberIds?.length !== 0) return;
        const now = new Date().toISOString();
        set((state) => ({
          teams: state.teams.map((t) => {
            if (t.id !== teamId) return t;
            const members = getNormalizedTeamMembers(t).map((m) => {
              const isPresent = presentMemberIds ? presentMemberIds.includes(m.id) : true;
              return {
                ...m,
                present: isPresent,
                checkedInAt: isPresent ? m.checkedInAt || now : undefined,
              };
            });
            const anyPresent = members.some((m) => m.present);
            return {
              ...t,
              checkedIn: anyPresent,
              checkedInAt: anyPresent ? t.checkedInAt || now : undefined,
              members,
            };
          }),
        }));
        syncToServer({ action: "checkInTeam", teamId, presentMemberIds });
      },
      toggleMemberPresence: (teamId, memberId) => {
        const known = get().teams.find((t) => t.id === teamId);
        const isPresent = known && getNormalizedTeamMembers(known).some((m) => m.id === memberId && m.present);
        if (known && !mayEnter(known) && !isPresent) return;
        const now = new Date().toISOString();
        set((state) => ({
          teams: state.teams.map((t) => {
            if (t.id !== teamId) return t;
            const members = getNormalizedTeamMembers(t).map((m) => {
              if (m.id !== memberId) return m;
              const nextPresent = !m.present;
              return {
                ...m,
                present: nextPresent,
                checkedInAt: nextPresent ? now : undefined,
              };
            });
            const anyPresent = members.some((m) => m.present);
            return {
              ...t,
              checkedIn: anyPresent,
              checkedInAt: anyPresent ? t.checkedInAt || now : undefined,
              members,
            };
          }),
        }));
        const team = get().teams.find((t) => t.id === teamId);
        const member = team && getNormalizedTeamMembers(team).find((m) => m.id === memberId);
        if (member) {
          syncToServer({
            action: "setMemberPresence",
            teamId,
            memberId,
            present: Boolean(member.present),
          });
        }
      },
      setPaymentStatus: (teamId, decision) => {
        set((state) => ({
          teams: state.teams.map((t) => (t.id === teamId ? { ...t, ...paymentChange(decision) } : t)),
        }));
        syncToServer({ action: "setPaymentStatus", teamId, paymentStatus: decision });
      },

      submissions: [],
      submitMilestone: (subData) => {
        const newSub: MilestoneSubmission = {
          ...subData,
          id: newId("sub"),
          submittedAt: new Date().toISOString(),
        };
        set((state) => ({
          submissions: [
            newSub,
            ...state.submissions.filter((s) => {
              // A draft lies next to work that was handed in. Handing in replaces both.
              if (s.teamId !== subData.teamId || (subData.isDraft && !s.isDraft)) return true;
              if (subData.phaseId && s.phaseId) {
                return s.phaseId !== subData.phaseId;
              }
              return s.phase !== subData.phase;
            }),
          ],
        }));
        return syncToServer(
          {
            action: "submitMilestone",
            submission: newSub,
            ticketId: get().teams.find((t) => t.id === newSub.teamId)?.ticketId,
          },
          true
        );
      },

      rubrics: INITIAL_RUBRICS,
      addRubric: (rubricData) => {
        const created: RubricDimension = { ...rubricData, id: newId("r") };
        set((state) => ({
          rubrics: [...state.rubrics, created],
        }));
        syncToServer({ action: "upsertRubric", rubric: created });
      },
      updateRubric: (id, updates) => {
        let updatedRubric: RubricDimension | undefined;
        set((state) => ({
          rubrics: state.rubrics.map((r) => {
            if (r.id !== id) return r;
            updatedRubric = { ...r, ...updates };
            return updatedRubric;
          }),
        }));
        if (updatedRubric) {
          syncToServer({ action: "upsertRubric", rubric: updatedRubric });
        }
      },
      deleteRubric: (id) => {
        set((state) => ({
          rubrics: state.rubrics.filter((r) => r.id !== id),
        }));
        syncToServer({ action: "deleteRubric", rubricId: id });
      },

      judgeScores: [],
      submitScore: (scoreData) => {
        const state = get();
        const team = state.teams.find((t) => t.id === scoreData.teamId);
        if (team) {
          const access = canJudgeAccessTeam({
            user: state.currentUser,
            eventId: scoreData.eventId,
            team,
            assignments: state.judgeAssignments,
            isCollegeChecked: state.coiEnabledByEvent[scoreData.eventId],
          });
          if (!access.allowed) return;
        }
        const eventRubrics = state.rubrics.filter(
          (r) => r.eventId === scoreData.eventId
        );
        const weightedTotal =
          eventRubrics.length > 0
            ? calculateWeightedScore(scoreData.scores, eventRubrics)
            : Math.round(
                (Object.values(scoreData.scores).reduce((a, b) => a + b, 0) /
                  (Object.keys(scoreData.scores).length || 1)) *
                  10
              );
        const newScore: JudgeScore = {
          ...scoreData,
          id: newId("sc"),
          totalRaw: Math.min(100, Math.max(0, weightedTotal)),
          normalizedScore: Math.min(100, Math.max(0, weightedTotal)),
          evaluatedAt: new Date().toISOString(),
        };
        set((prev) => ({
          judgeScores: [
            newScore,
            ...prev.judgeScores.filter(
              (s) => judgeScoreKey(s) !== judgeScoreKey(scoreData)
            ),
          ],
        }));
        syncToServer({ action: "submitJudgeScore", judgeScore: newScore });
      },

      coupons: [],
      refunds: [],
      storedFiles: [],
      messages: [],
      resultChanges: [],
      emailsOn: false,
      results: {},
      forgetTeam: (teamId) =>
        set((state) => ({
          teams: state.teams.filter((t) => t.id !== teamId),
          studentTeamIds: state.studentTeamIds.filter((id) => id !== teamId),
        })),

      finalizedLeaderboards: {},
      frozenLeaderboardSnapshots: {},
      toggleFinalizeLeaderboard: (eventId, finalized) => {
        set((state) => {
          const nextFrozen = { ...state.frozenLeaderboardSnapshots };
          if (!finalized) {
            delete nextFrozen[eventId];
          } else if (!nextFrozen[eventId]) {
            const standings = buildEventStandings(eventId, state);
            if (standings.length > 0) nextFrozen[eventId] = standings;
          }
          return {
            finalizedLeaderboards: {
              ...state.finalizedLeaderboards,
              [eventId]: finalized,
            },
            frozenLeaderboardSnapshots: nextFrozen,
          };
        });
        syncToServer({ action: "finalizeLeaderboard", eventId, finalized });
      },

      certStudioView: "editor",
      setCertStudioView: (view) => set({ certStudioView: view }),
      certGalleryTab: "participation",
      setCertGalleryTab: (tab) => set({ certGalleryTab: tab }),

      certConfig: DEFAULT_CERT_CONFIG,
      updateCertConfig: (updates) => {
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            ...updates,
          },
        }));
      },
      applyCertTemplate: (config) => {
        set({
          certConfig: {
            ...config,
            width: config.width || CERT_CANVAS_WIDTH,
            height: config.height || CERT_CANVAS_HEIGHT,
            elements: config.elements.map((el) => ({ ...el })),
          },
        });
      },
      updateCertElement: (id, updates) => {
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            elements: state.certConfig.elements.map((el) =>
              el.id === id ? { ...el, ...updates } : el
            ),
          },
        }));
      },
      updateCertBackground: (dataUrl) => {
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            backgroundDataUrl: dataUrl,
          },
        }));
      },
      addCertElement: (elData) => {
        const newId = `el-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            elements: [...state.certConfig.elements, { ...elData, id: newId }],
          },
        }));
        return newId;
      },
      deleteCertElement: (id) => {
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            elements: state.certConfig.elements.filter((el) => el.id !== id),
          },
        }));
      },
      duplicateCertElement: (id) => {
        const existing = get().certConfig.elements.find((e) => e.id === id);
        if (!existing) return null;
        const newId = `el-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const copy: CanvasElement = {
          ...existing,
          id: newId,
          label: `${existing.label} (Copy)`,
          xPercent: Math.min(92, existing.xPercent + 3),
          yPercent: Math.min(92, existing.yPercent + 3),
        };
        set((state) => ({
          certConfig: {
            ...state.certConfig,
            elements: [...state.certConfig.elements, copy],
          },
        }));
        return newId;
      },
      reorderCertElement: (id, direction) => {
        set((state) => {
          const list = [...state.certConfig.elements];
          const idx = list.findIndex((e) => e.id === id);
          if (idx === -1) return state;
          const targetIdx = direction === "up" ? idx + 1 : idx - 1;
          if (targetIdx < 0 || targetIdx >= list.length) return state;
          const [moved] = list.splice(idx, 1);
          list.splice(targetIdx, 0, moved);
          return {
            certConfig: {
              ...state.certConfig,
              elements: list,
            },
          };
        });
      },

      customRecipients: {},
      addCustomRecipients: (eventId, recipients) => {
        set((state) => ({
          customRecipients: {
            ...state.customRecipients,
            [eventId]: [...(state.customRecipients[eventId] || []), ...recipients],
          },
        }));
      },
      replaceCustomRecipients: (eventId, recipients) => {
        set((state) => ({
          customRecipients: {
            ...state.customRecipients,
            [eventId]: recipients,
          },
        }));
      },
      clearCustomRecipients: (eventId) => {
        set((state) => {
          const next = { ...state.customRecipients };
          delete next[eventId];
          return { customRecipients: next };
        });
      },

      generatedCertificates: [],
      generateAllCertificates: (eventId, recipients, eventTitle) => {
        const templateConfig = withHostCollege({ ...get().certConfig, eventId }, get().currentUser?.institution);
        const batch = generateBulkCertificates(
          templateConfig,
          recipients,
          eventTitle,
          "participation"
        );
        set((state) => ({
          generatedCertificates: [
            // Keep winner certificates untouched when regenerating participation certificates!
            ...state.generatedCertificates.filter(
              (c) => !(c.eventId === eventId && c.batchType === "participation")
            ),
            ...keepMarks(batch, state.generatedCertificates),
          ],
          certStudioView: "gallery",
          certGalleryTab: "participation",
        }));
        syncToServer({
          action: "syncCertificateIndex",
          certificates: toLightweightCertIndex(batch),
        });
        return batch;
      },
      generateHelperCertificates: (eventId, type, lines) => {
        const event = get().events.find((e) => e.id === eventId);
        const batch = generateBulkCertificates(
          buildHelperTemplate(withHostCollege({ ...get().certConfig, eventId }, get().currentUser?.institution), type),
          buildHelperRecipients(type, lines, event),
          event?.title || "Event",
          type
        );
        set((state) => ({
          generatedCertificates: [
            ...state.generatedCertificates.filter((c) => !(c.eventId === eventId && c.batchType === type)),
            ...keepMarks(batch, state.generatedCertificates),
          ],
          certStudioView: "gallery",
          certGalleryTab: type,
        }));
        syncToServer({ action: "syncCertificateIndex", certificates: toLightweightCertIndex(batch) });
        return batch;
      },
      generateWinnerCertificatesFromLeaderboard: (eventId) => {
        const state = get();
        const event = state.events.find((e) => e.id === eventId);
        const eventTitle = event?.title || "Campus Event";
        // Lock first, so the certificates match the results everyone sees.
        if (!state.finalizedLeaderboards[eventId]) {
          get().toggleFinalizeLeaderboard(eventId, true);
        }
        const standings =
          get().frozenLeaderboardSnapshots[eventId] || buildEventStandings(eventId, state);
        const winners = buildWinnerRecipientsFromLeaderboard(
          state.teams,
          standings,
          state.submissions,
          event,
          3
        );
        const winnerTemplate = withHostCollege(
          buildWinnerTemplateFromBase({ ...state.certConfig, eventId }),
          state.currentUser?.institution
        );
        const batch = generateBulkCertificates(
          winnerTemplate,
          winners,
          eventTitle,
          "winner"
        );
        set((prev) => ({
          generatedCertificates: [
            // Keep participation certificates untouched when generating winner certificates!
            ...prev.generatedCertificates.filter(
              (c) => !(c.eventId === eventId && c.batchType === "winner")
            ),
            ...keepMarks(batch, prev.generatedCertificates),
          ],
          activeSection: "certificates",
          certStudioView: "gallery",
          certGalleryTab: "winner",
        }));
        syncToServer({
          action: "syncCertificateIndex",
          certificates: toLightweightCertIndex(batch),
        });
        return batch;
      },
      markCertificateEmailsSent: (certIds) => {
        const idSet = new Set(certIds);
        const sentTimestamp = new Date().toISOString();
        set((state) => ({
          generatedCertificates: state.generatedCertificates.map((c) =>
            idSet.has(c.id) ? { ...c, emailSentAt: sentTimestamp } : c
          ),
        }));
      },
      revokeCertificate: (certificateCode, reason) => {
        const normalized = certificateCode.trim().toUpperCase();
        const revokedAt = new Date().toISOString();
        const finalReason = reason?.trim() || "Revoked by organizer";
        set((state) => ({
          generatedCertificates: state.generatedCertificates.map((c) =>
            c.recipient.certificateCode.toUpperCase() === normalized
              ? { ...c, revokedAt, revocationReason: finalReason }
              : c
          ),
        }));
        syncToServer({
          action: "revokeCertificate",
          certificateCode: normalized,
          revocationReason: finalReason,
        });
      },
      reinstateCertificate: (certificateCode) => {
        const normalized = certificateCode.trim().toUpperCase();
        set((state) => ({
          generatedCertificates: state.generatedCertificates.map((c) =>
            c.recipient.certificateCode.toUpperCase() === normalized
              ? { ...c, revokedAt: undefined, revocationReason: undefined }
              : c
          ),
        }));
        syncToServer({
          action: "revokeCertificate",
          certificateCode: normalized,
          revocationReason: "__REINSTATE__",
        });
      },
      clearGeneratedCertificates: (eventId) => {
        set((state) => ({
          generatedCertificates: state.generatedCertificates.filter((c) => c.eventId !== eventId),
        }));
      },

      checkpoints: [],
      checkpointScans: [],
      offlineScanQueue: [],
      ensureDefaultCheckpointsForEvent: (eventId) => {
        const existing = get().checkpoints.filter((c) => c.eventId === eventId);
        if (existing.length > 0) return existing;
        const defaults = buildDefaultCheckpointsForEvent(eventId);
        set((state) => ({
          checkpoints: [...state.checkpoints, ...defaults],
        }));
        defaults.forEach((cp) => syncToServer({ action: "upsertCheckpoint", checkpoint: cp }));
        return defaults;
      },
      upsertCheckpoint: (data) => {
        const existing = data.id
          ? get().checkpoints.find((c) => c.id === data.id)
          : undefined;
        const cp: EventCheckpoint = {
          id: existing?.id || newId("cp"),
          eventId: data.eventId,
          name: data.name.trim(),
          type: data.type,
          maxScansPerAttendee: Math.max(1, data.maxScansPerAttendee || 1),
          isActive: data.isActive,
          createdAt: existing?.createdAt || new Date().toISOString(),
        };
        set((state) => ({
          checkpoints: existing
            ? state.checkpoints.map((c) => (c.id === cp.id ? cp : c))
            : [...state.checkpoints, cp],
        }));
        syncToServer({ action: "upsertCheckpoint", checkpoint: cp });
        return cp;
      },
      toggleCheckpointActive: (checkpointId) => {
        let updated: EventCheckpoint | undefined;
        set((state) => ({
          checkpoints: state.checkpoints.map((c) => {
            if (c.id !== checkpointId) return c;
            updated = { ...c, isActive: !c.isActive };
            return updated;
          }),
        }));
        if (updated) {
          syncToServer({ action: "upsertCheckpoint", checkpoint: updated });
        }
      },
      deleteCheckpoint: (checkpointId) => {
        set((state) => ({
          checkpoints: state.checkpoints.filter((c) => c.id !== checkpointId),
        }));
        syncToServer({ action: "deleteCheckpoint", checkpointId });
      },
      recordCheckpointQrScan: ({ checkpointId, rawPayload, isOnline }) => {
        const state = get();
        const checkpoint = state.checkpoints.find((c) => c.id === checkpointId);
        if (!checkpoint) {
          return {
            status: "invalid",
            message: "Selected checkpoint was not found.",
          };
        }

        const evalResult = evaluateCheckpointScan({
          rawPayload,
          checkpoint,
          teams: state.teams,
          existingScans: state.checkpointScans,
          scannedByUserId: state.currentUser?.id,
        });

        if (evalResult.status === "success" && evalResult.scanRecord && evalResult.team) {
          const scanRecord = evalResult.scanRecord;
          if (!isOnline) {
            const queued: QueuedOfflineScan = {
              clientScanId: scanRecord.clientScanId,
              checkpointId: checkpoint.id,
              eventId: checkpoint.eventId,
              rawPayload,
              teamId: evalResult.team.id,
              teamName: evalResult.team.teamName,
              ticketId: evalResult.team.ticketId,
              scannedByUserId: scanRecord.scannedByUserId,
              scannedAt: scanRecord.scannedAt,
            };
            set((prev) => ({
              checkpointScans: [scanRecord, ...prev.checkpointScans],
              offlineScanQueue: [...prev.offlineScanQueue, queued],
            }));
            return { ...evalResult, queuedOffline: true };
          }

          const syncedScan: CheckpointScan = {
            ...scanRecord,
            syncedAt: new Date().toISOString(),
          };
          set((prev) => ({
            checkpointScans: [syncedScan, ...prev.checkpointScans],
          }));
          syncToServer({ action: "recordCheckpointScan", scan: syncedScan });
          return { ...evalResult, scanRecord: syncedScan, queuedOffline: false };
        }

        return { ...evalResult, queuedOffline: false };
      },
      syncOfflineScanQueue: () => {
        const state = get();
        if (state.offlineScanQueue.length === 0) {
          return { syncedCount: 0, skippedDuplicates: 0 };
        }
        const batch = [...state.offlineScanQueue];
        const alreadySyncedIds = new Set(
          state.checkpointScans.filter((s) => Boolean(s.syncedAt)).map((s) => s.clientScanId)
        );
        const { merged } = deduplicateAndMergeCheckpointScans(
          state.checkpointScans,
          batch,
          state.checkpoints
        );
        const nowIso = new Date().toISOString();
        const batchIds = new Set(batch.map((b) => b.clientScanId));
        const syncedCount = batch.filter((b) => !alreadySyncedIds.has(b.clientScanId)).length;
        const skippedDuplicates = batch.length - syncedCount;
        set({
          checkpointScans: merged.map((m) =>
            batchIds.has(m.clientScanId) && !m.syncedAt ? { ...m, syncedAt: nowIso } : m
          ),
          offlineScanQueue: [],
        });
        syncToServer({ action: "syncOfflineCheckpointScans", scans: batch });
        return { syncedCount, skippedDuplicates };
      },
      offlineWorkspaceOps: [],
      enqueueOfflineWorkspaceOp: (payload) => {
        const change = payload._op ? payload : { ...payload, _op: newId("op") };
        set((state) => ({ offlineWorkspaceOps: [...state.offlineWorkspaceOps, change] }));
      },
      syncOfflineWorkspaceOps: () => {
        if (!canSyncWithServer() || isOffline()) return Promise.resolve(0);
        // Changes queued by an older app version have no id yet.
        if (get().offlineWorkspaceOps.some((c) => !c._op)) {
          set((state) => ({
            offlineWorkspaceOps: state.offlineWorkspaceOps.map((c) =>
              c._op ? c : { ...c, _op: newId("op") }
            ),
          }));
        }
        if (!draining) {
          draining = drainQueue().finally(() => {
            draining = null;
          });
        }
        return draining;
      },

      syncNotice: null,
      dismissSyncNotice: () => set({ syncNotice: null }),
      studentTeamIds: [],
      openTeams: [],

      judgeAssignments: [],
      coiEnabledByEvent: {},
      setEventJudgeAssignments: (eventId, assignments, coiEnabled) => {
        set((state) => ({
          judgeAssignments: [
            ...state.judgeAssignments.filter((a) => a.eventId !== eventId),
            ...assignments,
          ],
          ...(typeof coiEnabled === "boolean"
            ? {
                coiEnabledByEvent: {
                  ...state.coiEnabledByEvent,
                  [eventId]: coiEnabled,
                },
              }
            : {}),
        }));
        syncToServer({
          action: "upsertJudgeAssignment",
          eventId,
          assignments,
          coiEnabled,
        });
      },
      toggleEventCoi: (eventId, enabled) => {
        set((state) => ({
          coiEnabledByEvent: {
            ...state.coiEnabledByEvent,
            [eventId]: enabled,
          },
        }));
        const currentAssignments = get().judgeAssignments.filter((a) => a.eventId === eventId);
        syncToServer({
          action: "upsertJudgeAssignment",
          eventId,
          assignments: currentAssignments,
          coiEnabled: enabled,
        });
      },

      mentorTickets: [],
      createMentorTicket: ({ eventId, teamId, teamName, tableLocation, topicTag, description }) => {
        const ticket: MentorTicket = {
          id: newId("mt"),
          eventId,
          teamId,
          teamName,
          tableLocation: tableLocation.trim() || "Table 1",
          topicTag: topicTag.trim() || "General",
          description: description.trim(),
          status: "OPEN",
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          mentorTickets: [ticket, ...state.mentorTickets],
        }));
        syncToServer(
          {
            action: "createMentorTicket",
            ticket,
            ticketId: get().teams.find((t) => t.id === teamId)?.ticketId,
          },
          true
        );
        return ticket;
      },
      claimMentorTicket: (ticketId, mentorId, mentorName) => {
        let updated: MentorTicket | undefined;
        const user = get().currentUser;
        set((state) => ({
          mentorTickets: state.mentorTickets.map((t) => {
            if (t.id !== ticketId) return t;
            updated = {
              ...t,
              status: "CLAIMED",
              claimedByMentorId: mentorId || user?.id || "mentor",
              claimedByMentorName: mentorName || user?.name || "Floor Mentor",
              claimedAt: new Date().toISOString(),
            };
            return updated;
          }),
        }));
        if (updated) {
          syncToServer({ action: "claimMentorTicket", ticket: updated });
        }
      },
      resolveMentorTicket: (ticketId) => {
        let updated: MentorTicket | undefined;
        set((state) => ({
          mentorTickets: state.mentorTickets.map((t) => {
            if (t.id !== ticketId) return t;
            updated = {
              ...t,
              status: "RESOLVED",
              resolvedAt: new Date().toISOString(),
            };
            return updated;
          }),
        }));
        if (updated) {
          syncToServer({ action: "resolveMentorTicket", ticket: updated });
        }
      },

      matchmakingProfiles: [],
      teamJoinRequests: [],
      upsertMatchmakingProfile: (data) => {
        const existing = get().matchmakingProfiles.find(
          (p) =>
            p.eventId === data.eventId &&
            p.email.toLowerCase() === data.email.trim().toLowerCase()
        );
        const profile: MatchmakingProfile = {
          id: existing?.id || data.id || newId("mm"),
          eventId: data.eventId,
          participantId: data.participantId,
          name: data.name.trim(),
          email: data.email.trim().toLowerCase(),
          college: data.college.trim(),
          skills: data.skills,
          bio: data.bio.trim(),
          lookingForTeam: data.lookingForTeam,
          updatedAt: new Date().toISOString(),
        };
        set((state) => ({
          matchmakingProfiles: existing
            ? state.matchmakingProfiles.map((p) => (p.id === existing.id ? profile : p))
            : [profile, ...state.matchmakingProfiles],
        }));
        syncToServer({ action: "upsertMatchmakingProfile", profile }, true);
        return profile;
      },
      sendTeamJoinRequest: (reqData) => {
        const req: TeamJoinRequest = {
          ...reqData,
          id: newId("req"),
          status: "PENDING",
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          teamJoinRequests: [
            req,
            ...state.teamJoinRequests.filter(
              (r) =>
                !(
                  r.teamId === req.teamId &&
                  r.applicantEmail.toLowerCase() === req.applicantEmail.toLowerCase()
                )
            ),
          ],
        }));
        syncToServer({ action: "createJoinRequest", joinRequest: req }, true);
        return req;
      },
      respondTeamJoinRequest: (requestId, status) => {
        const state = get();
        const target = state.teamJoinRequests.find((r) => r.id === requestId);
        if (!target) return { ok: false, error: "Request not found." };

        if (status === "ACCEPTED") {
          const team = state.teams.find((t) => t.id === target.teamId);
          const ev = state.events.find((e) => e.id === target.eventId);
          if (!team || !ev) {
            return { ok: false, error: "Squad or event not found." };
          }
          const guard = canAcceptTeamJoinRequest({
            team,
            event: ev,
            applicantEmail: target.applicantEmail,
          });
          if (!guard.allowed) {
            return { ok: false, error: guard.reason };
          }
          const newMember = buildJoinedMemberFromRequest(target);
          set((prev) => ({
            teams: prev.teams.map((t) =>
              t.id === team.id
                ? { ...t, members: [...getNormalizedTeamMembers(t), newMember] }
                : t
            ),
            teamJoinRequests: prev.teamJoinRequests.map((r) =>
              r.id === requestId ? { ...r, status } : r
            ),
            matchmakingProfiles: prev.matchmakingProfiles.map((p) =>
              p.eventId === target.eventId &&
              p.email.toLowerCase() === target.applicantEmail.toLowerCase()
                ? { ...p, lookingForTeam: false }
                : p
            ),
          }));
        } else {
          set((prev) => ({
            teamJoinRequests: prev.teamJoinRequests.map((r) =>
              r.id === requestId ? { ...r, status } : r
            ),
          }));
        }

        syncToServer(
          {
            action: "respondJoinRequest",
            requestId,
            requestStatus: status,
            teamId: target.teamId,
            ticketId: state.teams.find((t) => t.id === target.teamId)?.ticketId,
          },
          true
        );
        return { ok: true };
      },

      sponsorBounties: [],
      eventAlerts: [],
      upsertSponsorBounty: (data) => {
        const existing = data.id
          ? get().sponsorBounties.find((b) => b.id === data.id)
          : undefined;
        const bounty: SponsorBounty = {
          id: existing?.id || newId("bounty"),
          eventId: data.eventId,
          sponsorName: data.sponsorName.trim(),
          bountyTitle: data.bountyTitle.trim(),
          problemStatement: data.problemStatement.trim(),
          prizeAmount: data.prizeAmount.trim(),
          contactEmail: data.contactEmail?.trim(),
          logoText: data.logoText?.trim() || data.sponsorName.trim().slice(0, 2).toUpperCase(),
          createdAt: existing?.createdAt || new Date().toISOString(),
        };
        set((state) => ({
          sponsorBounties: existing
            ? state.sponsorBounties.map((b) => (b.id === bounty.id ? bounty : b))
            : [bounty, ...state.sponsorBounties],
        }));
        syncToServer({ action: "upsertSponsorBounty", bounty });
        return bounty;
      },
      deleteSponsorBounty: (bountyId) => {
        set((state) => ({
          sponsorBounties: state.sponsorBounties.filter((b) => b.id !== bountyId),
        }));
        syncToServer({ action: "deleteSponsorBounty", bountyId });
      },
      broadcastEventAlert: (data) => {
        const alert: EventAlert = {
          ...data,
          id: newId("alert"),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          eventAlerts: [alert, ...state.eventAlerts],
        }));
        void dispatchEventAlert(alert).then((result) => {
          if (result.ok) return;
          set((state) => ({ eventAlerts: state.eventAlerts.filter((a) => a.id !== alert.id) }));
          notify("refused", result.note || "The alert was not sent. Please try again.");
        });
        return alert;
      },

      resetAll: () => {
        set({
          events: [],
          teams: [],
          submissions: [],
          rubrics: [],
          judgeScores: [],
          volunteers: [],
          checkpoints: [],
          checkpointScans: [],
          offlineScanQueue: [],
          offlineWorkspaceOps: [],
          judgeAssignments: [],
          coiEnabledByEvent: {},
          frozenLeaderboardSnapshots: {},
          mentorTickets: [],
          matchmakingProfiles: [],
          teamJoinRequests: [],
          studentTeamIds: [],
          openTeams: [],
          syncNotice: null,
          sponsorBounties: [],
          eventAlerts: [],
          selectedEventId: "",
          certConfig: DEFAULT_CERT_CONFIG,
          customRecipients: {},
          generatedCertificates: [],
          finalizedLeaderboards: {},
          certStudioView: "editor",
          certGalleryTab: "participation",
        });
      },
      mergeServerWorkspace: (data, mode) => {
        set((state) => {
          const pending = collectPendingIds(state.offlineWorkspaceOps as QueuedChange[]);
          const isPending = (key: string) => pending.has(key);
          const byId = (item: { id: string }) => item.id;

          if (mode === "portal") {
            // The public list has no owner. Keep what this device knows about its own events.
            // It covers one organisation, so events of the student's own squads stay too.
            const incoming = withLocalOwner(data.events || [], state.events);
            const covered = new Set(incoming.map((e) => e.id));
            const squads = new Set(getMyTeams(state).map((t) => t.eventId));
            const stays = (e: Event) => Boolean(e.ownerId) || squads.has(e.id);
            const kept = new Set(state.events.filter(stays).map((e) => e.id));
            const keep = (item: { eventId: string }) =>
              kept.has(item.eventId) && !covered.has(item.eventId);
            return {
              ...(Array.isArray(data.events)
                ? {
                    events: combineWithServer(
                      incoming,
                      state.events,
                      byId,
                      stays,
                      isPending
                    ),
                  }
                : {}),
              ...(data.results ? { results: withResults(state.results, covered, data.results) } : {}),
              ...(Array.isArray(data.sponsorBounties)
                ? {
                    sponsorBounties: [
                      ...data.sponsorBounties,
                      ...state.sponsorBounties.filter(keep),
                    ],
                  }
                : {}),
              ...(Array.isArray(data.eventAlerts)
                ? { eventAlerts: [...data.eventAlerts, ...state.eventAlerts.filter(keep)] }
                : {}),
            };
          }

          const user = state.currentUser;
          const mayRemove = Boolean(user) && reconciledFor === user?.id;
          const owned = new Set(getOrganizerEvents(state.events, user).map((e) => e.id));
          for (const e of data.events || []) owned.add(e.id);

          // Until this device has offered its own records, or for events of someone
          // else, a record missing on the server stays.
          const combine = <T extends { eventId: string }>(
            server: T[] | undefined,
            local: T[],
            key: (item: T) => string
          ): T[] =>
            server
              ? combineWithServer(
                  server,
                  local,
                  key,
                  (item) => !mayRemove || !owned.has(item.eventId),
                  isPending
                )
              : local;

          const localEvents = new Map(state.events.map((e) => [e.id, e]));
          const serverEvents = (data.events || []).map((srv) => {
            const loc = localEvents.get(srv.id);
            const localIsNewer =
              !mayRemove && loc?.updatedAt && loc.updatedAt > (srv.updatedAt || "");
            return localIsNewer ? loc : srv;
          });
          const events = data.events
            ? combineWithServer(
                serverEvents,
                state.events,
                byId,
                (e) => !mayRemove || !owned.has(e.id),
                isPending
              )
            : state.events;

          const flags = <T,>(
            server: Record<string, T> | undefined,
            local: Record<string, T>,
            action: string
          ): Record<string, T> => {
            if (!server) return local;
            const next: Record<string, T> = {};
            for (const [id, value] of Object.entries(local)) {
              if (!mayRemove || !owned.has(id) || isPending(`${action}:${id}`)) next[id] = value;
            }
            for (const [id, value] of Object.entries(server)) {
              if (!isPending(`${action}:${id}`)) next[id] = value;
            }
            return next;
          };

          const checkpoints = combine(data.checkpoints, state.checkpoints, byId);
          const pendingAssignments = (a: JudgeAssignment) =>
            isPending(`upsertJudgeAssignment:${a.eventId}`);
          return {
            events,
            teams: combine(data.teams, state.teams, byId),
            submissions: combine(data.submissions, state.submissions, byId),
            rubrics: combine(data.rubrics, state.rubrics, byId),
            judgeScores: combine(data.judgeScores, state.judgeScores, byId),
            checkpoints,
            checkpointScans: combine(
              data.checkpointScans,
              state.checkpointScans,
              (s) => s.clientScanId
            ).concat(
              state.checkpointScans.filter(
                (s) =>
                  mayRemove &&
                  state.offlineScanQueue.some((q) => q.clientScanId === s.clientScanId) &&
                  !data.checkpointScans?.some((d) => d.clientScanId === s.clientScanId)
              )
            ),
            judgeAssignments: data.judgeAssignments
              ? [
                  ...state.judgeAssignments.filter(pendingAssignments),
                  ...combine(
                    data.judgeAssignments.filter((a) => !pendingAssignments(a)),
                    state.judgeAssignments.filter((a) => !pendingAssignments(a)),
                    byId
                  ),
                ]
              : state.judgeAssignments,
            coiEnabledByEvent: flags(
              data.coiEnabledByEvent,
              state.coiEnabledByEvent,
              "upsertJudgeAssignment"
            ),
            mentorTickets: combine(data.mentorTickets, state.mentorTickets, byId),
            matchmakingProfiles: combine(
              data.matchmakingProfiles,
              state.matchmakingProfiles,
              byId
            ),
            teamJoinRequests: combine(data.teamJoinRequests, state.teamJoinRequests, byId),
            sponsorBounties: combine(data.sponsorBounties, state.sponsorBounties, byId),
            eventAlerts: combine(data.eventAlerts, state.eventAlerts, byId),
            finalizedLeaderboards: flags(
              data.finalizedLeaderboards,
              state.finalizedLeaderboards,
              "finalizeLeaderboard"
            ),
            frozenLeaderboardSnapshots: flags(
              data.frozenLeaderboards,
              state.frozenLeaderboardSnapshots,
              "finalizeLeaderboard"
            ),
            ...(Array.isArray(data.volunteers) ? { volunteers: data.volunteers } : {}),
            coupons: data.coupons || [],
            refunds: data.refunds || [],
            messages: data.messages || [],
            resultChanges: data.resultChanges || [],
            emailsOn: Boolean(data.emailsOn),
            ...(data.storedFiles ? { storedFiles: data.storedFiles } : {}),
          };
        });
      },
      mergeStudentWorkspace: (data) => {
        set((state) => {
          const pending = collectPendingIds(state.offlineWorkspaceOps as QueuedChange[]);
          const isPending = (key: string) => pending.has(key);
          const mine = new Set((data.teams || []).map((t) => t.id));
          const byId = (item: { id: string }) => item.id;
          // Records of the student's squads follow the server. Everything else stays.
          const ofSquads = <T extends { id: string; teamId: string }>(
            server: T[] | undefined,
            local: T[]
          ): T[] =>
            server
              ? combineWithServer(server, local, byId, (i) => !mine.has(i.teamId), isPending)
              : local;
          const covered = new Set((data.events || []).map((e) => e.id));
          return {
            ...(data.events
              ? {
                  events: combineWithServer(
                    withLocalOwner(data.events, state.events),
                    state.events,
                    byId,
                    () => true,
                    isPending
                  ),
                }
              : {}),
            ...(data.eventAlerts
              ? {
                  eventAlerts: [
                    ...data.eventAlerts,
                    ...state.eventAlerts.filter((a) => !covered.has(a.eventId)),
                  ],
                }
              : {}),
            teams: combineWithServer(data.teams || [], state.teams, byId, () => true, isPending),
            studentTeamIds: Array.from(new Set([...state.studentTeamIds, ...Array.from(mine)])),
            submissions: ofSquads(data.submissions, state.submissions),
            mentorTickets: ofSquads(data.mentorTickets, state.mentorTickets),
            teamJoinRequests: ofSquads(data.teamJoinRequests, state.teamJoinRequests),
            matchmakingProfiles: data.matchmakingProfiles
              ? combineWithServer(
                  data.matchmakingProfiles,
                  state.matchmakingProfiles,
                  byId,
                  () => false,
                  isPending
                )
              : state.matchmakingProfiles,
            openTeams: data.openTeams || state.openTeams,
            ...(data.storedFiles ? { storedFiles: data.storedFiles } : {}),
            ...(data.results ? { results: withResults(state.results, covered, data.results) } : {}),
          };
        });
      },
    }),
    {
      name: "festra-workspace-v5",
      storage: createJSONStorage(() => indexedDBStorage),
      partialize: (state) => {
        const { compactCertificates, templates } = normalizeCertificatesForStorage(
          state.generatedCertificates
        );
        return {
          accounts: state.accounts,
          currentUser: state.currentUser,
          currentParticipant: state.currentParticipant,
          volunteers: state.volunteers,
          selectedEventId: state.selectedEventId,
          events: state.events,
          teams: state.teams,
          submissions: state.submissions,
          rubrics: state.rubrics,
          judgeScores: state.judgeScores,
          finalizedLeaderboards: state.finalizedLeaderboards,
          frozenLeaderboardSnapshots: state.frozenLeaderboardSnapshots,
          checkpoints: state.checkpoints,
          checkpointScans: state.checkpointScans,
          offlineScanQueue: state.offlineScanQueue,
          offlineWorkspaceOps: state.offlineWorkspaceOps,
          studentTeamIds: state.studentTeamIds,
          judgeAssignments: state.judgeAssignments,
          coiEnabledByEvent: state.coiEnabledByEvent,
          mentorTickets: state.mentorTickets,
          matchmakingProfiles: state.matchmakingProfiles,
          teamJoinRequests: state.teamJoinRequests,
          sponsorBounties: state.sponsorBounties,
          eventAlerts: state.eventAlerts,
          certConfig: state.certConfig,
          customRecipients: state.customRecipients,
          compactCertificates,
          certTemplates: templates,
        };
      },
      merge: (persistedState, currentState) => {
        const persisted = (persistedState || {}) as Partial<FestraStore> & {
          compactCertificates?: CompactCertificateRecord[];
          certTemplates?: Record<string, CertificateConfig>;
        };
        const mergedCertConfig = withoutMadeUpDetails(persisted.certConfig || currentState.certConfig);
        const hydratedCerts = persisted.compactCertificates
          ? hydrateCertificatesFromStorage(
              persisted.compactCertificates,
              persisted.certTemplates,
              mergedCertConfig
            )
          : persisted.generatedCertificates || currentState.generatedCertificates;

        // Data saved by an older version: squads registered by a student on this device.
        const studentTeamIds =
          persisted.studentTeamIds ||
          (persisted.currentUser
            ? []
            : (persisted.teams || [])
                .filter((t) => t.registrationSource === "portal")
                .map((t) => t.id));

        return {
          ...currentState,
          ...persisted,
          studentTeamIds,
          viewMode: currentState.viewMode,
          activeSection: currentState.activeSection,
          certConfig: mergedCertConfig,
          generatedCertificates: hydratedCerts,
        };
      },
    }
  )
);
