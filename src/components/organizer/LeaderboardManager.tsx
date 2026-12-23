"use client";

import React, { useState } from "react";
import { btn, Empty, field, PageHeader } from "./ui";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { buildEventStandings } from "@/lib/standings";
import {
  Minimize2,
  ChevronRight,
} from "lucide-react";
import confetti from "canvas-confetti";

export const LeaderboardManager: React.FC = () => {
  const {
    judgeScores,
    teams,
    submissions,
    selectedEventId,
    events,
    setActiveSection,
    finalizedLeaderboards,
    frozenLeaderboardSnapshots,
    toggleFinalizeLeaderboard,
    generateWinnerCertificatesFromLeaderboard,
    currentUser,
  } = useStore();
  const [showNormalized, setShowNormalized] = useState(true);
  const [isRevealMode, setIsRevealMode] = useState(false);
  const [revealedCount, setRevealedCount] = useState(1);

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
        title="No event yet"
        description="Results appear once judges have scored a squad."
      />
    );
  }

  const eventId = currentEvent.id;
  const isFinalized = Boolean(finalizedLeaderboards[eventId]);
  const frozen = isFinalized ? frozenLeaderboardSnapshots[eventId] : undefined;

  // Locked results never change, and always keep the official order.
  let standings = frozen || buildEventStandings(eventId, { judgeScores, teams, submissions });
  if (!frozen && !showNormalized) {
    standings = [...standings]
      .sort((a, b) => b.avgRaw - a.avgRaw)
      .map((row, idx) => ({ ...row, rank: idx + 1 }));
  }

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
    <div className="space-y-8">
      <PageHeader
        title="Results"
        text={
          isFinalized
            ? "These results are final."
            : showNormalized
            ? "Balanced, so a strict judge and a lenient judge count the same."
            : "The plain average of every judge's marks."
        }
      >
        <select
          aria-label="How scores are combined"
          value={showNormalized ? "normalized" : "raw"}
          onChange={(e) => setShowNormalized(e.target.value === "normalized")}
          className={`${field} !w-auto`}
        >
          <option value="normalized">Balanced scores</option>
          <option value="raw">Plain average</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setRevealedCount(Math.min(1, standings.length));
            setIsRevealMode(true);
          }}
          disabled={standings.length === 0}
          className={btn.secondary}
        >
          Reveal on stage
        </button>
      </PageHeader>

      {standings.length === 0 ? (
        <Empty title="No scores yet" text={`Score a squad to start the ranking for ${currentEvent.title}.`}>
          <button type="button" onClick={() => setActiveSection("judging")} className={btn.primary}>
            Open judging
          </button>
        </Empty>
      ) : (
        <>
          <section className="flex flex-col gap-4 rounded-2xl bg-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold">{isFinalized ? "Results are final" : "Finished judging?"}</h2>
              <p className="text-sm text-slate-600">
                {isFinalized
                  ? `You can now make certificates for all ${top3MembersTotal} winners.`
                  : "Make the results final, then create the winners' certificates."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {!isFinalized && canFinalizeLeaderboard && (
                <button type="button" onClick={handleFinalize} className={btn.primary}>
                  Make results final
                </button>
              )}
              {isFinalized && canFinalizeLeaderboard && (
                <button type="button" onClick={() => toggleFinalizeLeaderboard(eventId, false)} className={btn.quiet}>
                  Reopen judging
                </button>
              )}
              {isFinalized && canIssueCerts && (
                <button type="button" onClick={handleGenerateWinnerCerts} className={btn.primary}>
                  Make winner certificates
                </button>
              )}
            </div>
          </section>

          <table className="w-full text-left text-sm">
            <thead className="text-slate-600">
              <tr className="border-b border-slate-200">
                <th scope="col" className="w-10 py-2.5 pr-2 font-normal">
                  <span className="sr-only">Place</span>
                </th>
                <th scope="col" className="py-2.5 pr-4 font-normal">Squad</th>
                <th scope="col" className="hidden px-4 py-2.5 font-normal md:table-cell">Project</th>
                <th scope="col" className="hidden px-4 py-2.5 font-normal xl:table-cell">Judge&rsquo;s note</th>
                <th scope="col" className="hidden px-4 py-2.5 text-right font-normal sm:table-cell">Judges</th>
                <th scope="col" className="py-2.5 pl-4 text-right font-normal">Score out of 100</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {standings.map((st) => {
                const score = showNormalized ? st.normalized : st.avgRaw;
                const top = st.rank <= 3;
                return (
                  <tr key={st.teamId}>
                    <td className={`pr-2 align-baseline tabular-nums ${top ? "py-5 text-2xl font-semibold tracking-[-0.03em]" : "py-3.5 text-slate-600"}`}>
                      {st.rank}
                    </td>
                    <td className={`pr-4 align-baseline ${top ? "py-5" : "py-3.5"}`}>
                      <div className={`font-semibold text-slate-900 ${top ? "text-lg leading-snug" : ""}`}>{st.teamName}</div>
                      <div className="text-slate-600">{st.collegeName}</div>
                    </td>
                    <td className="hidden max-w-[16rem] px-4 align-baseline text-slate-700 md:table-cell">{st.projectTitle}</td>
                    <td className="hidden max-w-[14rem] px-4 align-baseline text-slate-600 xl:table-cell">{st.feedback}</td>
                    <td className="hidden px-4 text-right align-baseline tabular-nums text-slate-600 sm:table-cell">{st.judgeCount}</td>
                    <td className={`pl-4 text-right align-baseline font-semibold tabular-nums ${top ? "text-2xl tracking-[-0.03em]" : ""}`}>
                      {showNormalized ? Math.round(score) : score.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      {/* LIVE FULL-SCREEN CEREMONY REVEAL MODE */}
      {isRevealMode && standings.length > 0 && (
        <div className="fixed inset-0 !mt-0 z-[100] bg-slate-900 text-white flex flex-col justify-between p-6 sm:p-10 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <div className="text-sm text-slate-300">
                 {currentEvent.title}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Results
              </h2>
            </div>

            <div className="flex items-center gap-2.5">
              {revealedCount < Math.min(3, standings.length) ? (
                <button
                  type="button"
                  onClick={() => {
                    setRevealedCount((c) => Math.min(standings.length, c + 1));
                    handleConfetti();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-amber-300 transition"
                >
                  <span>Reveal next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConfetti}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-500 transition"
                >
                                    <span>Confetti</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsRevealMode(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
              >
                <Minimize2 className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>
          </div>

          <div className="max-w-5xl w-full mx-auto grid gap-5 grid-cols-1 md:grid-cols-3 my-auto py-8">
            {standings.slice(0, 3).map((item, idx) => {
              const isVisible = idx < revealedCount;
              const accentClass =
                idx === 0
                  ? "border-amber-400 bg-slate-800"
                  : idx === 1
                  ? "border-slate-600 bg-slate-800"
                  : "border-slate-600 bg-slate-800";
              return (
                <div
                  key={item.teamId}
                  className={`rounded-2xl border p-6 space-y-4 transition-colors duration-500 ${accentClass} ${
                    isVisible ? "opacity-100 translate-y-0" : "opacity-15 blur-sm translate-y-3"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-200">{["First", "Second", "Third"][idx]} place</span>
                    <span className="text-sm text-slate-300 tabular-nums">
                      {item.judgeCount} {item.judgeCount === 1 ? "judge" : "judges"}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-2xl font-semibold text-white truncate">
                      {isVisible ? item.teamName : "Not revealed"}
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 truncate">
                      {isVisible ? item.projectTitle : ""}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-white/10 flex items-baseline justify-between">
                    <span className="text-sm text-slate-300">{isVisible ? item.collegeName : ""}</span>
                    <span className="text-3xl font-semibold text-white tabular-nums">
                      {isVisible ? (showNormalized ? item.normalized : item.avgRaw) : ""}
                      <span className="text-xs font-medium text-slate-300 ml-1">/ 100</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="text-center text-sm text-slate-300">
            {isFinalized ? "Final results" : "Results are not final yet"}
          </div>
        </div>
      )}
    </div>
  );
};
