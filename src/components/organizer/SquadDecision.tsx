"use client";

import React, { useState } from "react";
import { ADMISSION_LABELS, admissionOf, EVENT_STAGES, stageOf } from "@/lib/eventStage";
import { askServer } from "@/lib/store";
import type { Event, EventStage, RegisteredTeam } from "@/types";
import { btn, field } from "./ui";

/** Runs one step on the server and keeps its error for the screen. */
function useAsk() {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ask = async (payload: Parameters<typeof askServer>[0]) => {
    setIsBusy(true);
    const answer = await askServer(payload);
    setIsBusy(false);
    setProblem(answer.ok ? "" : answer.error || "");
  };
  return { isBusy, problem, ask };
}

export const StageBar: React.FC<{ event: Event }> = ({ event }) => {
  const { isBusy, problem, ask } = useAsk();
  const stage = stageOf(event);
  return (
    <section aria-label="Stage" className="ws-panel flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">{EVENT_STAGES[stage].label}</p>
        <p className="text-sm text-slate-600">{EVENT_STAGES[stage].note}</p>
        {problem && <p role="alert" className="mt-1 text-sm text-rose-700">{problem}</p>}
      </div>
      <label className="flex shrink-0 items-center gap-2 text-sm text-slate-700">
        Change to
        <select
          value={event.stage || "registration_open"}
          disabled={isBusy}
          onChange={(e) => void ask({ action: "setEventStage", eventId: event.id, stage: e.target.value as EventStage })}
          className={`${field} !w-auto`}
        >
          {Object.entries(EVENT_STAGES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </select>
      </label>
    </section>
  );
};

/** A squad that waits, was declined or cancelled. */
export const SquadDecision: React.FC<{ team: RegisteredTeam; canDecide: boolean }> = ({ team, canDecide }) => {
  const { isBusy, problem, ask } = useAsk();
  const state = admissionOf(team);
  const decide = (decision: string) => void ask({ action: "decideRegistration", teamId: team.id, decision });
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-3.5 pl-11 sm:px-5 sm:pl-12">
      <p className={`text-sm ${state === "waiting" || state === "waitlisted" ? "text-amber-800" : "text-slate-600"}`}>
        {ADMISSION_LABELS[state]}
        {team.cancelReason && `: ${team.cancelReason}`}
        {problem && <span role="alert" className="block text-rose-700">{problem}</span>}
      </p>
      {canDecide && state !== "cancelled" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={isBusy} onClick={() => decide("approved")} className={btn.secondary}>
            {state === "waitlisted" ? "Give a place" : "Approve"}
          </button>
          {state === "waiting" && <button type="button" disabled={isBusy} onClick={() => decide("waitlisted")} className={btn.quiet}>Waitlist</button>}
          {state !== "declined" && <button type="button" disabled={isBusy} onClick={() => decide("declined")} className={btn.quiet}>Decline</button>}
        </div>
      )}
    </div>
  );
};

/** Track, coupon and answers of one squad. */
export const SquadFacts: React.FC<{ team: RegisteredTeam; event: Event }> = ({ team, event }) => {
  const facts = [
    ["Track", event.tracks?.find((t) => t.id === team.trackId)?.name],
    ["Coupon", team.couponCode && `${team.couponCode}, ₹${team.discount || 0} off`],
    ...(event.questions || []).map((q) => [q.label, team.answers?.[q.id]] as const),
  ].filter(([, value]) => value);
  if (facts.length === 0) return null;
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-slate-600">{label}</dt>
          <dd className="whitespace-pre-line [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
};
