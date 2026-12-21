import fs from "fs";
import os from "os";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  CertificateVerificationRecord,
  CheckpointScan,
  Event,
  EventAlert,
  EventCheckpoint,
  JudgeAssignment,
  JudgeScore,
  MatchmakingProfile,
  MentorTicket,
  MilestoneSubmission,
  OrganizerAccount,
  ParticipantAccount,
  PushSubscriptionRecord,
  QueuedOfflineScan,
  RegisteredTeam,
  RubricDimension,
  SponsorBounty,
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
} from "./permissions";
import {
  hashServerPassword,
  verifyServerPassword,
  needsPasswordRehash,
  validatePasswordStrength,
} from "./serverSecurity";

export interface ServerWorkspaceState {
  events: Event[];
  deletedEventIds: string[];
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
  rubrics: RubricDimension[];
  judgeScores: JudgeScore[];
  finalizedLeaderboards: Record<string, boolean>;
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
}

const EMPTY_WORKSPACE: ServerWorkspaceState = {
  events: [],
  deletedEventIds: [],
  teams: [],
  submissions: [],
  rubrics: [],
  judgeScores: [],
  finalizedLeaderboards: {},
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
};

const globalForWorkspace = globalThis as typeof globalThis & {
  __festraServerWorkspace?: ServerWorkspaceState;
  __festraRemoteHydrated?: boolean;
  __festraRemoteHydratePromise?: Promise<void> | null;
  __festraRemoteFlushPromise?: Promise<void> | null;
};

