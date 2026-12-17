import type { Event, MentorTicket, RegisteredTeam, TeamJoinRequest } from "@/types";

export const MENTOR_TOPIC_TAGS = [
  "AI / ML",
  "Backend & APIs",
  "Frontend & UI",
  "Pitch & Product",
  "Hardware / IoT",
  "Deployment",
] as const;

export const MATCHMAKING_SKILL_TAGS = [
  "React / Next.js",
  "Python / AI",
  "Backend / DB",
  "UI / UX Design",
  "Mobile",
  "Hardware",
  "Pitch & Docs",
] as const;

export function canAcceptTeamJoinRequest(params: {
  team: RegisteredTeam;
  event: Pick<Event, "teamSizeMax">;
  applicantEmail: string;
}): { allowed: boolean; reason?: string } {
  const { team, event, applicantEmail } = params;
  const maxMembers = Math.max(1, event.teamSizeMax || 4);
  const currentMembers = team.members || [];

  if (currentMembers.length >= maxMembers) {
    return {
      allowed: false,
      reason: `Squad "${team.teamName}" is already at maximum capacity (${maxMembers} members).`,
    };
  }

  const normalizedEmail = applicantEmail.trim().toLowerCase();
  const alreadyMember =
    team.leaderEmail.trim().toLowerCase() === normalizedEmail ||
    currentMembers.some((m) => m.email.trim().toLowerCase() === normalizedEmail);

  if (alreadyMember) {
    return {
      allowed: false,
      reason: "This participant is already a member of the squad.",
    };
  }

  return { allowed: true };
}

export function buildJoinedMemberFromRequest(req: TeamJoinRequest) {
  return {
    id: `m-join-${req.id}`,
    name: req.applicantName,
    email: req.applicantEmail,
    college: req.applicantCollege,
    role: "member" as const,
    present: false,
  };
}

export interface MentorMetricsSummary {
  total: number;
  openCount: number;
  claimedCount: number;
  resolvedCount: number;
  avgResolutionMinutes: number;
}

export function computeMentorQueueMetrics(tickets: MentorTicket[]): MentorMetricsSummary {
  const openCount = tickets.filter((t) => t.status === "OPEN").length;
  const claimedCount = tickets.filter((t) => t.status === "CLAIMED").length;
  const resolved = tickets.filter((t) => t.status === "RESOLVED");

  let totalMinutes = 0;
  let validDurations = 0;
  for (const t of resolved) {
    if (!t.resolvedAt || !t.createdAt) continue;
    const diffMs = new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime();
    if (!Number.isNaN(diffMs) && diffMs >= 0) {
      totalMinutes += diffMs / 60000;
      validDurations += 1;
    }
  }

  return {
    total: tickets.length,
    openCount,
    claimedCount,
    resolvedCount: resolved.length,
    avgResolutionMinutes:
      validDurations > 0 ? Number((totalMinutes / validDurations).toFixed(1)) : 0,
  };
}
