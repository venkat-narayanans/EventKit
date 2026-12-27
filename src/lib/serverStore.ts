import { createHash } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import {
  CertificateVerificationRecord,
  CheckpointScan,
  Event,
  EventAlert,
  EventCheckpoint,
  Coupon,
  EmailDelivery,
  EventMessage,
  FeeOrder,
  PaymentEvent,
  Refund,
  ResultChange,
  StoredFile,
  UsedReference,
  JudgeAssignment,
  JudgeScore,
  MatchmakingProfile,
  MentorTicket,
  MilestoneSubmission,
  OpenTeamSummary,
  OrganizerAccount,
  ParticipantAccount,
  PayeeDetails,
  PortalOrg,
  PublicResult,
  PushSubscriptionRecord,
  QueuedOfflineScan,
  RegisteredTeam,
  RubricDimension,
  SponsorBounty,
  StandingRow,
  TeamJoinRequest,
  TeamMember,
  VolunteerPermission,
  VolunteerRoleId,
} from "@/types";
import { deduplicateAndMergeCheckpointScans } from "./checkpoints";
import { buildJoinedMemberFromRequest, canAcceptTeamJoinRequest } from "./matchmaking";
import {
  isValidEmail,
  stripControlChars,
} from "./security";
import {
  VOLUNTEER_ROLE_PRESETS,
  getEffectivePermissions,
  getWorkspaceOwnerId,
  isJudgeOnly,
} from "./permissions";
import { canJudgeAccessTeam } from "./judgingAccess";
import {
  hashServerPassword,
  verifyServerPassword,
  needsPasswordRehash,
  validatePasswordStrength,
} from "./serverSecurity";
import { cleanEvent, withCoverUrl } from "./eventFields";
import { stageOf } from "./eventStage";
import { newId, newTicketId } from "./ids";
import { keyedHash } from "./serverKeys";
import { buildEventStandings } from "./standings";
import {
  holdsPlace,
  MAX_FEE_RUPEES,
  mayEnter,
  ONLINE_CHARGE_PERCENT,
  paymentChange,
  paysOnline,
  readUpiReference,
  squadPrice,
  type PaymentDecision,
} from "./teamFee";
import { judgeScoreKey, submissionKey } from "./workspaceRecords";
import {
  getSupabaseAdminClient,
  runInWorkspace,
  WorkspaceConflictError,
  type WorkspaceBinding,
} from "./workspaceDb";

/** Remembers deletions, so a device with old data cannot bring a record back. */
export interface DeletedRecord {
  collection: string;
  id: string;
  at: string;
}

export interface ServerWorkspaceState {
  events: Event[];
  deletedEventIds: string[];
  deletedRecords: DeletedRecord[];
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
  rubrics: RubricDimension[];
  judgeScores: JudgeScore[];
  finalizedLeaderboards: Record<string, boolean>;
  /** Standings as they were when the organizer locked the leaderboard. */
  frozenLeaderboards: Record<string, StandingRow[]>;
  organizers: OrganizerAccount[];
  participants: ParticipantAccount[];
  certificateIndex: CertificateVerificationRecord[];
  checkpoints: EventCheckpoint[];
  checkpointScans: CheckpointScan[];
  judgeAssignments: JudgeAssignment[];
  coiEnabledByEvent: Record<string, boolean>;
  mentorTickets: MentorTicket[];
  matchmakingProfiles: MatchmakingProfile[];
  teamJoinRequests: TeamJoinRequest[];
  sponsorBounties: SponsorBounty[];
  eventAlerts: EventAlert[];
  pushSubscriptions?: PushSubscriptionRecord[];
  /** Where the money goes. Only the owner sees it, through the payments route. */
  payeeDetails: PayeeDetails[];
  feeOrders: FeeOrder[];
  /** UPI payments that already confirmed a squad. */
  usedReferences: UsedReference[];
  refunds: Refund[];
  coupons: Coupon[];
  paymentEvents: PaymentEvent[];
  messages: EventMessage[];
  deliveries: EmailDelivery[];
  resultChanges: ResultChange[];
  storedFiles: StoredFile[];
}

const EMPTY_WORKSPACE: ServerWorkspaceState = {
  events: [],
  deletedEventIds: [],
  deletedRecords: [],
  teams: [],
  submissions: [],
  rubrics: [],
  judgeScores: [],
  finalizedLeaderboards: {},
  frozenLeaderboards: {},
  organizers: [],
  participants: [],
  certificateIndex: [],
  checkpoints: [],
  checkpointScans: [],
  judgeAssignments: [],
  coiEnabledByEvent: {},
  mentorTickets: [],
  matchmakingProfiles: [],
  teamJoinRequests: [],
  sponsorBounties: [],
  eventAlerts: [],
  pushSubscriptions: [],
  payeeDetails: [],
  feeOrders: [],
  usedReferences: [],
  refunds: [],
  coupons: [],
  paymentEvents: [],
  messages: [],
  deliveries: [],
  resultChanges: [],
  storedFiles: [],
};

const globalForWorkspace = globalThis as typeof globalThis & {
  __festraServerWorkspace?: ServerWorkspaceState;
};

function normalizeWorkspacePayload(
  parsed: Partial<ServerWorkspaceState> | null | undefined
): ServerWorkspaceState {
  return {
    events: Array.isArray(parsed?.events) ? parsed.events : [],
    deletedEventIds: Array.isArray(parsed?.deletedEventIds)
      ? parsed.deletedEventIds
      : [],
    deletedRecords: Array.isArray(parsed?.deletedRecords)
      ? parsed.deletedRecords
      : [],
    teams: Array.isArray(parsed?.teams) ? parsed.teams : [],
    submissions: Array.isArray(parsed?.submissions) ? parsed.submissions : [],
    rubrics: Array.isArray(parsed?.rubrics) ? parsed.rubrics : [],
    judgeScores: Array.isArray(parsed?.judgeScores) ? parsed.judgeScores : [],
    finalizedLeaderboards:
      parsed?.finalizedLeaderboards &&
      typeof parsed.finalizedLeaderboards === "object"
        ? parsed.finalizedLeaderboards
        : {},
    frozenLeaderboards:
      parsed?.frozenLeaderboards && typeof parsed.frozenLeaderboards === "object"
        ? parsed.frozenLeaderboards
        : {},
    organizers: Array.isArray(parsed?.organizers) ? parsed.organizers : [],
    // Google and email sign-ups once got a made-up college, which then landed on their registrations.
    participants: (Array.isArray(parsed?.participants) ? parsed.participants : []).map((p) =>
      p.college === "Campus Participant" ? { ...p, college: "" } : p
    ),
    certificateIndex: Array.isArray(parsed?.certificateIndex)
      ? parsed.certificateIndex
      : [],
    checkpoints: Array.isArray(parsed?.checkpoints) ? parsed.checkpoints : [],
    checkpointScans: Array.isArray(parsed?.checkpointScans)
      ? parsed.checkpointScans
      : [],
    judgeAssignments: Array.isArray(parsed?.judgeAssignments)
      ? parsed.judgeAssignments
      : [],
    coiEnabledByEvent:
      parsed?.coiEnabledByEvent && typeof parsed.coiEnabledByEvent === "object"
        ? parsed.coiEnabledByEvent
        : {},
    mentorTickets: Array.isArray(parsed?.mentorTickets)
      ? parsed.mentorTickets
      : [],
    matchmakingProfiles: Array.isArray(parsed?.matchmakingProfiles)
      ? parsed.matchmakingProfiles
      : [],
    teamJoinRequests: Array.isArray(parsed?.teamJoinRequests)
      ? parsed.teamJoinRequests
      : [],
    sponsorBounties: Array.isArray(parsed?.sponsorBounties)
      ? parsed.sponsorBounties
      : [],
    eventAlerts: Array.isArray(parsed?.eventAlerts) ? parsed.eventAlerts : [],
    pushSubscriptions: Array.isArray(parsed?.pushSubscriptions)
      ? parsed.pushSubscriptions
      : [],
    payeeDetails: Array.isArray(parsed?.payeeDetails) ? parsed.payeeDetails : [],
    feeOrders: Array.isArray(parsed?.feeOrders) ? parsed.feeOrders : [],
    usedReferences: Array.isArray(parsed?.usedReferences) ? parsed.usedReferences : [],
    refunds: Array.isArray(parsed?.refunds) ? parsed.refunds : [],
    coupons: Array.isArray(parsed?.coupons) ? parsed.coupons : [],
    paymentEvents: Array.isArray(parsed?.paymentEvents) ? parsed.paymentEvents : [],
    messages: Array.isArray(parsed?.messages) ? parsed.messages : [],
    deliveries: Array.isArray(parsed?.deliveries) ? parsed.deliveries : [],
    resultChanges: Array.isArray(parsed?.resultChanges) ? parsed.resultChanges : [],
    storedFiles: Array.isArray(parsed?.storedFiles) ? parsed.storedFiles : [],
  };
}

function resolveStoreFilePath(): string {
  if (typeof process !== "undefined" && process.env?.VITEST) {
    return path.join(os.tmpdir(), "festra-server-store-vitest.json");
  }
  const localPath = path.join(process.cwd(), ".festra-server-store.json");
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return localPath;
  } catch {
    return path.join(os.tmpdir(), "festra-server-store.json");
  }
}

