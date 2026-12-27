import type { JudgeAssignment, OrganizerAccount, RegisteredTeam } from "@/types";
import { hasPermission } from "./permissions";

const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "festra.dev",
  "festra.app",
  "feztra.online",
]);

function extractInstitutionalDomain(email?: string): string | null {
  if (!email) return null;
  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2) return null;
  const domain = parts[1];
  if (!domain || PUBLIC_EMAIL_DOMAINS.has(domain)) return null;
  return domain;
}

function normalizeCollege(name?: string): string {
  return (name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Checks if a judge has an institutional or email-domain conflict of interest with a team.
 */
export function detectConflictOfInterest(
  judge: { email?: string; institution?: string },
  team: RegisteredTeam
): { conflict: boolean; reason?: string } {
  const judgeCollege = normalizeCollege(judge.institution);
  const teamCollege = normalizeCollege(team.collegeName);

  if (judgeCollege && teamCollege && (judgeCollege === teamCollege || judgeCollege.includes(teamCollege) || teamCollege.includes(judgeCollege))) {
    return {
      conflict: true,
      reason: `Same institution (${team.collegeName})`,
    };
  }

  const judgeDomain = extractInstitutionalDomain(judge.email);
  if (judgeDomain) {
    const memberEmails = [
      team.leaderEmail,
      ...(team.members || []).map((m) => m.email),
    ].filter(Boolean);
    for (const email of memberEmails) {
      const teamDomain = extractInstitutionalDomain(email);
      if (teamDomain && teamDomain === judgeDomain) {
        return {
          conflict: true,
          reason: `Shared domain (@${judgeDomain})`,
        };
      }
    }
  }

  return { conflict: false };
}

/**
 * Builds deterministic round-robin team assignments across a list of judges while
 * flagging any COI pairs as conflict-blocked.
 */
export function generateRoundRobinAssignments(params: {
  eventId: string;
  judges: Array<{ id: string; name: string; email?: string; institution?: string }>;
  teams: RegisteredTeam[];
  enableCoiCheck: boolean;
  teamsPerJudge?: number;
}): JudgeAssignment[] {
  const { eventId, judges, teams, enableCoiCheck } = params;
  if (judges.length === 0 || teams.length === 0) return [];

  const assignments: JudgeAssignment[] = [];
  const targetPerTeam = Math.min(judges.length, Math.max(1, params.teamsPerJudge ?? 2));
  const nowIso = new Date().toISOString();

  // First record COI flags across all pairs if COI check is enabled, then assign round-robin non-blocked pairs
  teams.forEach((team, teamIdx) => {
    let assignedCount = 0;
    for (let offset = 0; offset < judges.length; offset++) {
      const judge = judges[(teamIdx + offset) % judges.length];
      const coi = enableCoiCheck
        ? detectConflictOfInterest(
            { email: judge.email, institution: judge.institution },
            team
          )
        : { conflict: false };

      if (coi.conflict) {
        assignments.push({
          id: `assign-${eventId}-${judge.id}-${team.id}`,
          eventId,
          judgeId: judge.id,
          judgeName: judge.name,
          judgeEmail: judge.email,
          judgeInstitution: judge.institution,
          teamId: team.id,
          isConflictBlocked: true,
          conflictReason: coi.reason,
          assignedAt: nowIso,
        });
      } else if (assignedCount < targetPerTeam) {
        assignedCount += 1;
        assignments.push({
          id: `assign-${eventId}-${judge.id}-${team.id}`,
          eventId,
          judgeId: judge.id,
          judgeName: judge.name,
          judgeEmail: judge.email,
          judgeInstitution: judge.institution,
          teamId: team.id,
          isConflictBlocked: false,
          assignedAt: nowIso,
        });
      }
    }
  });

  return assignments;
}

/**
 * Checks if the active user (judge or organizer) is allowed to view and score a given team.
 * Owners and full-access managers can score all teams unless explicitly blocked by an assignment record;
 * judge-panel volunteers are scoped strictly to assigned, non-conflicted teams when assignments exist.
 */
export function canJudgeAccessTeam(params: {
  user?: Pick<
    OrganizerAccount,
    "id" | "email" | "name" | "institution" | "accountRole" | "assignedPermissions" | "active"
  > | null;
  eventId: string;
  team: RegisteredTeam;
  assignments: JudgeAssignment[];
  /** The organiser's switch "Block same college". On unless it was switched off. */
  isCollegeChecked?: boolean;
}): { allowed: boolean; reason?: string } {
  const { user, eventId, team, assignments, isCollegeChecked = true } = params;
  if (!user) return { allowed: false, reason: "Authentication required." };

  const eventAssignments = assignments.filter((a) => a.eventId === eventId);
  if (user.accountRole !== "volunteer" || hasPermission(user, "manage_events")) {
    // Full organizer owner isn't blocked unless they explicitly assigned themselves and got COI-blocked
    const ownerConflict = eventAssignments.find(
      (a) =>
        a.teamId === team.id &&
        (a.judgeId === user.id ||
          (user.email && a.judgeEmail?.toLowerCase() === user.email.toLowerCase())) &&
        a.isConflictBlocked
    );
    if (ownerConflict) {
      return {
        allowed: false,
        reason: ownerConflict.conflictReason || "Blocked due to Conflict of Interest.",
      };
    }
    return { allowed: true };
  }

  if (!hasPermission(user, "judging")) {
    return { allowed: false, reason: "Judging permission is required." };
  }

  const userEmail = user.email?.toLowerCase();
  const judgeMatches = eventAssignments.filter(
    (a) =>
      a.judgeId === user.id ||
      (userEmail && a.judgeEmail?.toLowerCase() === userEmail) ||
      // Two people can share a name, so it counts only where nothing better was saved.
      (!a.judgeEmail && a.judgeName.trim().toLowerCase() === user.name.trim().toLowerCase())
  );

  // Check if any team record explicitly blocks this judge
  const matchingForTeam = judgeMatches.find((a) => a.teamId === team.id);
  if (matchingForTeam?.isConflictBlocked) {
    return {
      allowed: false,
      reason: matchingForTeam.conflictReason || "Conflict of interest detected.",
    };
  }

  // If organizer has configured judge assignments for this judge or event, enforce allowlist
  // A conflict that one judge reported does not turn the list on for everyone else.
  if (eventAssignments.some((a) => !a.isConflictBlocked)) {
    if (!matchingForTeam) {
      return {
        allowed: false,
        reason: "This team is not assigned to your judging panel.",
      };
    }
  }

  // Squads that registered after the judges were assigned are checked here.
  if (!isCollegeChecked) return { allowed: true };
  const runtimeCoi = detectConflictOfInterest(
    { email: user.email, institution: user.institution },
    team
  );
  if (runtimeCoi.conflict) {
    return {
      allowed: false,
      reason: `Conflict of interest blocked (${runtimeCoi.reason}).`,
    };
  }

  return { allowed: true };
}
