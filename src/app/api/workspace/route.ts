import { NextResponse } from "next/server";
import {
  addServerEventAlert,
  checkInServerTeamMembers,
  createServerJoinRequest,
  deleteServerCheckpoint,
  deleteServerEvent,
  deleteServerRubric,
  deleteServerSponsorBounty,
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getOrganizerWorkspaceSnapshot,
  getPortalEventsSnapshot,
  getServerOrganizerByIdentity,
  getServerWorkspace,
  lookupServerCertificateByCode,
  mergeClientWorkspace,
  registerServerTeam,
  respondServerJoinRequest,
  revokeServerCertificate,
  setServerJudgeAssignments,
  setServerLeaderboardFinalized,
  submitServerJudgeScore,
  submitServerMilestone,
  syncServerCheckpointScans,
  toggleServerCheckIn,
  toggleServerMemberPresence,
  upsertServerCertificateIndex,
  upsertServerCheckpoint,
  upsertServerEvent,
  upsertServerMatchmakingProfile,
  upsertServerMentorTicket,
  upsertServerRubric,
  upsertServerSponsorBounty,
} from "@/lib/serverStore";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { isSafeHttpUrl, readVerifiedCookieSession } from "@/lib/serverSecurity";
import { canVolunteerPerformWorkspaceAction, hasPermission } from "@/lib/permissions";
import { canJudgeAccessTeam } from "@/lib/judgingAccess";
import {
  CertificateVerificationRecord,
  CheckpointScan,
  Event,
  EventAlert,
  EventCheckpoint,
  JudgeAssignment,
  JudgeScore,
  MatchmakingProfile,
  MentorTicket,
  MilestoneSubmission,
  QueuedOfflineScan,
  RegisteredTeam,
  RubricDimension,
  SponsorBounty,
  TeamJoinRequest,
} from "@/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureServerWorkspaceHydrated();
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") || "portal";
  const organizerId = searchParams.get("organizerId")?.trim() || undefined;
  const verifyCode = searchParams.get("verifyCode")?.trim() || undefined;

  if (verifyCode) {
    const certificate = lookupServerCertificateByCode(verifyCode);
    return NextResponse.json(
      { ok: Boolean(certificate), certificate },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  if (scope === "organizer" && organizerId) {
    const snapshot = getOrganizerWorkspaceSnapshot(organizerId);
    return NextResponse.json(
      { ok: true, scope: "organizer", ...snapshot },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  // Public student portal returns sanitized event catalog + non-PII bounties/alerts/matchmaking
  const events = getPortalEventsSnapshot();
  const ws = getServerWorkspace();
  return NextResponse.json(
    {
      ok: true,
      scope: "portal",
      events,
      sponsorBounties: ws.sponsorBounties,
      eventAlerts: ws.eventAlerts.slice(0, 25),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`workspace:${ip}`, 120, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();
    const body = (await request.json()) as {
      action?: string;
      event?: Event;
      eventId?: string;
      team?: RegisteredTeam;
      teamId?: string;
      memberId?: string;
      presentMemberIds?: string[];
      submission?: MilestoneSubmission;
      rubric?: RubricDimension;
      rubricId?: string;
      judgeScore?: JudgeScore;
      finalized?: boolean;
      certificates?: CertificateVerificationRecord[];
      certificateCode?: string;
      revocationReason?: string;
      checkpoint?: EventCheckpoint;
      checkpointId?: string;
      scan?: CheckpointScan;
      scans?: Array<CheckpointScan | QueuedOfflineScan>;
      assignments?: JudgeAssignment[];
      coiEnabled?: boolean;
      ticket?: MentorTicket;
      profile?: MatchmakingProfile;
      joinRequest?: TeamJoinRequest;
      requestId?: string;
      requestStatus?: "ACCEPTED" | "DECLINED";
      bounty?: SponsorBounty;
      bountyId?: string;
      alert?: EventAlert;
      workspace?: Parameters<typeof mergeClientWorkspace>[0];
    };

    const cookieSession = readVerifiedCookieSession();
    const actingOrganizer =
      cookieSession?.role === "organizer"
        ? getServerOrganizerByIdentity({
            organizerId: cookieSession.userId,
            email: cookieSession.email,
          })
        : null;

    if (actingOrganizer?.accountRole === "volunteer") {
      const check = canVolunteerPerformWorkspaceAction(actingOrganizer, body.action);
      if (!check.allowed) {
        return NextResponse.json(
          { ok: false, error: check.error || "Forbidden for volunteer role." },
          { status: 403 }
        );
      }

      // If volunteer is restricted to specific events, enforce event-ID scope too
      if (
        actingOrganizer.assignedEventIds &&
        actingOrganizer.assignedEventIds.length > 0
      ) {
        const allowedEvents = new Set(actingOrganizer.assignedEventIds);
        const targetEventId =
          body.event?.id ||
          body.eventId ||
          body.team?.eventId ||
          body.submission?.eventId ||
          body.rubric?.eventId ||
          body.judgeScore?.eventId;
        if (targetEventId && !allowedEvents.has(targetEventId)) {
          return NextResponse.json(
            { ok: false, error: "You are not assigned to this event." },
            { status: 403 }
          );
        }
      }

      // Narrow syncWorkspace payloads strictly to permitted slices
      if (body.action === "syncWorkspace" && body.workspace) {
        const ws = body.workspace;
        body.workspace = {
          ...(hasPermission(actingOrganizer, "manage_events") ? { events: ws.events } : {}),
          ...(hasPermission(actingOrganizer, "on_spot_register") ||
          hasPermission(actingOrganizer, "gate_scanner") ||
          hasPermission(actingOrganizer, "name_list") ||
          hasPermission(actingOrganizer, "manage_events")
            ? { teams: ws.teams }
            : {}),
          ...(hasPermission(actingOrganizer, "submissions") ||
          hasPermission(actingOrganizer, "manage_events")
            ? { submissions: ws.submissions }
            : {}),
          ...(hasPermission(actingOrganizer, "judging") ||
          hasPermission(actingOrganizer, "manage_events")
            ? { rubrics: ws.rubrics, judgeScores: ws.judgeScores }
            : {}),
          ...(hasPermission(actingOrganizer, "leaderboard") ||
          hasPermission(actingOrganizer, "manage_events")
            ? { finalizedLeaderboards: ws.finalizedLeaderboards }
            : {}),
        };
      }
    }

    switch (body.action) {
      case "upsertEvent": {
        if (!body.event?.id || !body.event?.title) {
          return NextResponse.json(
            { ok: false, error: "Invalid event payload." },
            { status: 400 }
          );
        }
        upsertServerEvent(body.event);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "deleteEvent": {
        if (!body.eventId) {
          return NextResponse.json(
            { ok: false, error: "Missing eventId." },
            { status: 400 }
          );
        }
        deleteServerEvent(body.eventId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "registerTeam": {
        if (!body.team?.id || !body.team?.eventId || !body.team?.ticketId) {
          return NextResponse.json(
            { ok: false, error: "Invalid team registration payload." },
            { status: 400 }
          );
        }
        registerServerTeam(body.team);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "checkInTeam": {
        if (!body.teamId) {
          return NextResponse.json(
            { ok: false, error: "Missing teamId." },
            { status: 400 }
          );
        }
        checkInServerTeamMembers(body.teamId, body.presentMemberIds);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "toggleCheckIn": {
        if (!body.teamId) {
          return NextResponse.json(
            { ok: false, error: "Missing teamId." },
            { status: 400 }
          );
        }
        toggleServerCheckIn(body.teamId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "toggleMemberPresence": {
        if (!body.teamId || !body.memberId) {
          return NextResponse.json(
            { ok: false, error: "Missing teamId or memberId." },
            { status: 400 }
          );
        }
        toggleServerMemberPresence(body.teamId, body.memberId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "submitMilestone": {
        if (!body.submission?.id || !body.submission?.teamId) {
          return NextResponse.json(
            { ok: false, error: "Invalid milestone payload." },
            { status: 400 }
          );
        }
        if (
          !isSafeHttpUrl(body.submission.githubRepoUrl) ||
          !isSafeHttpUrl(body.submission.liveDemoUrl) ||
          !isSafeHttpUrl(body.submission.presentationDeckUrl)
        ) {
          return NextResponse.json(
            { ok: false, error: "Submission URLs must use http:// or https://." },
            { status: 400 }
          );
        }
        submitServerMilestone(body.submission);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "upsertRubric": {
        if (!body.rubric?.id || !body.rubric?.eventId || !body.rubric?.name) {
          return NextResponse.json(
            { ok: false, error: "Invalid rubric payload." },
            { status: 400 }
          );
        }
        upsertServerRubric(body.rubric);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "deleteRubric": {
        if (!body.rubricId) {
          return NextResponse.json(
            { ok: false, error: "Missing rubricId." },
            { status: 400 }
          );
        }
        deleteServerRubric(body.rubricId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "submitJudgeScore": {
        if (!body.judgeScore?.id || !body.judgeScore?.eventId || !body.judgeScore?.teamId) {
          return NextResponse.json(
            { ok: false, error: "Invalid judge score payload." },
            { status: 400 }
          );
        }
        const wsState = getServerWorkspace();
        const team = wsState.teams.find((t) => t.id === body.judgeScore?.teamId);
        if (actingOrganizer && team) {
          const access = canJudgeAccessTeam({
            user: actingOrganizer,
            eventId: body.judgeScore.eventId,
            team,
            assignments: wsState.judgeAssignments,
          });
          if (!access.allowed) {
            return NextResponse.json(
              { ok: false, error: access.reason || "Judge access blocked for this team." },
              { status: 403 }
            );
          }
        }
        submitServerJudgeScore(body.judgeScore);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "finalizeLeaderboard": {
        if (!body.eventId || typeof body.finalized !== "boolean") {
          return NextResponse.json(
            { ok: false, error: "Missing eventId or finalized flag." },
            { status: 400 }
          );
        }
        setServerLeaderboardFinalized(body.eventId, body.finalized);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "syncCertificateIndex": {
        const list = Array.isArray(body.certificates) ? body.certificates : [];
        upsertServerCertificateIndex(list);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true, count: list.length });
      }
      case "revokeCertificate": {
        if (!body.certificateCode) {
          return NextResponse.json(
            { ok: false, error: "Missing certificateCode." },
            { status: 400 }
          );
        }
        revokeServerCertificate(body.certificateCode, body.revocationReason);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "upsertCheckpoint": {
        if (!body.checkpoint?.id || !body.checkpoint?.eventId || !body.checkpoint?.name) {
          return NextResponse.json(
            { ok: false, error: "Invalid checkpoint payload." },
            { status: 400 }
          );
        }
        upsertServerCheckpoint(body.checkpoint);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "deleteCheckpoint": {
        if (!body.checkpointId) {
          return NextResponse.json(
            { ok: false, error: "Missing checkpointId." },
            { status: 400 }
          );
        }
        deleteServerCheckpoint(body.checkpointId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "recordCheckpointScan":
      case "syncOfflineCheckpointScans": {
        const incoming = body.scans || (body.scan ? [body.scan] : []);
        const result = syncServerCheckpointScans(incoming);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({
          ok: true,
          addedCount: result.addedCount,
          skippedDuplicates: result.skippedDuplicates,
        });
      }
      case "upsertJudgeAssignment": {
        if (!body.eventId || !Array.isArray(body.assignments)) {
          return NextResponse.json(
            { ok: false, error: "Missing eventId or assignments." },
            { status: 400 }
          );
        }
        setServerJudgeAssignments(body.eventId, body.assignments, body.coiEnabled);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "createMentorTicket":
      case "claimMentorTicket":
      case "resolveMentorTicket": {
        if (!body.ticket?.id || !body.ticket?.eventId) {
          return NextResponse.json(
            { ok: false, error: "Invalid mentor ticket payload." },
            { status: 400 }
          );
        }
        upsertServerMentorTicket(body.ticket);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "upsertMatchmakingProfile": {
        if (!body.profile?.id || !body.profile?.eventId || !body.profile?.email) {
          return NextResponse.json(
            { ok: false, error: "Invalid matchmaking profile." },
            { status: 400 }
          );
        }
        upsertServerMatchmakingProfile(body.profile);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "createJoinRequest": {
        if (!body.joinRequest?.id || !body.joinRequest?.teamId) {
          return NextResponse.json(
            { ok: false, error: "Invalid join request." },
            { status: 400 }
          );
        }
        createServerJoinRequest(body.joinRequest);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "respondJoinRequest": {
        if (!body.requestId || !body.requestStatus) {
          return NextResponse.json(
            { ok: false, error: "Missing requestId or status." },
            { status: 400 }
          );
        }
        const result = respondServerJoinRequest(body.requestId, body.requestStatus);
        if (!result.ok) {
          return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
        }
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "upsertSponsorBounty": {
        if (!body.bounty?.id || !body.bounty?.eventId || !body.bounty?.bountyTitle) {
          return NextResponse.json(
            { ok: false, error: "Invalid sponsor bounty payload." },
            { status: 400 }
          );
        }
        upsertServerSponsorBounty(body.bounty);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "deleteSponsorBounty": {
        if (!body.bountyId) {
          return NextResponse.json(
            { ok: false, error: "Missing bountyId." },
            { status: 400 }
          );
        }
        deleteServerSponsorBounty(body.bountyId);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "broadcastEventAlert": {
        if (!body.alert?.id || !body.alert?.eventId || !body.alert?.title) {
          return NextResponse.json(
            { ok: false, error: "Invalid event alert payload." },
            { status: 400 }
          );
        }
        addServerEventAlert(body.alert);
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      case "syncWorkspace": {
        mergeClientWorkspace(body.workspace || {});
        await flushServerWorkspaceToRemote();
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json(
          { ok: false, error: "Unsupported workspace action." },
          { status: 400 }
        );
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed JSON body." },
      { status: 400 }
    );
  }
}