function readFromDisk(): ServerWorkspaceState {
  const filePath = resolveStoreFilePath();
  try {
    if (!fs.existsSync(filePath)) return normalizeWorkspacePayload(null);
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<ServerWorkspaceState>;
    return normalizeWorkspacePayload(parsed);
  } catch {
    return normalizeWorkspacePayload(null);
  }
}

function writeToDisk(state: ServerWorkspaceState): void {
  const filePath = resolveStoreFilePath();
  try {
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Non-fatal in read-only serverless filesystems; memory cache stays live
  }
}

export function getServerWorkspace(): ServerWorkspaceState {
  if (!globalForWorkspace.__festraServerWorkspace) {
    // With a database configured, memory starts empty and is filled by the first read.
    globalForWorkspace.__festraServerWorkspace = getSupabaseAdminClient()
      ? normalizeWorkspacePayload(null)
      : readFromDisk();
  }
  return globalForWorkspace.__festraServerWorkspace;
}

function setMemory(state: ServerWorkspaceState): void {
  globalForWorkspace.__festraServerWorkspace = state;
}

export function saveState(next: ServerWorkspaceState): ServerWorkspaceState {
  setMemory(next);
  if (!getSupabaseAdminClient()) writeToDisk(next);
  return next;
}

const dbBinding: WorkspaceBinding = {
  getState: getServerWorkspace,
  setState: setMemory,
  normalize: normalizeWorkspacePayload,
};

/**
 * Every API route reads and changes the workspace through this function.
 *
 * It loads the latest data, runs `run`, and saves what changed. The promise
 * resolves only after the database accepted the save, and rejects with
 * WorkspaceStorageError when it did not. `run` must not be async, and it may run
 * again after a conflict, so it must not send emails or have other side effects.
 */
export async function runWorkspaceTransaction<T>(
  run: () => T,
  maxAgeMs = 0
): Promise<T> {
  const client = getSupabaseAdminClient();
  if (!client) return run();
  for (let attempt = 1; ; attempt++) {
    try {
      return await runInWorkspace(client, dbBinding, run, maxAgeMs);
    } catch (err) {
      if (!(err instanceof WorkspaceConflictError) || attempt >= 4) throw err;
    }
  }
}

/** Reads accept data up to two seconds old, so polling screens stay cheap. */
export function readWorkspace<T>(run: () => T): Promise<T> {
  return runWorkspaceTransaction(run, 2000);
}

function rememberDeleted(
  current: ServerWorkspaceState,
  collection: string,
  id: string
): DeletedRecord[] {
  return [
    ...current.deletedRecords.filter(
      (r) => !(r.collection === collection && r.id === id)
    ),
    { collection, id, at: new Date().toISOString() },
  ];
}

/** True when the record was deleted after this copy of it was made. */
export function wasDeleted(
  state: ServerWorkspaceState,
  collection: string,
  id: string,
  createdAt?: string
): boolean {
  const record = state.deletedRecords.find(
    (r) => r.collection === collection && r.id === id
  );
  return Boolean(record && (!createdAt || createdAt <= record.at));
}

function normalizeMembers(team: RegisteredTeam): TeamMember[] {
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
            present: fallbackPresent,
          },
        ];

  return raw.map((m, idx) => ({
    ...m,
    id: m.id || `m-${team.id}-${idx + 1}`,
    present: m.present ?? fallbackPresent,
  }));
}

/** Squads that take up a place. Squads that never paid lose theirs after a while. */
export function countPlacesTaken(event: Event, exceptTeamId?: string): number {
  return getServerWorkspace().teams.filter(
    (t) => t.eventId === event.id && t.id !== exceptTeamId && holdsPlace(t, event)
  ).length;
}

/** True when a payment already belongs to another squad of this organiser. */
export function isReferenceTaken(ownerId: string | undefined, reference: string, teamId: string): boolean {
  const state = getServerWorkspace();
  if (state.usedReferences.some((u) => u.ownerId === ownerId && u.reference === reference && u.teamId !== teamId)) {
    return true;
  }
  const mine = new Set(state.events.filter((e) => e.ownerId === ownerId).map((e) => e.id));
  return state.teams.some((t) => t.id !== teamId && mine.has(t.eventId) && t.utrNumber === reference);
}

/** The UPI ID squads should pay. An event from before the Payments page keeps its own. */
export function getEventUpiId(eventId: string, ownerId: string | undefined): string | undefined {
  const state = getServerWorkspace();
  return (
    state.payeeDetails.find((p) => p.ownerId === ownerId)?.activeUpi ||
    state.events.find((e) => e.id === eventId)?.upiId
  );
}

/**
 * The server sets the price and the UPI ID students see, so an edited event cannot
 * send their money elsewhere. The unused fields are set to undefined on purpose:
 * the event is merged over the old copy.
 */
export function withServerFee(event: Event, ownerId: string | undefined): Event {
  if (!paysOnline(event)) {
    return {
      ...event,
      feeMethod: undefined,
      feeReceives: undefined,
      upiId: event.isPaid ? getEventUpiId(event.id, ownerId) : undefined,
    };
  }
  const receives = Math.min(MAX_FEE_RUPEES, Math.max(1, Math.round(Number(event.feeReceives)) || 1));
  return {
    ...event,
    feeReceives: receives,
    ticketPrice: squadPrice(receives, ONLINE_CHARGE_PERCENT),
    upiId: undefined,
  };
}

function recalculateEventTeamCounts(
  events: Event[],
  teams: RegisteredTeam[]
): Event[] {
  const eventOf = new Map(events.map((e) => [e.id, e]));
  const counts = new Map<string, number>();
  for (const t of teams) {
    if (!holdsPlace(t, eventOf.get(t.eventId))) continue;
    counts.set(t.eventId, (counts.get(t.eventId) || 0) + 1);
  }
  return events.map((ev) => ({
    ...ev,
    currentTeamsCount: counts.get(ev.id) ?? 0,
  }));
}

/**
 * The public id of the organisation that runs an event. It is printed on posters,
 * so it must never change: it depends only on the organizer account's id. An event
 * without an owner is an organisation of its own.
 */
export function getEventOrgId(event: Pick<Event, "id" | "ownerId">): string {
  return createHash("sha256")
    .update(`festra-org:${event.ownerId || `event:${event.id}`}`)
    .digest("hex")
    .slice(0, 12);
}

function toPublicEvents(events: Event[]): Event[] {
  return recalculateEventTeamCounts(events, getServerWorkspace().teams).map((event) => {
    const { ownerId: _ownerId, pauseReason: _reason, ...publicEvent } = event;
    // Only squads of the event get the link to an online event, in getStudentWorkspaceSnapshot.
    return { ...withCoverUrl(publicEvent), onlineLink: undefined, orgId: getEventOrgId(event) };
  });
}

/** Students see nothing of an organiser that the site's admins have not approved. */
export function isOwnerApproved(ownerId: string | undefined): boolean {
  const owner = getServerWorkspace().organizers.find((o) => o.id === ownerId);
  return !owner?.approval || owner.approval === "approved";
}

/** Events that students may find through a poster. */
export const isPublic = (event: Event): boolean => !["draft", "archived"].includes(stageOf(event)) && isOwnerApproved(event.ownerId);

/** The newest alerts of these events, at most 25 each. */
function getPublicAlerts(eventIds: Set<string>): EventAlert[] {
  const perEvent = new Map<string, number>();
  return getServerWorkspace().eventAlerts.filter((a) => {
    if (!eventIds.has(a.eventId)) return false;
    const count = (perEvent.get(a.eventId) || 0) + 1;
    perEvent.set(a.eventId, count);
    return count <= 25;
  });
}

export interface PortalSnapshot {
  org: PortalOrg | null;
  events: Event[];
  sponsorBounties: SponsorBounty[];
  eventAlerts: EventAlert[];
  /** Only of events whose organiser has published them. */
  results: Record<string, PublicResult[]>;
}

/** Published results, without judges, marks per judge or feedback. Nothing before publishing. */
function getPublicResults(events: Event[]): Record<string, PublicResult[]> {
  const { frozenLeaderboards } = getServerWorkspace();
  return Object.fromEntries(
    events
      .filter((e) => e.resultsPublishedAt && frozenLeaderboards[e.id])
      .map((e) => [
        e.id,
        frozenLeaderboards[e.id].map((row) => ({
          rank: row.rank,
          teamName: row.teamName,
          collegeName: row.collegeName,
          projectTitle: row.projectTitle,
          score: row.normalized,
        })),
      ])
  );
}

/**
 * What a student sees after scanning a poster: every event of the organisation
 * behind that code, and nothing of any other. No owner ids or contact details.
 */
export function getPortalSnapshot(scope: {
  eventId?: string | null;
  orgId?: string | null;
}): PortalSnapshot {
  const state = getServerWorkspace();
  const scanned = scope.eventId ? state.events.find((e) => e.id === scope.eventId) : undefined;
  const orgId = scope.eventId ? scanned && getEventOrgId(scanned) : scope.orgId;
  const own = orgId ? state.events.filter((e) => getEventOrgId(e) === orgId && isPublic(e)) : [];
  if (!orgId || own.length === 0) {
    return { org: null, events: [], sponsorBounties: [], eventAlerts: [], results: {} };
  }
  const owner = state.organizers.find((o) => o.id === own[0].ownerId);
  const ids = new Set(own.map((e) => e.id));
  return {
    // "Organiser" is the placeholder for an account that has not finished its setup.
    org: { id: orgId, name: owner && owner.institution !== "Organiser" ? owner.institution : "" },
    events: toPublicEvents(own),
    sponsorBounties: state.sponsorBounties
      .filter((b) => ids.has(b.eventId))
      .map(({ contactEmail: _email, ...b }) => b),
    eventAlerts: getPublicAlerts(ids),
    results: getPublicResults(own),
  };
}

