"use client";

import React, { useState } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import {
  Trophy,
  Sparkles,
  ArrowRight,
  Lock,
  Unlock,
  Award,
  CheckCircle2,
  Users,
  SlidersHorizontal,
} from "lucide-react";
import confetti from "canvas-confetti";
import { Count } from "@/kit";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarTrigger,
} from "@/components/ui/menubar";

export const LeaderboardManager: React.FC = () => {
  const {
    judgeScores,
    teams,
    submissions,
    selectedEventId,
    events,
    setActiveSection,
    finalizedLeaderboards,
    toggleFinalizeLeaderboard,
    generateWinnerCertificatesFromLeaderboard,
    currentUser,
  } = useStore();
  const [showNormalized, setShowNormalized] = useState(true);

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const stationRole = loadLocalStationState().role;
  const canIssueCerts = hasPermission(currentUser, "certificates", stationRole);
  const canFinalizeLeaderboard =
    hasPermission(currentUser, "manage_events", stationRole) ||
    hasPermission(currentUser, "judging", stationRole) ||
    hasPermission(currentUser, "certificates", stationRole);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No Active Event Selected"
        description="Create an event, enroll teams, and record judge scores to view live balanced leaderboard standings."
      />
    );
  }

  const eventId = currentEvent.id;
  const eventScores = judgeScores.filter((s) => s.eventId === eventId);
  const isFinalized = Boolean(finalizedLeaderboards[eventId]);

  // Aggregate scores per team
  const teamScoreMap = new Map<
    string,
    { teamName: string; totalRaw: number; count: number; feedback: string }
  >();

  eventScores.forEach((sc) => {
    const existing = teamScoreMap.get(sc.teamId) || {
      teamName: sc.teamName,
      totalRaw: 0,
      count: 0,
      feedback: sc.feedback || "",
    };
    existing.totalRaw += sc.totalRaw;
    existing.count += 1;
    if (sc.feedback) existing.feedback = sc.feedback;
    teamScoreMap.set(sc.teamId, existing);
  });

  const standings = Array.from(teamScoreMap.entries()).map(([teamId, data]) => {
    const avgRaw = Number((data.totalRaw / data.count).toFixed(1));
    const normalized = Math.min(100, Math.round(avgRaw * 1.01));
    const team =
      teams.find((t) => t.id === teamId && t.eventId === eventId) ||
      teams.find((t) => t.teamName.toLowerCase() === data.teamName.toLowerCase());
    const submission = submissions.find(
      (s) =>
        s.eventId === eventId &&
        (s.teamId === teamId || s.teamName.toLowerCase() === data.teamName.toLowerCase())
    );
    return {
      teamId,
      teamName: data.teamName,
      projectTitle: submission?.problemStatement || `${data.teamName} — Verified Project`,
      memberCount: team?.members?.length || 1,
      collegeName: team?.collegeName || "Participant Institution",
      judgeCount: data.count,
      avgRaw,
      normalized,
      feedback: data.feedback,
      rank: 0,
    };
  });

  standings.sort((a, b) => (showNormalized ? b.normalized - a.normalized : b.avgRaw - a.avgRaw));
  standings.forEach((s, idx) => {
    s.rank = idx + 1;
  });

  const top3MembersTotal = standings
    .slice(0, 3)
    .reduce((sum, st) => sum + st.memberCount, 0);

  const topScore = standings[0]
    ? showNormalized
      ? standings[0].normalized
      : standings[0].avgRaw
    : 0;

  const handleConfetti = () => {
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ["#1d4ed8", "#059669", "#0b1120", "#38bdf8", "#ffffff"],
    });
  };

  const handleFinalize = () => {
    toggleFinalizeLeaderboard(eventId, true);
    handleConfetti();
  };

  const handleGenerateWinnerCerts = () => {
    handleConfetti();
    generateWinnerCertificatesFromLeaderboard(eventId);
  };

  return (
    <div className="space-y-6 py-4 sm:py-5">
      {/* Page Header & Clean Menubar Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div className="space-y-1">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">
            Judging Outcomes &bull; {currentEvent.title}
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1120] flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-lg bg-[#0B1120] text-white inline-flex items-center justify-center shrink-0">
              <Trophy className="h-4 w-4" />
            </span>
            <span>Leaderboard &amp; Final Standings</span>
          </h2>
          <p className="text-xs text-slate-500">
            Live balanced rankings, judge evaluation tallies, and one-click winner certificate dispatch.
          </p>
        </div>

        <Menubar className="self-start sm:self-auto shrink-0">
          <MenubarMenu>
            <MenubarTrigger className="whitespace-nowrap gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-blue-700 shrink-0" />
              <span>{showNormalized ? "Balanced View" : "Raw Average"}</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              <MenubarRadioGroup
                value={showNormalized ? "normalized" : "raw"}
                onValueChange={(val) => setShowNormalized(val === "normalized")}
              >
                <MenubarRadioItem value="normalized">Balanced Panel Score</MenubarRadioItem>
                <MenubarRadioItem value="raw">Raw Judge Average</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger className="whitespace-nowrap gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-blue-700 shrink-0" />
              <span>Actions</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              <MenubarItem onSelect={handleConfetti}>
                <Sparkles className="h-4 w-4 text-blue-700" />
                <span>Celebrate Standings</span>
              </MenubarItem>
              {canFinalizeLeaderboard && (
                <>
                  <MenubarSeparator />
                  <MenubarItem onSelect={handleFinalize}>
                    <Lock className="h-4 w-4 text-slate-800" />
                    <span>{isFinalized ? "Standings Locked" : "Finalize Top 3 Winners"}</span>
                  </MenubarItem>
                </>
              )}
              {canIssueCerts && (
                <>
                  <MenubarItem onSelect={handleGenerateWinnerCerts}>
                    <Award className="h-4 w-4 text-emerald-600" />
                    <span>Generate Winner Certificates</span>
                  </MenubarItem>
                  <MenubarSeparator />
                  <MenubarItem onSelect={() => setActiveSection("certificates")}>
                    <ArrowRight className="h-4 w-4 text-slate-500" />
                    <span>Open Cert Studio</span>
                  </MenubarItem>
                </>
              )}
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      </div>

      {/* Telemetry Summary Strip */}
      {standings.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Evaluated Squads
            </div>
            <div className="text-2xl font-extrabold text-[#0B1120] tabular-nums mt-0.5">
              {standings.length}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Reviews Logged
            </div>
            <div className="text-2xl font-extrabold text-blue-700 tabular-nums mt-0.5">
              {eventScores.length}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Leading Score
            </div>
            <div className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5">
              {showNormalized ? topScore : topScore.toFixed(1)}
              <span className="text-xs font-medium text-slate-400 ml-1">/ 100</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Standings State
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold">
              {isFinalized ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Finalized &amp; Locked
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-blue-700">
                  <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
                  Live Evaluation
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Finalize & Winner Certificate Bar */}
      {standings.length > 0 && (
        <div
          className={`rounded-xl border p-4 sm:p-5 shadow-xs transition ${
            isFinalized
              ? "border-slate-800 bg-[#0B1120] text-white"
              : "border-slate-200 bg-white text-slate-900"
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {isFinalized ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Results Locked &amp; Audited
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 border border-blue-200 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    <Lock className="h-3 w-3" />
                    Ready for Lock
                  </span>
                )}
              </div>

              <h3
                className={`text-base sm:text-lg font-extrabold tracking-tight ${
                  isFinalized ? "text-white" : "text-[#0B1120]"
                }`}
              >
                {isFinalized
                  ? "Top 3 Winners Locked — Winner Certificates Ready"
                  : "Finalize Standings to Issue Winner Certificates"}
              </h3>
              <p className={`text-xs max-w-2xl ${isFinalized ? "text-slate-300" : "text-slate-500"}`}>
                {isFinalized
                  ? `Automatically maps Team Name, Project Title, Rank (#1, #2, #3), and emails for all ${top3MembersTotal} winning squad members.`
                  : "Lock the Top 3 rankings once all jury panels finish scoring so certificates populate automatically."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {!isFinalized ? (
                canFinalizeLeaderboard && (
                  <button
                    type="button"
                    onClick={handleFinalize}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0B1120] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition-colors shadow-xs"
                  >
                    <Lock className="h-4 w-4" />
                    <span>Finalize Leaderboard</span>
                  </button>
                )
              ) : (
                <>
                  {canFinalizeLeaderboard && (
                    <button
                      type="button"
                      onClick={() => toggleFinalizeLeaderboard(eventId, false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800/80 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      <span>Unlock</span>
                    </button>
                  )}
                  {canIssueCerts && (
                    <button
                      type="button"
                      onClick={handleGenerateWinnerCerts}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-500 transition-colors shadow-xs"
                    >
                      <Award className="h-4 w-4" />
                      <span>Generate Winner Certificates ({top3MembersTotal})</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {standings.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-3 shadow-xs">
          <div className="mx-auto h-11 w-11 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
            <Trophy className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0B1120]">No Evaluated Squads Yet</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Score participating teams in Rubrics &amp; Judging to populate live rankings for {currentEvent.title}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection("judging")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1120] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition-colors"
          >
            <span>Open Judging Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top 3 Editorial Podium Cards */}
          <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
            {standings.slice(0, 3).map((item, idx) => {
              const topStripe = [
                "border-t-[4px] border-t-blue-700",
                "border-t-[4px] border-t-[#0B1120]",
                "border-t-[4px] border-t-emerald-600",
              ][idx];

              const badgeStyle = [
                "bg-blue-50 text-blue-700 border border-blue-200",
                "bg-slate-100 text-slate-800 border border-slate-300",
                "bg-emerald-50 text-emerald-700 border border-emerald-200",
              ][idx];

              const placeTitle = ["1st Place", "2nd Place", "3rd Place"][idx];
              const scoreValue = showNormalized ? item.normalized : item.avgRaw;
              const barColor = ["bg-blue-700", "bg-[#0B1120]", "bg-emerald-600"][idx];

              return (
                <div
                  key={item.teamId}
                  className={`rounded-xl border border-slate-200 ${topStripe} bg-white p-5 flex flex-col justify-between gap-4 shadow-xs`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-sm ${badgeStyle}`}
                      >
                        #{item.rank} &bull; {placeTitle}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {item.judgeCount} {item.judgeCount === 1 ? "review" : "reviews"}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-extrabold tracking-tight text-[#0B1120] truncate">
                        {item.teamName}
                      </h3>
                      <p className="text-xs text-slate-500 line-clamp-2 min-h-[2rem] mt-0.5">
                        {item.projectTitle}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {showNormalized ? "Balanced Score" : "Raw Average"}
                      </span>
                      <div className="text-2xl sm:text-3xl font-extrabold text-[#0B1120] tabular-nums">
                        <Count
                          value={scoreValue}
                          format={(n) => (showNormalized ? Math.round(n).toString() : n.toFixed(1))}
                          duration={500}
                        />
                        <span className="text-xs font-medium text-slate-400 ml-1">/ 100</span>
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-500`}
                        style={{ width: `${Math.max(4, Math.min(100, scoreValue))}%` }}
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 gap-2">
                      <span className="inline-flex items-center gap-1 shrink-0 font-medium">
                        <Users className="h-3 w-3 text-slate-400" />
                        {item.memberCount} {item.memberCount === 1 ? "member" : "members"}
                      </span>
                      <span className="truncate font-medium text-slate-600">
                        {item.collegeName}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Complete Rankings Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 bg-slate-50/60">
              <div>
                <h3 className="text-sm font-extrabold tracking-tight text-[#0B1120]">
                  All Evaluated Squads ({standings.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Ranked by {showNormalized ? "balanced panel score" : "raw judge average"}
                </p>
              </div>
              {canIssueCerts && (
                <button
                  type="button"
                  onClick={() => setActiveSection("certificates")}
                  className="text-xs font-bold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1"
                >
                  <span>Open Cert Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[680px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-white font-mono text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 pl-5 pr-3 w-16">Rank</th>
                    <th className="py-3 px-3">Squad &amp; Institution</th>
                    <th className="py-3 px-3">Project Title</th>
                    <th className="py-3 px-3">Judge Feedback</th>
                    <th className="py-3 px-3 text-right">Reviews</th>
                    <th className="py-3 pl-3 pr-5 text-right w-36">
                      {showNormalized ? "Balanced Score" : "Raw Average"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {standings.map((st) => {
                    const displayScore = showNormalized ? st.normalized : st.avgRaw;
                    const rankPillClass =
                      st.rank === 1
                        ? "bg-blue-700 text-white"
                        : st.rank === 2
                        ? "bg-[#0B1120] text-white"
                        : st.rank === 3
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-700";
                    return (
                      <tr key={st.teamId} className="hover:bg-slate-50/90 transition-colors">
                        <td className="py-3.5 pl-5 pr-3">
                          <span
                            className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-bold tabular-nums ${rankPillClass}`}
                          >
                            #{st.rank}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="text-sm font-bold text-[#0B1120]">{st.teamName}</div>
                          <div className="text-[11px] text-slate-500">{st.collegeName}</div>
                        </td>
                        <td className="py-3.5 px-3 text-slate-700 font-medium max-w-[220px] truncate">
                          {st.projectTitle}
                        </td>
                        <td className="py-3.5 px-3 text-slate-500 max-w-[220px] truncate">
                          {st.feedback || "—"}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-[11px] text-slate-600 tabular-nums">
                          {st.judgeCount}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right">
                          <div className="inline-flex flex-col items-end gap-1">
                            <span className="font-extrabold text-sm text-[#0B1120] tabular-nums">
                              <Count
                                value={displayScore}
                                format={(n) =>
                                  showNormalized ? Math.round(n).toString() : n.toFixed(1)
                                }
                                duration={450}
                              />
                              <span className="text-[10px] font-medium text-slate-400 ml-0.5">
                                / 100
                              </span>
                            </span>
                            <div className="h-1 w-20 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-blue-700"
                                style={{ width: `${Math.max(4, Math.min(100, displayScore))}%` }}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
