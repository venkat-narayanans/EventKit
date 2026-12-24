import type { RegisteredTeam } from "@/types";
import type { AccountRole } from "./accountSettings";
import { admissionOf, stageOf } from "./eventStage";
import { getServerWorkspace, participantOwnsTeam, saveState } from "./serverStore";

interface Me {
  id: string;
  email: string;
}

const same = (a: string | undefined, email: string) => (a || "").trim().toLowerCase() === email;

/** Everything saved about one person, for them to keep. No password or key secret, and nobody else's contact details. */
export function collectOwnData(role: AccountRole, me: Me): Record<string, unknown> {
  const state = getServerWorkspace();
  const email = me.email.trim().toLowerCase();
  const strip = <T extends { password?: string }>({ password: _hidden, ...rest }: T) => rest;
  if (role === "organizer") {
    const own = new Set(state.events.filter((e) => e.ownerId === me.id).map((e) => e.id));
    return {
      account: state.organizers.filter((o) => o.id === me.id).map(strip),
      events: state.events.filter((e) => own.has(e.id)),
      payments: state.payeeDetails
        .filter((p) => p.ownerId === me.id)
        .map(({ account, ...p }) => ({ ...p, ...(account ? { account: { gateway: account.gateway, keyId: account.keyId, connectedAt: account.connectedAt } } : {}) })),
      marksGiven: state.judgeScores.filter((s) => s.judgeId === me.id),
      note: "Lists of squads and marks can be exported on each event's pages.",
    };
  }
  const squads = state.teams.filter((t) => participantOwnsTeam(t, me));
  const ids = new Set(squads.map((t) => t.id));
  return {
    account: state.participants.filter((p) => p.id === me.id).map(strip),
    squads: squads.map(({ paymentConfirmed: _by, ...t }) => ({
      ...t,
      leaderEmail: same(t.leaderEmail, email) ? t.leaderEmail : "",
      members: (t.members || []).map((m) => (same(m.email, email) ? m : { ...m, email: "" })),
      event: state.events.find((e) => e.id === t.eventId)?.title,
    })),
    projects: state.submissions.filter((s) => ids.has(s.teamId)),
    files: state.storedFiles.filter((f) => ids.has(f.teamId)).map((f) => f.name),
    refunds: state.refunds.filter((r) => ids.has(r.teamId)).map(({ teamName, amountPaise, reason, status, requestedAt }) => ({ teamName, amountPaise, reason, status, requestedAt })),
    lookingForTeam: state.matchmakingProfiles.filter((p) => same(p.email, email)),
    joinRequests: state.teamJoinRequests.filter((r) => same(r.applicantEmail, email)),
    emails: state.deliveries.filter((d) => same(d.to, email)).map(({ subject, body, status, createdAt }) => ({ subject, body, status, createdAt })),
  };
}

const REMOVED = "Removed at their request";

/** Why this account cannot be deleted now, or null. */
export function whyKeepAccount(role: AccountRole, me: Me): string | null {
  const state = getServerWorkspace();
  if (role === "organizer") {
    const account = state.organizers.find((o) => o.id === me.id);
    if (account?.accountRole === "volunteer") return "Your organiser made this account. Ask them to remove it.";
    const own = new Set(state.events.filter((e) => e.ownerId === me.id).map((e) => e.id));
    return state.teams.some((t) => own.has(t.eventId))
      ? "Students have registered for your events, so their passes, payments and certificates depend on this account. Write to us through the contact page and we will go through it with you."
      : null;
  }
  const busy = state.teams.find((t) => {
    const event = state.events.find((e) => e.id === t.eventId);
    return event && participantOwnsTeam(t, me) && !["results", "archived"].includes(stageOf(event)) && !["cancelled", "declined"].includes(admissionOf(t));
  });
  if (busy) return `You are still in ${busy.teamName}. Leave the squad or cancel its registration first.`;
  const owed = state.refunds.some((r) => r.status === "to_send" && state.teams.some((t) => t.id === r.teamId && participantOwnsTeam(t, me)));
  return owed ? "A refund to your squad is still on its way. Delete the account after it arrives." : null;
}

/** Takes the person out of everything that is kept. Payments and results of the squad stay, without them. */
export function eraseOwnData(role: AccountRole, me: Me): void {
  const state = getServerWorkspace();
  const email = me.email.trim().toLowerCase();
  if (role === "organizer") {
    const own = new Set(state.events.filter((e) => e.ownerId === me.id).map((e) => e.id));
    saveState({
      ...state,
      events: state.events.filter((e) => !own.has(e.id)),
      deletedEventIds: Array.from(new Set([...state.deletedEventIds, ...own])),
      organizers: state.organizers.filter((o) => o.id !== me.id && o.parentOrganizerId !== me.id),
      payeeDetails: state.payeeDetails.filter((p) => p.ownerId !== me.id),
    });
    return;
  }
  const clean = (t: RegisteredTeam): RegisteredTeam => {
    if (!participantOwnsTeam(t, me)) return t;
    const leads = same(t.leaderEmail, email) || t.participantId === me.id;
    return {
      ...t,
      ...(leads ? { leaderEmail: "", leaderName: REMOVED, participantId: undefined, answers: undefined } : {}),
      members: (t.members || []).map((m) =>
        same(m.email, email) || (leads && m.role === "lead") ? { ...m, name: REMOVED, email: "", college: "" } : m
      ),
    };
  };
  const memberIds = new Set(state.teams.flatMap((t) => (t.members || []).filter((m) => same(m.email, email)).map((m) => m.id)));
  const at = new Date().toISOString();
  const gone = [
    ...state.matchmakingProfiles.filter((p) => same(p.email, email)).map((p) => ({ collection: "matchmakingProfiles", id: p.id, at })),
    ...state.teamJoinRequests.filter((r) => same(r.applicantEmail, email)).map((r) => ({ collection: "teamJoinRequests", id: r.id, at })),
  ];
  saveState({
    ...state,
    participants: state.participants.filter((p) => p.id !== me.id && !same(p.email, email)),
    teams: state.teams.map(clean),
    checkpointScans: state.checkpointScans.map((s) => (memberIds.has(s.attendeeId) ? { ...s, attendeeName: REMOVED } : s)),
    matchmakingProfiles: state.matchmakingProfiles.filter((p) => !same(p.email, email)),
    teamJoinRequests: state.teamJoinRequests.filter((r) => !same(r.applicantEmail, email)),
    deliveries: state.deliveries.filter((d) => !same(d.to, email)),
    deletedRecords: [...state.deletedRecords, ...gone],
  });
}
