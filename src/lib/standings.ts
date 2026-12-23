import type {
  JudgeScore,
  MilestoneSubmission,
  RegisteredTeam,
  StandingRow,
} from "@/types";
import { aggregateTeamRankings, normalizeJudgeScores } from "./normalization";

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
  }
): StandingRow[] {
  const scores = data.judgeScores.filter((s) => s.eventId === eventId);
  const ranked = aggregateTeamRankings(
    normalizeJudgeScores(
      scores.map((sc) => ({
        id: sc.id,
        judgeId: sc.judgeName.trim().toLowerCase() || "jury",
        judgeName: sc.judgeName || "Jury",
        teamId: sc.teamId,
        teamName: sc.teamName,
        scores: sc.scores,
        totalWeightedScore: sc.totalRaw,
        evaluatedAt: sc.evaluatedAt,
      }))
    )
  );
  return ranked.map((row) => {
    const team = data.teams.find((t) => t.id === row.teamId && t.eventId === eventId);
    const submission = data.submissions.find(
      (s) => s.eventId === eventId && s.teamId === row.teamId
    );
    return {
      teamId: row.teamId,
      teamName: row.teamName,
      projectTitle: submission?.problemStatement || `${row.teamName} — Verified Project`,
      memberCount: team?.members?.length || 1,
      collegeName: team?.collegeName || "Participant Institution",
      judgeCount: row.judgeCount,
      avgRaw: row.averageRawScore,
      normalized: Math.round(row.averageNormalizedScore),
      feedback: scores.find((sc) => sc.teamId === row.teamId && sc.feedback)?.feedback || "",
      rank: row.rank,
    };
  });
}
