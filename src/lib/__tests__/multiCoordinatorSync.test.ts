import { describe, it, expect, beforeEach } from "vitest";
import { GET as workspaceGet, POST as workspacePost } from "@/app/api/workspace/route";
import { resetServerWorkspace } from "../serverStore";
import { makeOrganizer } from "./support/api";
import {
  STATION_MODES,
  hashStationPin,
  verifyStationPin,
} from "../stationMode";
import { Event, RegisteredTeam } from "@/types";

describe("Multi-Coordinator Concurrent Sync & Station Mode", () => {
  beforeEach(() => {
    resetServerWorkspace();
  });

  it("merges concurrent gate check-ins, judging scores, leaderboard finalization, and timestamped event edits without overwriting", async () => {
    const organizer = await makeOrganizer("shared@nitc.edu");
    const baseEvent: Event = {
      id: "evt-multi-1",
      ownerId: organizer.id,
      festId: "fest-1",
      title: "AI Systems Challenge",
      category: "hackathon",
      tagline: "v1 tagline",
      description: "Initial event description",
      accentColor: "#2563eb",
      venue: "Auditorium A",
      startDate: "2099-12-20T09:00",
      endDate: "2099-12-21T09:00",
      registrationDeadline: "2099-12-19T23:59",
      teamSizeMin: 1,
      teamSizeMax: 4,
      maxTeams: 40,
      currentTeamsCount: 0,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹25,000", second: "₹15,000", third: "₹10,000", pool: "₹50,000" },
      rules: [],
      updatedAt: "2026-12-05T10:00:00.000Z",
    };

    const headers = {
      "Content-Type": "application/json",
      Host: "eventkit-psi.vercel.app",
      Origin: "https://eventkit-psi.vercel.app",
      cookie: organizer.cookie,
    };

    // Device A creates event & registers squad
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "upsertEvent", event: baseEvent }),
      })
    );

    const team: RegisteredTeam = {
      id: "tm-multi-1",
      eventId: "evt-multi-1",
      teamName: "Quad Core",
      leaderName: "Rohan Das",
      leaderEmail: "rohan@nit.edu",
      collegeName: "NIT Calicut",
      members: [
        { id: "m-1", name: "Rohan Das", email: "rohan@nit.edu", college: "NIT Calicut", role: "lead", present: false },
        { id: "m-2", name: "Divya S", email: "", college: "NIT Calicut", role: "member", present: false },
      ],
      ticketId: "CF-TKT-9012",
      paymentStatus: "free",
      registeredAt: "2026-12-05T10:05:00.000Z",
      checkedIn: false,
    };

    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "registerTeam", team }),
      })
    );

    // Device B (Event Coordinator) saves newer edit T2
    const editedEvent: Event = {
      ...baseEvent,
      venue: "Main Innovation Hall B",
      updatedAt: "2026-12-05T10:15:00.000Z",
    };
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "upsertEvent", event: editedEvent }),
      })
    );

    // Stale Device syncWorkspace from T1 must NOT clobber newer T2 venue edit
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "syncWorkspace",
          workspace: { events: [baseEvent] },
        }),
      })
    );

    // Device C (Gate Scanner) checks in Member 1
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "toggleMemberPresence",
          teamId: "tm-multi-1",
          memberId: "m-1",
        }),
      })
    );

    // Device D (Judging Panel) creates rubric, submits score, and finalizes leaderboard
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "upsertRubric",
          rubric: {
            id: "rub-1",
            eventId: "evt-multi-1",
            name: "Architecture & Demo",
            description: "System quality",
            weightPercentage: 100,
            maxPoints: 10,
          },
        }),
      })
    );

    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "submitJudgeScore",
          judgeScore: {
            id: "sc-1",
            eventId: "evt-multi-1",
            teamId: "tm-multi-1",
            teamName: "Quad Core",
            judgeName: "Dr. Menon",
            scores: { "rub-1": 9 },
            totalRaw: 90,
            normalizedScore: 90,
            evaluatedAt: "2026-12-05T10:30:00.000Z",
          },
        }),
      })
    );

    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "finalizeLeaderboard",
          eventId: "evt-multi-1",
          finalized: true,
        }),
      })
    );

    // Cert Studio polls organizer workspace -> sees newer venue, gate check-in, rubric, score, and finalized flag
    const snapRes = await workspaceGet(
      new Request(
        "https://eventkit-psi.vercel.app/api/workspace?scope=organizer",
        { headers }
      )
    );
    const snap = await snapRes.json();
    expect(snapRes.status).toBe(200);
    expect(snap.events[0].venue).toBe("Main Innovation Hall B");
    expect(snap.teams[0].checkedIn).toBe(true);
    expect(snap.teams[0].members.find((m: { id: string }) => m.id === "m-1").present).toBe(true);
    expect(snap.rubrics).toHaveLength(1);
    expect(snap.judgeScores).toHaveLength(1);
    expect(snap.finalizedLeaderboards["evt-multi-1"]).toBe(true);
  });

  it("isolates per-device station roles and verifies station lock PINs", () => {
    expect(STATION_MODES.scanner.allowedSections).toEqual(["scanner", "events"]);
    expect(STATION_MODES.scanner.allowEventMutate).toBe(false);
    expect(STATION_MODES.certificates.allowedSections).toEqual([
      "certificates",
      "leaderboard",
      "compliance",
    ]);

    const hash = hashStationPin("2580");
    expect(hash).not.toBe("2580");
    expect(verifyStationPin("2580", hash)).toBe(true);
    expect(verifyStationPin("9999", hash)).toBe(false);
  });
});