export interface OrganizerWorkspaceSnapshot {
  events: Event[];
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
  rubrics: RubricDimension[];
  judgeScores: JudgeScore[];
  finalizedLeaderboards: Record<string, boolean>;
  frozenLeaderboards: Record<string, StandingRow[]>;
  checkpoints: EventCheckpoint[];
  checkpointScans: CheckpointScan[];
  judgeAssignments: JudgeAssignment[];
  coiEnabledByEvent: Record<string, boolean>;
  mentorTickets: MentorTicket[];
  matchmakingProfiles: MatchmakingProfile[];
  teamJoinRequests: TeamJoinRequest[];
  sponsorBounties: SponsorBounty[];
  eventAlerts: EventAlert[];
  volunteers?: Array<Omit<OrganizerAccount, "password">>;
  coupons?: Coupon[];
  refunds?: Refund[];
  storedFiles?: StoredFile[];
  messages?: SentMessage[];
  resultChanges?: ResultChange[];
}

/** A message with how many of its emails left, and how many did not. */
export type SentMessage = EventMessage & { counts: Record<EmailDelivery["status"], number> };

function withCounts(messages: EventMessage[]): SentMessage[] {
  const counts = new Map(messages.map((m) => [m.id, { waiting: 0, sent: 0, failed: 0, held: 0 }]));
  for (const d of getServerWorkspace().deliveries) {
    const own = counts.get(d.messageId || "");
    if (own) own[d.status] += 1;
  }
  return messages.map((m) => ({ ...m, counts: counts.get(m.id)! }));
}

/** What a judge may know about a squad: enough to score it, and no way to contact or pass as it. */
function forJudge(team: RegisteredTeam): RegisteredTeam {
  return {
    id: team.id,
    eventId: team.eventId,
    teamName: team.teamName,
    leaderName: team.leaderName,
    leaderEmail: "",
    collegeName: team.collegeName,
    members: team.members.map((m) => ({ id: m.id, name: m.name, email: "", college: m.college, role: m.role })),
    ticketId: "",
    paymentStatus: "free",
    registeredAt: team.registeredAt,
    checkedIn: team.checkedIn,
  };
}

/** Cuts a judge's copy down to their own squads and marks. Final results are open to them. */
function limitToJudge(judge: OrganizerAccount, all: OrganizerWorkspaceSnapshot): OrganizerWorkspaceSnapshot {
  const isFinal = (eventId: string) => Boolean(all.finalizedLeaderboards[eventId]);
  const mine = new Set(
    all.teams
      .filter(
        (team) =>
          canJudgeAccessTeam({ user: judge, eventId: team.eventId, team, assignments: all.judgeAssignments, isCollegeChecked: all.coiEnabledByEvent[team.eventId] }).allowed
      )
      .map((team) => team.id)
  );
  const own = judge.name.trim().toLowerCase();
  const isMine = (s: JudgeScore) => (s.judgeId ? s.judgeId === judge.id : s.judgeName.trim().toLowerCase() === own);
  const perms = getEffectivePermissions(judge);
  // The same person may also work at the gate, where every squad must be known.
  const worksAtDesk = (["gate_scanner", "on_spot_register", "name_list"] as const).some((p) => perms.has(p));
  return {
    ...all,
    teams: worksAtDesk ? all.teams : all.teams.filter((t) => mine.has(t.id) || isFinal(t.eventId)).map(forJudge),
    submissions: all.submissions.filter((s) => mine.has(s.teamId)),
    storedFiles: all.storedFiles?.filter((f) => mine.has(f.teamId)),
    judgeScores: all.judgeScores
      .filter((s) => isFinal(s.eventId) || isMine(s))
      .map((s) => (isMine(s) ? s : { ...s, feedback: undefined })),
    frozenLeaderboards: Object.fromEntries(
      Object.entries(all.frozenLeaderboards)
        .filter(([eventId]) => isFinal(eventId))
        .map(([eventId, rows]) => [eventId, rows.map((row) => ({ ...row, feedback: "", parts: undefined }))])
    ),
    judgeAssignments: worksAtDesk
      ? all.judgeAssignments
      : all.judgeAssignments.filter((a) => mine.has(a.teamId) && a.judgeId === judge.id),
  };
}

/** Everything one signed-in organizer or volunteer may see, and nothing else. */
export function getOrganizerWorkspaceSnapshot(
  organizerId: string
): OrganizerWorkspaceSnapshot {
  const state = getServerWorkspace();
  const caller = state.organizers.find((o) => o.id === organizerId);
  const isVolunteer = caller?.accountRole === "volunteer";
  const canSee = Boolean(caller) && !(isVolunteer && caller?.active === false);
  const ownerId = caller ? getWorkspaceOwnerId(caller) : undefined;
  const assigned =
    isVolunteer && caller?.assignedEventIds?.length
      ? new Set(caller.assignedEventIds)
      : null;

  const canMakeCertificates =
    !isVolunteer || getEffectivePermissions(caller).has("certificates") || getEffectivePermissions(caller).has("leaderboard");
  const events = canSee
    ? recalculateEventTeamCounts(state.events, state.teams).filter(
        (e) => e.ownerId === ownerId && (!assigned || assigned.has(e.id))
      ).map((e) => ({ ...withCoverUrl(e),
        orgId: getEventOrgId(e),
        ...(canMakeCertificates ? { certificateSeed: keyedHash("certificates", e.id).slice(0, 32) } : {}),
        ...(isOwnerApproved(e.ownerId) ? {} : { isHidden: true }),
      }))
    : [];
  const eventIds = new Set(events.map((e) => e.id));
  const inScope = <T extends { eventId: string }>(items: T[]): T[] =>
    items.filter((item) => eventIds.has(item.eventId));
  const flagsInScope = <T>(flags: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(flags).filter(([id]) => eventIds.has(id)));

  const perms = getEffectivePermissions(caller);
  const may = (...list: VolunteerPermission[]) =>
    !isVolunteer || list.some((p) => perms.has(p));

  const canReadTeams = may(
    "gate_scanner",
    "on_spot_register",
    "name_list",
    "manage_events",
    "submissions",
    "judging",
    "leaderboard",
    "certificates",
    "naac_dossier"
  );
  const canReadSubmissions = may(
    "submissions",
    "judging",
    "leaderboard",
    "certificates",
    "naac_dossier",
    "manage_events"
  );
  const canReadJudging = may(
    "judging",
    "leaderboard",
    "certificates",
    "naac_dossier",
    "manage_events"
  );
  const canReadCommunity = may("manage_events");

  const snapshot: OrganizerWorkspaceSnapshot = {
    events,
    teams: canReadTeams ? inScope(state.teams) : [],
    submissions: canReadSubmissions ? inScope(state.submissions).filter((s) => !s.isDraft) : [],
    rubrics: canReadJudging ? inScope(state.rubrics) : [],
    judgeScores: canReadJudging
      ? inScope(state.judgeScores).map((s) => (s.judgeId === caller?.id ? s : { ...s, privateNotes: undefined }))
      : [],
    finalizedLeaderboards: canReadJudging
      ? flagsInScope(state.finalizedLeaderboards)
      : {},
    frozenLeaderboards: canReadJudging ? flagsInScope(state.frozenLeaderboards) : {},
    checkpoints: inScope(state.checkpoints),
    checkpointScans: canReadTeams ? inScope(state.checkpointScans) : [],
    judgeAssignments: canReadJudging ? inScope(state.judgeAssignments) : [],
    coiEnabledByEvent: flagsInScope(state.coiEnabledByEvent),
    mentorTickets: may("mentor_queue", "manage_events") ? inScope(state.mentorTickets) : [],
    matchmakingProfiles: canReadCommunity ? inScope(state.matchmakingProfiles) : [],
    teamJoinRequests: canReadCommunity ? inScope(state.teamJoinRequests) : [],
    sponsorBounties: inScope(state.sponsorBounties),
    eventAlerts: inScope(state.eventAlerts),
    ...(canReadSubmissions ? { storedFiles: inScope(state.storedFiles) } : {}),
    ...(may("manage_events")
      ? { coupons: inScope(state.coupons), messages: withCounts(inScope(state.messages)), resultChanges: inScope(state.resultChanges) }
      : {}),
    ...(caller && !isVolunteer
      ? { volunteers: listServerVolunteers(caller.id), refunds: state.refunds.filter((r) => r.ownerId === caller.id) }
      : {}),
  };
  return caller && isJudgeOnly(caller) ? limitToJudge(caller, snapshot) : snapshot;
}

