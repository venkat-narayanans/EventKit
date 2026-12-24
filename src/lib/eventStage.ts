import type { Event, EventStage, RegisteredTeam } from "@/types";
import { hasPassed } from "./eventTime";

/** The stages of an event, in order. Used by the server and by every screen. */
export const EVENT_STAGES: Record<EventStage, { label: string; note: string }> = {
  draft: { label: "Draft", note: "Only you and your team can see it." },
  published: { label: "Published", note: "Students see it, but cannot register yet." },
  registration_open: { label: "Registration open", note: "Students can register until the closing date." },
  running: { label: "Running", note: "The event is on. Registration is closed." },
  judging: { label: "Judging", note: "Judges are scoring. Registration is closed." },
  results: { label: "Results", note: "The event is over." },
  archived: { label: "Archived", note: "Hidden from new students. Nothing is deleted." },
};

export const isEventStage = (value: unknown): value is EventStage =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(EVENT_STAGES, value);

type Timed = Pick<Event, "stage" | "startDate" | "endDate" | "registrationDeadline" | "timezoneOffsetMinutes">;

/** Where the event stands now. An event with open registration moves on with its dates. */
export function stageOf(event: Timed, now: number = Date.now()): EventStage {
  if (event.stage && event.stage !== "registration_open") return event.stage;
  if (hasPassed(event.endDate, event.timezoneOffsetMinutes, now)) return "judging";
  if (hasPassed(event.startDate, event.timezoneOffsetMinutes, now)) {
    return hasPassed(event.registrationDeadline, event.timezoneOffsetMinutes, now) ? "running" : "registration_open";
  }
  return hasPassed(event.registrationDeadline, event.timezoneOffsetMinutes, now) ? "published" : "registration_open";
}

/** Why nobody can register now, in words for students. Null when registration is open. */
export function whyClosed(event: Event, now: number = Date.now()): string | null {
  if (event.isHidden || event.stage === "draft") return "This event is not open to students yet.";
  if (event.stage === "archived") return "This event is over.";
  if (event.pausedAt) return "Registration for this event is paused.";
  if (event.stage === "published") return "Registration has not opened yet.";
  if (
    (event.stage && event.stage !== "registration_open") ||
    hasPassed(event.registrationDeadline, event.timezoneOffsetMinutes, now)
  ) {
    return "Registration for this event has closed.";
  }
  return null;
}

/** A phase closes at its deadline. Without phases, hand-in closes when judging starts or the event ends. */
export function isHandInClosed(event: Event, phase?: { deadline?: string }, now?: number): boolean {
  if (["results", "archived"].includes(event.stage || "")) return true;
  if (phase) return hasPassed(phase.deadline, event.timezoneOffsetMinutes, now);
  return event.stage === "judging" || hasPassed(event.endDate, event.timezoneOffsetMinutes, now);
}

/** Squads are fixed once registration closes. The organiser can still change them. */
export const isTeamLocked = (event: Event, now?: number): boolean =>
  (Boolean(event.stage) && !["published", "registration_open"].includes(event.stage!)) ||
  hasPassed(event.registrationDeadline, event.timezoneOffsetMinutes, now);

/** False for squads that wait, were declined or cancelled. They have no place, pay nothing and cannot enter. */
export const isAdmitted = (team: Pick<RegisteredTeam, "admission" | "cancelledAt">): boolean =>
  !team.cancelledAt && (!team.admission || team.admission === "approved");

export const ADMISSION_LABELS = {
  waiting: "Waiting for approval",
  waitlisted: "On the waitlist",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
} as const;

export const admissionOf = (team: Pick<RegisteredTeam, "admission" | "cancelledAt">): keyof typeof ADMISSION_LABELS =>
  team.cancelledAt ? "cancelled" : team.admission || "approved";
