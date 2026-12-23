"use client";

import React from "react";
import { flushSync } from "react-dom";
import type { Event } from "@/types";

const STUBS = ["bg-amber-400 text-slate-900", "bg-blue-600 text-white", "bg-rose-600 text-white", "bg-emerald-600 text-white"];

/** Each event keeps its own colour, given out in the order the events were made. */
export function eventStub(event: Pick<Event, "id">, all: Array<Pick<Event, "id">>): string {
  const place = all.map((e) => e.id).sort().indexOf(event.id);
  return STUBS[Math.max(0, place) % STUBS.length];
}

/** How far away the event is, in calendar days on this device. */
export function eventCountdown(event: Pick<Event, "startDate" | "endDate">, now = new Date()): string {
  const start = new Date(event.startDate);
  if (Number.isNaN(start.getTime())) return "No date yet";
  const end = new Date(event.endDate);
  if (now >= start) return now <= end ? "Happening now" : "Finished";
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(start) - day(now)) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** The torn-off end of the pass, with the date on it. */
export const EventStub: React.FC<{ event: Event; all: Event[]; className?: string }> = ({ event, all, className = "" }) => {
  const start = new Date(event.startDate);
  const dated = !Number.isNaN(start.getTime());
  return (
    <div
      aria-hidden="true"
      style={{ viewTransitionName: stubName(event.id) }}
      className={`ws-stub flex shrink-0 flex-col items-center justify-center rounded-l-2xl text-center ${eventStub(event, all)} ${className}`}
    >
      <span className="text-sm font-semibold">{dated ? start.toLocaleDateString("en-IN", { month: "short" }) : "Date"}</span>
      <span className="text-[2.5rem] font-semibold leading-none tabular-nums tracking-[-0.05em]">{dated ? start.getDate() : "?"}</span>
      <span className="mt-1 text-sm">{dated ? start.toLocaleDateString("en-IN", { weekday: "short" }) : ""}</span>
    </div>
  );
};

const stubName = (id: string) => `stub-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/** Lets the browser carry the stub from one view to the next. Without support, the view just changes. */
export function carryOver(change: () => void) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
  if (still || !doc.startViewTransition) {
    change();
    return;
  }
  doc.startViewTransition(() => flushSync(change));
}