export function participantOwnsTeam(
  team: RegisteredTeam,
  participant: { id: string; email: string } | null
): boolean {
  if (!participant) return false;
  const email = participant.email.trim().toLowerCase();
  return (
    team.participantId === participant.id ||
    team.leaderEmail.trim().toLowerCase() === email ||
    (team.members || []).some((m) => (m.email || "").trim().toLowerCase() === email)
  );
}

/**
 * A long random pass number proves that someone holds the pass. The old
 * four-digit numbers can be guessed, so they do not count as proof.
 */
export function ticketProvesTeam(team: RegisteredTeam, ticketId?: string): boolean {
  const given = (ticketId || "").trim().toUpperCase();
  return given.length >= 15 && given === team.ticketId.toUpperCase();
}

export interface StudentWorkspaceSnapshot {
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
  mentorTickets: MentorTicket[];
  matchmakingProfiles: MatchmakingProfile[];
  teamJoinRequests: TeamJoinRequest[];
  openTeams: OpenTeamSummary[];
  /** The events of their squads, whichever organisation runs them. */
  events: Event[];
  eventAlerts: EventAlert[];
  results: Record<string, PublicResult[]>;
  /** Names of the squads' own files. Opening one needs a fresh link from /api/files. */
  storedFiles: StoredFile[];
}

/**
 * What one student may see: their own squads and those squads' events, plus the
 * matchmaking board. With an orgId, the board covers only that organisation.
 */
export function getStudentWorkspaceSnapshot(
  participant: { id: string; email: string } | null,
  passes: Array<{ teamId?: string; ticketId?: string }> = [],
  orgId?: string
): StudentWorkspaceSnapshot {
  const state = getServerWorkspace();
  const proof = new Map(passes.map((p) => [p.teamId, p.ticketId]));
  const teams = state.teams.filter(
    (t) => participantOwnsTeam(t, participant) || ticketProvesTeam(t, proof.get(t.id))
  );
  const teamIds = new Set(teams.map((t) => t.id));
  const email = participant?.email.trim().toLowerCase();
  const known = Boolean(participant) || teams.length > 0;
  const squadEventIds = new Set(teams.map((t) => t.eventId));
  const events = new Map(
    state.events
      .filter((e) => orgId === undefined || squadEventIds.has(e.id) || getEventOrgId(e) === orgId)
      .map((e) => [e.id, e])
  );

  return {
    // Who confirmed a payment is only for the organiser.
    teams: teams.map(({ paymentConfirmed: _by, ...t }) => t),
    events: toPublicEvents(state.events.filter((e) => squadEventIds.has(e.id))).map((e) => ({
      ...e,
      onlineLink: teams.some((t) => t.eventId === e.id && mayEnter(t)) ? state.events.find((x) => x.id === e.id)?.onlineLink : undefined,
    })),
    eventAlerts: getPublicAlerts(squadEventIds),
    results: getPublicResults(state.events.filter((e) => squadEventIds.has(e.id))),
    storedFiles: state.storedFiles.filter((f) => teamIds.has(f.teamId)),
    submissions: state.submissions.filter((s) => teamIds.has(s.teamId)),
    mentorTickets: state.mentorTickets.filter((t) => teamIds.has(t.teamId)),
    matchmakingProfiles: known
      ? state.matchmakingProfiles
          .filter((p) => events.has(p.eventId))
          .filter((p) => p.lookingForTeam || p.email.toLowerCase() === email)
          .map((p) =>
            p.email.toLowerCase() === email
              ? p
              : { ...p, email: "", participantId: undefined }
          )
      : [],
    teamJoinRequests: state.teamJoinRequests.filter(
      (r) => teamIds.has(r.teamId) || r.applicantEmail.toLowerCase() === email
    ),
    openTeams: known
      ? state.teams.flatMap((t) => {
          const event = events.get(t.eventId);
          const memberCount = Math.max(1, t.members?.length || 0);
          if (!event || memberCount >= Math.max(1, event.teamSizeMax || 4)) return [];
          return [
            {
              id: t.id,
              eventId: t.eventId,
              teamName: t.teamName,
              collegeName: t.collegeName,
              memberCount,
            },
          ];
        })
      : [],
  };
}

export function upsertServerEvent(event: Event): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.events.some((e) => e.id === event.id);
  const nextEvents = exists
    ? current.events.map((e) => (e.id === event.id ? { ...e, ...event } : e))
    : [event, ...current.events];

  return saveState({ ...current, events: nextEvents });
}

export function deleteServerEvent(eventId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  const deletedSet = new Set(current.deletedEventIds);
  deletedSet.add(eventId);
  return saveState({
    ...current,
    events: current.events.filter((e) => e.id !== eventId),
    deletedEventIds: Array.from(deletedSet),
  });
}

export function registerServerTeam(team: RegisteredTeam): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.teams.some((t) => t.id === team.id);
  return saveState({
    ...current,
    teams: exists
      ? current.teams.map((t) => (t.id === team.id ? { ...t, ...team } : t))
      : [team, ...current.teams],
  });
}

export function removeServerTeam(teamId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    teams: current.teams.filter((t) => t.id !== teamId),
    deletedRecords: rememberDeleted(current, "teams", teamId),
  });
}

export function setServerPaymentStatus(
  teamId: string,
  decision: PaymentDecision,
  confirmedBy: string
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const at = new Date().toISOString();
  const team = current.teams.find((t) => t.id === teamId);
  const ownerId = current.events.find((e) => e.id === team?.eventId)?.ownerId;
  const reference = readUpiReference(team?.utrNumber || "");
  const others = current.usedReferences.filter(
    (u) => !(u.teamId === teamId && u.ownerId === ownerId && u.reference === reference)
  );
  return saveState({
    ...current,
    teams: current.teams.map((t) =>
      t.id === teamId
        ? {
            ...t,
            ...paymentChange(decision),
            ...(decision === "verified" ? { paymentConfirmed: { by: "person" as const, name: confirmedBy, at } } : {}),
          }
        : t
    ),
    usedReferences:
      decision === "verified" && ownerId && reference
        ? [{ ownerId, reference, teamId, at }, ...others]
        : decision === "not_received"
        ? others
        : current.usedReferences,
  });
}

export function checkInServerTeamMembers(
  teamId: string,
  presentMemberIds?: string[]
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const now = new Date().toISOString();
  const nextTeams = current.teams.map((t) => {
    if (t.id !== teamId) return t;
    const members = normalizeMembers(t).map((m) => {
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
  });

  return saveState({
    ...current,
    teams: nextTeams,
  });
}

/** Sets presence to an exact value, so sending the same request twice is harmless. */
export function setServerMemberPresence(
  teamId: string,
  memberId: string,
  present: boolean
): ServerWorkspaceState {
  const team = getServerWorkspace().teams.find((t) => t.id === teamId);
  if (!team) return getServerWorkspace();
  const ids = new Set(
    normalizeMembers(team)
      .filter((m) => m.present)
      .map((m) => m.id)
  );
  if (present) ids.add(memberId);
  else ids.delete(memberId);
  return checkInServerTeamMembers(teamId, Array.from(ids));
}

export function isServerMemberPresent(team: RegisteredTeam, memberId: string): boolean {
  return Boolean(normalizeMembers(team).find((m) => m.id === memberId)?.present);
}

export function submitServerMilestone(
  sub: MilestoneSubmission
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const key = submissionKey(sub);
  // Handing in replaces the draft too.
  const draft = submissionKey({ ...sub, isDraft: true });
  return saveState({
    ...current,
    submissions: [sub, ...current.submissions.filter((s) => submissionKey(s) !== key && submissionKey(s) !== draft)],
  });
}

export function upsertServerRubric(rubric: RubricDimension): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.rubrics.some((r) => r.id === rubric.id);
  const nextRubrics = exists
    ? current.rubrics.map((r) => (r.id === rubric.id ? { ...r, ...rubric } : r))
    : [...current.rubrics, rubric];
  return saveState({
    ...current,
    rubrics: nextRubrics,
  });
}

export function deleteServerRubric(rubricId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    deletedRecords: rememberDeleted(current, "rubrics", rubricId),
    rubrics: current.rubrics.filter((r) => r.id !== rubricId),
  });
}

export function submitServerJudgeScore(score: JudgeScore): ServerWorkspaceState {
  const current = getServerWorkspace();
  const key = judgeScoreKey(score);
  // The same judge's score from before accounts were saved with it.
  const older = score.judgeId ? judgeScoreKey({ ...score, judgeId: undefined }) : key;
  return saveState({
    ...current,
    judgeScores: [
      score,
      ...current.judgeScores.filter((s) => judgeScoreKey(s) !== key && judgeScoreKey(s) !== older),
    ],
  });
}

/** Locks or unlocks the results. Locking stores the standings for every device. */
export function setServerLeaderboardFinalized(
  eventId: string,
  finalized: boolean,
  changedBy = ""
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const frozen = { ...current.frozenLeaderboards };
  if (!finalized) {
    delete frozen[eventId];
  } else if (!frozen[eventId]) {
    const standings = buildEventStandings(eventId, current);
    if (standings.length > 0) frozen[eventId] = standings;
  }
  const isPublished = current.events.some((e) => e.id === eventId && e.resultsPublishedAt);
  return saveState({
    ...current,
    // Results that are being changed must not stay in public.
    ...(!finalized && isPublished
      ? {
          events: current.events.map((e) => (e.id === eventId ? { ...e, resultsPublishedAt: undefined } : e)),
          resultChanges: [
            {
              id: newId("res"),
              eventId,
              at: new Date().toISOString(),
              by: changedBy,
              what: "hidden" as const,
              before: current.frozenLeaderboards[eventId],
            },
            ...current.resultChanges,
          ],
        }
      : {}),
    finalizedLeaderboards: { ...current.finalizedLeaderboards, [eventId]: finalized },
    frozenLeaderboards: frozen,
  });
}

