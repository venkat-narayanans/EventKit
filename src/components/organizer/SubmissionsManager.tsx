"use client";

import React, { useMemo, useState, useEffect } from "react";
import { useStore, getOrganizerEvents, getEventPhases } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { EventPhasesEditor } from "./EventPhasesEditor";
import {
  GitBranch,
  Github,
  Globe,
  FileText,
  Plus,
  ExternalLink,
  CheckCircle2,
  Clock,
  Layers,
  ListChecks,
} from "lucide-react";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
} from "@/components/ui/menubar";

export const SubmissionsManager: React.FC = () => {
  const { submissions, submitMilestone, teams, selectedEventId, events, currentUser } = useStore();
  const myEvents = getOrganizerEvents(events, currentUser);

  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const currentEventId = currentEvent?.id;
  const eventTeams = useMemo(
    () => teams.filter((t) => t.eventId === currentEventId),
    [teams, currentEventId]
  );
  const eventPhases = getEventPhases(currentEvent);

  const [teamId, setTeamId] = useState(eventTeams[0]?.id || "");
  const [selectedPhaseId, setSelectedPhaseId] = useState(eventPhases[0]?.id || "");
  const [problemStatement, setProblemStatement] = useState("");
  const [githubRepoUrl, setGithubRepoUrl] = useState("");
  const [liveDemoUrl, setLiveDemoUrl] = useState("");
  const [deckUrl, setDeckUrl] = useState("");
  const [techStack, setTechStack] = useState("Rust, Next.js, PostgreSQL");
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
        title="No Active Event Selected"
        description="Create an event in Events & Roster first to define submission phases and review team deliverables."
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
        error: "Failed to reach /api/github/verify endpoint.",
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
      problemStatement: problemStatement.trim() || "Project Phase Deliverable",
      techStack: techStack.split(",").map((s) => s.trim()),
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
  };

  return (
    <div className="space-y-6 sm:space-y-8 py-4 sm:py-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-extrabold tracking-tight text-2xl text-blue-950">
            Submissions
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Project links from squads in {currentEvent?.title}.
          </p>
        </div>

        <Menubar>
          <MenubarMenu>
            <MenubarTrigger>
              <ListChecks className="h-3.5 w-3.5 text-blue-600" />
              <span>Phases ({eventPhases.length})</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              <MenubarCheckboxItem
                checked={showPhaseManager}
                onCheckedChange={(checked) => setShowPhaseManager(Boolean(checked))}
              >
                Show Phase Manager
              </MenubarCheckboxItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              <span>Submissions</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              <MenubarItem onSelect={() => setIsFormOpen(!isFormOpen)}>
                <Plus className="h-4 w-4 text-blue-600" />
                <span>{isFormOpen ? "Close Submission Form" : "Record Submission"}</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      </div>

      {/* Dynamic Event Phases Manager Panel */}
      {(showPhaseManager || eventPhases.length === 0) && (
        <EventPhasesEditor event={currentEvent} />
      )}

      {/* Manual Submission Form (Collapsible) */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-blue-100 bg-white p-5 sm:p-7 space-y-4 text-xs shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-extrabold tracking-tight text-lg text-blue-950">Record Milestone Submission</h3>
            <span className="text-xs text-slate-500">
              {eventPhases.length > 0 ? `${eventPhases.length} Configured Phases` : "General Deliverable"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-700 font-medium">Select Registered Squad</label>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                disabled={eventTeams.length === 0}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
              >
                {eventTeams.length === 0 ? (
                  <option value="">No registered squads for this event</option>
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
              <label className="text-slate-700 font-medium">Submission Phase</label>
              <select
                value={selectedPhaseId}
                onChange={(e) => setSelectedPhaseId(e.target.value)}
                disabled={eventPhases.length === 0}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
              >
                {eventPhases.length === 0 ? (
                  <option value="">Create phases above first (defaults to Phase 1)</option>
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
            <label className="text-slate-700 font-medium">Problem Statement</label>
            <input
              type="text"
              required
              placeholder="e.g. Sub-second decentralized credit scoring via Rust & WASM"
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-slate-700 font-medium">GitHub Repository URL</label>
              <input
                type="url"
                placeholder="https://github.com/org/repo"
                value={githubRepoUrl}
                onChange={(e) => setGithubRepoUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="text-slate-700 font-medium">Live Demo URL</label>
              <input
                type="url"
                placeholder="https://demo.vercel.app"
                value={liveDemoUrl}
                onChange={(e) => setLiveDemoUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="text-slate-700 font-medium">Pitch Deck Link (PDF)</label>
              <input
                type="url"
                placeholder="https://cdn.example.com/deck.pdf"
                value={deckUrl}
                onChange={(e) => setDeckUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="text-slate-700 font-medium">Declared Tech Stack (Comma separated)</label>
            <input
              type="text"
              value={techStack}
              onChange={(e) => setTechStack(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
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
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition"
            >
              Save Milestone
            </button>
          </div>
        </form>
      )}

      {/* Repository check for the selected submission. Shows only what GitHub returned. */}
      {activeInspectionSub && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-slate-900">
                {activeInspectionSub.teamName}: repository check
              </h3>
              {activeInspectionSub.githubRepoUrl ? (
                <a
                  href={activeInspectionSub.githubRepoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-blue-600 underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                >
                  {activeInspectionSub.githubRepoUrl}
                </a>
              ) : (
                <p className="text-sm text-slate-600">This squad has not shared a GitHub link.</p>
              )}
            </div>
            {activeInspectionSub.githubRepoUrl && (
              <button
                type="button"
                onClick={() => handleVerifyLiveGitHub(activeInspectionSub.githubRepoUrl)}
                disabled={isVerifyingGit}
                className="h-10 rounded-md bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {isVerifyingGit ? "Checking GitHub" : "Check commits on GitHub"}
              </button>
            )}
          </div>

          {activeInspectionSub.githubRepoUrl && (
            <div className="mt-4 border-t border-slate-200 pt-4" aria-live="polite">
              {!liveGitResult || liveGitResult.repoUrl !== activeInspectionSub.githubRepoUrl ? (
                <p className="text-sm text-slate-600">
                  Not checked yet. The check lists the latest commits with author and date, so you can
                  see whether the work was done during the event.
                </p>
              ) : liveGitResult.ok && liveGitResult.commits?.length ? (
                <ol className="divide-y divide-slate-200">
                  {liveGitResult.commits.slice(0, 6).map((c) => (
                    <li key={c.sha} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[6rem_9rem_1fr]">
                      <span className="tabular-nums text-slate-600">{c.date.slice(0, 10)}</span>
                      <span className="truncate text-slate-600">{c.author}</span>
                      <span className="text-slate-900 [overflow-wrap:anywhere]">{c.message}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-rose-700">
                  {liveGitResult.error || "GitHub returned no commits for this repository."}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Submissions Cards Grid */}
      {filteredSubmissions.length === 0 ? (
        <div className="rounded-2xl border border-blue-100 bg-white p-12 text-center text-xs text-slate-500 space-y-2 shadow-sm">
          <GitBranch className="h-8 w-8 text-slate-500 mx-auto" />
          <p>No project submissions recorded for {currentEvent?.title} yet.</p>
          <button
            onClick={() => setIsFormOpen(true)}
            className="text-blue-600 font-semibold hover:underline"
          >
            + Click here to add a project submission
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-slate-600 px-1">
            All Submitted Squads ({filteredSubmissions.length})
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {filteredSubmissions.map((sub) => {
              const isSelected = sub.id === activeInspectionSub?.id;
              return (
                <div
                  key={sub.id}
                  onClick={() => setSelectedSubmissionId(sub.id)}
                  className={`rounded-2xl border p-5 space-y-4 cursor-pointer transition shadow-sm ${
                    isSelected
                      ? "border-blue-600 bg-blue-50/50 ring-2 ring-blue-600/30"
                      : "border-slate-200 bg-white hover:border-blue-300 hover:shadow-md"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-xs font-bold text-blue-700">
                          {sub.phaseTitle
                            ? `Phase ${sub.phase}: ${sub.phaseTitle}`
                            : `Phase ${sub.phase}`}
                        </span>
                      </div>
                      <h3 className="font-extrabold tracking-tight text-xl text-blue-950">{sub.teamName}</h3>
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {sub.problemStatement}
                      </p>
                      {sub.submissionNotes && (
                        <p className="text-xs text-slate-500 line-clamp-2">
                          Notes: {sub.submissionNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Tech Stack Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {sub.techStack.map((tech, i) => (
                      <span
                        key={i}
                        className="rounded-lg bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>

                  {/* Links Row */}
                  <div className="flex items-center gap-3 pt-3 border-t border-slate-100 text-xs">
                    <a
                      href={sub.githubRepoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 text-slate-600 hover:text-blue-600 transition font-medium"
                    >
                      <Github className="h-3.5 w-3.5" />
                      <span>GitHub</span>
                      <ExternalLink className="h-2.5 w-2.5 text-slate-500" />
                    </a>

                    {sub.liveDemoUrl && (
                      <a
                        href={sub.liveDemoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 text-blue-600 hover:underline transition font-medium"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>Live Demo</span>
                        <ExternalLink className="h-2.5 w-2.5 text-blue-500" />
                      </a>
                    )}

                    {sub.presentationDeckUrl && (
                      <a
                        href={sub.presentationDeckUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 text-amber-700 hover:underline transition font-medium"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>Slide Deck</span>
                        <ExternalLink className="h-2.5 w-2.5 text-amber-600" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
