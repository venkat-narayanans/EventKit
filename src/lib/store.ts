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
  RegisteredTeam,
  TeamMember,
  MilestoneSubmission,
  OrganizerAccount,
  ParticipantAccount,
  RubricDimension,
  JudgeScore,
  CertificateConfig,
  CanvasElement,
  CertificateRecipient,
  GeneratedCertificate,
  CertificateVerificationRecord,
} from "@/types";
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
  try {
    void fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {
    // Non-fatal in offline/test contexts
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
  try {
    await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "syncWorkspace",
        workspace: {
          events: s.events,
          teams: s.teams,
          submissions: s.submissions,
          rubrics: s.rubrics,
          judgeScores: s.judgeScores,
          finalizedLeaderboards: s.finalizedLeaderboards,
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
    const data = (await res.json()) as { ok?: boolean; events?: Event[] };
    if (data?.ok && Array.isArray(data.events)) {
      useStore.getState().mergeServerWorkspace({ events: data.events }, "portal");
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
  }));
}

export function getEventPhases(event?: Event | null): EventPhase[] {
  if (!event?.phases || event.phases.length === 0) return [];
  return [...event.phases].sort((a, b) => a.order - b.order);
}

export function getOrganizerEvents(
  events: Event[],
  currentUserId?: string
): Event[] {
  if (!currentUserId) return [];
  return events.filter((e) => e.ownerId === currentUserId);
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
    },
    navigateToDashboard?: boolean
  ) => void;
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
    | "judging"
    | "leaderboard"
    | "certificates"
    | "compliance";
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
  clearGeneratedCertificates: (eventId: string) => void;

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
          subscriptionStatus: "pending_payment",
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
        // Transparently upgrade any legacy unhashed local account password on login
        const normalizedMatch: OrganizerAccount = {
          ...match,
          subscriptionStatus: match.subscriptionStatus || "pending_payment",
          password: !isHashedPassword(match.password)
            ? hashPassword(password)
            : match.password,
        };
        const upgradedAccounts = get().accounts.map((a) =>
          a.id === match.id ? normalizedMatch : a
        );

        const { password: _pw, ...safeUser } = normalizedMatch;
        const ownedEvents = getOrganizerEvents(get().events, normalizedMatch.id);
        set({
          accounts: upgradedAccounts,
          currentUser: safeUser,
          viewMode: "dashboard",
          activeSection: get().activeSection === "scanner" ? "scanner" : "events",
          selectedEventId: ownedEvents[0]?.id || "",
        });
        return { ok: true };
      },
      setOrganizerSession: (organizer, workspace, navigateToDashboard = true) => {
        if (workspace) {
          get().mergeServerWorkspace(workspace, "organizer");
        }
        const currentEvents = get().events;
        const ownedEvents = getOrganizerEvents(currentEvents, organizer.id);
        set((state) => {
          const exists = state.accounts.some((a) => a.id === organizer.id || a.email.toLowerCase() === organizer.email.toLowerCase());
          const updatedAccounts = exists
            ? state.accounts.map((a) =>
                a.id === organizer.id || a.email.toLowerCase() === organizer.email.toLowerCase()
                  ? { ...a, ...organizer }
                  : a
              )
            : [...state.accounts, { ...organizer, password: "" }];

          return {
            accounts: updatedAccounts,
            currentUser: organizer,
            ...(navigateToDashboard
              ? {
                  viewMode: "dashboard" as const,
                  activeSection:
                    state.activeSection === "scanner" ? ("scanner" as const) : ("events" as const),
                  selectedEventId: ownedEvents[0]?.id || "",
                }
              : {}),
          };
        });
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
        const newId = `evt-${Date.now()}`;
        const newEvent: Event = {
          ...eventData,
          id: newId,
          ownerId: get().currentUser?.id,
          currentTeamsCount: 0,
          updatedAt: new Date().toISOString(),
        };
        set((state) => ({
          events: [newEvent, ...state.events],
          selectedEventId: newId,
          activeSection: "events",
        }));
        syncToServer({ action: "upsertEvent", event: newEvent });
      },
      updateEvent: (id, updates) => {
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
        set((state) => {
          const remaining = state.events.filter((e) => e.id !== id);
          const remainingOwned = getOrganizerEvents(
            remaining,
            state.currentUser?.id
          );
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
        const rawScore = Object.values(scoreData.scores).reduce((a, b) => a + b, 0) / (Object.keys(scoreData.scores).length || 1) * 10;
        const newScore: JudgeScore = {
          ...scoreData,
          id: `sc-${Date.now()}`,
          totalRaw: Math.min(100, Math.round(rawScore)),
          normalizedScore: Math.min(100, Math.round(rawScore)),
          evaluatedAt: new Date().toISOString(),
        };
        set((state) => ({
          judgeScores: [newScore, ...state.judgeScores.filter((s) => s.teamId !== scoreData.teamId || s.judgeName !== scoreData.judgeName)],
        }));
        syncToServer({ action: "submitJudgeScore", judgeScore: newScore });
      },

      finalizedLeaderboards: {},
      toggleFinalizeLeaderboard: (eventId, finalized) => {
        set((state) => ({
          finalizedLeaderboards: {
            ...state.finalizedLeaderboards,
            [eventId]: finalized,
          },
        }));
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
      clearGeneratedCertificates: (eventId) => {
        set((state) => ({
          generatedCertificates: state.generatedCertificates.filter((c) => c.eventId !== eventId),
        }));
      },

      resetAll: () => {
        set({
          events: [],
          teams: [],
          submissions: [],
          rubrics: [],
          judgeScores: [],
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
            finalizedLeaderboards: {
              ...state.finalizedLeaderboards,
              ...(data.finalizedLeaderboards || {}),
            },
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
          selectedEventId: state.selectedEventId,
          events: state.events,
          teams: state.teams,
          submissions: state.submissions,
          rubrics: state.rubrics,
          judgeScores: state.judgeScores,
          finalizedLeaderboards: state.finalizedLeaderboards,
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