export interface ClientWorkspacePayload {
  events?: Event[];
  teams?: RegisteredTeam[];
  submissions?: MilestoneSubmission[];
  rubrics?: RubricDimension[];
  judgeScores?: JudgeScore[];
  finalizedLeaderboards?: Record<string, boolean>;
  checkpoints?: EventCheckpoint[];
  checkpointScans?: CheckpointScan[];
  judgeAssignments?: JudgeAssignment[];
  coiEnabledByEvent?: Record<string, boolean>;
  mentorTickets?: MentorTicket[];
  sponsorBounties?: SponsorBounty[];
  eventAlerts?: EventAlert[];
}

/**
 * Adds records that only a device has, for example after working offline or
 * from before the server stored them. It never changes or restores a record that
 * the server knows about, except for a newer edit of an event.
 */
export function mergeClientWorkspace(
  payload: ClientWorkspacePayload,
  ownerId: string,
  allowedEventIds?: string[],
  isVolunteer = false
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const deletedEvents = new Set(current.deletedEventIds);
  const allowed = allowedEventIds?.length ? new Set(allowedEventIds) : null;

  const events = [...current.events];
  for (const incoming of payload.events || []) {
    if (!incoming?.id || !incoming.title || deletedEvents.has(incoming.id)) continue;
    if (allowed && !allowed.has(incoming.id)) continue;
    const index = events.findIndex((e) => e.id === incoming.id);
    if (index === -1) {
      if (!allowed) events.unshift({ ...withServerFee(cleanEvent(incoming), ownerId), ownerId });
    } else if (
      events[index].ownerId === ownerId &&
      incoming.updatedAt &&
      incoming.updatedAt > (events[index].updatedAt || "")
    ) {
      events[index] = { ...events[index], ...withServerFee(cleanEvent(incoming, events[index]), ownerId), ownerId };
    }
  }

  const mine = new Set(
    events
      .filter((e) => e.ownerId === ownerId && (!allowed || allowed.has(e.id)))
      .map((e) => e.id)
  );
  const addMissing = <T extends { eventId: string }>(
    collection: string,
    existing: T[],
    incoming: T[] | undefined,
    key: (item: T) => string,
    createdAt?: (item: T) => string | undefined
  ): T[] => {
    const known = new Set(existing.map(key));
    const added = (incoming || []).filter((item) => {
      if (!item || !mine.has(item.eventId) || !key(item) || known.has(key(item))) return false;
      if (wasDeleted(current, collection, key(item), createdAt?.(item))) return false;
      known.add(key(item));
      return true;
    });
    return added.length > 0 ? [...added, ...existing] : existing;
  };
  const addFlags = (
    existing: Record<string, boolean>,
    incoming?: Record<string, boolean>
  ): Record<string, boolean> => {
    const added = Object.entries(incoming || {}).filter(
      ([id, value]) => mine.has(id) && !(id in existing) && typeof value === "boolean"
    );
    return added.length > 0 ? { ...existing, ...Object.fromEntries(added) } : existing;
  };

  const usedTickets = new Set(current.teams.map((t) => t.ticketId.toUpperCase()));
  const newTeams = (payload.teams || []).map((t) => {
    if (!t?.id || !t.ticketId || current.teams.some((own) => own.id === t.id)) return t;
    const ticketId = usedTickets.has(t.ticketId.toUpperCase()) ? newTicketId() : t.ticketId;
    usedTickets.add(ticketId.toUpperCase());
    // An unpaid squad cannot get in by arriving in a volunteer's saved copy.
    const isUnproven = isVolunteer && events.some((e) => e.id === t.eventId && e.isPaid);
    return isUnproven
      ? {
          ...t,
          ticketId,
          paymentStatus: "pending" as const,
          paymentConfirmed: undefined,
          checkedIn: false,
          checkedInAt: undefined,
          members: (t.members || []).map((m) => ({ ...m, present: false, checkedInAt: undefined })),
        }
      : { ...t, ticketId };
  });
  const teams = addMissing("teams", current.teams, newTeams, (t) => t.id);
  const teamEvent = new Map(teams.map((t) => [t.id, t.eventId]));
  const ofKnownTeam = <T extends { teamId: string; eventId: string }>(items?: T[]) =>
    (items || []).filter((i) => i && teamEvent.get(i.teamId) === i.eventId);

  return saveState({
    ...current,
    events,
    teams,
    submissions: addMissing(
      "submissions",
      current.submissions,
      ofKnownTeam(payload.submissions),
      submissionKey
    ),
    rubrics: addMissing("rubrics", current.rubrics, payload.rubrics, (r) => r.id),
    judgeScores: addMissing(
      "judgeScores",
      current.judgeScores,
      ofKnownTeam(payload.judgeScores),
      judgeScoreKey
    ),
    finalizedLeaderboards: addFlags(
      current.finalizedLeaderboards,
      payload.finalizedLeaderboards
    ),
    checkpoints: addMissing(
      "checkpoints",
      current.checkpoints,
      payload.checkpoints,
      (c) => c.id,
      (c) => c.createdAt
    ),
    checkpointScans: deduplicateAndMergeCheckpointScans(
      current.checkpointScans,
      ofKnownTeam(payload.checkpointScans).filter((s) => teams.some((t) => t.id === s.teamId && mayEnter(t))),
      current.checkpoints
    ).merged,
    judgeAssignments: addMissing(
      "judgeAssignments",
      current.judgeAssignments,
      ofKnownTeam(payload.judgeAssignments).filter(
        (a) => !current.judgeAssignments.some((own) => own.eventId === a.eventId)
      ),
      (a) => a.id
    ),
    coiEnabledByEvent: addFlags(current.coiEnabledByEvent, payload.coiEnabledByEvent),
    mentorTickets: addMissing(
      "mentorTickets",
      current.mentorTickets,
      ofKnownTeam(payload.mentorTickets),
      (t) => t.id
    ),
    sponsorBounties: addMissing(
      "sponsorBounties",
      current.sponsorBounties,
      payload.sponsorBounties,
      (b) => b.id,
      (b) => b.createdAt
    ),
    eventAlerts: addMissing(
      "eventAlerts",
      current.eventAlerts,
      payload.eventAlerts,
      (a) => a.id
    ),
  });
}

export function getParticipantWorkspaceSnapshot(
  participantId: string,
  email: string
): { teams: RegisteredTeam[]; submissions: MilestoneSubmission[] } {
  const { teams, submissions } = getStudentWorkspaceSnapshot({ id: participantId, email });
  return { teams, submissions };
}

/** Both must match. An email alone never opens an account. */
export function getServerParticipantByIdentity(identity: {
  participantId: string;
  email: string;
}): Omit<ParticipantAccount, "password"> | null {
  const email = identity.email.trim().toLowerCase();
  const match = getServerWorkspace().participants.find(
    (p) => p.id === identity.participantId && p.email.toLowerCase() === email
  );
  if (!match) return null;
  return sanitizeParticipant(match);
}

/** The account without its password or its private sign-in history. */
export function sanitizeParticipant(
  account: ParticipantAccount
): Omit<ParticipantAccount, "password"> {
  const { password, sessionsValidFrom: _from, changes: _changes, emailProven: _proven, ...safe } = account;
  return { ...safe, passwordConfigured: Boolean(account.passwordConfigured ?? password) };
}

export function registerServerParticipant(data: {
  email: string;
  password: string;
  name: string;
  college: string;
}):
  | {
      ok: true;
      participant: Omit<ParticipantAccount, "password">;
      teams: RegisteredTeam[];
      submissions: MilestoneSubmission[];
    }
  | { ok: false; error: string } {
  const normalizedEmail = data.email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  const pwCheck = validatePasswordStrength(data.password, normalizedEmail);
  if (!pwCheck.valid) {
    return { ok: false, error: pwCheck.error || "Invalid password." };
  }
  const cleanName = stripControlChars(data.name, 120).trim();
  const cleanCollege = stripControlChars(data.college, 160).trim();
  if (!cleanName || !cleanCollege) {
    return { ok: false, error: "Name and institution are required." };
  }

  const current = getServerWorkspace();
  const exists = current.participants.some(
    (p) => p.email.toLowerCase() === normalizedEmail
  );
  if (exists) {
    return {
      ok: false,
      error: "A participant account with this email already exists. Please log in instead.",
    };
  }

  const account: ParticipantAccount = {
    id: newId("part"),
    email: normalizedEmail,
    password: hashServerPassword(data.password),
    name: cleanName,
    college: cleanCollege,
    authProvider: "email",
    passwordConfigured: true,
    createdAt: new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      participants: [...current.participants, account],
    }
  );

  const ws = getParticipantWorkspaceSnapshot(account.id, account.email);
  return {
    ok: true,
    participant: sanitizeParticipant(account),
    teams: ws.teams,
    submissions: ws.submissions,
  };
}

