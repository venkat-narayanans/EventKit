import type { EmailDelivery, EventMessage, MessageAudience, RegisteredTeam } from "@/types";
import { isAdmitted } from "./eventStage";
import { newId } from "./ids";
import { isValidEmail } from "./security";
import { getServerWorkspace, saveState } from "./serverStore";

export const AUDIENCES: Record<MessageAudience, string> = {
  everyone: "Everyone who registered",
  approved: "Squads with a place",
  waitlisted: "Squads on the waitlist",
  not_submitted: "Squads that have not handed in",
  winners: "Winners (first three places)",
  unpaid: "Squads that have not paid",
};
export const isAudience = (value: unknown): value is MessageAudience =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(AUDIENCES, value);

/** Who gets it now. Worked out when it is sent, not when it was written. */
export function recipients(eventId: string, audience: MessageAudience): string[] {
  const state = getServerWorkspace();
  const teams = state.teams.filter((t) => t.eventId === eventId && !t.cancelledAt);
  const handedIn = new Set(state.submissions.filter((s) => s.eventId === eventId && !s.isDraft).map((s) => s.teamId));
  const event = state.events.find((e) => e.id === eventId);
  // Winners are told only after the results are public.
  const winners = new Set(
    event?.resultsPublishedAt ? (state.frozenLeaderboards[eventId] || []).filter((r) => r.rank <= 3).map((r) => r.teamId) : []
  );
  const picks: Record<MessageAudience, (t: RegisteredTeam) => boolean> = {
    everyone: () => true,
    approved: isAdmitted,
    waitlisted: (t) => t.admission === "waitlisted",
    not_submitted: (t) => isAdmitted(t) && !handedIn.has(t.id),
    winners: (t) => winners.has(t.id),
    unpaid: (t) => isAdmitted(t) && t.paymentStatus === "pending",
  };
  const emails = teams
    .filter(picks[audience])
    .flatMap((t) => [t.leaderEmail, ...t.members.map((m) => m.email)])
    .map((e) => (e || "").trim().toLowerCase())
    .filter(isValidEmail);
  return Array.from(new Set(emails));
}

/** Turns every message whose time has come into one email per person. Safe to run twice. */
export function releaseDueMessages(now = new Date()): number {
  const state = getServerWorkspace();
  const due = state.messages.filter((m) => m.status === "scheduled" && m.sendAt <= now.toISOString());
  if (due.length === 0) return 0;
  const known = new Set(state.deliveries.map((d) => d.id));
  const added: EmailDelivery[] = [];
  for (const message of due) {
    recipients(message.eventId, message.audience).forEach((to, i) => {
      // The id depends on the message and the person, so a second server cannot add it again.
      const id = `mail-${message.id}-${i}`;
      if (known.has(id)) return;
      added.push({
        id,
        messageId: message.id,
        ownerId: message.ownerId,
        eventId: message.eventId,
        kind: "message",
        to,
        subject: message.subject,
        body: message.body,
        status: "waiting",
        tries: 0,
        createdAt: now.toISOString(),
      });
    });
  }
  const ids = new Set(due.map((m) => m.id));
  saveState({
    ...state,
    messages: state.messages.map((m) => (ids.has(m.id) ? { ...m, status: "sent" as const, finishedAt: now.toISOString() } : m)),
    deliveries: [...added, ...state.deliveries],
  });
  return added.length;
}

export function deliveryCounts(messageId: string): Record<EmailDelivery["status"], number> {
  const counts = { waiting: 0, sent: 0, failed: 0, held: 0 };
  for (const d of getServerWorkspace().deliveries) if (d.messageId === messageId) counts[d.status] += 1;
  return counts;
}

export function saveMessage(input: Omit<EventMessage, "id" | "createdAt" | "status">): EventMessage {
  const state = getServerWorkspace();
  const message: EventMessage = { ...input, id: newId("msg"), status: "scheduled", createdAt: new Date().toISOString() };
  saveState({ ...state, messages: [message, ...state.messages] });
  return message;
}
