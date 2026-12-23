import { describe, it, expect, beforeEach } from "vitest";
import { useStore } from "@/lib/store";
import { resetServerWorkspace } from "@/lib/serverStore";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { signSessionToken } from "@/lib/serverSecurity";
import { makeEvent, makeOrganizer, send } from "./support/api";
import {
  buildTicketQrPayload,
} from "@/lib/qr";
import {
  buildDefaultCheckpointsForEvent,
  deduplicateAndMergeCheckpointScans,
  evaluateCheckpointScan,
} from "@/lib/checkpoints";
import {
  canJudgeAccessTeam,
  detectConflictOfInterest,
  generateRoundRobinAssignments,
} from "@/lib/judgingAccess";
import {
  canAcceptTeamJoinRequest,
  computeMentorQueueMetrics,
} from "@/lib/matchmaking";
import {
  canVolunteerPerformWorkspaceAction,
  getAllowedSections,
} from "@/lib/permissions";
import {
  dispatchEventAlert,
  registerNotificationProvider,
} from "@/lib/notifications";
import { registerServerOrganizer, createServerVolunteer, upsertServerEvent } from "@/lib/serverStore";

describe("Hackathon Expansion Spec — Priorities 1 to 8", () => {
  beforeEach(() => {
    useStore.getState().resetAll();
    resetServerWorkspace();
  });

  // =========================================================================
  // PRIORITY 1: MULTI-CHECKPOINT QR SCANNING & OFFLINE SYNC
  // =========================================================================
  it("Priority 1: supports independent multi-checkpoint scans, duplicate blocking with timestamp, and idempotent offline sync", () => {
    const store = useStore.getState();
    store.registerAccount({
      email: "org1@college.edu",
      password: "Password123",
      name: "Dr. Menon",
      institution: "IIT Madras",
      plan: "pro",
    });
    useStore.getState().createEvent({
      festId: "fest-1",
      title: "BuildFest 2026",
      category: "hackathon",
      tagline: "24h sprint",
      description: "Flagship hackathon",
      accentColor: "#2563eb",
      venue: "Hall A",
      startDate: "2026-12-20T09:00:00Z",
      endDate: "2026-12-21T09:00:00Z",
      registrationDeadline: "2026-12-19T23:59:00Z",
      teamSizeMin: 1,
      teamSizeMax: 4,
      maxTeams: 50,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹50k", second: "₹25k", third: "₹10k", pool: "₹85k" },
      rules: [],
    });

    const event = useStore.getState().events[0];
    const team = useStore.getState().registerTeam({
      eventId: event.id,
      teamName: "Solaris Squad",
      leaderName: "Riya Verma",
      leaderEmail: "riya@iit.ac.in",
      collegeName: "IIT Madras",
      paymentStatus: "free",
      members: [
        { id: "m1", name: "Riya Verma", email: "riya@iit.ac.in", college: "IIT Madras", role: "lead" },
      ],
    });

    const checkpoints = useStore.getState().checkpoints.filter((c) => c.eventId === event.id);
    const entryCp = checkpoints.find((c) => c.type === "entry")!;
    const lunchCp = checkpoints.find((c) => c.type === "meal")!;
    const swagCp = checkpoints.find((c) => c.type === "swag")!;
    const payload = buildTicketQrPayload(event.id, team.id, team.ticketId);

    // 1. Scan offline into Entry -> queued locally
    const offlineEntry = useStore.getState().recordCheckpointQrScan({
      checkpointId: entryCp.id,
      rawPayload: payload,
      isOnline: false,
    });
    expect(offlineEntry.status).toBe("success");
    expect(offlineEntry.queuedOffline).toBe(true);
    expect(useStore.getState().offlineScanQueue).toHaveLength(1);

    // 2. Same QR scanned independently into Lunch & Swag succeeds
    const lunchRes = useStore.getState().recordCheckpointQrScan({
      checkpointId: lunchCp.id,
      rawPayload: payload,
      isOnline: false,
    });
    const swagRes = useStore.getState().recordCheckpointQrScan({
      checkpointId: swagCp.id,
      rawPayload: payload,
      isOnline: true,
    });
    expect(lunchRes.status).toBe("success");
    expect(swagRes.status).toBe("success");

    // 3. Duplicate scan on Lunch returns already_claimed with timestamp & does NOT increment count
    const dupLunch = useStore.getState().recordCheckpointQrScan({
      checkpointId: lunchCp.id,
      rawPayload: payload,
      isOnline: true,
    });
    expect(dupLunch.status).toBe("already_claimed");
    expect(dupLunch.previousScannedAt).toBeTruthy();
    expect(
      useStore.getState().checkpointScans.filter((s) => s.checkpointId === lunchCp.id)
    ).toHaveLength(1);

    // 4. Offline queue syncs without creating duplicates
    const queueCopy = [...useStore.getState().offlineScanQueue];
    const syncRes = useStore.getState().syncOfflineScanQueue();
    expect(syncRes.syncedCount).toBeGreaterThanOrEqual(2);
    expect(useStore.getState().offlineScanQueue).toHaveLength(0);

    // Re-merging identical clientScanId batch is idempotent
    const { addedCount, skippedDuplicates } = deduplicateAndMergeCheckpointScans(
      useStore.getState().checkpointScans,
      queueCopy,
      checkpoints
    );
    expect(addedCount).toBe(0);
    expect(skippedDuplicates).toBe(queueCopy.length);

    // Wrong event rejected cleanly
    const wrongEventScan = evaluateCheckpointScan({
      rawPayload: buildTicketQrPayload("other-evt", "t-other", "CF-TKT-0001"),
      checkpoint: entryCp,
      teams: useStore.getState().teams,
      existingScans: [],
    });
    expect(wrongEventScan.status).toBe("invalid");
  });

  // =========================================================================
  // PRIORITY 2: COI, JUDGE ASSIGNMENTS, WEIGHTED SCORES & FREEZE
  // =========================================================================
  it("Priority 2: blocks COI-conflicted & unassigned judges via helper and server 403", async () => {
    const ownerRes = registerServerOrganizer({
      email: "lead@nit.edu",
      password: "Password123",
      name: "Dean Organizer",
      institution: "NIT Trichy",
    });
    expect(ownerRes.ok).toBe(true);
    if (!ownerRes.ok) return;

    upsertServerEvent({
      id: "evt-judge-1",
      ownerId: ownerRes.organizer.id,
      festId: "f1",
      title: "DeepTech Hack",
      category: "hackathon",
      tagline: "tag",
      description: "desc",
      accentColor: "#2563eb",
      venue: "Auditorium",
      startDate: "2026-12-20T09:00:00Z",
      endDate: "2026-12-21T09:00:00Z",
      registrationDeadline: "2026-12-19T09:00:00Z",
      teamSizeMin: 1,
      teamSizeMax: 4,
      maxTeams: 20,
      currentTeamsCount: 1,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "1st", second: "2nd", third: "3rd", pool: "Pool" },
      rules: [],
    });

    const teamSameCollege = {
      id: "team-nit",
      eventId: "evt-judge-1",
      teamName: "Trichy Ninjas",
      leaderName: "Arjun",
      leaderEmail: "arjun@nitt.edu",
      collegeName: "NIT Trichy",
      members: [],
      ticketId: "CF-TKT-1111",
      paymentStatus: "free" as const,
      registeredAt: new Date().toISOString(),
      checkedIn: true,
    };
    const teamOtherCollege = {
      ...teamSameCollege,
      id: "team-bits",
      teamName: "Pilani Builders",
      leaderEmail: "dev@pilani.bits.edu",
      collegeName: "BITS Pilani",
      ticketId: "CF-TKT-2222",
    };

    const coi = detectConflictOfInterest(
      { email: "prof@nitt.edu", institution: "NIT Trichy" },
      teamSameCollege
    );
    expect(coi.conflict).toBe(true);

    const assignments = generateRoundRobinAssignments({
      eventId: "evt-judge-1",
      judges: [{ id: "j1", name: "Prof. Rao", email: "prof@nitt.edu", institution: "NIT Trichy" }],
      teams: [teamSameCollege, teamOtherCollege],
      enableCoiCheck: true,
    });

    const blockedCheck = canJudgeAccessTeam({
      user: {
        id: "j1",
        name: "Prof. Rao",
        email: "prof@nitt.edu",
        institution: "NIT Trichy",
        accountRole: "volunteer",
        assignedPermissions: ["judging"],
        active: true,
      },
      eventId: "evt-judge-1",
      team: teamSameCollege,
      assignments,
    });
    expect(blockedCheck.allowed).toBe(false);

    const okCheck = canJudgeAccessTeam({
      user: {
        id: "j1",
        name: "Prof. Rao",
        email: "prof@nitt.edu",
        institution: "NIT Trichy",
        accountRole: "volunteer",
        assignedPermissions: ["judging"],
        active: true,
      },
      eventId: "evt-judge-1",
      team: teamOtherCollege,
      assignments,
    });
    expect(okCheck.allowed).toBe(true);

    // Server /api/workspace returns 403 for unauthorized role action
    const gateVol = createServerVolunteer({
      ownerId: ownerRes.organizer.id,
      email: "gate@nit.edu",
      password: "Password123",
      name: "Gate Volunteer",
      volunteerRole: "gate_only",
    });
    expect(gateVol.ok).toBe(true);
    if (!gateVol.ok) return;

    const cookieVal = signSessionToken({
      role: "organizer",
      userId: gateVol.volunteer.id,
      email: gateVol.volunteer.email,
    });
    const req = new Request("http://localhost:3000/api/workspace", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
        Cookie: `festra_session=${cookieVal}`,
      },
      body: JSON.stringify({
        action: "finalizeLeaderboard",
        eventId: "evt-judge-1",
        finalized: true,
      }),
    });
    const resp = await workspacePost(req);
    expect(resp.status).toBe(403);
  });

  // =========================================================================
  // PRIORITY 5, 6, 7 & 8: RBAC MENTOR, QUEUE METRICS, MATCHMAKING, ALERTS
  // =========================================================================
  it("Priorities 5, 6, 7 & 8: enforces volunteer menus, mentor queue resolution, teamSizeMax matchmaking, and alerts", async () => {
    const mentorSections = getAllowedSections({
      id: "v-mentor",
      accountRole: "volunteer",
      assignedPermissions: ["mentor_queue"],
      active: true,
    });
    expect(mentorSections).toEqual(["mentors"]);
    expect(
      canVolunteerPerformWorkspaceAction(
        { id: "v-mentor", accountRole: "volunteer", assignedPermissions: ["mentor_queue"], active: true },
        "deleteEvent"
      ).allowed
    ).toBe(false);

    // Mentor Queue metrics
    const metrics = computeMentorQueueMetrics([
      {
        id: "t1",
        eventId: "e1",
        teamId: "tm1",
        teamName: "A",
        tableLocation: "T1",
        topicTag: "Backend",
        description: "DB issue",
        status: "RESOLVED",
        createdAt: "2026-12-20T10:00:00.000Z",
        resolvedAt: "2026-12-20T10:15:00.000Z",
      },
      {
        id: "t2",
        eventId: "e1",
        teamId: "tm2",
        teamName: "B",
        tableLocation: "T2",
        topicTag: "AI",
        description: "Model",
        status: "OPEN",
        createdAt: "2026-12-20T10:05:00.000Z",
      },
    ]);
    expect(metrics.total).toBe(2);
    expect(metrics.openCount).toBe(1);
    expect(metrics.resolvedCount).toBe(1);
    expect(metrics.avgResolutionMinutes).toBe(15);

    // Matchmaking max team size guard
    const store = useStore.getState();
    store.registerAccount({
      email: "host@campus.edu",
      password: "Password123",
      name: "Host",
      institution: "VIT",
      plan: "pro",
    });
    useStore.getState().createEvent({
      festId: "f-mm",
      title: "MM Hack",
      category: "hackathon",
      tagline: "t",
      description: "d",
      accentColor: "#2563eb",
      venue: "H1",
      startDate: "2026-12-20T09:00:00Z",
      endDate: "2026-12-21T09:00:00Z",
      registrationDeadline: "2026-12-19T09:00:00Z",
      teamSizeMin: 1,
      teamSizeMax: 2,
      maxTeams: 10,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "1", second: "2", third: "3", pool: "6" },
      rules: [],
    });
    const ev = useStore.getState().events[0];
    const team = useStore.getState().registerTeam({
      eventId: ev.id,
      teamName: "Pair Team",
      leaderName: "Sam",
      leaderEmail: "sam@vit.edu",
      collegeName: "VIT",
      paymentStatus: "free",
      members: [
        { id: "m1", name: "Sam", email: "sam@vit.edu", college: "VIT", role: "lead" },
      ],
    });
    const req1 = useStore.getState().sendTeamJoinRequest({
      eventId: ev.id,
      teamId: team.id,
      teamName: team.teamName,
      applicantName: "Kiran",
      applicantEmail: "kiran@vit.edu",
      applicantCollege: "VIT",
      skills: ["Backend / DB"],
      note: "Join",
    });
    expect(useStore.getState().respondTeamJoinRequest(req1.id, "ACCEPTED").ok).toBe(true);

    // 3rd member exceeds teamSizeMax (2) -> blocked
    const capCheck = canAcceptTeamJoinRequest({
      team: useStore.getState().teams.find((t) => t.id === team.id)!,
      event: ev,
      applicantEmail: "extra@vit.edu",
    });
    expect(capCheck.allowed).toBe(false);

    // Priority 8: Abstracted Notification Provider dispatch
    let webhookDelivered = false;
    registerNotificationProvider({
      channel: "webhook",
      dispatch: async () => {
        webhookDelivered = true;
        return { ok: true, channel: "webhook", deliveredAt: new Date().toISOString() };
      },
    });
    const delivery = await dispatchEventAlert({
      id: "al-1",
      eventId: ev.id,
      title: "Judging Starts",
      message: "Move to Cabin 4",
      category: "judging_callout",
      channel: "webhook",
      createdBy: "Organizer",
      createdAt: new Date().toISOString(),
    });
    expect(delivery.ok).toBe(true);
    expect(webhookDelivered).toBe(true);
  });

  // =========================================================================
  // PRIORITY 4: CERTIFICATE REVOCATION & REINSTATEMENT
  // =========================================================================
  it("Priority 4: supports revoking and reinstating generated certificates", () => {
    const store = useStore.getState();
    store.generateAllCertificates(
      "evt-cert-1",
      [
        {
          id: "rec-1",
          name: "Ananya",
          email: "ananya@iit.edu",
          teamName: "CodeCraft",
          collegeName: "IITB",
          awardRole: "Participant",
          certificateCode: "FST-2026-REV1",
          verificationHash: "hash123",
          issueDate: "2026-12-17",
          source: "registration",
        },
      ],
      "HackFest"
    );

    useStore.getState().revokeCertificate("FST-2026-REV1", "Duplicate entry");
    expect(useStore.getState().generatedCertificates[0].revokedAt).toBeTruthy();
    expect(useStore.getState().generatedCertificates[0].revocationReason).toBe("Duplicate entry");

    useStore.getState().reinstateCertificate("FST-2026-REV1");
    expect(useStore.getState().generatedCertificates[0].revokedAt).toBeUndefined();
  });

  // =========================================================================
  // REAL-TIME ALERTS DISPATCH ROUTE & PHASE COUNTDOWN HELPERS
  // =========================================================================
  it("dispatches portal alerts cleanly via /api/alerts/dispatch and computes phase countdowns", async () => {
    const { POST } = await import("@/app/api/alerts/dispatch/route");
    const { formatPhaseDeadlineCountdown } = await import("@/lib/appInstallAndAlerts");

    const soonIso = new Date(Date.now() + 45 * 60_000).toISOString();
    const soon = formatPhaseDeadlineCountdown(soonIso);
    expect(soon?.isUrgent).toBe(true);
    expect(soon?.isExpired).toBe(false);
    expect(soon?.label).toMatch(/Closing in/i);

    const pastIso = new Date(Date.now() - 60_000).toISOString();
    expect(formatPhaseDeadlineCountdown(pastIso)?.isExpired).toBe(true);

    resetServerWorkspace();
    const organizer = await makeOrganizer("alerts@nitt.edu");
    await send({ action: "upsertEvent", event: makeEvent("evt-1") }, organizer.cookie);

    const req = new Request("http://localhost:3000/api/alerts/dispatch", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: organizer.cookie,
      },
      body: JSON.stringify({
        alert: {
          id: "al-api-lunch",
          eventId: "evt-1",
          title: "Lunch Counter Open",
          message: "Meals open at Dining Hall B",
          category: "meal_announcement",
          channel: "in_app",
          createdBy: "Organizer",
          createdAt: new Date().toISOString(),
        },
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.portalDelivered).toBe(true);

    // Web Push subscription registration & offline workspace ops queue
    const pushMod = await import("@/app/api/push/subscribe/route");
    const subReq = new Request("http://localhost:3000/api/push/subscribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://localhost:3000",
        host: "localhost:3000",
      },
      body: JSON.stringify({
        subscription: {
          endpoint: "https://fcm.googleapis.com/fcm/send/test-sub-1",
          keys: { p256dh: "test-p256dh-key", auth: "test-auth-secret" },
        },
        eventId: "evt-1",
      }),
    });
    const subRes = await pushMod.POST(subReq);
    expect(subRes.status).toBe(200);

    useStore.getState().enqueueOfflineWorkspaceOp({
      action: "registerTeam",
      team: { id: "offline-tm-1" },
    });
    expect(useStore.getState().offlineWorkspaceOps.length).toBeGreaterThan(0);
  });
});