/** One answer for every failed login, so nobody can learn which addresses have an account. */
const WRONG_LOGIN =
  "Wrong email or password. If you joined with Google, use 'Continue with Google'.";

/** Takes the same time for an unknown address as for a wrong password. */
function passwordMatches<T extends { password: string }>(
  account: T | undefined,
  password: string
): account is T {
  if (account?.password) return verifyServerPassword(password, account.password);
  hashServerPassword(password);
  return false;
}

export function loginServerParticipant(
  email: string,
  password: string
):
  | {
      ok: true;
      participant: Omit<ParticipantAccount, "password">;
      teams: RegisteredTeam[];
      submissions: MilestoneSubmission[];
    }
  | { ok: false; error: string } {
  const normalizedEmail = email.trim().toLowerCase();
  const current = getServerWorkspace();
  const match = current.participants.find(
    (p) => p.email.toLowerCase() === normalizedEmail
  );
  if (!passwordMatches(match, password)) return { ok: false, error: WRONG_LOGIN };

  let effectiveMatch = match;
  if (needsPasswordRehash(match.password) || !match.passwordConfigured) {
    effectiveMatch = {
      ...match,
      password: needsPasswordRehash(match.password)
        ? hashServerPassword(password)
        : match.password,
      passwordConfigured: true,
    };
    saveState(
      {
        ...current,
        participants: current.participants.map((p) =>
          p.id === match.id ? effectiveMatch : p
        ),
      }
    );
  }

  const ws = getParticipantWorkspaceSnapshot(effectiveMatch.id, effectiveMatch.email);
  return {
    ok: true,
    participant: sanitizeParticipant(effectiveMatch),
    teams: ws.teams,
    submissions: ws.submissions,
  };
}

export function upsertServerCertificateIndex(
  records: CertificateVerificationRecord[]
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const map = new Map<string, CertificateVerificationRecord>();
  for (const item of current.certificateIndex) {
    map.set(item.certificateCode.toUpperCase(), item);
  }
  for (const rec of records) {
    if (!rec?.certificateCode) continue;
    map.set(rec.certificateCode.toUpperCase(), rec);
  }
  return saveState({
    ...current,
    certificateIndex: Array.from(map.values()),
  });
}

/** All that a stranger with the number learns about a certificate. */
export interface PublicCertificate {
  certificateCode: string;
  name: string;
  event: string;
  role: string;
  date: string;
  type: CertificateVerificationRecord["batchType"];
  isRevoked: boolean;
}
export function getPublicCertificate(code: string): PublicCertificate | null {
  const cert = lookupServerCertificateByCode(code);
  return (
    cert && {
      certificateCode: cert.certificateCode,
      name: cert.recipientName,
      event: cert.eventTitle,
      role: cert.leaderboardPlace || cert.awardRole,
      date: cert.issueDate,
      type: cert.batchType,
      isRevoked: Boolean(cert.revokedAt),
    }
  );
}

export function lookupServerCertificateByCode(
  code: string
): CertificateVerificationRecord | null {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) return null;
  const current = getServerWorkspace();
  return (
    current.certificateIndex.find(
      (c) => c.certificateCode.toUpperCase() === normalized
    ) || null
  );
}

export function sanitizeOrganizer(
  org: OrganizerAccount
): Omit<OrganizerAccount, "password"> {
  const { password, sessionsValidFrom: _from, changes: _changes, emailProven: _proven, ...rest } = org;
  return {
    ...rest,
    passwordConfigured: Boolean(org.passwordConfigured ?? password),
  };
}

/**
 * When an id and an email are both given, they must belong to the same account.
 * An id alone never outranks the email of the signed-in person.
 */
function findOrganizer(
  state: ServerWorkspaceState,
  organizerId?: string,
  email?: string
): OrganizerAccount | undefined {
  if (!email) {
    return organizerId ? state.organizers.find((a) => a.id === organizerId) : undefined;
  }
  const sameEmail = state.organizers.filter((a) => a.email.toLowerCase() === email);
  return sameEmail.find((a) => a.id === organizerId) || sameEmail[0];
}

/** Both must match. An email alone never opens an account. */
export function getServerOrganizerByIdentity(identity: {
  organizerId: string;
  email: string;
}): Omit<OrganizerAccount, "password"> | null {
  const email = identity.email.trim().toLowerCase();
  const match = getServerWorkspace().organizers.find(
    (a) => a.id === identity.organizerId && a.email.toLowerCase() === email
  );
  return match ? sanitizeOrganizer(match) : null;
}

export function registerServerOrganizer(data: {
  email: string;
  password: string;
  name: string;
  institution: string;
}):
  | {
      ok: true;
      organizer: Omit<OrganizerAccount, "password">;
    }
  | { ok: false; error: string } {
  const normalizedEmail = data.email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  const pwCheck = validatePasswordStrength(data.password, normalizedEmail);
  if (!pwCheck.valid) {
    return { ok: false, error: pwCheck.error || "Invalid password." };
  }
  const cleanName = stripControlChars(data.name, 120).trim();
  const cleanInstitution = stripControlChars(data.institution, 160).trim();
  if (!cleanName || !cleanInstitution) {
    return { ok: false, error: "Name and institution are required." };
  }

  const current = getServerWorkspace();
  const existing = current.organizers.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );
  if (existing) {
    return {
      ok: false,
      error: "An account with this email already exists. Please log in instead.",
    };
  }

  const account: OrganizerAccount = {
    id: newId("acc"),
    email: normalizedEmail,
    password: hashServerPassword(data.password),
    name: cleanName,
    institution: cleanInstitution,
    plan: "pro",
    subscriptionStatus: "verified",
    authProvider: "email",
    passwordConfigured: true,
    createdAt: new Date().toISOString(),
    approval: "waiting",
  };

  saveState(
    {
      ...current,
      organizers: [...current.organizers, account],
    }
  );

  return { ok: true, organizer: sanitizeOrganizer(account) };
}

export function loginServerOrganizer(
  email: string,
  password: string
):
  | {
      ok: true;
      organizer: Omit<OrganizerAccount, "password">;
      workspace: ReturnType<typeof getOrganizerWorkspaceSnapshot>;
    }
  | { ok: false; error: string } {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) {
    return { ok: false, error: "Invalid email or password." };
  }
  const current = getServerWorkspace();
  const match = current.organizers.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );
  if (!passwordMatches(match, password)) return { ok: false, error: WRONG_LOGIN };
  if (match.accountRole === "volunteer" && match.active === false) {
    return {
      ok: false,
      error: "This volunteer account has been deactivated by the organizer.",
    };
  }

  let effectiveMatch = match;
  if (needsPasswordRehash(match.password) || !match.passwordConfigured) {
    effectiveMatch = {
      ...match,
      password: needsPasswordRehash(match.password)
        ? hashServerPassword(password)
        : match.password,
      passwordConfigured: true,
    };
    saveState(
      {
        ...current,
        organizers: current.organizers.map((a) =>
          a.id === match.id ? effectiveMatch : a
        ),
      }
    );
  }

  return {
    ok: true,
    organizer: sanitizeOrganizer(effectiveMatch),
    workspace: getOrganizerWorkspaceSnapshot(effectiveMatch.id),
  };
}

export function listServerVolunteers(
  ownerId: string
): Array<Omit<OrganizerAccount, "password">> {
  const current = getServerWorkspace();
  return current.organizers
    .filter(
      (o) => o.accountRole === "volunteer" && o.parentOrganizerId === ownerId
    )
    .map(sanitizeOrganizer);
}

export function createServerVolunteer(data: {
  ownerId: string;
  email: string;
  password: string;
  name: string;
  volunteerRole: VolunteerRoleId;
  assignedPermissions?: VolunteerPermission[];
  assignedEventIds?: string[];
}):
  | { ok: true; volunteer: Omit<OrganizerAccount, "password"> }
  | { ok: false; error: string } {
  const current = getServerWorkspace();
  const owner = current.organizers.find((o) => o.id === data.ownerId);
  if (!owner || owner.accountRole === "volunteer") {
    return { ok: false, error: "Only a primary organizer can create volunteer accounts." };
  }

  const normalizedEmail = data.email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, error: "Please enter a valid volunteer email address." };
  }
  const pwCheck = validatePasswordStrength(data.password, normalizedEmail);
  if (!pwCheck.valid) {
    return { ok: false, error: pwCheck.error || "Invalid password." };
  }
  const cleanName = stripControlChars(data.name, 120).trim();
  if (!cleanName) {
    return { ok: false, error: "Volunteer name is required." };
  }

  const existing = current.organizers.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );
  if (existing) {
    return {
      ok: false,
      error: "An account with this email already exists.",
    };
  }

  const preset = VOLUNTEER_ROLE_PRESETS[data.volunteerRole] || VOLUNTEER_ROLE_PRESETS.registration_desk;
  const permissions =
    data.assignedPermissions && data.assignedPermissions.length > 0
      ? Array.from(new Set(data.assignedPermissions))
      : preset.permissions;

  const ownerEventIds = new Set(
    current.events.filter((e) => e.ownerId === owner.id).map((e) => e.id)
  );
  const cleanAssignedEvents = Array.isArray(data.assignedEventIds)
    ? data.assignedEventIds.filter((id) => ownerEventIds.has(id))
    : undefined;

  const volunteer: OrganizerAccount = {
    id: newId("vol"),
    email: normalizedEmail,
    password: hashServerPassword(data.password),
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
    ...(cleanAssignedEvents && cleanAssignedEvents.length > 0
      ? { assignedEventIds: cleanAssignedEvents }
      : {}),
    active: true,
  };

  saveState(
    {
      ...current,
      organizers: [...current.organizers, volunteer],
    }
  );

  return { ok: true, volunteer: sanitizeOrganizer(volunteer) };
}

