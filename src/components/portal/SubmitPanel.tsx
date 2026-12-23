"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import { getEventPhases, useStore } from "@/lib/store";
import { hasPassed } from "@/lib/eventTime";
import { formatPhaseDeadlineCountdown } from "@/lib/appInstallAndAlerts";
import type { Event, RegisteredTeam } from "@/types";
import { Blank, Field, formatClock, formatDay, Notice, pbtn, pfield } from "./ui";

interface SubmitPanelProps {
  event: Event;
  squads: RegisteredTeam[];
  isSignedIn: boolean;
  onSignIn: () => void;
  onRegister: () => void;
}

export const SubmitPanel: React.FC<SubmitPanelProps> = ({ event, squads, isSignedIn, onSignIn, onRegister }) => {
  const { submissions, submitMilestone, currentParticipant, offlineWorkspaceOps } = useStore();
  const [phaseId, setPhaseId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [project, setProject] = useState("");
  const [github, setGithub] = useState("");
  const [demo, setDemo] = useState("");
  const [deck, setDeck] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const phases = getEventPhases(event);
  const isClosed = (deadline?: string) => hasPassed(deadline, event.timezoneOffsetMinutes);
  const phase = phases.find((p) => p.id === phaseId) || phases.find((p) => !isClosed(p.deadline)) || phases[0];
  const squad = squads.find((t) => t.id === teamId) || squads[0];

  if (!phase) {
    return <Blank title="Nothing to hand in yet" text="When the organiser asks for your work, you send the links here." />;
  }
  if (!squad) {
    return (
      <Blank title="Register first" text="Only registered squads can hand in work. If a teammate registered you, log in with the email they used.">
        <button type="button" onClick={onRegister} className={pbtn.primary}>
          Register your squad
        </button>
        {!isSignedIn && (
          <button type="button" onClick={onSignIn} className={pbtn.secondary}>
            Log in
          </button>
        )}
      </Blank>
    );
  }

  const sentFor = (p: (typeof phases)[number]) =>
    submissions.find(
      (s) =>
        s.eventId === event.id &&
        s.teamId === squad.id &&
        (s.phaseId ? s.phaseId === p.id : s.phase === p.order)
    );
  const sent = sentFor(phase);
  const closed = isClosed(phase.deadline);
  const optional = (required?: boolean) => (required ? "" : " (optional)");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (closed) return;
    if (!github.trim() && !demo.trim() && !deck.trim()) {
      setMessage("Add at least one link.");
      return;
    }
    setMessage(null);
    setSaved(false);
    const outcome = await submitMilestone({
      teamId: squad.id,
      teamName: squad.teamName,
      participantId: currentParticipant?.id,
      eventId: event.id,
      phase: phase.order,
      phaseId: phase.id,
      phaseTitle: phase.title,
      problemStatement: project.trim() || phase.title,
      submissionNotes: notes.trim() || undefined,
      techStack: ["Web", "Submission"],
      githubRepoUrl: github.trim() || demo.trim() || deck.trim(),
      liveDemoUrl: demo.trim() || undefined,
      presentationDeckUrl: deck.trim() || undefined,
      commitsCount: 1,
    });
    if (outcome.status === "queued") return;
    if (outcome.status === "refused") {
      setMessage(outcome.error || "The links were not accepted. Please try again.");
      return;
    }
    setSaved(true);
  };

  return (
    <div className="space-y-6">
      {phases.length > 1 && (
        <div role="group" aria-label="What to hand in" className="divide-y divide-slate-200 rounded-3xl border border-slate-200 bg-white">
          {phases.map((p) => {
            const countdown = formatPhaseDeadlineCountdown(p.deadline);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === phase.id}
                onClick={() => {
                  setPhaseId(p.id);
                  setSaved(false);
                  setMessage(null);
                }}
                className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span
                  aria-hidden="true"
                  className={`h-5 w-5 shrink-0 rounded-full border-2 ${p.id === phase.id ? "border-[6px] border-slate-900" : "border-slate-400"}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold">{p.title}</span>
                  <span className="text-sm text-slate-600">
                    {sentFor(p) ? "Sent" : isClosed(p.deadline) ? "Closed" : countdown?.label || "Open"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div>
        <h2 className="text-2xl font-semibold">{phase.title}</h2>
        {phase.deadline && (
          <p className="mt-1 text-base text-slate-600">
            {closed ? "Closed" : "Due"} {formatDay(phase.deadline)}
            {phase.deadline.includes("T") && `, ${formatClock(phase.deadline)}`}
          </p>
        )}
        <p className="mt-3 whitespace-pre-line text-base text-slate-800">{phase.instructions}</p>
      </div>

      {sent && (
        <div className="rounded-3xl bg-emerald-50 p-4 text-base text-emerald-900">
          <p className="font-semibold">{sent.teamName} has sent this. You can send new links until it closes.</p>
          <p className="mt-1 flex flex-wrap gap-x-5">
            {(
              [
                ["Code", sent.githubRepoUrl],
                ["Live demo", sent.liveDemoUrl],
                ["Slides", sent.presentationDeckUrl],
              ] as const
            ).map(
              ([label, url]) =>
                url && (
                  <a key={label} href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-2">
                    {label}
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )
            )}
          </p>
        </div>
      )}

      {!closed && (
        <form onSubmit={handleSubmit} className="space-y-5">
          {squads.length > 1 && (
            <Field label="Squad">
              <select value={squad.id} onChange={(e) => setTeamId(e.target.value)} className={pfield}>
                {squads.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Project name">
            <input type="text" required placeholder="Street-level flood alerts" value={project} onChange={(e) => setProject(e.target.value)} className={pfield} />
          </Field>
          <Field label={`GitHub repository${optional(phase.requireGithub)}`}>
            <input type="url" inputMode="url" required={Boolean(phase.requireGithub)} placeholder="https://github.com/team/project" value={github} onChange={(e) => setGithub(e.target.value)} className={pfield} />
          </Field>
          <Field label={`Live demo${optional(phase.requireDemo)}`}>
            <input type="url" inputMode="url" required={Boolean(phase.requireDemo)} placeholder="https://" value={demo} onChange={(e) => setDemo(e.target.value)} className={pfield} />
          </Field>
          <Field label={`Slides or document${optional(phase.requireDeck)}`}>
            <input type="url" inputMode="url" required={Boolean(phase.requireDeck)} placeholder="https://" value={deck} onChange={(e) => setDeck(e.target.value)} className={pfield} />
          </Field>
          <Field label="Notes (optional)">
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${pfield} !h-auto py-3`} />
          </Field>
          {offlineWorkspaceOps.some((c) => c.action === "submitMilestone") && (
            <Notice>You are offline or the server is busy. Your links are kept on this phone and will be sent.</Notice>
          )}
          {message && <Notice tone="bad">{message}</Notice>}
          {saved && <Notice tone="good">Your links were sent.</Notice>}
          <button type="submit" className={`${pbtn.primary} w-full`}>
            {sent ? "Send new links" : "Send links"}
          </button>
        </form>
      )}
    </div>
  );
};
