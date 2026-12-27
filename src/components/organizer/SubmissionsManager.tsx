"use client";

import React, { useMemo, useState, useEffect } from "react";
import { Avatar, btn, Empty, PageHeader } from "./ui";
import { isAdmitted } from "@/lib/eventStage";
import { useStore, getOrganizerEvents, getEventPhases } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { EventPhasesEditor } from "./EventPhasesEditor";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export const SubmissionsManager: React.FC = () => {
  const { submissions, storedFiles, submitMilestone, teams, selectedEventId, events, currentUser } = useStore();
  const myEvents = getOrganizerEvents(events, currentUser);

  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const currentEventId = currentEvent?.id;
  const eventTeams = useMemo(
    () => teams.filter((t) => t.eventId === currentEventId && isAdmitted(t)),
    [teams, currentEventId]
  );
  const eventPhases = getEventPhases(currentEvent);

  const [teamId, setTeamId] = useState(eventTeams[0]?.id || "");
  const [selectedPhaseId, setSelectedPhaseId] = useState(eventPhases[0]?.id || "");
  const [problemStatement, setProblemStatement] = useState("");
  const [githubRepoUrl, setGithubRepoUrl] = useState("");
  const [liveDemoUrl, setLiveDemoUrl] = useState("");
  const [deckUrl, setDeckUrl] = useState("");
  const [techStack, setTechStack] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [showPhaseManager, setShowPhaseManager] = useState(false);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null);
  const [isVerifyingGit, setIsVerifyingGit] = useState(false);
  const [liveGitResult, setLiveGitResult] = useState<{
    repoUrl: string;
    ok: boolean;
    error?: string;
    commits?: Array<{ sha: string; message: string; author: string; date: string }>;
  } | null>(null);

  useEffect(() => {
    if (eventTeams.length > 0 && !eventTeams.some((t) => t.id === teamId)) {
      setTeamId(eventTeams[0].id);
    }
  }, [eventTeams, teamId]);

  useEffect(() => {
    if (eventPhases.length > 0 && !eventPhases.some((p) => p.id === selectedPhaseId)) {
      setSelectedPhaseId(eventPhases[0].id);
    }
  }, [eventPhases, selectedPhaseId]);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No event yet"
        description="Create an event first, then choose what squads hand in."
      />
    );
  }
  const filteredSubmissions = submissions.filter((s) => s.eventId === currentEvent.id);

  const activeInspectionSub =
    filteredSubmissions.find((s) => s.id === selectedSubmissionId) || filteredSubmissions[0];

  const handleVerifyLiveGitHub = async (repoUrl: string) => {
    setIsVerifyingGit(true);
    try {
      const res = await fetch(
        `/api/github/verify?repo=${encodeURIComponent(repoUrl)}`
      );
      const data = await res.json();
      setLiveGitResult({
        repoUrl,
        ok: Boolean(data.ok),
        error: data.error,
        commits: data.commits,
      });
    } catch {
      setLiveGitResult({
        repoUrl,
        ok: false,
        error: "GitHub could not be reached. Try again.",
      });
    } finally {
      setIsVerifyingGit(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const team = eventTeams.find((t) => t.id === teamId) || teams.find((t) => t.id === teamId);
    const activePhase = eventPhases.find((p) => p.id === selectedPhaseId) || eventPhases[0];
    if (!team || (!githubRepoUrl.trim() && !liveDemoUrl.trim() && !deckUrl.trim())) return;

    submitMilestone({
      teamId: team.id,
      teamName: team.teamName,
      eventId: currentEvent.id,
      phase: activePhase ? activePhase.order : 1,
      phaseId: activePhase?.id,
      phaseTitle: activePhase?.title,
      problemStatement: problemStatement.trim() || "Project",
      techStack: techStack.split(",").map((s) => s.trim()).filter(Boolean),
      githubRepoUrl: githubRepoUrl.trim(),
      liveDemoUrl: liveDemoUrl.trim() || undefined,
      presentationDeckUrl: deckUrl.trim() || undefined,
      commitsCount: 0,
    });

    setIsFormOpen(false);
    setProblemStatement("");
    setGithubRepoUrl("");
    setLiveDemoUrl("");
    setDeckUrl("");
    setTechStack("");
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Submissions" text={`Projects handed in for ${currentEvent?.title}.`}>
        <button type="button" onClick={() => setShowPhaseManager(!showPhaseManager)} aria-expanded={showPhaseManager} className={btn.quiet}>
          {showPhaseManager ? "Close phases" : "Edit phases"}
        </button>
        <button type="button" onClick={() => setIsFormOpen(!isFormOpen)} aria-expanded={isFormOpen} className={btn.secondary}>
          {isFormOpen ? "Close form" : "Add a submission"}
        </button>
      </PageHeader>

      {/* Dynamic Event Phases Manager Panel */}
      {(showPhaseManager || eventPhases.length === 0) && (
        <EventPhasesEditor event={currentEvent} />
      )}

      {/* Manual Submission Form (Collapsible) */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="ws-panel ws-open p-5 sm:p-7 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-semibold tracking-tight text-lg text-slate-900">Add a submission</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-700 font-medium">Squad</label>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                disabled={eventTeams.length === 0}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
              >
                {eventTeams.length === 0 ? (
                  <option value="">No squads yet</option>
                ) : (
                  eventTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.teamName} ({t.leaderName})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="text-slate-700 font-medium">Phase</label>
              <select
                value={selectedPhaseId}
                onChange={(e) => setSelectedPhaseId(e.target.value)}
                disabled={eventPhases.length === 0}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
              >
                {eventPhases.length === 0 ? (
                  <option value="">Phase 1</option>
                ) : (
                  eventPhases.map((p, idx) => (
                    <option key={p.id} value={p.id}>
                      Phase {idx + 1}: {p.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="text-slate-700 font-medium">Project name</label>
            <input
              type="text"
              required
              placeholder="Street-level flood alerts"
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-slate-700 font-medium">GitHub repository</label>
              <input
                type="url"
                placeholder="https://github.com/org/repo"
                value={githubRepoUrl}
                onChange={(e) => setGithubRepoUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="text-slate-700 font-medium">Live demo</label>
              <input
                type="url"
                placeholder="https://demo.vercel.app"
                value={liveDemoUrl}
                onChange={(e) => setLiveDemoUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="text-slate-700 font-medium">Slides</label>
              <input
                type="url"
                placeholder="https://cdn.example.com/deck.pdf"
                value={deckUrl}
                onChange={(e) => setDeckUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="text-slate-700 font-medium">Built with, separated by commas</label>
            <input
              type="text"
              value={techStack}
              onChange={(e) => setTechStack(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 transition"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {filteredSubmissions.length === 0 ? (
        <Empty title="Nothing handed in yet" text={`Projects for ${currentEvent?.title} appear here when squads submit them.`}>
          <button type="button" onClick={() => setIsFormOpen(true)} className={btn.secondary}>
            Add a submission
          </button>
        </Empty>
      ) : (
        <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
          {filteredSubmissions.map((sub) => {
            const isOpen = sub.id === activeInspectionSub?.id;
            const result = isOpen && liveGitResult?.repoUrl === sub.githubRepoUrl ? liveGitResult : null;
            const link = "text-blue-600 underline-offset-4 hover:underline";
            return (
              <li key={sub.id} className="p-4 transition-colors duration-100 hover:bg-slate-50 sm:p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-8">
                  <div className="flex min-w-0 gap-4">
                    <Avatar name={sub.teamName} className="h-11 w-11 text-sm" />
                    <div className="min-w-0">
                      <h2 className="text-lg font-semibold leading-snug">{sub.problemStatement}</h2>
                      <p className="text-sm text-slate-600">
                        {sub.teamName}, phase {sub.phase}
                        {sub.phaseTitle && `, ${sub.phaseTitle}`}
                        {currentEvent.tracks?.some((t) => t.id === sub.trackId) && `, ${currentEvent.tracks.find((t) => t.id === sub.trackId)!.name}`}
                      </p>
                      <p className="text-sm text-slate-600">
                        Handed in {when(sub.submittedAt)}
                        {Boolean(sub.versions?.length) && `, version ${sub.versions!.length + 1}`}
                      </p>
                      {Boolean(sub.versions?.length) && (
                        <details className="text-sm text-slate-600">
                          <summary className="min-h-8 cursor-pointer font-semibold text-blue-700">Earlier versions</summary>
                          <ul className="mt-1 space-y-1">
                            {sub.versions!.map((v) => (
                              <li key={v.savedAt} className="[overflow-wrap:anywhere]">
                                {when(v.savedAt)}: {v.problemStatement}. {[v.githubRepoUrl, v.liveDemoUrl, v.presentationDeckUrl, v.videoUrl].filter(Boolean).join(", ")}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {sub.submissionNotes && <p className="mt-1 max-w-[65ch] text-sm text-slate-600">{sub.submissionNotes}</p>}
                      {sub.techStack.some(Boolean) && (
                        <ul aria-label="Built with" className="mt-2.5 flex flex-wrap gap-1.5">
                          {sub.techStack.filter(Boolean).map((tech) => (
                            <li key={tech} className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs text-blue-800">{tech}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    {sub.liveDemoUrl && (
                      <a href={sub.liveDemoUrl} target="_blank" rel="noopener noreferrer" className={link}>
                        Live demo
                      </a>
                    )}
                    {sub.presentationDeckUrl && (
                      <a href={sub.presentationDeckUrl} target="_blank" rel="noopener noreferrer" className={link}>
                        Slides
                      </a>
                    )}
                    {sub.videoUrl && (
                      <a href={sub.videoUrl} target="_blank" rel="noopener noreferrer" className={link}>
                        Video
                      </a>
                    )}
                    {(sub.fileIds || []).map((id) => (
                      <a key={id} href={`/api/files?id=${encodeURIComponent(id)}`} className={link}>
                        {storedFiles.find((f) => f.id === id)?.name || "File"}
                      </a>
                    ))}
                    {sub.githubRepoUrl ? (
                      <>
                        <a href={sub.githubRepoUrl} target="_blank" rel="noopener noreferrer" className={link}>
                          Code
                        </a>
                        <button
                          type="button"
                          disabled={isVerifyingGit}
                          onClick={() => {
                            setSelectedSubmissionId(sub.id);
                            handleVerifyLiveGitHub(sub.githubRepoUrl);
                          }}
                          className={btn.secondary}
                        >
                          {isOpen && isVerifyingGit ? "Checking" : "Check commits"}
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-600">No code shared</span>
                    )}
                  </div>
                </div>

                {result && (
                  <div className="ws-open mt-4 rounded-2xl border border-slate-200 bg-white px-5 py-3" aria-live="polite">
                    {result.ok && result.commits?.length ? (
                      <ol className="divide-y divide-slate-200">
                        {result.commits.slice(0, 6).map((c) => (
                          <li key={c.sha} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[6rem_9rem_1fr]">
                            <span className="tabular-nums text-slate-600">{c.date.slice(0, 10)}</span>
                            <span className="truncate text-slate-600">{c.author}</span>
                            <span className="text-slate-900 [overflow-wrap:anywhere]">{c.message}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-sm text-rose-700">
                        {result.error || "GitHub returned no commits for this repository."}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