function getSupabaseAdminClient(): SupabaseClient | null {
  if (typeof process !== "undefined" && process.env?.VITEST) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeWorkspacePayload(
  parsed: Partial<ServerWorkspaceState> | null | undefined
): ServerWorkspaceState {
  return {
    events: Array.isArray(parsed?.events) ? parsed.events : [],
    deletedEventIds: Array.isArray(parsed?.deletedEventIds)
      ? parsed.deletedEventIds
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
    organizers: Array.isArray(parsed?.organizers) ? parsed.organizers : [],
    participants: Array.isArray(parsed?.participants) ? parsed.participants : [],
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
    if (!fs.existsSync(filePath)) {
      return {
        ...EMPTY_WORKSPACE,
        events: [],
        deletedEventIds: [],
        teams: [],
        submissions: [],
        rubrics: [],
        judgeScores: [],
        finalizedLeaderboards: {},
      };
    }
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

export async function ensureServerWorkspaceHydrated(): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  if (globalForWorkspace.__festraRemoteHydratePromise) {
    return globalForWorkspace.__festraRemoteHydratePromise;
  }

  globalForWorkspace.__festraRemoteHydratePromise = (async () => {
    try {
      const { data, error } = await supabase
        .from("app_workspace_state")
        .select("id, payload")
        .in("id", ["default", "auth_accounts"]);

      if (!error && Array.isArray(data)) {
        const defaultRow = data.find((r) => r.id === "default");
        const authRow = data.find((r) => r.id === "auth_accounts");
        const basePayload =
          (defaultRow?.payload as Partial<ServerWorkspaceState> | undefined) || {};
        const authPayload =
          (authRow?.payload as Partial<ServerWorkspaceState> | undefined) || {};

        globalForWorkspace.__festraServerWorkspace = normalizeWorkspacePayload({
          ...basePayload,
          organizers: Array.isArray(authPayload.organizers)
            ? authPayload.organizers
            : basePayload.organizers,
          participants: Array.isArray(authPayload.participants)
            ? authPayload.participants
            : basePayload.participants,
        });
        globalForWorkspace.__festraRemoteHydrated = true;
      }
    } catch {
      // Fall back safely to in-memory / disk state if table isn't initialized yet
    } finally {
      globalForWorkspace.__festraRemoteHydratePromise = null;
    }
  })();

  return globalForWorkspace.__festraRemoteHydratePromise;
}

type PersistScope = "workspace" | "auth" | "both";

function enqueueRemotePersist(
  next: ServerWorkspaceState,
  scope: PersistScope = "workspace"
): void {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  const prev = globalForWorkspace.__festraRemoteFlushPromise || Promise.resolve();
  const nextPromise = prev
    .catch(() => {})
    .then(async () => {
      try {
        const now = new Date().toISOString();
        const rows: Array<{
          id: string;
          payload: Record<string, unknown>;
          updated_at: string;
        }> = [];

        if (scope === "workspace" || scope === "both") {
          rows.push({
            id: "default",
            payload: {
              events: next.events,
              deletedEventIds: next.deletedEventIds,
              teams: next.teams,
              submissions: next.submissions,
              rubrics: next.rubrics,
              judgeScores: next.judgeScores,
              finalizedLeaderboards: next.finalizedLeaderboards,
              certificateIndex: next.certificateIndex,
            },
            updated_at: now,
          });
        }

        if (scope === "auth" || scope === "both") {
          rows.push({
            id: "auth_accounts",
            payload: {
              organizers: next.organizers,
              participants: next.participants,
            },
            updated_at: now,
          });
        }

        if (rows.length > 0) {
          await supabase
            .from("app_workspace_state")
            .upsert(rows, { onConflict: "id" });
        }
      } catch {
        // Non-fatal fallback; memory + tmp state stay live
      }
    });

  globalForWorkspace.__festraRemoteFlushPromise = nextPromise;
}

export async function flushServerWorkspaceToRemote(): Promise<void> {
  if (globalForWorkspace.__festraRemoteFlushPromise) {
    await globalForWorkspace.__festraRemoteFlushPromise;
  }
}

export function getServerWorkspace(): ServerWorkspaceState {
  if (!globalForWorkspace.__festraServerWorkspace) {
    globalForWorkspace.__festraServerWorkspace = readFromDisk();
  }
  return globalForWorkspace.__festraServerWorkspace;
}

function saveState(
  next: ServerWorkspaceState,
  scope: PersistScope = "workspace"
): ServerWorkspaceState {
  globalForWorkspace.__festraServerWorkspace = next;
  writeToDisk(next);
  enqueueRemotePersist(next, scope);
  return next;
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

function recalculateEventTeamCounts(
  events: Event[],
  teams: RegisteredTeam[]
): Event[] {
  const counts = new Map<string, number>();
  for (const t of teams) {
    counts.set(t.eventId, (counts.get(t.eventId) || 0) + 1);
  }
  return events.map((ev) => ({
    ...ev,
    currentTeamsCount: counts.get(ev.id) ?? ev.currentTeamsCount ?? 0,
  }));
}

export function getPortalEventsSnapshot(): Event[] {
  const state = getServerWorkspace();
  return recalculateEventTeamCounts(state.events, state.teams);
}

export function getOrganizerWorkspaceSnapshot(organizerId?: string): {
  events: Event[];
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
  rubrics: RubricDimension[];
  judgeScores: JudgeScore[];
  finalizedLeaderboards: Record<string, boolean>;
  checkpoints: EventCheckpoint[];
  checkpointScans: CheckpointScan[];
  judgeAssignments: JudgeAssignment[];
  coiEnabledByEvent: Record<string, boolean>;
  mentorTickets: MentorTicket[];
  sponsorBounties: SponsorBounty[];
  eventAlerts: EventAlert[];
  volunteers?: Array<Omit<OrganizerAccount, "password">>;
} {
  const state = getServerWorkspace();
  const eventsWithCounts = recalculateEventTeamCounts(state.events, state.teams);
  const caller = organizerId
    ? state.organizers.find((o) => o.id === organizerId)
    : undefined;

  if (caller?.accountRole === "volunteer" && caller.active === false) {
    return {
      events: [],
      teams: [],
      submissions: [],
      rubrics: [],
      judgeScores: [],
      finalizedLeaderboards: {},
      checkpoints: [],
      checkpointScans: [],
      judgeAssignments: [],
      coiEnabledByEvent: {},
      mentorTickets: [],
      sponsorBounties: [],
      eventAlerts: [],
    };
  }

  const effectiveOwnerId = caller ? getWorkspaceOwnerId(caller) : organizerId;
  let scopedEvents = effectiveOwnerId
    ? eventsWithCounts.filter((e) => e.ownerId === effectiveOwnerId)
    : eventsWithCounts;

  if (
    caller?.accountRole === "volunteer" &&
    caller.assignedEventIds &&
    caller.assignedEventIds.length > 0
  ) {
    const allowedEvSet = new Set(caller.assignedEventIds);
    scopedEvents = scopedEvents.filter((e) => allowedEvSet.has(e.id));
  }

  const scopedEventIds = new Set(scopedEvents.map((e) => e.id));
  const perms = getEffectivePermissions(caller || (organizerId ? { id: organizerId } : null));

  const canReadTeams =
    !caller ||
    caller.accountRole !== "volunteer" ||
    perms.has("gate_scanner") ||
    perms.has("on_spot_register") ||
    perms.has("name_list") ||
    perms.has("manage_events") ||
    perms.has("submissions") ||
    perms.has("judging") ||
    perms.has("leaderboard") ||
    perms.has("certificates") ||
    perms.has("naac_dossier");

  const canReadSubmissions =
    !caller ||
    caller.accountRole !== "volunteer" ||
    perms.has("submissions") ||
    perms.has("judging") ||
    perms.has("leaderboard") ||
    perms.has("manage_events");

  const canReadJudging =
    !caller ||
    caller.accountRole !== "volunteer" ||
    perms.has("judging") ||
    perms.has("leaderboard") ||
    perms.has("certificates") ||
    perms.has("naac_dossier") ||
    perms.has("manage_events");

  const finalizedLeaderboards: Record<string, boolean> = {};
  if (canReadJudging) {
    for (const [evId, val] of Object.entries(state.finalizedLeaderboards)) {
      if (scopedEventIds.has(evId)) {
        finalizedLeaderboards[evId] = val;
      }
    }
  }

  const volunteers =
    caller && caller.accountRole !== "volunteer"
      ? state.organizers
          .filter(
            (o) =>
              o.accountRole === "volunteer" && o.parentOrganizerId === caller.id
          )
          .map(sanitizeOrganizer)
      : undefined;

  return {
    events: scopedEvents,
    teams: canReadTeams
      ? state.teams.filter((t) => scopedEventIds.has(t.eventId))
      : [],
    submissions: canReadSubmissions
      ? state.submissions.filter((s) => scopedEventIds.has(s.eventId))
      : [],
    rubrics: canReadJudging
      ? state.rubrics.filter((r) => scopedEventIds.has(r.eventId))
      : [],
    judgeScores: canReadJudging
      ? state.judgeScores.filter((j) => scopedEventIds.has(j.eventId))
      : [],
    finalizedLeaderboards,
    checkpoints: state.checkpoints.filter((c) => scopedEventIds.has(c.eventId)),
    checkpointScans: state.checkpointScans.filter((s) => scopedEventIds.has(s.eventId)),
    judgeAssignments: canReadJudging
      ? state.judgeAssignments.filter((a) => scopedEventIds.has(a.eventId))
      : [],
    coiEnabledByEvent: state.coiEnabledByEvent,
    mentorTickets: state.mentorTickets.filter((t) => scopedEventIds.has(t.eventId)),
    sponsorBounties: state.sponsorBounties.filter((b) => scopedEventIds.has(b.eventId)),
    eventAlerts: state.eventAlerts.filter((a) => scopedEventIds.has(a.eventId)),
    ...(volunteers ? { volunteers } : {}),
  };
}

export function upsertServerEvent(event: Event): ServerWorkspaceState {
  const current = getServerWorkspace();
  const exists = current.events.some((e) => e.id === event.id);
  const nextEvents = exists
    ? current.events.map((e) => (e.id === event.id ? { ...e, ...event } : e))
    : [event, ...current.events];

  return saveState({
    ...current,
    events: recalculateEventTeamCounts(nextEvents, current.teams),
    deletedEventIds: current.deletedEventIds.filter((id) => id !== event.id),
  });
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
  const exists = current.teams.some(
    (t) => t.id === team.id || t.ticketId === team.ticketId
  );
  const nextTeams = exists
    ? current.teams.map((t) =>
        t.id === team.id || t.ticketId === team.ticketId ? { ...t, ...team } : t
      )
    : [team, ...current.teams];

  return saveState({
    ...current,
    teams: nextTeams,
    events: recalculateEventTeamCounts(current.events, nextTeams),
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

export function toggleServerCheckIn(teamId: string): ServerWorkspaceState {
  const current = getServerWorkspace();
  const now = new Date().toISOString();
  const nextTeams = current.teams.map((t) => {
    if (t.id !== teamId) return t;
    const nextCheckedIn = !t.checkedIn;
    const members = normalizeMembers(t).map((m) => ({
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
  });

  return saveState({
    ...current,
    teams: nextTeams,
  });
}

export function toggleServerMemberPresence(
  teamId: string,
  memberId: string
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const now = new Date().toISOString();
  const nextTeams = current.teams.map((t) => {
    if (t.id !== teamId) return t;
    const members = normalizeMembers(t).map((m) => {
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
  });

  return saveState({
    ...current,
    teams: nextTeams,
  });
}

export function submitServerMilestone(
  sub: MilestoneSubmission
): ServerWorkspaceState {
  const current = getServerWorkspace();
  const nextSubmissions = [
    sub,
    ...current.submissions.filter((s) => {
      if (s.teamId !== sub.teamId) return true;
      if (sub.phaseId && s.phaseId) {
        return s.phaseId !== sub.phaseId;
      }
      return s.phase !== sub.phase;
    }),
  ];
  return saveState({
    ...current,
    submissions: nextSubmissions,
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
    rubrics: current.rubrics.filter((r) => r.id !== rubricId),
  });
}

export function submitServerJudgeScore(score: JudgeScore): ServerWorkspaceState {
  const current = getServerWorkspace();
  const nextScores = [
    score,
    ...current.judgeScores.filter(
      (s) =>
        !(
          s.eventId === score.eventId &&
          s.teamId === score.teamId &&
          s.judgeName === score.judgeName
        ) && s.id !== score.id
    ),
  ];
  return saveState({
    ...current,
    judgeScores: nextScores,
  });
}

export function setServerLeaderboardFinalized(
  eventId: string,
  finalized: boolean
): ServerWorkspaceState {
  const current = getServerWorkspace();
  return saveState({
    ...current,
    finalizedLeaderboards: {
      ...current.finalizedLeaderboards,
      [eventId]: finalized,
    },
  });
}

export function mergeClientWorkspace(payload: {
  events?: Event[];
  teams?: RegisteredTeam[];
  submissions?: MilestoneSubmission[];
  rubrics?: RubricDimension[];
  judgeScores?: JudgeScore[];
  finalizedLeaderboards?: Record<string, boolean>;
}): ServerWorkspaceState {
  const current = getServerWorkspace();
  const deletedSet = new Set(current.deletedEventIds);

  const eventMap = new Map<string, Event>();
  for (const ev of current.events) {
    eventMap.set(ev.id, ev);
  }
  for (const ev of payload.events || []) {
    if (!ev?.id || deletedSet.has(ev.id)) continue;
    const existing = eventMap.get(ev.id);
    if (!existing) {
      eventMap.set(ev.id, ev);
    } else if (
      ev.updatedAt &&
      (!existing.updatedAt || ev.updatedAt > existing.updatedAt)
    ) {
      eventMap.set(ev.id, { ...existing, ...ev });
    }
  }

  const teamMap = new Map<string, RegisteredTeam>();
  for (const t of current.teams) {
    teamMap.set(t.id, t);
  }
  for (const t of payload.teams || []) {
    if (!t?.id) continue;
    if (!teamMap.has(t.id)) {
      teamMap.set(t.id, t);
    }
  }

  const subMap = new Map<string, MilestoneSubmission>();
  for (const s of current.submissions) {
    subMap.set(s.id, s);
  }
  for (const s of payload.submissions || []) {
    if (!s?.id) continue;
    if (!subMap.has(s.id)) {
      subMap.set(s.id, s);
    }
  }

  const rubricMap = new Map<string, RubricDimension>();
  for (const r of current.rubrics) {
    rubricMap.set(r.id, r);
  }
  for (const r of payload.rubrics || []) {
    if (!r?.id) continue;
    if (!rubricMap.has(r.id)) {
      rubricMap.set(r.id, r);
    }
  }

  const scoreMap = new Map<string, JudgeScore>();
  for (const j of current.judgeScores) {
    scoreMap.set(j.id, j);
  }
  for (const j of payload.judgeScores || []) {
    if (!j?.id) continue;
    if (!scoreMap.has(j.id)) {
      scoreMap.set(j.id, j);
    }
  }

  const nextTeams = Array.from(teamMap.values());
  const nextEvents = recalculateEventTeamCounts(
    Array.from(eventMap.values()),
    nextTeams
  );

  return saveState({
    ...current,
    events: nextEvents,
    teams: nextTeams,
    submissions: Array.from(subMap.values()),
    rubrics: Array.from(rubricMap.values()),
    judgeScores: Array.from(scoreMap.values()),
    finalizedLeaderboards: {
      ...(payload.finalizedLeaderboards || {}),
      ...current.finalizedLeaderboards,
    },
  });
}

export function getParticipantWorkspaceSnapshot(
  participantId?: string,
  email?: string
): {
  teams: RegisteredTeam[];
  submissions: MilestoneSubmission[];
} {
  const current = getServerWorkspace();
  const normalizedEmail = (email || "").trim().toLowerCase();

  const myTeams = current.teams.filter((t) => {
    if (participantId && t.participantId === participantId) return true;
    if (normalizedEmail && t.leaderEmail.toLowerCase() === normalizedEmail) {
      return true;
    }
    if (
      normalizedEmail &&
      t.members?.some((m) => m.email?.toLowerCase() === normalizedEmail)
    ) {
      return true;
    }
    return false;
  });

  const teamIds = new Set(myTeams.map((t) => t.id));
  const mySubmissions = current.submissions.filter(
    (s) =>
      (participantId && s.participantId === participantId) ||
      teamIds.has(s.teamId)
  );

  return {
    teams: myTeams,
    submissions: mySubmissions,
  };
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
    id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
    },
    "auth"
  );

  const { password: _pw, ...safeParticipant } = account;
  const ws = getParticipantWorkspaceSnapshot(account.id, account.email);
  return {
    ok: true,
    participant: { ...safeParticipant, passwordConfigured: true },
    teams: ws.teams,
    submissions: ws.submissions,
  };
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
  if (!match) {
    return { ok: false, error: "Invalid participant email or password." };
  }
  if (!match.password) {
    return {
      ok: false,
      error: "This participant account uses Google Sign-In. Click 'Continue with Google' to log in.",
    };
  }
  if (!verifyServerPassword(password, match.password)) {
    return { ok: false, error: "Invalid participant email or password." };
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
        participants: current.participants.map((p) =>
          p.id === match.id ? effectiveMatch : p
        ),
      },
      "auth"
    );
  }

  const { password: _pw, ...safeParticipant } = effectiveMatch;
  const ws = getParticipantWorkspaceSnapshot(effectiveMatch.id, effectiveMatch.email);
  return {
    ok: true,
    participant: { ...safeParticipant, passwordConfigured: true },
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

function sanitizeOrganizer(
  org: OrganizerAccount
): Omit<OrganizerAccount, "password"> {
  const { password, ...rest } = org;
  return {
    ...rest,
    passwordConfigured: Boolean(org.passwordConfigured ?? password),
  };
}

export function getServerOrganizerByIdentity(identity: {
  organizerId?: string;
  email?: string;
}): Omit<OrganizerAccount, "password"> | null {
  const current = getServerWorkspace();
  const normalizedEmail = (identity.email || "").trim().toLowerCase();
  const match = current.organizers.find(
    (a) =>
      (identity.organizerId && a.id === identity.organizerId) ||
      (normalizedEmail && a.email.toLowerCase() === normalizedEmail)
  );
  return match ? sanitizeOrganizer(match) : null;
}

export function registerServerOrganizer(data: {
  id?: string;
  email: string;
  password: string;
  name: string;
  institution: string;
  plan?: "single" | "pro" | "enterprise";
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
    id: data.id?.trim() || `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email: normalizedEmail,
    password: hashServerPassword(data.password),
    name: cleanName,
    institution: cleanInstitution,
    plan: data.plan || "pro",
    subscriptionStatus: "verified",
    authProvider: "email",
    passwordConfigured: true,
    createdAt: new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      organizers: [...current.organizers, account],
    },
    "auth"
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
  if (!match) {
    return { ok: false, error: "Invalid email or password." };
  }
  if (match.accountRole === "volunteer" && match.active === false) {
    return {
      ok: false,
      error: "This volunteer account has been deactivated by the organizer.",
    };
  }
  if (!match.password) {
    return {
      ok: false,
      error: "This account uses Google Sign-In. Click 'Continue with Google' to log in.",
    };
  }
  if (!verifyServerPassword(password, match.password)) {
    return { ok: false, error: "Invalid email or password." };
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
      },
      "auth"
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
  id?: string;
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
    id: data.id?.trim() || `vol-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
    },
    "auth"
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
  if (data.password && data.password.trim().length > 0) {
    const pwCheck = validatePasswordStrength(data.password, target.email);
    if (!pwCheck.valid) {
      return { ok: false, error: pwCheck.error || "Invalid password." };
    }
    nextPassword = hashServerPassword(data.password);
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
    },
    "auth"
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
    },
    "auth"
  );

  return { ok: true };
}

export function completeServerOrganizerSetup(payload: {
  organizerId?: string;
  email: string;
  name: string;
  institution: string;
  password: string;
  plan?: "single" | "pro" | "enterprise";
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
  const match = current.organizers.find(
    (a) =>
      (payload.organizerId && a.id === payload.organizerId) ||
      a.email.toLowerCase() === normalizedEmail
  );
  if (!match) {
    return { ok: false, error: "Organizer account not found." };
  }

  const updated: OrganizerAccount = {
    ...match,
    name: cleanName,
    institution: cleanInstitution,
    plan: payload.plan || match.plan,
    password: hashServerPassword(payload.password),
    passwordConfigured: true,
  };

  saveState(
    {
      ...current,
      organizers: current.organizers.map((a) => (a.id === match.id ? updated : a)),
    },
    "auth"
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
  const match = current.organizers.find(
    (a) =>
      (payload.organizerId && a.id === payload.organizerId) ||
      (normalizedEmail && a.email.toLowerCase() === normalizedEmail)
  );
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
    },
    "auth"
  );

  return sanitizeOrganizer(updated);
}

export function updateServerOrganizerPlan(payload: {
  organizerId?: string;
  email?: string;
  plan: "single" | "pro" | "enterprise";
}): Omit<OrganizerAccount, "password"> | null {
  const current = getServerWorkspace();
  const normalizedEmail = (payload.email || "").trim().toLowerCase();
  const match = current.organizers.find(
    (a) =>
      (payload.organizerId && a.id === payload.organizerId) ||
      (normalizedEmail && a.email.toLowerCase() === normalizedEmail)
  );
  if (!match) return null;

  const updated: OrganizerAccount = {
    ...match,
    plan: payload.plan,
  };

  saveState(
    {
      ...current,
      organizers: current.organizers.map((a) => (a.id === match.id ? updated : a)),
    },
    "auth"
  );

  return sanitizeOrganizer(updated);
}

export function upsertOAuthServerOrganizer(data: {
  email: string;
  name?: string;
  institution?: string;
  plan?: "single" | "pro" | "enterprise";
  supabaseUserId?: string;
  authProvider?: "email" | "google";
}): Omit<OrganizerAccount, "password"> {
  const normalizedEmail = data.email.trim().toLowerCase();
  const current = getServerWorkspace();
  const existing = current.organizers.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );

  if (existing) {
    const cleanName = stripControlChars(data.name || existing.name, 120).trim();
    const updated: OrganizerAccount = {
      ...existing,
      name: cleanName || existing.name,
      authProvider: data.authProvider || existing.authProvider || "google",
      passwordConfigured: Boolean(existing.passwordConfigured ?? existing.password),
    };
    if (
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
        },
        "auth"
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
      ? `acc-${data.supabaseUserId.slice(0, 12)}`
      : `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email: normalizedEmail,
    password: "",
    name: fallbackName,
    institution: cleanInstitution,
    plan: data.plan || "pro",
    subscriptionStatus: "verified",
    authProvider: data.authProvider || "google",
    passwordConfigured: false,
    createdAt: new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      organizers: [...current.organizers, created],
    },
    "auth"
  );

  return sanitizeOrganizer(created);
}

export function upsertOAuthServerParticipant(data: {
  email: string;
  name?: string;
  college?: string;
  supabaseUserId?: string;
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
    const { password, ...safeParticipant } = existing;
    const ws = getParticipantWorkspaceSnapshot(existing.id, existing.email);
    return {
      participant: {
        ...safeParticipant,
        passwordConfigured: Boolean(existing.passwordConfigured ?? password),
      },
      teams: ws.teams,
      submissions: ws.submissions,
    };
  }

  const fallbackName =
    stripControlChars(data.name || "", 120).trim() ||
    normalizedEmail.split("@")[0] ||
    "Student Participant";
  const cleanCollege =
    stripControlChars(data.college || "", 160).trim() || "Campus Participant";

  const created: ParticipantAccount = {
    id: data.supabaseUserId
      ? `part-${data.supabaseUserId.slice(0, 12)}`
      : `part-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email: normalizedEmail,
    password: "",
    name: fallbackName,
    college: cleanCollege,
    authProvider: "google",
    passwordConfigured: false,
    createdAt: new Date().toISOString(),
  };

  saveState(
    {
      ...current,
      participants: [...current.participants, created],
    },
    "auth"
  );

  const { password: _pw, ...safeCreated } = created;
  const ws = getParticipantWorkspaceSnapshot(created.id, created.email);
  return {
    participant: { ...safeCreated, passwordConfigured: false },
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
      state: saveState({ ...current, teams: nextTeams, teamJoinRequests: nextReqs }),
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
    sponsorBounties: current.sponsorBounties.filter((b) => b.id !== bountyId),
  });
}

export function addServerEventAlert(alert: EventAlert): ServerWorkspaceState {
  const current = getServerWorkspace();
  const filtered = current.eventAlerts.filter((a) => a.id !== alert.id);
  return saveState({
    ...current,
    eventAlerts: [alert, ...filtered].slice(0, 100),
  });
}

export function getServerPushSubscriptions(): PushSubscriptionRecord[] {
  const current = getServerWorkspace();
  return Array.isArray(current.pushSubscriptions) ? current.pushSubscriptions : [];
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
    pushSubscriptions: [sub, ...filtered].slice(0, 500),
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
  saveState(EMPTY_WORKSPACE, "both");
}