export function updateServerVolunteer(data: {
  ownerId: string;
  volunteerId: string;
  name?: string;
  password?: string;
  volunteerRole?: VolunteerRoleId;
  assignedPermissions?: VolunteerPermission[];
  assignedEventIds?: string[];
  active?: boolean;
}):
  | { ok: true; volunteer: Omit<OrganizerAccount, "password"> }
  | { ok: false; error: string } {
  const current = getServerWorkspace();
  const target = current.organizers.find(
    (o) =>
      o.id === data.volunteerId &&
      o.accountRole === "volunteer" &&
      o.parentOrganizerId === data.ownerId
  );
  if (!target) {
    return { ok: false, error: "Volunteer account not found." };
  }

  let nextPassword = target.password;
  let sessionsValidFrom = target.sessionsValidFrom;
  if (data.password && data.password.trim().length > 0) {
    const pwCheck = validatePasswordStrength(data.password, target.email);
    if (!pwCheck.valid) {
      return { ok: false, error: pwCheck.error || "Invalid password." };
    }
    nextPassword = hashServerPassword(data.password);
    // Whoever is signed in with the old password has to sign in again.
    sessionsValidFrom = Date.now();
  }

  const nextRole = data.volunteerRole ?? target.volunteerRole ?? "custom";
  const nextPermissions =
    data.assignedPermissions && data.assignedPermissions.length > 0
      ? Array.from(new Set(data.assignedPermissions))
      : target.assignedPermissions;

  const ownerEventIds = new Set(
    current.events.filter((e) => e.ownerId === data.ownerId).map((e) => e.id)
  );
  const nextEventIds =
    data.assignedEventIds !== undefined
      ? data.assignedEventIds.filter((id) => ownerEventIds.has(id))
      : target.assignedEventIds;

  const updated: OrganizerAccount = {
    ...target,
    name: data.name ? stripControlChars(data.name, 120).trim() || target.name : target.name,
    password: nextPassword,
    ...(sessionsValidFrom ? { sessionsValidFrom } : {}),
    volunteerRole: nextRole,
    assignedPermissions: nextPermissions,
    assignedEventIds:
      nextEventIds && nextEventIds.length > 0 ? nextEventIds : undefined,
    active: data.active !== undefined ? data.active : target.active !== false,
  };

  saveState(
    {
      ...current,
      organizers: current.organizers.map((o) =>
        o.id === updated.id ? updated : o
      ),
    }
  );

  return { ok: true, volunteer: sanitizeOrganizer(updated) };
}

export function deleteServerVolunteer(data: {
  ownerId: string;
  volunteerId: string;
}): { ok: boolean; error?: string } {
  const current = getServerWorkspace();
  const exists = current.organizers.some(
    (o) =>
      o.id === data.volunteerId &&
      o.accountRole === "volunteer" &&
      o.parentOrganizerId === data.ownerId
  );
  if (!exists) {
    return { ok: false, error: "Volunteer account not found." };
  }

  saveState(
    {
      ...current,
      organizers: current.organizers.filter((o) => o.id !== data.volunteerId),
    }
  );

  return { ok: true };
}

export function completeServerOrganizerSetup(payload: {
  organizerId?: string;
  email: string;
  name: string;
  institution: string;
  password: string;
}):
  | { ok: true; organizer: Omit<OrganizerAccount, "password"> }
  | { ok: false; error: string } {
  const normalizedEmail = payload.email.trim().toLowerCase();
  const pwCheck = validatePasswordStrength(payload.password, normalizedEmail);
  if (!pwCheck.valid) {
    return { ok: false, error: pwCheck.error || "Invalid password." };
  }
  const cleanName = stripControlChars(payload.name, 120).trim();
  const cleanInstitution = stripControlChars(payload.institution, 160).trim();
  if (!cleanName || !cleanInstitution) {
    return { ok: false, error: "Organizer name and institution are required." };
  }

  const current = getServerWorkspace();
  const match = findOrganizer(current, payload.organizerId, normalizedEmail);
  if (!match) {
    return { ok: false, error: "Organizer account not found." };
  }

  const updated: OrganizerAccount = {
    ...match,
    name: cleanName,
    institution: cleanInstitution,
    password: hashServerPassword(payload.password),
    passwordConfigured: true,
  };

  saveState(
    {
      ...current,
      organizers: current.organizers.map((a) => (a.id === match.id ? updated : a)),
    }
  );

  return { ok: true, organizer: sanitizeOrganizer(updated) };
}

export function verifyServerOrganizerSubscription(payload: {
  organizerId?: string;
  email?: string;
  plan?: "single" | "pro" | "enterprise";
  orderId: string;
  paymentId: string;
  paidAt?: string;
}): Omit<OrganizerAccount, "password"> | null {
  const current = getServerWorkspace();
  const normalizedEmail = (payload.email || "").trim().toLowerCase();
  const match = findOrganizer(current, payload.organizerId, normalizedEmail);
  if (!match) return null;

  const updated: OrganizerAccount = {
    ...match,
    plan: payload.plan || match.plan,
    subscriptionStatus: "verified",
    paymentOrderId: payload.orderId,
    paymentId: payload.paymentId,
    paidAt: payload.paidAt || new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      organizers: current.organizers.map((a) => (a.id === match.id ? updated : a)),
    }
  );

  return sanitizeOrganizer(updated);
}

/**
 * What an account becomes once someone proves that its address is theirs, with Google or an
 * email code. A password from before that may belong to a stranger who typed the address
 * first, so it stops working, and so do the logins made with it.
 */
function afterEmailProof<T extends OrganizerAccount | ParticipantAccount>(account: T, knowsPassword?: boolean): T {
  const wasProven = account.emailProven || account.authProvider === "google";
  // An organizer chooses a volunteer's password, so that one is no surprise to the owner.
  const isVolunteer = "accountRole" in account && account.accountRole === "volunteer";
  const isDoubtful = Boolean(account.password) && !wasProven && !isVolunteer && !knowsPassword;
  return {
    ...account,
    emailProven: true,
    ...(isDoubtful ? { password: "", passwordConfigured: false, sessionsValidFrom: Date.now() } : {}),
  };
}

export function upsertOAuthServerOrganizer(data: {
  email: string;
  name?: string;
  institution?: string;
  supabaseUserId?: string;
  authProvider?: "email" | "google";
  /** The same browser is already signed in to this account with its password. */
  knowsPassword?: boolean;
}): Omit<OrganizerAccount, "password"> {
  const normalizedEmail = data.email.trim().toLowerCase();
  const current = getServerWorkspace();
  const existing = current.organizers.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );

  if (existing) {
    // The name stays as the person set it in Feztra. Google's name is only a first guess.
    const proven = afterEmailProof(existing, data.knowsPassword);
    const updated: OrganizerAccount = {
      ...proven,
      name: proven.name || stripControlChars(data.name || "", 120).trim(),
      // An email code never hides that the account also uses Google.
      authProvider:
        existing.authProvider === "google" ? "google" : data.authProvider || existing.authProvider || "google",
      passwordConfigured: Boolean(proven.passwordConfigured ?? proven.password),
    };
    if (
      !existing.emailProven ||
      updated.name !== existing.name ||
      updated.authProvider !== existing.authProvider ||
      updated.passwordConfigured !== existing.passwordConfigured
    ) {
      saveState(
        {
          ...current,
          organizers: current.organizers.map((a) =>
            a.id === existing.id ? updated : a
          ),
        }
      );
    }
    return sanitizeOrganizer(updated);
  }

  const fallbackName =
    stripControlChars(data.name || "", 120).trim() ||
    normalizedEmail.split("@")[0] ||
    "Campus Organizer";
  const cleanInstitution =
    stripControlChars(data.institution || "", 160).trim() || "";

  const created: OrganizerAccount = {
    id: data.supabaseUserId
      ? `acc-${data.supabaseUserId}`
      : newId("acc"),
    email: normalizedEmail,
    password: "",
    name: fallbackName,
    institution: cleanInstitution,
    plan: "pro",
    subscriptionStatus: "verified",
    authProvider: data.authProvider || "google",
    emailProven: true,
    passwordConfigured: false,
    createdAt: new Date().toISOString(),
    approval: "waiting",
  };

  saveState(
    {
      ...current,
      organizers: [...current.organizers, created],
    }
  );

  return sanitizeOrganizer(created);
}

