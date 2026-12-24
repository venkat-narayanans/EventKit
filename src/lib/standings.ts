import type {
  JudgeScore,
  MilestoneSubmission,
  RegisteredTeam,
  RubricDimension,
  StandingRow,
} from "@/types";
import { aggregateTeamRankings, normalizeJudgeScores } from "./normalization";

/** Shown next to every ranking, so nobody has to guess how a tie was decided. */
export const TIE_RULE =
  "Same score: the higher average before evening out comes first, then the better mark in the criterion with the most weight, then the earlier hand-in. If all are equal, they share the place.";

/**
 * The one place that turns judge scores into a ranking. The leaderboard, the
 * locked results and the winner certificates all use it, so they always agree.
 */
export function buildEventStandings(
  eventId: string,
  data: {
    judgeScores: JudgeScore[];
    teams: RegisteredTeam[];
    submissions: MilestoneSubmission[];
    rubrics?: RubricDimension[];
  }
): StandingRow[] {
  const scores = data.judgeScores.filter((s) => s.eventId === eventId);
  const evaluations = normalizeJudgeScores(
      scores.map((sc) => ({
        id: sc.id,
        judgeId: sc.judgeId || sc.judgeName.trim().toLowerCase() || "jury",
        judgeName: sc.judgeName || "Jury",
        teamId: sc.teamId,
        teamName: sc.teamName,
        scores: sc.scores,
        totalWeightedScore: sc.totalRaw,
        evaluatedAt: sc.evaluatedAt,
      }))
  );
  const handedIn = data.submissions.filter((s) => s.eventId === eventId && !s.isDraft);
  const heaviest = (data.rubrics || [])
    .filter((r) => r.eventId === eventId)
    .sort((a, b) => b.weightPercentage - a.weightPercentage || a.id.localeCompare(b.id))[0];
  const topMark = (teamId: string) => {
    const marks = scores.filter((s) => s.teamId === teamId).map((s) => s.scores[heaviest?.id ?? ""] ?? 0);
    return heaviest && marks.length > 0 ? marks.reduce((a, b) => a + b, 0) / marks.length : 0;
  };
  /** The first hand-in counts, so that fixing a link later costs nothing. */
  const firstSent = (teamId: string) =>
    handedIn
      .filter((s) => s.teamId === teamId)
      .map((s) => s.versions?.[s.versions.length - 1]?.savedAt || s.submittedAt)
      .sort()[0] || "9999";
  const steps: Array<{ note: string; compare: (a: string, b: string) => number }> = [
    { note: heaviest ? `better mark in ${heaviest.name}` : "", compare: (a, b) => topMark(b) - topMark(a) },
    { note: "handed in earlier", compare: (a, b) => firstSent(a).localeCompare(firstSent(b)) },
  ];
  type Ranked = ReturnType<typeof aggregateTeamRankings>[number];
  const decide = (a: Ranked, b: Ranked): { order: number; note?: string } => {
    const byScore = b.averageNormalizedScore - a.averageNormalizedScore;
    if (byScore) return { order: byScore };
    const byRaw = b.averageRawScore - a.averageRawScore;
    if (byRaw) return { order: byRaw, note: "higher average before evening out" };
    for (const step of steps) {
      const order = step.compare(a.teamId, b.teamId);
      if (order) return { order, note: step.note };
    }
    return { order: 0, note: "equal in everything" };
  };
  const ranked = aggregateTeamRankings(evaluations).sort(
    (a, b) => decide(a, b).order || a.teamName.localeCompare(b.teamName)
  );
  const ties = new Map<string, string>();
  ranked.forEach((row, index) => {
    const above = ranked[index - 1];
    row.rank = index + 1;
    if (!above) return;
    const { order, note } = decide(above, row);
    if (order === 0) row.rank = above.rank;
    if (note) {
      ties.set(above.teamId, `Tied with ${row.teamName}: ${note}`);
      ties.set(row.teamId, `Tied with ${above.teamName}: ${note}`);
    }
  });
  return ranked.map((row) => {
    const team = data.teams.find((t) => t.id === row.teamId && t.eventId === eventId);
    const submission = handedIn.find((s) => s.teamId === row.teamId);
    const tieNote = ties.get(row.teamId);
    return {
      teamId: row.teamId,
      teamName: row.teamName,
      projectTitle: submission?.problemStatement || "No project handed in",
      memberCount: team?.members?.length || 1,
      collegeName: team?.collegeName || "Participant Institution",
      judgeCount: row.judgeCount,
      avgRaw: row.averageRawScore,
      normalized: Math.round(row.averageNormalizedScore),
      feedback: scores.find((sc) => sc.teamId === row.teamId && sc.feedback)?.feedback || "",
      rank: row.rank,
      parts: evaluations
        .filter((e) => e.teamId === row.teamId)
        .map((e) => ({ judgeName: e.judgeName, raw: e.totalWeightedScore, normalized: e.normalizedZScore ?? e.totalWeightedScore })),
      ...(tieNote ? { tieNote } : {}),
    };
  });
}
