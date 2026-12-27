"use client";

import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { getEventPhases, useStore } from "@/lib/store";
import { ADMISSION_LABELS, admissionOf, isAdmitted, isHandInClosed } from "@/lib/eventStage";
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
  const { submissions, submitMilestone, currentParticipant, offlineWorkspaceOps, storedFiles } = useStore();
  const [phaseId, setPhaseId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [project, setProject] = useState("");
  const [github, setGithub] = useState("");
  const [demo, setDemo] = useState("");
  const [deck, setDeck] = useState("");
  const [notes, setNotes] = useState("");
  const [video, setVideo] = useState("");
  const [trackId, setTrackId] = useState("");
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState<"sent" | "draft" | null>(null);

  const phases = getEventPhases(event);
  // The same rule as on the server, so nobody fills in a form that is then refused.
  const isClosed = (p?: { deadline?: string }) => isHandInClosed(event, p);
  const phase = phases.find((p) => p.id === phaseId) || phases.find((p) => !isClosed(p)) || phases[0];
  const squad = squads.find((t) => t.id === teamId) || squads.find(isAdmitted) || squads[0];

  const workFor = (p: (typeof phases)[number] | undefined, isDraft: boolean) =>
    submissions.find(
      (s) =>
        s.eventId === event.id &&
        s.teamId === squad?.id &&
        Boolean(s.isDraft) === isDraft &&
        (s.phaseId ? s.phaseId === p?.id : s.phase === p?.order)
    );
  const sent = workFor(phase, false);
  const draft = workFor(phase, true);

  // The form starts with what the squad saved last. Typing is never overwritten by a refresh.
  const start = draft || sent;
  const formKey = `${squad?.id}|${phase?.id}`;
  const filledFor = useRef("");
  useEffect(() => {
    if (filledFor.current === formKey && (!start || project || github || demo || deck || video || notes)) return;
    filledFor.current = formKey;
    // An older version put the first link it had into the code field.
    const isCode = start && start.githubRepoUrl !== start.liveDemoUrl && start.githubRepoUrl !== start.presentationDeckUrl;
    setProject(start?.problemStatement || "");
    setGithub(isCode ? start.githubRepoUrl : "");
    setDemo(start?.liveDemoUrl || "");
    setDeck(start?.presentationDeckUrl || "");
    setVideo(start?.videoUrl || "");
    setNotes(start?.submissionNotes || "");
    setTrackId(start?.trackId || squad?.trackId || "");
    setFileIds(start?.fileIds || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, start?.id]);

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

  const closed = isClosed(phase);
  if (!isAdmitted(squad)) {
    return <Blank title={ADMISSION_LABELS[admissionOf(squad)]} text="Only squads with a place can hand in work." />;
  }
  const files = fileIds.map((id) => storedFiles.find((f) => f.id === id) || { id, name: "File" });
  const fileLink = (id: string) => `/api/files?id=${encodeURIComponent(id)}&ticket=${encodeURIComponent(squad.ticketId)}`;

  const upload = async (file: File) => {
    setMessage(null);
    setIsUploading(true);
    const form = new FormData();
    form.append("file", file);
    form.append("teamId", squad.id);
    form.append("phaseId", phase.id);
    form.append("ticketId", squad.ticketId);
    try {
      const res = await fetch("/api/files", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.file) setMessage(body?.error || "The file was not accepted. The limit is 4 MB.");
      else {
        useStore.setState((s) => ({ storedFiles: [body.file, ...s.storedFiles] }));
        setFileIds((ids) => [...ids, body.file.id].slice(0, 5));
      }
    } catch {
      setMessage("The file could not be sent. Check your internet and try again.");
    }
    setIsUploading(false);
  };

  const optional = (required?: boolean) => (required ? "" : " (optional)");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await send(false);
  };

  const send = async (isDraft: boolean) => {
    if (closed || isSending) return;
    if (!isDraft && !github.trim() && !demo.trim() && !deck.trim() && !video.trim() && fileIds.length === 0) {
      setMessage("Add at least one link or file.");
      return;
    }
    setMessage(null);
    setSaved(null);
    setIsSending(true);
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
      techStack: [],
      githubRepoUrl: github.trim(),
      liveDemoUrl: demo.trim() || undefined,
      presentationDeckUrl: deck.trim() || undefined,
      commitsCount: 1,
      videoUrl: video.trim() || undefined,
      ...(trackId ? { trackId } : {}),
      ...(fileIds.length > 0 ? { fileIds } : {}),
      ...(isDraft ? { isDraft } : {}),
    });
    setIsSending(false);
    if (outcome.status === "queued") return;
    if (outcome.status === "refused") {
      setMessage(outcome.error || "The links were not accepted. Please try again.");
      return;
    }
    setSaved(isDraft ? "draft" : "sent");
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
                  setSaved(null);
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
                    {workFor(p, false) ? "Sent" : workFor(p, true) ? "Draft" : isClosed(p) ? "Closed" : countdown?.label || "Open"}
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
            {hasPassed(phase.deadline, event.timezoneOffsetMinutes) ? "Closed" : "Due"} {formatDay(phase.deadline)}
            {phase.deadline.includes("T") && `, ${formatClock(phase.deadline)}`}
          </p>
        )}
        <p className="mt-3 whitespace-pre-line text-base text-slate-800">{phase.instructions}</p>
      </div>

      {sent && (
        <div className="rounded-3xl bg-emerald-50 p-4 text-base text-emerald-900">
          <p className="font-semibold">{sent.teamName} has sent this on {formatDay(sent.submittedAt)}, {formatClock(sent.submittedAt)}.{!closed && " You can send it again until it closes."}</p>
          {Boolean(sent.versions?.length) && <p className="text-sm">Version {sent.versions!.length + 1}. The one sent last before the deadline counts.</p>}
          <p className="mt-1 flex flex-wrap gap-x-5">
            {(
              [
                ["Code", sent.githubRepoUrl],
                ["Live demo", sent.liveDemoUrl],
                ["Slides", sent.presentationDeckUrl],
                ["Video", sent.videoUrl],
                ...(sent.fileIds || []).map((id) => [storedFiles.find((f) => f.id === id)?.name || "File", fileLink(id)] as const),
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
                {squads.filter((t) => isAdmitted(t) || t.id === squad.id).map((t) => (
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
          <Field label="Video (optional)">
            <input type="url" inputMode="url" placeholder="https://" value={video} onChange={(e) => setVideo(e.target.value)} className={pfield} />
          </Field>
          {Boolean(event.tracks?.length) && (
            <Field label="Track">
              <select value={trackId} onChange={(e) => setTrackId(e.target.value)} className={pfield}>
                <option value="">Choose a track</option>
                {event.tracks!.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
          )}
          <div>
            <p className="text-sm font-semibold text-slate-800">Files (optional)</p>
            <p className="text-sm text-slate-600">PDF, PNG or JPG, up to 4 MB each. Only your squad, the organisers and your judges can open them.</p>
            {files.length > 0 && (
              <ul className="mt-2 divide-y divide-slate-200 rounded-2xl border border-slate-200">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2 pl-4 text-base">
                    <a href={fileLink(f.id)} className="min-w-0 truncate underline underline-offset-2">{f.name}</a>
                    <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFileIds((ids) => ids.filter((id) => id !== f.id))} className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-600">
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {fileIds.length < 5 && (
              <label className={`${pbtn.secondary} mt-2 w-full cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-blue-600`}>
                {isUploading ? "Sending the file" : "Add a file"}
                <input
                  type="file" accept="application/pdf,image/png,image/jpeg" disabled={isUploading} className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void upload(file);
                  }}
                />
              </label>
            )}
          </div>
          <Field label="Notes (optional)">
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${pfield} !h-auto py-3`} />
          </Field>
          {offlineWorkspaceOps.some((c) => c.action === "submitMilestone") && (
            <Notice>You are offline or the server is busy. Your links are kept on this phone and will be sent.</Notice>
          )}
          {message && <Notice tone="bad">{message}</Notice>}
          {saved && <Notice tone="good">{saved === "draft" ? "Saved as a draft. It is not handed in yet." : "Your work was handed in."}</Notice>}
          {draft && !saved && <Notice>This is a draft. It counts only after you hand it in.</Notice>}
          <button type="submit" disabled={isSending || isUploading} className={`${pbtn.primary} w-full`}>
            {isSending ? "Sending" : sent ? "Hand in again" : "Hand in"}
          </button>
          <button type="button" disabled={isSending || isUploading} onClick={() => void send(true)} className={`${pbtn.secondary} w-full`}>
            Save as draft
          </button>
        </form>
      )}
    </div>
  );
};
