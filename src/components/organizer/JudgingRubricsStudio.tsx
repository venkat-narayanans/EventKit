"use client";

import React, { useState, useMemo } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { calculateWeightedScore } from "@/lib/normalization";
import { canJudgeAccessTeam, generateRoundRobinAssignments } from "@/lib/judgingAccess";
import {
  FileCheck2,
  Sliders,
  Plus,
  Trash2,
  CheckCircle2,
  Trophy,
  Github,
  Globe,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  Users,
  Shuffle,
  Minus,
} from "lucide-react";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
} from "@/components/ui/menubar";

export const JudgingRubricsStudio: React.FC = () => {
  const {
    rubrics,
    addRubric,
    updateRubric,
    deleteRubric,
    teams,
    submissions,
    judgeScores,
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
  const eventTeams = teams.filter((t) => t.eventId === currentEvent?.id);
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
        }).allowed
    );
  }, [eventTeams, currentEvent, currentUser, judgeAssignments]);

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
        }),
      }))
      .filter((entry) => !entry.access.allowed);
  }, [eventTeams, currentEvent, currentUser, judgeAssignments]);

  // Judge scoring state
  const [selectedTeamId, setSelectedTeamId] = useState(accessibleTeams[0]?.id || "");
  const [judgeName, setJudgeName] = useState(
    currentUser?.accountRole === "volunteer" ? currentUser.name : ""
  );
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState("");
  const [isScoreSaved, setIsScoreSaved] = useState(false);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No Active Event Selected"
        description="Create an event in Events & Roster first to define custom weighted rubrics and score registered teams."
      />
    );
  }

  const totalWeight = eventRubrics.reduce((acc, r) => acc + r.weightPercentage, 0);
  const selectedTeam =
    accessibleTeams.find((t) => t.id === selectedTeamId) || accessibleTeams[0];
  const teamSubmission = submissions.find((s) => s.teamId === selectedTeam?.id);
  const coiEnabled = coiEnabledByEvent[currentEvent.id] ?? true;
  const eventAssignments = judgeAssignments.filter((a) => a.eventId === currentEvent.id);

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
      description: newRubricDesc.trim() || "Criteria defined by event committee",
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
    });

    setIsScoreSaved(true);
    setTimeout(() => setIsScoreSaved(false), 2500);

    if (advanceNext && accessibleTeams.length > 1) {
      const idx = accessibleTeams.findIndex((t) => t.id === selectedTeam.id);
      const nextTeam = accessibleTeams[(idx + 1) % accessibleTeams.length];
      if (nextTeam) {
        setSelectedTeamId(nextTeam.id);
        setScores({});
        setFeedback("");
      }
    }
  };

  const handleSaveEvaluation = (e: React.FormEvent) => {
    e.preventDefault();
    saveEvaluationCore(false);
  };

  return (
    <div className="space-y-6 sm:space-y-8 py-4 sm:py-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-extrabold tracking-tight text-2xl tracking-wide text-blue-950 uppercase flex items-center gap-2">
            <Sliders className="h-5 w-5 text-blue-600" />
            Rubrics & Live Judging Studio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Define criteria weightages and score competing teams for {currentEvent?.title}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {canManageEvents && (
            <button
              type="button"
              onClick={() => setShowAssignmentsPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                showAssignmentsPanel
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Users className="h-3.5 w-3.5 text-blue-600" />
              <span>Assignments &amp; COI ({eventAssignments.length})</span>
            </button>
          )}
          {(canLeaderboard || canSubmissions || canCertificates) && (
            <Menubar className="self-start sm:self-auto">
            <MenubarMenu>
              <MenubarTrigger>
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                <span>Studio Views</span>
              </MenubarTrigger>
              <MenubarContent align="end">
                {canLeaderboard && (
                  <MenubarItem onSelect={() => setActiveSection("leaderboard")}>
                    <Trophy className="h-4 w-4 text-amber-500" />
                    <span>Live Leaderboard</span>
                  </MenubarItem>
                )}
                {canSubmissions && (
                  <MenubarItem onSelect={() => setActiveSection("submissions")}>
                    <FileCheck2 className="h-4 w-4 text-blue-600" />
                    <span>Phase Submissions</span>
                  </MenubarItem>
                )}
                {canCertificates && (
                  <MenubarItem onSelect={() => setActiveSection("certificates")}>
                    <Sparkles className="h-4 w-4 text-emerald-600" />
                    <span>Cert Studio</span>
                  </MenubarItem>
                )}
              </MenubarContent>
            </MenubarMenu>
          </Menubar>
          )}
        </div>
      </div>

      {/* ORGANIZER PANEL: JUDGE ASSIGNMENTS & CONFLICT-OF-INTEREST GUARD */}
      {canManageEvents && showAssignmentsPanel && (
        <div className="rounded-2xl border border-blue-200 bg-white p-5 space-y-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#0B1120] flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-blue-700" />
                <span>Judge Assignments &amp; Conflict-of-Interest (COI) Filter</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically distributes judges across teams and blocks scoring if judge &amp; squad share an institution or email domain.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleEventCoi(currentEvent.id, !coiEnabled)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  coiEnabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                COI Guard: {coiEnabled ? "Enabled" : "Off"}
              </button>
              <button
                type="button"
                onClick={handleRoundRobinAssign}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1120] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Auto Round-Robin Assign</span>
              </button>
            </div>
          </div>

          {eventAssignments.length === 0 ? (
            <p className="text-xs text-slate-500">
              No panel assignments generated yet. Click <strong>Auto Round-Robin Assign</strong> to pair judges with squads cleanly.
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
                      <div className="font-bold text-slate-900 truncate">
                        {tm?.teamName || a.teamId}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Judge: {a.judgeName}
                      </div>
                      {a.isConflictBlocked && (
                        <div className="text-[10px] font-semibold text-rose-700">
                          COI Blocked: {a.conflictReason}
                        </div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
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

      {/* Mobile Tab Switcher */}
      <div className="flex lg:hidden rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs">
        <button
          onClick={() => setMobileTab("scoring")}
          className={`flex-1 py-2 font-bold rounded-lg transition ${
            mobileTab === "scoring" ? "bg-white text-blue-950 shadow-sm" : "text-slate-600"
          }`}
        >
          Live Scoring Pad
        </button>
        <button
          onClick={() => setMobileTab("rubrics")}
          className={`flex-1 py-2 font-bold rounded-lg transition ${
            mobileTab === "rubrics" ? "bg-white text-blue-950 shadow-sm" : "text-slate-600"
          }`}
        >
          Rubric Config ({totalWeight}%)
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Organizer Rubric Builder (5 Cols) */}
        <div
          className={`lg:col-span-5 space-y-4 ${
            mobileTab === "scoring" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="rounded-2xl border border-blue-100 bg-white p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold tracking-tight text-lg tracking-wide text-blue-950 uppercase">Configured Dimensions</h3>
                <p className="text-[11px] text-slate-500">Total weight must equal 100%</p>
              </div>

              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  totalWeight === 100
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-amber-50 text-amber-700 border border-amber-200"
                }`}
              >
                {totalWeight}% Total
              </span>
            </div>

            {/* Rubrics List */}
            <div className="space-y-3">
              {eventRubrics.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-blue-950">{r.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-blue-600">{r.weightPercentage}%</span>
                      {eventRubrics.length > 1 && (
                        <button
                          onClick={() => deleteRubric(r.id)}
                          className="text-slate-400 hover:text-rose-500 transition p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{r.description}</p>
                  <div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={5}
                      value={r.weightPercentage}
                      onChange={(e) => updateRubric(r.id, { weightPercentage: Number(e.target.value) })}
                      className="w-full accent-blue-600 cursor-pointer h-2"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Add New Criterion Form */}
            <form onSubmit={handleAddRubric} className="pt-3 border-t border-slate-100 space-y-3 text-xs">
              <h4 className="font-extrabold tracking-tight text-sm text-blue-950 uppercase tracking-wide">Add Evaluation Dimension</h4>
              <div>
                <input
                  type="text"
                  required
                  placeholder="e.g. System Security, Feasibility, Novelty"
                  value={newRubricName}
                  onChange={(e) => setNewRubricName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Short descriptor for jury"
                  value={newRubricDesc}
                  onChange={(e) => setNewRubricDesc(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
                <div className="flex items-center gap-1">
                    <input
                    type="number"
                    min={5}
                    max={50}
                    value={newRubricWeight}
                    onChange={(e) => setNewRubricWeight(Number(e.target.value))}
                    className="w-14 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-slate-900 font-bold text-sm text-center focus:outline-none"
                  />
                  <span className="text-slate-500 font-bold">%</span>
                </div>
              </div>
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm min-h-[38px]"
              >
                <Plus className="h-4 w-4" />
                <span>Add Dimension</span>
              </button>
            </form>
          </div>
        </div>

        {/* RIGHT COLUMN: Live Judge Scoring Pad (7 Cols) */}
        <div
          className={`lg:col-span-7 space-y-4 ${
            mobileTab === "rubrics" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="rounded-2xl border border-blue-100 bg-white p-5 space-y-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold tracking-tight text-lg tracking-wide text-blue-950 uppercase flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-blue-600" />
                  Live Scoring Pad
                </h3>
                <p className="text-xs text-slate-500">Select squad and slide criteria scores</p>
              </div>

              <div className="text-right">
                <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Calculated Score</div>
                <div className="text-2xl sm:text-3xl font-extrabold text-blue-600 leading-none mt-1">
                  {computedTotal.toFixed(1)} <span className="text-xs font-sans text-slate-400">/ 100</span>
                </div>
              </div>
            </div>

            {isScoreSaved && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                <span>Scorecard recorded! Live leaderboard and standings updated.</span>
              </div>
            )}

            <form onSubmit={handleSaveEvaluation} className="space-y-4 text-xs">
              {blockedTeams.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    {blockedTeams.length} squad(s) hidden due to Judge Assignment / Conflict-of-Interest guard.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 font-medium">Select Assigned Squad</label>
                  <select
                    value={selectedTeam?.id || ""}
                    onChange={(e) => setSelectedTeamId(e.target.value)}
                    disabled={accessibleTeams.length === 0}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white disabled:opacity-60"
                  >
                    {accessibleTeams.length === 0 ? (
                      <option value="">No eligible squads assigned</option>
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
                  <label className="text-slate-700 font-medium">Judge Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Dr. K. Ramanathan"
                    value={judgeName}
                    onChange={(e) => setJudgeName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              {/* Selected Squad Project Context */}
              {selectedTeam && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-blue-950">{selectedTeam.teamName}</span>
                    <span className="text-slate-500 text-[11px]">{selectedTeam.collegeName}</span>
                  </div>
                  {teamSubmission ? (
                    <div className="text-slate-600 text-[11px] space-y-1">
                      <div>Problem: <span className="text-slate-900 font-medium">{teamSubmission.problemStatement}</span></div>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <a
                          href={teamSubmission.githubRepoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                        >
                          <Github className="h-3.5 w-3.5" />
                          <span>Code Repository</span>
                        </a>
                        {teamSubmission.liveDemoUrl && (
                          <a
                            href={teamSubmission.liveDemoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-600 hover:underline flex items-center gap-1 font-medium"
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Live Deployed URL</span>
                          </a>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-400 text-[11px]">No formal project submission linked yet.</div>
                  )}
                </div>
              )}

              {/* Rubric Sliders with Large Touch Targets */}
              <div className="space-y-3 pt-1">
                {eventRubrics.length === 0 && (
                  <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50/40 p-4 text-center space-y-2">
                    <p className="text-xs text-slate-600">
                      No rubric criteria configured yet for {currentEvent.title}.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        [
                          { name: "Technical Execution", desc: "Code quality, stability & live demo", w: 40 },
                          { name: "Innovation & Problem Fit", desc: "Originality and real campus impact", w: 30 },
                          { name: "UI/UX & Pitch Clarity", desc: "Design craft and clear explanation", w: 30 },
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 transition"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Load Standard Hackathon Rubrics (100%)</span>
                    </button>
                  </div>
                )}
                {eventRubrics.map((r) => {
                  const currentVal = scores[r.id] ?? 8;
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm font-bold text-blue-950">{r.name}</span>
                          <span className="ml-2 text-slate-500 text-[11px]">({r.weightPercentage}%)</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleScoreChange(r.id, currentVal - 0.5)}
                            aria-label={`Decrease ${r.name}`}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[54px] text-center text-base font-extrabold text-blue-600 tabular-nums">
                            {currentVal} <span className="text-xs font-sans text-slate-400">/ 10</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleScoreChange(r.id, currentVal + 0.5)}
                            aria-label={`Increase ${r.name}`}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="range"
                        min={1}
                        max={10}
                        step={0.5}
                        value={currentVal}
                        onChange={(e) => handleScoreChange(r.id, Number(e.target.value))}
                        className="w-full accent-blue-600 cursor-pointer h-2"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="text-slate-700 font-medium">Jury Evaluation Notes</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Robust architecture, crisp technical defense on concurrency."
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="submit"
                  disabled={!selectedTeam}
                  className="flex-1 rounded-xl bg-blue-600 py-3.5 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition shadow-sm min-h-[44px]"
                >
                  Submit Scorecard
                </button>
                {accessibleTeams.length > 1 && (
                  <button
                    type="button"
                    disabled={!selectedTeam}
                    onClick={() => saveEvaluationCore(true)}
                    className="sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1120] py-3.5 px-5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50 transition shadow-sm min-h-[44px]"
                  >
                    <span>Save &amp; Next Team</span>
                    <ArrowRight className="h-4 w-4" />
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
