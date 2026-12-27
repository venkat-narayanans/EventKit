"use client";

import { isAdmitted } from "@/lib/eventStage";
import React, { useEffect, useState, useMemo } from "react";
import { Bar, btn, Count, PageHeader, Ring, Slider, Switch, Tabs } from "./ui";
import { askServer, useStore, getOrganizerEvents } from "@/lib/store";
import { Ask } from "./Ask";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission, isJudgeOnly } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { calculateWeightedScore } from "@/lib/normalization";
import { canJudgeAccessTeam, generateRoundRobinAssignments } from "@/lib/judgingAccess";
import {
  Plus,
  Trash2,
  CheckCircle2,
  Github,
  Globe,
  ShieldAlert,
  Shuffle,
  Minus,
} from "lucide-react";

export const JudgingRubricsStudio: React.FC = () => {
  const {
    rubrics,
    judgeScores,
    storedFiles,
    addRubric,
    updateRubric,
    deleteRubric,
    teams,
    submissions,
    submitScore,
    judgeAssignments,
    coiEnabledByEvent,
    setEventJudgeAssignments,
    toggleEventCoi,
    volunteers,
    selectedEventId,
    events,
    setActiveSection,
    currentUser,
  } = useStore();

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const eventRubrics = rubrics.filter((r) => r.eventId === currentEvent?.id);
  const eventTeams = teams.filter((t) => t.eventId === currentEvent?.id && isAdmitted(t));
  const stationRole = loadLocalStationState().role;
  const canManageEvents = hasPermission(currentUser, "manage_events", stationRole);
  const canLeaderboard = hasPermission(currentUser, "leaderboard", stationRole);
  const canSubmissions = hasPermission(currentUser, "submissions", stationRole);
  const canCertificates = hasPermission(currentUser, "certificates", stationRole);

  // Mobile view tab toggle: "rubrics" vs "scoring" vs "assignments"
  const [mobileTab, setMobileTab] = useState<"rubrics" | "scoring">("scoring");
  const [showAssignmentsPanel, setShowAssignmentsPanel] = useState(false);

  // Rubric creator state
  const [newRubricName, setNewRubricName] = useState("");
  const [newRubricDesc, setNewRubricDesc] = useState("");
  const [newRubricWeight, setNewRubricWeight] = useState(25);

  // Filter eligible vs COI/unassigned teams for the active judge
  const accessibleTeams = useMemo(() => {
    if (!currentEvent) return [];
    return eventTeams.filter(
      (t) =>
        canJudgeAccessTeam({
          user: currentUser,
          eventId: currentEvent.id,
          team: t,
          assignments: judgeAssignments,
          isCollegeChecked: coiEnabledByEvent[currentEvent.id],
        }).allowed
    );
  }, [eventTeams, currentEvent, currentUser, judgeAssignments, coiEnabledByEvent]);

  const blockedTeams = useMemo(() => {
    if (!currentEvent) return [];
    return eventTeams
      .map((t) => ({
        team: t,
        access: canJudgeAccessTeam({
          user: currentUser,
          eventId: currentEvent.id,
          team: t,
          assignments: judgeAssignments,
          isCollegeChecked: coiEnabledByEvent[currentEvent.id],
        }),
      }))
      .filter((entry) => !entry.access.allowed);
  }, [eventTeams, currentEvent, currentUser, judgeAssignments, coiEnabledByEvent]);

  // Judge scoring state
  const [selectedTeamId, setSelectedTeamId] = useState(accessibleTeams[0]?.id || "");
  const [judgeName, setJudgeName] = useState(
    currentUser?.accountRole === "volunteer" ? currentUser.name : ""
  );
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState("");
  const [isScoreSaved, setIsScoreSaved] = useState(false);
  const [privateNotes, setPrivateNotes] = useState("");
  const [asking, setAsking] = useState(false);
  const isJudgeAccount = currentUser?.accountRole === "volunteer";

  // Opening a squad shows the marks this judge gave before.
  const openedTeamId = (accessibleTeams.find((t) => t.id === selectedTeamId) || accessibleTeams[0])?.id;
  const isMine = (s: (typeof judgeScores)[number]) =>
    s.judgeId ? s.judgeId === currentUser?.id : s.judgeName.trim().toLowerCase() === (judgeName.trim() || currentUser?.name || "").toLowerCase();
  const mine = judgeScores.find((s) => s.teamId === openedTeamId && isMine(s));
  useEffect(() => {
    setScores(mine?.scores || {});
    setFeedback(mine?.feedback || "");
    setPrivateNotes(mine?.privateNotes || "");
    // Only when another squad or another saved mark is opened, never while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedTeamId, mine?.id]);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No event yet"
        description="Create an event first, then set the criteria judges score on."
      />
    );
  }

  const totalWeight = eventRubrics.reduce((acc, r) => acc + r.weightPercentage, 0);
  const selectedTeam =
    accessibleTeams.find((t) => t.id === selectedTeamId) || accessibleTeams[0];
  const teamSubmission = submissions.find((s) => s.teamId === selectedTeam?.id && !s.isDraft);
  const files = (teamSubmission?.fileIds || []).flatMap((id) => storedFiles.filter((f) => f.id === id));
  const coiEnabled = coiEnabledByEvent[currentEvent.id] ?? true;
  const eventAssignments = judgeAssignments.filter((a) => a.eventId === currentEvent.id);

  const canEditCriteria = canManageEvents || (!isJudgeOnly(currentUser) && hasPermission(currentUser, "judging", stationRole));
  const eventScores = judgeScores.filter((s) => s.eventId === currentEvent.id);
  const scoredIds = new Set(eventScores.filter((s) => !isJudgeAccount || isMine(s)).map((s) => s.teamId));
  const progress = Array.from(new Map(eventAssignments.map((a) => [a.judgeId, a.judgeName]))).map(([id, name]) => {
    const own = eventAssignments.filter((a) => a.judgeId === id && !a.isConflictBlocked);
    const done = own.filter((a) =>
      eventScores.some((s) => s.teamId === a.teamId && (s.judgeId ? s.judgeId === id : s.judgeName.trim().toLowerCase() === name.trim().toLowerCase()))
    ).length;
    return { id, name, done, given: own.length };
  });
  const scoredCount = accessibleTeams.filter((t) => scoredIds.has(t.id)).length;

  // Compute live weighted score via shared normalization helper
  const defaultScoreMap: Record<string, number> = {};
  eventRubrics.forEach((r) => {
    defaultScoreMap[r.id] = scores[r.id] ?? 8;
  });
  const computedTotal = calculateWeightedScore(defaultScoreMap, eventRubrics);

  const handleRoundRobinAssign = () => {
    const judgeVolunteers = volunteers.filter(
      (v) =>
        v.active !== false &&
        (v.assignedPermissions?.includes("judging") || v.volunteerRole === "judging_panel")
    );
    const judgePool = [
      ...(judgeVolunteers.length > 0
        ? judgeVolunteers.map((v) => ({
            id: v.id,
            name: v.name,
            email: v.email,
            institution: v.institution,
          }))
        : []),
      ...(currentUser
        ? [
            {
              id: currentUser.id,
              name: currentUser.name,
              email: currentUser.email,
              institution: currentUser.institution,
            },
          ]
        : []),
    ];
    const generated = generateRoundRobinAssignments({
      eventId: currentEvent.id,
      judges: judgePool,
      teams: eventTeams,
      enableCoiCheck: coiEnabled,
      teamsPerJudge: Math.min(2, judgePool.length),
    });
    setEventJudgeAssignments(currentEvent.id, generated, coiEnabled);
  };

  const handleAddRubric = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRubricName.trim()) return;

    addRubric({
      eventId: currentEvent.id,
      name: newRubricName.trim(),
      description: newRubricDesc.trim() || "Set by the organiser",
      weightPercentage: Number(newRubricWeight),
      maxPoints: 10,
    });

    setNewRubricName("");
    setNewRubricDesc("");
  };

  const handleScoreChange = (rubricId: string, val: number) => {
    const clamped = Math.min(10, Math.max(0, Number(val.toFixed(1))));
    setScores((prev) => ({ ...prev, [rubricId]: clamped }));
  };

  const saveEvaluationCore = (advanceNext: boolean) => {
    if (!selectedTeam) return;
    const access = canJudgeAccessTeam({
      user: currentUser,
      eventId: currentEvent.id,
      team: selectedTeam,
      assignments: judgeAssignments,
          isCollegeChecked: coiEnabledByEvent[currentEvent.id],
    });
    if (!access.allowed) return;

    const finalScores: Record<string, number> = {};
    eventRubrics.forEach((r) => {
      finalScores[r.id] = scores[r.id] ?? 8;
    });

    submitScore({
      eventId: currentEvent.id,
      teamId: selectedTeam.id,
      teamName: selectedTeam.teamName,
      judgeName: judgeName.trim() || currentUser?.name || "Jury Panel",
      scores: finalScores,
      feedback,
      ...(isJudgeAccount && privateNotes.trim() ? { privateNotes: privateNotes.trim() } : {}),
    });

    setIsScoreSaved(true);
    setTimeout(() => setIsScoreSaved(false), 2500);

    if (advanceNext && accessibleTeams.length > 1) {
      const idx = accessibleTeams.findIndex((t) => t.id === selectedTeam.id);
      const nextTeam = accessibleTeams[(idx + 1) % accessibleTeams.length];
      if (nextTeam) {
        setSelectedTeamId(nextTeam.id);
      }
    }
  };

  const handleSaveEvaluation = (e: React.FormEvent) => {
    e.preventDefault();
    saveEvaluationCore(false);
  };

  return (
    <div className="space-y-8">
      {asking && selectedTeam && (
        <Ask
          title={`Step back from ${selectedTeam.teamName}?`}
          text="The squad disappears from your list, and a mark you gave it is deleted. The organiser sees your reason."
          button="I cannot judge it"
          reason="Reason, such as: my student is in this squad"
          run={(reason) => askServer({ action: "declareConflict", teamId: selectedTeam.id, reason })}
          onClose={() => setAsking(false)}
        />
      )}
      <PageHeader title="Judging" text={canEditCriteria ? `Set the criteria and score the squads in ${currentEvent.title}.` : `Score the squads in ${currentEvent.title}. Other judges cannot see your marks until the results are final.`}>
        {canManageEvents && (
          <button type="button" onClick={() => setShowAssignmentsPanel((v) => !v)} aria-expanded={showAssignmentsPanel} className={btn.secondary}>
            {showAssignmentsPanel ? "Close judges" : "Assign judges"}
          </button>
        )}
        {canLeaderboard && (
          <button type="button" onClick={() => setActiveSection("leaderboard")} className={btn.secondary}>
            See results
          </button>
        )}
      </PageHeader>

      {/* ORGANIZER PANEL: JUDGE ASSIGNMENTS & CONFLICT-OF-INTEREST GUARD */}
      {canManageEvents && showAssignmentsPanel && (
        <div className="ws-panel ws-open p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                <span>Who judges whom</span>
              </h3>
              <p className="text-sm text-slate-600 mt-0.5">
                {coiEnabled ? "Judges are never given a squad from their own college." : "Judges may be given squads from their own college."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center text-sm text-slate-700">
                <span aria-hidden="true">Block same college</span>
                <Switch on={coiEnabled} label="Block same college" onChange={() => toggleEventCoi(currentEvent.id, !coiEnabled)} />
              </span>
              <button
                type="button"
                onClick={handleRoundRobinAssign}
                className={btn.primary}
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Assign judges</span>
              </button>
            </div>
          </div>

          {progress.length > 0 && (
            <ul aria-label="Progress of each judge" className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {progress.map((p) => (
                <li key={p.id}>
                  <span className="flex justify-between gap-2"><span className="truncate font-semibold">{p.name}</span><span className="shrink-0 tabular-nums text-slate-600">{p.done} of {p.given}</span></span>
                  <Bar part={p.done} whole={p.given} tone="bg-emerald-500" className="mt-1.5 h-1.5" />
                </li>
              ))}
            </ul>
          )}

          {eventAssignments.length === 0 ? (
            <p className="text-sm text-slate-600">
              No judges assigned yet. Choose <strong>Assign judges</strong> to share out the squads.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {eventAssignments.map((a) => {
                const tm = eventTeams.find((t) => t.id === a.teamId);
                return (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                      a.isConflictBlocked
                        ? "border-rose-200 bg-rose-50/70"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {tm?.teamName || a.teamId}
                      </div>
                      <div className="text-sm text-slate-600 truncate">
                        Judge: {a.judgeName}
                      </div>
                      {a.isConflictBlocked && (
                        <div className="text-xs font-semibold text-rose-700">
                          Conflict: {a.conflictReason}
                        </div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        a.isConflictBlocked
                          ? "bg-rose-100 text-rose-700"
                          : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      {a.isConflictBlocked ? "Blocked" : "Assigned"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Phones show one column at a time */}
      <div className="lg:hidden">
        <Tabs
          label="Judging view"
          value={mobileTab}
          onChange={setMobileTab}
          items={[
            { id: "scoring", label: "Score" },
            { id: "rubrics", label: "Criteria", count: eventRubrics.length },
          ]}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Organizer Rubric Builder (5 Cols) */}
        <div
          className={`lg:col-span-5 space-y-4 ${
            mobileTab === "scoring" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="ws-panel p-5 space-y-4 sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-semibold tracking-tight text-lg text-slate-900">Criteria</h3>
                <p className="text-sm text-slate-600">Weights must add up to 100%</p>
              </div>

              <span className={`shrink-0 text-sm tabular-nums ${totalWeight === 100 ? "text-slate-600" : "font-semibold text-amber-800"}`}>
                {totalWeight}%
              </span>
            </div>

            {/* Rubrics List */}
            <div className="divide-y divide-slate-200">
              {eventRubrics.map((r) => (
                <div key={r.id} className="space-y-2 py-4 first:pt-0">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">{r.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm tabular-nums text-slate-700">{r.weightPercentage}%</span>
                      {canEditCriteria && eventRubrics.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete ${r.name}`}
                          onClick={() => deleteRubric(r.id)}
                          className="text-slate-500 hover:text-rose-500 transition p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
                  {canEditCriteria && <div>
                    <Slider
                      min={5}
                      max={60}
                      step={5}
                      value={r.weightPercentage}
                      onChange={(e) => updateRubric(r.id, { weightPercentage: Number(e.target.value) })}
                      aria-label={`Weight of ${r.name}`}
                      className="w-full cursor-pointer"
                    />
                  </div>}
                </div>
              ))}
            </div>

            {/* Add New Criterion Form */}
            {canEditCriteria && <form onSubmit={handleAddRubric} className="pt-3 border-t border-slate-100 space-y-3 text-xs">
              <h4 className="font-semibold tracking-tight text-sm text-slate-900">Add a criterion</h4>
              <div>
                <input
                  type="text"
                  required
                  placeholder="Originality"
                  value={newRubricName}
                  onChange={(e) => setNewRubricName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="What judges should look for"
                  value={newRubricDesc}
                  onChange={(e) => setNewRubricDesc(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
                <div className="flex items-center gap-1">
                    <input
                    type="number"
                    min={5}
                    max={50}
                    value={newRubricWeight}
                    onChange={(e) => setNewRubricWeight(Number(e.target.value))}
                    className="w-14 rounded-xl border border-slate-300 bg-slate-50 px-2 py-2 text-slate-900 font-semibold text-sm text-center focus:outline-none"
                  />
                  <span className="text-slate-500 font-semibold">%</span>
                </div>
              </div>
              <button
                type="submit"
                className={`${btn.secondary} w-full`}
              >
                Add criterion
              </button>
            </form>}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Judge Scoring Pad (7 Cols) */}
        <div
          className={`lg:col-span-7 space-y-4 ${
            mobileTab === "rubrics" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="ws-panel p-5 space-y-5 sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-semibold tracking-tight text-lg text-slate-900">
                  Score
                </h3>
                <p className="text-sm text-slate-600">Choose a squad and give each criterion a mark</p>
                {accessibleTeams.length > 0 && (
                  <div className="mt-3 w-44 text-sm text-slate-600">
                    <Count id={`${currentEvent.id}/scored`} value={scoredCount} /> of {accessibleTeams.length} squads scored
                    <Bar part={scoredCount} whole={accessibleTeams.length} tone="bg-emerald-500" className="mt-1.5 h-1.5" />
                  </div>
                )}
              </div>

              <Ring part={computedTotal} whole={100} size="h-24 w-24" tone="stroke-amber-400">
                <span className="text-2xl font-semibold leading-none tabular-nums tracking-[-0.03em]">{computedTotal.toFixed(1)}</span>
                <span className="mt-0.5 text-xs text-slate-600">of 100</span>
              </Ring>
            </div>

            {isScoreSaved && (
              <div className="ws-open rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                <span>Score saved.</span>
              </div>
            )}

            <form onSubmit={handleSaveEvaluation} className="space-y-4 text-xs">
              {blockedTeams.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>
                    {blockedTeams.length} squad(s) hidden, because they are from this judge’s college or assigned to someone else.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 font-medium">Squad</label>
                  <select
                    value={selectedTeam?.id || ""}
                    onChange={(e) => setSelectedTeamId(e.target.value)}
                    disabled={accessibleTeams.length === 0}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
                  >
                    {accessibleTeams.length === 0 ? (
                      <option value="">No squads to score</option>
                    ) : (
                      accessibleTeams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.teamName} ({t.collegeName})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="text-slate-700 font-medium">Judge</label>
                  <input
                    type="text"
                    required
                    readOnly={isJudgeAccount}
                    placeholder="Name of the judge"
                    value={judgeName}
                    onChange={(e) => setJudgeName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              {/* Selected Squad Project Context */}
              {selectedTeam && (
                <div className="rounded-xl bg-slate-100 p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">{selectedTeam.teamName}</span>
                    <span className="text-slate-500 text-xs">{selectedTeam.collegeName}</span>
                  </div>
                  {teamSubmission ? (
                    <div className="text-slate-600 text-xs space-y-1">
                      <div><span className="text-slate-900 font-medium">{teamSubmission.problemStatement}</span></div>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {teamSubmission.githubRepoUrl && <a
                          href={teamSubmission.githubRepoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                        >
                          <Github className="h-3.5 w-3.5" />
                          <span>Code</span>
                        </a>}
                        {[["Slides", teamSubmission.presentationDeckUrl], ["Video", teamSubmission.videoUrl], ...files.map((f) => [f.name, `/api/files?id=${encodeURIComponent(f.id)}`])].map(
                          ([name, url]) => url && <a key={url} href={url} target="_blank" rel="noreferrer" className="font-medium text-blue-600 hover:underline">{name}</a>
                        )}
                        {teamSubmission.liveDemoUrl && (
                          <a
                            href={teamSubmission.liveDemoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Live demo</span>
                          </a>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-500 text-xs">No project handed in yet.</div>
                  )}
                  {isJudgeAccount && (
                    <button type="button" onClick={() => setAsking(true)} className="min-h-9 text-sm font-semibold text-slate-700 underline underline-offset-4">
                      I cannot judge this squad
                    </button>
                  )}
                </div>
              )}

              {/* Rubric Sliders with Large Touch Targets */}
              <div className="divide-y divide-slate-200 border-y border-slate-200">
                {eventRubrics.length === 0 && !canEditCriteria && (
                  <p className="py-4 text-sm text-slate-600">The organiser has not set the criteria yet.</p>
                )}
                {eventRubrics.length === 0 && canEditCriteria && (
                  <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50/40 p-4 text-center space-y-2">
                    <p className="text-xs text-slate-600">
                      No criteria yet for {currentEvent.title}.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        [
                          { name: "Works end to end", desc: "The demo runs and the code is sound", w: 40 },
                          { name: "Fits the problem", desc: "Original, and useful to real people", w: 30 },
                          { name: "Design and pitch", desc: "Easy to use and clearly explained", w: 30 },
                        ].forEach((preset) =>
                          addRubric({
                            eventId: currentEvent.id,
                            name: preset.name,
                            description: preset.desc,
                            weightPercentage: preset.w,
                            maxPoints: 10,
                          })
                        );
                      }}
                      className={btn.primary}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Start with three common criteria</span>
                    </button>
                  </div>
                )}
                {eventRubrics.map((r) => {
                  const currentVal = scores[r.id] ?? 8;
                  return (
                    <div key={r.id} className="space-y-2 py-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm font-semibold text-slate-900">{r.name}</span>
                          <span className="ml-2 text-slate-500 text-xs">({r.weightPercentage}%)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleScoreChange(r.id, currentVal - 0.5)}
                            aria-label={`Decrease ${r.name}`}
                            className="ws-press h-10 w-10 rounded-full border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:border-slate-400 hover:bg-slate-100"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[54px] text-center text-base font-semibold text-slate-900 tabular-nums">
                            {currentVal} <span className="text-xs font-sans text-slate-500">/ 10</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleScoreChange(r.id, currentVal + 0.5)}
                            aria-label={`Increase ${r.name}`}
                            className="ws-press h-10 w-10 rounded-full border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:border-slate-400 hover:bg-slate-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <Slider
                        min={1}
                        max={10}
                        step={0.5}
                        value={currentVal}
                        onChange={(e) => handleScoreChange(r.id, Number(e.target.value))}
                        aria-label={`Mark for ${r.name}`}
                        className="w-full cursor-pointer"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label htmlFor="judge-feedback" className="text-slate-700 font-medium">Note for the organiser and the squad</label>
                <textarea
                  id="judge-feedback"
                  rows={2}
                  placeholder="Works well, but the demo ran over time."
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              {isJudgeAccount && (
                <div>
                  <label htmlFor="judge-private" className="text-slate-700 font-medium">Private note, only you can read it</label>
                  <textarea
                    id="judge-private"
                    rows={2}
                    maxLength={2000}
                    value={privateNotes}
                    onChange={(e) => setPrivateNotes(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="submit"
                  disabled={!selectedTeam}
                  className={accessibleTeams.length > 1 ? btn.secondary : btn.brand}
                >
                  Save score
                </button>
                {accessibleTeams.length > 1 && (
                  <button
                    type="button"
                    disabled={!selectedTeam}
                    onClick={() => saveEvaluationCore(true)}
                    className={btn.brand}
                  >
                    Save and go to next squad
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
