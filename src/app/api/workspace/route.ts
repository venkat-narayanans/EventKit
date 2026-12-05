import { NextResponse } from "next/server";
import {
  checkInServerTeamMembers,
  deleteServerEvent,
  deleteServerRubric,
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getOrganizerWorkspaceSnapshot,
  getPortalEventsSnapshot,
  lookupServerCertificateByCode,
  mergeClientWorkspace,
  registerServerTeam,
  setServerLeaderboardFinalized,
  submitServerJudgeScore,
  submitServerMilestone,
  toggleServerCheckIn,
  toggleServerMemberPresence,
  upsertServerCertificateIndex,
  upsertServerEvent,
  upsertServerRubric,
} from "@/lib/serverStore";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { isSafeHttpUrl } from "@/lib/serverSecurity";
import {
  CertificateVerificationRecord,
  Event,
  JudgeScore,
  MilestoneSubmission,
  RegisteredTeam,
  RubricDimension,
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

  // Public student portal only returns sanitized event catalog (no participant PII emails)
  const events = getPortalEventsSnapshot();
  return NextResponse.json(
    { ok: true, scope: "portal", events },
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
      workspace?: Parameters<typeof mergeClientWorkspace>[0];
    };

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
