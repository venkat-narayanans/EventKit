import React from "react";
import { MapPin } from "lucide-react";
import { buildAppUrl } from "@/lib/navigation";
import { whyClosed } from "@/lib/eventStage";
import { hasPassed } from "@/lib/eventTime";
import type { Event } from "@/types";
import { feeLabel, formatClock } from "./ui";

export function eventState(event: Event) {
  // 0 means the organiser set no limit.
  const placesLeft = event.maxTeams > 0 ? Math.max(0, event.maxTeams - event.currentTeamsCount) : Infinity;
  const isOver =
    event.stage === "results" || event.stage === "archived" || hasPassed(event.endDate, event.timezoneOffsetMinutes);
  const isClosed = isOver || whyClosed(event) !== null;
  const canWait = !isClosed && placesLeft === 0 && Boolean(event.hasWaitlist);
  return {
    placesLeft,
    isOver,
    isClosed,
    /** Full, but more squads may wait for a free place. */
    canWait,
    canRegister: !isClosed && (placesLeft > 0 || canWait),
    label: event.resultsPublishedAt
      ? "Results are out"
      : isOver
      ? "Finished"
      : event.pausedAt
      ? "Registration paused"
      : event.stage === "published"
      ? "Opens soon"
      : isClosed
      ? "Registration closed"
      : canWait
      ? "Full, waitlist open"
      : placesLeft === 0
      ? "Full"
      : placesLeft === Infinity
      ? "Registration open"
      : placesLeft === 1
      ? "1 place left"
      : `${placesLeft} places left`,
  };
}

interface EventTicketProps {
  event: Event;
  isRegistered: boolean;
  onOpen: () => void;
}

/** One event in the list, drawn as an admit pass with its date on the stub. */
export const EventTicket: React.FC<EventTicketProps> = ({ event, isRegistered, onOpen }) => {
  const start = new Date(event.startDate);
  const { label, isOver } = eventState(event);
  return (
    <a
      href={buildAppUrl({ view: "portal", eventId: event.id })}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpen();
      }}
      className="group relative flex min-h-[8.5rem] overflow-hidden rounded-3xl border border-slate-300 bg-white transition-transform duration-100 active:scale-[0.985]"
    >
      <span
        className={`flex w-[5.25rem] shrink-0 flex-col items-center justify-center ${
          isOver ? "bg-slate-200 text-slate-700" : "bg-slate-900 text-white"
        }`}
      >
        <span className={`text-sm font-semibold ${isOver ? "" : "text-amber-400"}`}>
          {start.toLocaleDateString("en-IN", { month: "short" })}
        </span>
        <span className="text-[2.5rem] font-semibold leading-none tabular-nums tracking-[-0.04em]">{start.getDate()}</span>
        <span className="mt-1 text-sm">{start.toLocaleDateString("en-IN", { weekday: "short" })}</span>
      </span>
      {/* The punched notches where the stub tears off. */}
      <span aria-hidden="true" className="absolute left-[4.5rem] top-[-0.8rem] h-6 w-6 rounded-full border border-slate-300 bg-slate-50" />
      <span aria-hidden="true" className="absolute bottom-[-0.8rem] left-[4.5rem] h-6 w-6 rounded-full border border-slate-300 bg-slate-50" />
      <span className="flex min-w-0 flex-1 flex-col py-4 pl-5 pr-4">
        <span className="line-clamp-2 text-lg font-semibold leading-snug tracking-[-0.015em] group-hover:underline">{event.title}</span>
        <span className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {formatClock(event.startDate)}, {event.venue}
          </span>
        </span>
        <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 pt-3 text-sm">
          <span className="font-semibold">{feeLabel(event)}</span>
          {isRegistered ? (
            <span className="rounded-lg bg-emerald-600 px-2.5 py-0.5 font-semibold text-white">Registered</span>
          ) : (
            <span className="text-slate-600">{label}</span>
          )}
        </span>
      </span>
    </a>
  );
};
