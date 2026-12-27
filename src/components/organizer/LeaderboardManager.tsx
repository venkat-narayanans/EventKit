"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { WorkspaceMotion } from "./WorkspaceMotion";
import { Bar, btn, Count, Empty, field, PageHeader } from "./ui";
import { askServer, useStore, getOrganizerEvents } from "@/lib/store";
import { Ask } from "./Ask";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission, isJudgeOnly } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { buildEventStandings, TIE_RULE } from "@/lib/standings";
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
    rubrics,
    resultChanges,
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
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [asking, setAsking] = useState<"final" | "reopen" | "publish" | "hide" | null>(null);

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const stationRole = loadLocalStationState().role;
  const canIssueCerts = hasPermission(currentUser, "certificates", stationRole);
  const isJudge = isJudgeOnly(currentUser);
  const canFinalizeLeaderboard =
    !isJudge &&
    (hasPermission(currentUser, "manage_events", stationRole) ||
      hasPermission(currentUser, "judging", stationRole) ||
      hasPermission(currentUser, "certificates", stationRole));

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

  if (isJudge && !isFinalized) {
    return (
      <div className="space-y-8">
        <PageHeader title="Results" text="You see your own marks under Judging until then." />
        <Empty title="Not final yet" text={`The results of ${currentEvent.title} appear here once the organiser makes them final.`}>
          <button type="button" onClick={() => setActiveSection("judging")} className={btn.primary}>
            Open judging
          </button>
        </Empty>
      </div>
    );
  }

  // Locked results never change, and always keep the official order.
  let standings = frozen || buildEventStandings(eventId, { judgeScores, teams, submissions, rubrics });
  if (!frozen && !showNormalized) {
    standings = [...standings]
      .sort((a, b) => b.avgRaw - a.avgRaw)
      .reduce<typeof standings>((done, row, idx) => {
        const above = done[idx - 1];
        return [...done, { ...row, rank: above?.avgRaw === row.avgRaw ? above.rank : idx + 1, tieNote: undefined }];
      }, []);
  }

  const top3MembersTotal = standings
    .filter((st) => st.rank <= 3)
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
      colors: ["#ffb81f", "#0b6070", "#43a35a", "#dc6245", "#ffffff"],
      zIndex: 200,
      disableForReducedMotion: true,
    });
  };

  const handleFinalize = () => {
    toggleFinalizeLeaderboard(eventId, true);
    handleConfetti();
  };

  const isPublished = Boolean(currentEvent.resultsPublishedAt);
  const changes = resultChanges.filter((c) => c.eventId === eventId);
  const questions = {
    final: {
      title: "Make the results final?",
      text: `Judges can no longer change a mark, and they can see each other's marks from now on. Students still see nothing.`,
      button: "Make final",
      run: async () => {
        handleFinalize();
        return { ok: true };
      },
    },
    reopen: {
      title: "Reopen judging?",
      text: isPublished
        ? "Students can no longer see the results, and judges can change marks again. This is written down in the history below."
        : "Judges can change marks again. The final order is worked out new when you make it final.",
      button: "Reopen judging",
      run: async () => {
        toggleFinalizeLeaderboard(eventId, false);
        return { ok: true };
      },
    },
    publish: {
      title: "Show the results to everyone?",
      text: (
        <>
          All {standings.length} squads with their place, project and score appear on the event page. Names of judges and their notes stay private. The first places:
          <span className="mt-2 block font-semibold text-slate-900">
            {standings.slice(0, 3).map((s) => `${s.rank}. ${s.teamName}`).join(", ")}
          </span>
        </>
      ),
      button: "Publish results",
      run: async () => {
        const answer = await askServer({ action: "publishResults", eventId, published: true });
        if (answer.ok) handleConfetti();
        return answer;
      },
    },
    hide: {
      title: "Take the results back?",
      text: "Students can no longer see them. People may already have read them, and this is written down in the history below.",
      button: "Hide results",
      run: () => askServer({ action: "publishResults", eventId, published: false }),
    },
  };

  const handleGenerateWinnerCerts = () => {
    handleConfetti();
    generateWinnerCertificatesFromLeaderboard(eventId);
  };

  return (
    <div className="space-y-8">
      {asking && <Ask {...questions[asking]} onClose={() => setAsking(null)} />}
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
          <section className="ws-panel flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-semibold">{isPublished ? "Everyone can see the results" : isFinalized ? "Results are final, students cannot see them yet" : "Finished judging?"}</h2>
              <p className="text-sm text-slate-600">
                {isFinalized
                  ? isPublished
                    ? `You can make certificates for all ${top3MembersTotal} winners.`
                    : `Check the list below, then publish it. You can make certificates for all ${top3MembersTotal} winners.`
                  : "Make the results final, then create the winners' certificates."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {!isFinalized && canFinalizeLeaderboard && (
                <button type="button" onClick={() => setAsking("final")} className={btn.brand}>
                  Make results final
                </button>
              )}
              {isFinalized && canFinalizeLeaderboard && (
                <button type="button" onClick={() => setAsking("reopen")} className={btn.quiet}>
                  Reopen judging
                </button>
              )}
              {isFinalized && canFinalizeLeaderboard && (
                <button type="button" onClick={() => setAsking(isPublished ? "hide" : "publish")} className={isPublished ? btn.quiet : btn.brand}>
                  {isPublished ? "Hide results" : "Publish results"}
                </button>
              )}
              {isFinalized && canIssueCerts && (
                <button type="button" onClick={handleGenerateWinnerCerts} className={btn.secondary}>
                  Make winner certificates
                </button>
              )}
            </div>
          </section>

          <WorkspaceMotion>
            {/* Second, first, third, as on a real podium. On phones the list below carries the places. */}
            <div className="hidden grid-cols-3 items-end gap-4 pt-4 md:grid" aria-hidden="true">
              {[1, 0, 2].map((place) => {
                const st = standings[place];
                if (!st) return <div key={place} />;
                const look = [
                  { block: "h-44 bg-amber-400 text-slate-900", soft: "text-slate-800" },
                  { block: "h-32 bg-blue-600 text-white", soft: "text-white" },
                  { block: "h-24 bg-slate-700 text-white", soft: "text-white" },
                ][place];
                return (
                  <div key={place} className="min-w-0 text-center">
                    <motion.div key={st.teamId} layoutId={`podium-${st.teamId}`} className="px-2 pb-3">
                      <p className="truncate text-lg font-semibold">{st.teamName}</p>
                      <p className="truncate text-sm text-slate-600">{st.collegeName}</p>
                    </motion.div>
                    <div
                      style={{ animationDelay: `${[240, 120, 0][place]}ms` }}
                      className={`ws-climb flex flex-col justify-between rounded-t-2xl px-4 pb-4 pt-3 ${look.block}`}
                    >
                      <span className="text-4xl font-semibold leading-none tracking-[-0.04em]">{st.rank}</span>
                      <span className={`text-sm ${look.soft}`}>
                        <span className="text-xl font-semibold">{(showNormalized ? st.normalized : st.avgRaw).toFixed(1)}</span> out of 100
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="ws-panel overflow-hidden md:!mt-0">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-600">
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th scope="col" className="w-12 py-2.5 pl-5 pr-2 font-normal">
                      <span className="sr-only">Place</span>
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-normal">Squad</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal md:table-cell">Project</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal xl:table-cell">Judge&rsquo;s note</th>
                    <th scope="col" className="hidden px-4 py-2.5 text-right font-normal lg:table-cell">Judges</th>
                    <th scope="col" className="py-2.5 pl-4 pr-5 text-right font-normal sm:w-56">Score out of 100</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((st) => {
                    const score = showNormalized ? st.normalized : st.avgRaw;
                    const medal = ["bg-amber-400 text-slate-900", "bg-blue-600 text-white", "bg-slate-700 text-white"][st.rank - 1];
                    return (
                      // The rows trade places when the way of scoring changes.
                      <motion.tr
                        key={st.teamId}
                        layout="position"
                        initial={false}
                        className="border-b border-slate-200 bg-white transition-colors duration-100 last:border-0 hover:bg-slate-50"
                      >
                        <td className="py-3.5 pl-4 pr-2">
                          <span
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-full font-semibold tabular-nums ${
                              medal ?? "text-slate-600"
                            }`}
                          >
                            {st.rank}
                          </span>
                        </td>
                        <td className="py-3.5 pr-4">
                          <div className="font-semibold text-slate-900">{st.teamName}</div>
                          <div className="text-slate-600">{st.collegeName}</div>
                          {st.tieNote && <div className="text-amber-800">{st.tieNote}</div>}
                          {Boolean(st.parts?.length) && (
                            <button
                              type="button" aria-expanded={openTeam === st.teamId}
                              onClick={() => setOpenTeam(openTeam === st.teamId ? null : st.teamId)}
                              className="min-h-8 text-left text-sm font-semibold text-blue-700"
                            >
                              How it was scored
                            </button>
                          )}
                          {openTeam === st.teamId && (
                            <div className="mt-1 max-w-md rounded-xl bg-slate-100 p-3 text-sm">
                              <ul className="space-y-1">
                                {st.parts!.map((p) => (
                                  <li key={p.judgeName} className="flex justify-between gap-4 tabular-nums">
                                    <span>{p.judgeName}</span>
                                    <span>{p.raw.toFixed(1)}, balanced {p.normalized.toFixed(1)}</span>
                                  </li>
                                ))}
                              </ul>
                              <p className="mt-2 border-t border-slate-300 pt-2">
                                Average {st.avgRaw.toFixed(1)}, balanced {st.normalized.toFixed(1)}. Balancing raises the marks of a strict judge and lowers those of a generous one.
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="hidden max-w-[16rem] px-4 text-slate-700 md:table-cell">{st.projectTitle}</td>
                        <td className="hidden max-w-[14rem] px-4 text-slate-600 xl:table-cell">{st.feedback}</td>
                        <td className="hidden px-4 text-right tabular-nums text-slate-600 lg:table-cell">{st.judgeCount}</td>
                        <td className="py-3.5 pl-4 pr-5 text-right">
                          <div className="flex items-center justify-end gap-3">
                            <Bar part={score} whole={100} className="hidden h-2 w-28 sm:block" />
                            <span className="w-14 text-lg font-semibold">
                              <Count id={`${eventId}/${st.teamId}/score`} value={score} decimals={1} />
                            </span>
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </WorkspaceMotion>
          <p className="text-sm text-slate-600">{TIE_RULE}</p>
          {changes.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold">History</h2>
              <ul className="ws-panel mt-3 divide-y divide-slate-200 text-sm">
                {changes.map((c) => (
                  <li key={c.id} className="px-5 py-3">
                    <span className="font-semibold">{{ published: "Published", hidden: "Taken back", changed: "Published again after a change" }[c.what]}</span>
                    <span className="text-slate-600">
                      {c.by && ` by ${c.by}`}, {new Date(c.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
                    </span>
                    {c.what === "changed" && (
                      <span className="block text-slate-600">
                        Before: {(c.before || []).slice(0, 3).map((r) => `${r.rank}. ${r.teamName}`).join(", ")}. After: {(c.after || []).slice(0, 3).map((r) => `${r.rank}. ${r.teamName}`).join(", ")}.
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* LIVE FULL-SCREEN CEREMONY REVEAL MODE */}
      {isRevealMode && standings.length > 0 && (
        <div className="ws-scrim fixed inset-0 !mt-0 z-[100] bg-slate-900 text-white flex flex-col justify-between p-6 sm:p-10 overflow-y-auto">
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
                  className="ws-press inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-amber-300"
                >
                  <span>Reveal next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConfetti}
                  className="ws-press inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
                >
                                    <span>Confetti</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsRevealMode(false)}
                className="ws-press inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Minimize2 className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>
          </div>

          <div className="max-w-5xl w-full mx-auto grid gap-5 grid-cols-1 md:grid-cols-3 my-auto py-8">
            {standings.slice(0, 3).map((item, idx, winners) => {
              // Third place is shown first and the winner last.
              const isVisible = idx >= winners.length - revealedCount;
              const accentClass =
                idx === 0
                  ? isVisible ? "border-amber-400 bg-amber-400 text-slate-900" : "border-slate-600 bg-slate-800"
                  : idx === 1
                  ? "border-slate-600 bg-slate-800"
                  : "border-slate-600 bg-slate-800";
              return (
                <div
                  key={`${item.teamId}-${isVisible}`}
                  className={`rounded-3xl border-2 p-6 space-y-4 sm:p-7 ${accentClass} ${isVisible ? "ws-window" : "border-dashed"}`}
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold">{["First", "Second", "Third"][item.rank - 1]} place</span>
                    <span className="tabular-nums">
                      {item.judgeCount} {item.judgeCount === 1 ? "judge" : "judges"}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-3xl font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]">
                      {isVisible ? item.teamName : "Not revealed"}
                    </h3>
                    <p className="mt-1 min-h-6 text-sm">{isVisible ? item.projectTitle : ""}</p>
                  </div>
                  <div className="flex items-end justify-between gap-3 pt-3">
                    <span className="text-sm">{isVisible ? item.collegeName : ""}</span>
                    {isVisible && (
                      <span className="shrink-0 text-4xl font-semibold tabular-nums tracking-[-0.04em]">
                        {(showNormalized ? item.normalized : item.avgRaw).toFixed(1)}
                        <span className="ml-1 text-sm font-normal tracking-normal">/ 100</span>
                      </span>
                    )}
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
