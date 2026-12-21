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
  buildWinnerRecipientsFromLeaderboard,
  buildWinnerTemplateFromBase,
  generateBulkCertificates,
} from "./certificate";
import {
  hashPassword,
  verifyPassword,
  isHashedPassword,
  isValidEmail,
} from "./security";
import { createSupabaseBrowserClient } from "./supabase/client";

const INITIAL_EVENTS: Event[] = [];

const INITIAL_RUBRICS: RubricDimension[] = [];

function canSyncWithServer(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof fetch === "function" &&
    !(typeof process !== "undefined" && Boolean(process.env?.VITEST))
  );
}

function syncToServer(payload: Record<string, unknown>): void {
  if (!canSyncWithServer()) return;
  const enqueue = () => {
    try {
      useStore.getState().enqueueOfflineWorkspaceOp(payload);
    } catch {
      // Ignore during initial store creation
    }
  };

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    enqueue();
    return;
  }

  try {
    void fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then((res) => {
        if (!res.ok && res.status >= 500) {
          enqueue();
        }
      })
      .catch(() => {
        enqueue();
      });
  } catch {
    enqueue();
  }
}

function syncOrganizerAuth(payload: Record<string, unknown>): void {
  if (!canSyncWithServer()) return;
  try {
    void fetch("/api/auth/organizer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

function signOutSupabaseSession(): void {
  if (!canSyncWithServer()) return;
  try {
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      void supabase.auth.signOut().catch(() => {});
    }
    void fetch("/api/auth/session", {
      method: "DELETE",
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export async function pushWorkspaceToServer(): Promise<void> {
  if (!canSyncWithServer()) return;
  const s = useStore.getState();
  const isVol = s.currentUser?.accountRole === "volunteer";
  try {
    await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "syncWorkspace",
        workspace: {
          ...(!isVol || hasPermission(s.currentUser, "manage_events") ? { events: s.events } : {}),
          ...(!isVol ||
          hasPermission(s.currentUser, "gate_scanner") ||
          hasPermission(s.currentUser, "on_spot_register") ||
          hasPermission(s.currentUser, "name_list")
            ? { teams: s.teams }
            : {}),
          ...(!isVol || hasPermission(s.currentUser, "submissions")
            ? { submissions: s.submissions }
            : {}),
          ...(!isVol || hasPermission(s.currentUser, "judging")
            ? { rubrics: s.rubrics, judgeScores: s.judgeScores }
            : {}),
          ...(!isVol || hasPermission(s.currentUser, "leaderboard")
            ? { finalizedLeaderboards: s.finalizedLeaderboards }
            : {}),
        },
      }),
    });
  } catch {
    // Ignore transient network errors
  }
}

export async function fetchPortalEventsFromServer(): Promise<boolean> {
  if (!canSyncWithServer()) return false;
  try {
    const res = await fetch("/api/workspace?scope=portal", {
      cache: "no-store",
    });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      ok?: boolean;
      events?: Event[];
      sponsorBounties?: SponsorBounty[];
      eventAlerts?: EventAlert[];
    };
    if (data?.ok && Array.isArray(data.events)) {
      useStore.getState().mergeServerWorkspace(
        {
          events: data.events,
          sponsorBounties: data.sponsorBounties,
          eventAlerts: data.eventAlerts,
        },
        "portal"
      );
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function fetchOrganizerWorkspaceFromServer(
  organizerId?: string
): Promise<boolean> {
  if (!canSyncWithServer() || !organizerId) return false;
  try {
    const res = await fetch(
      `/api/workspace?scope=organizer&organizerId=${encodeURIComponent(organizerId)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return false;
    const data = (await res.json()) as {
      ok?: boolean;
      events?: Event[];
      teams?: RegisteredTeam[];
      submissions?: MilestoneSubmission[];
      rubrics?: RubricDimension[];
      judgeScores?: JudgeScore[];
      finalizedLeaderboards?: Record<string, boolean>;
      volunteers?: Array<Omit<OrganizerAccount, "password">>;
    };
    if (data?.ok) {
      useStore.getState().mergeServerWorkspace(data, "organizer");
      return true;
    }
    return false;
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
  updateAccountPlan: (plan: "single" | "pro" | "enterprise") => void;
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
    | "volunteers";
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
  submitMilestone: (sub: Omit<MilestoneSubmission, "id" | "submittedAt">) => void;

  // Rubrics & Judging
  rubrics: RubricDimension[];
  addRubric: (rubric: Omit<RubricDimension, "id">) => void;
  updateRubric: (id: string, updates: Partial<RubricDimension>) => void;
  deleteRubric: (id: string) => void;

  judgeScores: JudgeScore[];
  submitScore: (score: Omit<JudgeScore, "id" | "evaluatedAt" | "totalRaw">) => void;

  // Leaderboard Finalization
  finalizedLeaderboards: Record<string, boolean>;
  toggleFinalizeLeaderboard: (eventId: string, finalized: boolean) => void;

  // Certificate Studio (Canva-Grade BYOD + Bulk Generation)
  certStudioView: "editor" | "gallery";
  setCertStudioView: (view: "editor" | "gallery") => void;
  certGalleryTab: "participation" | "winner";
  setCertGalleryTab: (tab: "participation" | "winner") => void;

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
  frozenLeaderboardSnapshots: Record<
    string,
    Array<{
      teamId: string;
      teamName: string;
      projectTitle: string;
      memberCount: number;
      collegeName: string;
      judgeCount: number;
      avgRaw: number;
      normalized: number;
      feedback: string;
      rank: number;
    }>
  >;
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
      judgeAssignments?: JudgeAssignment[];
      coiEnabledByEvent?: Record<string, boolean>;
      mentorTickets?: MentorTicket[];
      sponsorBounties?: SponsorBounty[];
      eventAlerts?: EventAlert[];
    },
    mode: "portal" | "organizer"
  ) => void;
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
            organizer.accountRole === "volunteer"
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
      updateAccountPlan: (plan) => {
        const user = get().currentUser;
        if (!user) return;
        set((state) => ({
          currentUser: { ...user, plan },
          accounts: state.accounts.map((a) =>
            a.id === user.id ? { ...a, plan } : a
          ),
        }));
        syncOrganizerAuth({
          action: "updatePlan",
          organizerId: user.id,
          email: user.email,
          plan,
        });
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
        set({ currentUser: null, viewMode: "landing", selectedEventId: "" });
        signOutSupabaseSession();
      },

      currentParticipant: null,
      setParticipantSession: (participant, serverTeams, serverSubmissions) => {
        set((state) => {
          const mergeById = <T extends { id: string }>(
            incoming: T[] | undefined,
            existing: T[]
          ): T[] => {
            if (!incoming || incoming.length === 0) return existing;
            const map = new Map<string, T>();
            for (const item of existing) map.set(item.id, item);
            for (const item of incoming) map.set(item.id, item);
            return Array.from(map.values());
          };

          return {
            currentParticipant: participant,
            teams: mergeById(serverTeams, state.teams),
            submissions: mergeById(serverSubmissions, state.submissions),
          };
        });
      },
      logoutParticipant: () => {
        set({ currentParticipant: null });
        signOutSupabaseSession();
      },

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
        const newId = `evt-${Date.now()}`;
        const newEvent: Event = {
          ...eventData,
          id: newId,
          ownerId: getWorkspaceOwnerId(get().currentUser),
          currentTeamsCount: 0,
          updatedAt: new Date().toISOString(),
        };
        const defaultCheckpoints = buildDefaultCheckpointsForEvent(newId);
        set((state) => ({
          events: [newEvent, ...state.events],
          checkpoints: [...state.checkpoints, ...defaultCheckpoints],
          selectedEventId: newId,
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
            updatedEvent = { ...e, ...updates, updatedAt: now };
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
          id: p.id || `phase-${Date.now()}-${idx + 1}`,
          order: idx + 1,
        }));
        let updatedEvent: Event | undefined;
        const now = new Date().toISOString();
        set((state) => ({
          events: state.events.map((e) => {
            if (e.id !== eventId) return e;
            updatedEvent = { ...e, phases: normalizedPhases, updatedAt: now };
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
        const ticketId = `CF-TKT-${Math.floor(1000 + Math.random() * 9000)}`;
        const teamId = `tm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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
        syncToServer({ action: "registerTeam", team: newTeam });
        return newTeam;
      },
      toggleCheckIn: (teamId) => {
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
        syncToServer({ action: "toggleCheckIn", teamId });
      },
      checkInTeamMembers: (teamId, presentMemberIds) => {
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
        syncToServer({ action: "toggleMemberPresence", teamId, memberId });
      },

      submissions: [],
      submitMilestone: (subData) => {
        const newSub: MilestoneSubmission = {
          ...subData,
          id: `sub-${Date.now()}`,
          submittedAt: new Date().toISOString(),
        };
        set((state) => ({
          submissions: [
            newSub,
            ...state.submissions.filter((s) => {
              if (s.teamId !== subData.teamId) return true;
              if (subData.phaseId && s.phaseId) {
                return s.phaseId !== subData.phaseId;
              }
              return s.phase !== subData.phase;
            }),
          ],
        }));
        syncToServer({ action: "submitMilestone", submission: newSub });
      },

      rubrics: INITIAL_RUBRICS,
      addRubric: (rubricData) => {
        const created: RubricDimension = { ...rubricData, id: `r-${Date.now()}` };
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
          });
          if (!access.allowed) return;
        }
        const eventRubrics = state.rubrics.filter(
          (r) => r.eventId === scoreData.eventId
        );
        const weightedTotal =
          eventRubrics.length > 0
            ? Math.round(calculateWeightedScore(scoreData.scores, eventRubrics))
            : Math.round(
                (Object.values(scoreData.scores).reduce((a, b) => a + b, 0) /
                  (Object.keys(scoreData.scores).length || 1)) *
                  10
              );
        const newScore: JudgeScore = {
          ...scoreData,
          id: `sc-${Date.now()}`,
          totalRaw: Math.min(100, Math.max(0, weightedTotal)),
          normalizedScore: Math.min(100, Math.max(0, weightedTotal)),
          evaluatedAt: new Date().toISOString(),
        };
        set((prev) => ({
          judgeScores: [
            newScore,
            ...prev.judgeScores.filter(
              (s) =>
                s.teamId !== scoreData.teamId ||
                s.judgeName !== scoreData.judgeName
            ),
          ],
        }));
        syncToServer({ action: "submitJudgeScore", judgeScore: newScore });
      },

      finalizedLeaderboards: {},
      frozenLeaderboardSnapshots: {},
      toggleFinalizeLeaderboard: (eventId, finalized) => {
        set((state) => {
          const nextFrozen = { ...state.frozenLeaderboardSnapshots };
          if (!finalized) {
            delete nextFrozen[eventId];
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
        const templateConfig: CertificateConfig = {
          ...get().certConfig,
          eventId,
        };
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
            ...batch,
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
      generateWinnerCertificatesFromLeaderboard: (eventId) => {
        const state = get();
        const event = state.events.find((e) => e.id === eventId) || state.events[0];
        const eventTitle = event?.title || "HackCampus 2026";
        const winners = buildWinnerRecipientsFromLeaderboard(
          state.teams,
          state.judgeScores,
          state.submissions,
          event,
          3
        );
        const winnerTemplate = buildWinnerTemplateFromBase({
          ...state.certConfig,
          eventId,
        });
        const batch = generateBulkCertificates(
          winnerTemplate,
          winners,
          eventTitle,
          "winner"
        );
        set((prev) => ({
          finalizedLeaderboards: {
            ...prev.finalizedLeaderboards,
            [eventId]: true,
          },
          generatedCertificates: [
            // Keep participation certificates untouched when generating winner certificates!
            ...prev.generatedCertificates.filter(
              (c) => !(c.eventId === eventId && c.batchType === "winner")
            ),
            ...batch,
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
          id: existing?.id || `cp-${data.eventId}-${Date.now()}`,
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
        set((state) => ({
          offlineWorkspaceOps: [...state.offlineWorkspaceOps.slice(-199), payload],
        }));
      },
      syncOfflineWorkspaceOps: async () => {
        const pending = [...get().offlineWorkspaceOps];
        if (pending.length === 0 || !canSyncWithServer()) return 0;
        if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;

        let synced = 0;
        const remaining: Record<string, unknown>[] = [];
        for (let i = 0; i < pending.length; i++) {
          try {
            const res = await fetch("/api/workspace", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(pending[i]),
            });
            if (res.ok || res.status < 500) {
              synced++;
            } else {
              remaining.push(...pending.slice(i));
              break;
            }
          } catch {
            remaining.push(...pending.slice(i));
            break;
          }
        }
        set({ offlineWorkspaceOps: remaining });
        return synced;
      },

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
          id: `mt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
        syncToServer({ action: "createMentorTicket", ticket });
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
          id: existing?.id || data.id || `mm-${Date.now()}`,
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
        syncToServer({ action: "upsertMatchmakingProfile", profile });
        return profile;
      },
      sendTeamJoinRequest: (reqData) => {
        const req: TeamJoinRequest = {
          ...reqData,
          id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
        syncToServer({ action: "createJoinRequest", joinRequest: req });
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

        syncToServer({ action: "respondJoinRequest", requestId, requestStatus: status });
        return { ok: true };
      },

      sponsorBounties: [],
      eventAlerts: [],
      upsertSponsorBounty: (data) => {
        const existing = data.id
          ? get().sponsorBounties.find((b) => b.id === data.id)
          : undefined;
        const bounty: SponsorBounty = {
          id: existing?.id || `bounty-${Date.now()}`,
          eventId: data.eventId,
          sponsorName: data.sponsorName.trim(),
          bountyTitle: data.bountyTitle.trim(),
          problemStatement: data.problemStatement.trim(),
          prizeAmount: data.prizeAmount.trim() || "Special Track Prize",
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
          id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          eventAlerts: [alert, ...state.eventAlerts],
        }));
        void dispatchEventAlert(alert);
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
          if (mode === "portal") {
            return {
              events: Array.isArray(data.events) ? data.events : state.events,
              ...(Array.isArray(data.sponsorBounties)
                ? { sponsorBounties: data.sponsorBounties }
                : {}),
              ...(Array.isArray(data.eventAlerts) ? { eventAlerts: data.eventAlerts } : {}),
            };
          }

          const mergeById = <T extends { id: string }>(
            serverItems: T[] | undefined,
            localItems: T[]
          ): T[] => {
            const map = new Map<string, T>();
            for (const item of localItems) map.set(item.id, item);
            for (const item of serverItems || []) map.set(item.id, item);
            return Array.from(map.values());
          };

          const eventMap = new Map<string, Event>();
          for (const item of state.events) eventMap.set(item.id, item);
          for (const srv of data.events || []) {
            const loc = eventMap.get(srv.id);
            if (
              !loc ||
              !loc.updatedAt ||
              (srv.updatedAt && srv.updatedAt >= loc.updatedAt)
            ) {
              eventMap.set(srv.id, srv);
            }
          }
          const mergedEvents = Array.from(eventMap.values());
          const mergedTeams = mergeById(data.teams, state.teams);
          const mergedSubs = mergeById(data.submissions, state.submissions);
          const mergedRubrics = mergeById(data.rubrics, state.rubrics);
          const mergedScores = mergeById(data.judgeScores, state.judgeScores);

          return {
            events: mergedEvents,
            teams: mergedTeams,
            submissions: mergedSubs,
            rubrics: mergedRubrics,
            judgeScores: mergedScores,
            checkpoints: mergeById(data.checkpoints, state.checkpoints),
            checkpointScans: deduplicateAndMergeCheckpointScans(
              state.checkpointScans,
              data.checkpointScans || [],
              mergeById(data.checkpoints, state.checkpoints)
            ).merged,
            judgeAssignments: mergeById(data.judgeAssignments, state.judgeAssignments),
            ...(data.coiEnabledByEvent
              ? {
                  coiEnabledByEvent: {
                    ...state.coiEnabledByEvent,
                    ...data.coiEnabledByEvent,
                  },
                }
              : {}),
            mentorTickets: mergeById(data.mentorTickets, state.mentorTickets),
            sponsorBounties: mergeById(data.sponsorBounties, state.sponsorBounties),
            eventAlerts: mergeById(data.eventAlerts, state.eventAlerts),
            ...(data.finalizedLeaderboards
              ? {
                  finalizedLeaderboards: {
                    ...state.finalizedLeaderboards,
                    ...data.finalizedLeaderboards,
                  },
                }
              : {}),
            ...(Array.isArray((data as { volunteers?: Array<Omit<OrganizerAccount, "password">> }).volunteers)
              ? {
                  volunteers: (data as { volunteers: Array<Omit<OrganizerAccount, "password">> }).volunteers,
                }
              : {}),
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
        const mergedCertConfig = persisted.certConfig || currentState.certConfig;
        const hydratedCerts = persisted.compactCertificates
          ? hydrateCertificatesFromStorage(
              persisted.compactCertificates,
              persisted.certTemplates,
              mergedCertConfig
            )
          : persisted.generatedCertificates || currentState.generatedCertificates;

        return {
          ...currentState,
          ...persisted,
          viewMode: currentState.viewMode,
          activeSection: currentState.activeSection,
          certConfig: mergedCertConfig,
          generatedCertificates: hydratedCerts,
        };
      },
    }
  )
);