export function upsertOAuthServerParticipant(data: {
  email: string;
  name?: string;
  college?: string;
  supabaseUserId?: string;
  authProvider?: "email" | "google";
  /** The same browser is already signed in to this account with its password. */
  knowsPassword?: boolean;
}): {
  participant: Omit<ParticipantAccount, "password">;
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
} {
  const normalizedEmail = data.email.trim().toLowerCase();
  const current = getServerWorkspace();
  const existing = current.participants.find(
    (p) => p.email.toLowerCase() === normalizedEmail
  );

  if (existing) {
    const updated = existing.emailProven ? existing : afterEmailProof(existing, data.knowsPassword);
    if (updated !== existing) {
      saveState({
        ...current,
        participants: current.participants.map((p) => (p.id === existing.id ? updated : p)),
      });
    }
    const ws = getParticipantWorkspaceSnapshot(updated.id, updated.email);
    return {
      participant: sanitizeParticipant(updated),
      teams: ws.teams,
      submissions: ws.submissions,
    };
  }

  const fallbackName =
    stripControlChars(data.name || "", 120).trim() ||
    normalizedEmail.split("@")[0] ||
    "Student Participant";
  const cleanCollege =
    stripControlChars(data.college || "", 160).trim();

  const created: ParticipantAccount = {
    id: data.supabaseUserId
      ? `part-${data.supabaseUserId}`
      : newId("part"),
    email: normalizedEmail,
    password: "",
    name: fallbackName,
    college: cleanCollege,
    authProvider: data.authProvider || "google",
    emailProven: true,
    passwordConfigured: false,
    createdAt: new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      participants: [...current.participants, created],
    }
  );

  const ws = getParticipantWorkspaceSnapshot(created.id, created.email);
  return {
    participant: sanitizeParticipant(created),
    teams: ws.teams,
    submissions: ws.submissions,
  };
}

export function revokeServerCertificate(
  certificateCode: string,
  reason?: string
): ServerWorkspaceState {
  const normalized = (certificateCode || "").trim().toUpperCase();
  const current = getServerWorkspace();
  const nowIso = new Date().toISOString();
  return saveState({
    ...current,
    certificateIndex: current.certificateIndex.map((c) =>
      c.certificateCode.toUpperCase() === normalized
        ? {
            ...c,
            revokedAt: reason === "__REINSTATE__" ? undefined : nowIso,
            revocationReason:
              reason === "__REINSTATE__" ? undefined : reason || "Revoked by organizer",
          }
        : c
    ),
  });
}

export function upsertServerCheckpoint(
  checkpoint: EventCheckpoint
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.checkpoints.some((c) => c.id === checkpoint.id);
  const next = exists
    ? current.checkpoints.map((c) => (c.id === checkpoint.id ? checkpoint : c))
    : [...current.checkpoints, checkpoint];
  return saveState({ ...current, checkpoints: next });
}

export function deleteServerCheckpoint(checkpointId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    deletedRecords: rememberDeleted(current, "checkpoints", checkpointId),
    checkpoints: current.checkpoints.filter((c) => c.id !== checkpointId),
  });
}

export function syncServerCheckpointScans(
  scans: Array<CheckpointScan | QueuedOfflineScan>
): { state: ServerWorkspaceState; addedCount: number; skippedDuplicates: number } {
  const current = getServerWorkspace();
  const { merged, addedCount, skippedDuplicates } = deduplicateAndMergeCheckpointScans(
    current.checkpointScans,
    scans,
    current.checkpoints
  );
  const saved = saveState({
    ...current,
    checkpointScans: merged,
  });
  return { state: saved, addedCount, skippedDuplicates };
}

export function setServerJudgeAssignments(
  eventId: string,
  assignments: JudgeAssignment[],
  coiEnabled?: boolean
): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    judgeAssignments: [
      ...current.judgeAssignments.filter((a) => a.eventId !== eventId),
      ...assignments,
    ],
    ...(typeof coiEnabled === "boolean"
      ? {
          coiEnabledByEvent: {
            ...current.coiEnabledByEvent,
            [eventId]: coiEnabled,
          },
        }
      : {}),
  });
}

export function upsertServerMentorTicket(ticket: MentorTicket): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.mentorTickets.some((t) => t.id === ticket.id);
  const next = exists
    ? current.mentorTickets.map((t) => (t.id === ticket.id ? { ...t, ...ticket } : t))
    : [ticket, ...current.mentorTickets];
  return saveState({ ...current, mentorTickets: next });
}

export function upsertServerMatchmakingProfile(
  profile: MatchmakingProfile
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.matchmakingProfiles.some(
    (p) =>
      p.id === profile.id ||
      (p.eventId === profile.eventId &&
        p.email.toLowerCase() === profile.email.toLowerCase())
  );
  const next = exists
    ? current.matchmakingProfiles.map((p) =>
        p.id === profile.id ||
        (p.eventId === profile.eventId &&
          p.email.toLowerCase() === profile.email.toLowerCase())
          ? profile
          : p
      )
    : [profile, ...current.matchmakingProfiles];
  return saveState({ ...current, matchmakingProfiles: next });
}

export function createServerJoinRequest(req: TeamJoinRequest): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    teamJoinRequests: [
      req,
      ...current.teamJoinRequests.filter(
        (r) =>
          !(
            r.teamId === req.teamId &&
            r.applicantEmail.toLowerCase() === req.applicantEmail.toLowerCase()
          )
      ),
    ],
  });
}

export function respondServerJoinRequest(
  requestId: string,
  status: "ACCEPTED" | "DECLINED"
): { ok: boolean; error?: string; state: ServerWorkspaceState } {
  const current = getServerWorkspace();
  const target = current.teamJoinRequests.find((r) => r.id === requestId);
  if (!target) return { ok: false, error: "Request not found.", state: current };

  if (status === "ACCEPTED") {
    const team = current.teams.find((t) => t.id === target.teamId);
    const ev = current.events.find((e) => e.id === target.eventId);
    if (!team || !ev) {
      return { ok: false, error: "Team or event no longer exists.", state: current };
    }
    const guard = canAcceptTeamJoinRequest({
      team,
      event: ev,
      applicantEmail: target.applicantEmail,
    });
    if (!guard.allowed) {
      return { ok: false, error: guard.reason, state: current };
    }
    const joinedMember = buildJoinedMemberFromRequest(target);
    const nextTeams = current.teams.map((t) =>
      t.id === team.id ? { ...t, members: [...(t.members || []), joinedMember] } : t
    );
    const nextReqs = current.teamJoinRequests.map((r) =>
      r.id === requestId ? { ...r, status } : r
    );
    return {
      ok: true,
      state: saveState({
        ...current,
        teams: nextTeams,
        teamJoinRequests: nextReqs,
        matchmakingProfiles: current.matchmakingProfiles.map((p) =>
          p.eventId === target.eventId &&
          p.email.toLowerCase() === target.applicantEmail.toLowerCase()
            ? { ...p, lookingForTeam: false }
            : p
        ),
      }),
    };
  }

  const nextReqs = current.teamJoinRequests.map((r) =>
    r.id === requestId ? { ...r, status } : r
  );
  return { ok: true, state: saveState({ ...current, teamJoinRequests: nextReqs }) };
}

export function upsertServerSponsorBounty(bounty: SponsorBounty): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.sponsorBounties.some((b) => b.id === bounty.id);
  const next = exists
    ? current.sponsorBounties.map((b) => (b.id === bounty.id ? bounty : b))
    : [bounty, ...current.sponsorBounties];
  return saveState({ ...current, sponsorBounties: next });
}

export function deleteServerSponsorBounty(bountyId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    deletedRecords: rememberDeleted(current, "sponsorBounties", bountyId),
    sponsorBounties: current.sponsorBounties.filter((b) => b.id !== bountyId),
  });
}

export function addServerEventAlert(alert: EventAlert): ServerWorkspaceState {
  const current = getServerWorkspace();
  const others = current.eventAlerts.filter((a) => a.id !== alert.id);
  const sameEvent = others.filter((a) => a.eventId === alert.eventId).slice(0, 99);
  const keep = new Set(sameEvent.map((a) => a.id));
  return saveState({
    ...current,
    eventAlerts: [
      alert,
      ...others.filter((a) => a.eventId !== alert.eventId || keep.has(a.id)),
    ],
  });
}

export function getServerPushSubscriptions(): PushSubscriptionRecord[] {
  const current = getServerWorkspace();
  return Array.isArray(current.pushSubscriptions) ? current.pushSubscriptions : [];
}

/** Devices that asked for alerts about this event or its organisation. */
export function getPushSubscribersForEvent(event: Event): PushSubscriptionRecord[] {
  const orgId = getEventOrgId(event);
  return getServerPushSubscriptions().filter(
    (s) => s.orgId === orgId || s.eventIds?.includes(event.id) || s.eventId === event.id
  );
}

export function upsertServerPushSubscription(
  sub: PushSubscriptionRecord
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const existing = Array.isArray(current.pushSubscriptions)
    ? current.pushSubscriptions
    : [];
  const filtered = existing.filter((s) => s.endpoint !== sub.endpoint);
  return saveState({
    ...current,
    pushSubscriptions: [sub, ...filtered].slice(0, 20_000),
  });
}

export function removeServerPushSubscriptions(endpoints: string[]): void {
  if (endpoints.length === 0) return;
  const bad = new Set(endpoints);
  const current = getServerWorkspace();
  const existing = Array.isArray(current.pushSubscriptions)
    ? current.pushSubscriptions
    : [];
  saveState({
    ...current,
    pushSubscriptions: existing.filter((s) => !bad.has(s.endpoint)),
  });
}

export function resetServerWorkspace(): void {
  saveState(EMPTY_WORKSPACE);
}
