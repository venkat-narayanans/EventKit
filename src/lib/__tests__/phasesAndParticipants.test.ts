import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { POST as participantPost, GET as participantGet } from "@/app/api/participants/route";
import { GET as workspaceGet } from "@/app/api/workspace/route";
import { resetServerWorkspace } from "../serverStore";
import { cookieFor, makeEvent, makeOrganizer, send } from "./support/api";
import { useStore, getEventPhases, getNormalizedTeamMembers } from "../store";

describe("Organizer Phases, On-Spot Registration & Participant Accounts", () => {
  beforeEach(() => {
    resetServerWorkspace();
    useStore.getState().resetAll();
    useStore.setState({ currentUser: null, currentParticipant: null, viewMode: "landing" });
  });

  afterAll(() => {
    resetServerWorkspace();
  });

  it("supports organizer-created dynamic phases with custom instructions and multi-phase submissions", async () => {
    useStore.getState().createEvent({
      festId: "fest-phases",
      title: "Systems Hackathon",
      category: "hackathon",
      tagline: "Multi-stage systems challenge",
      description: "Build distributed software.",
      accentColor: "#2563eb",
      venue: "Auditorium B",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T18:00",
      registrationDeadline: "2026-12-09T23:59",
      teamSizeMin: 1,
      teamSizeMax: 4,
      maxTeams: 30,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹20,000", second: "₹10,000", third: "₹5,000", pool: "₹35,000" },
      rules: [],
    });

    const evt = useStore.getState().events[0];
    expect(getEventPhases(evt)).toHaveLength(0);

    // Organizer configures custom Phase 1 and Phase 2 with explicit instructions
    useStore.getState().setEventPhases(evt.id, [
      {
        id: "ph-idea",
        order: 1,
        title: "Round 1: Architecture & Design Doc",
        instructions: "Submit your Figma link and initial system architecture brief.",
        requireGithub: false,
        requireDemo: false,
        requireDeck: true,
      },
      {
        id: "ph-final",
        order: 2,
        title: "Final Round: Live Code & Deployment",
        instructions: "Submit your GitHub repository link and deployed live demo URL.",
        requireGithub: true,
        requireDemo: true,
        requireDeck: false,
      },
    ]);

    const updatedEvt = useStore.getState().events[0];
    const phases = getEventPhases(updatedEvt);
    expect(phases).toHaveLength(2);
    expect(phases[0].title).toBe("Round 1: Architecture & Design Doc");
    expect(phases[1].instructions).toContain("deployed live demo URL");

    // Sync event to server and verify portal exposes dynamic phases
    const organizer = await makeOrganizer("organizer@nitt.edu");
    const saved = await send({ action: "upsertEvent", event: updatedEvt }, organizer.cookie);
    expect(saved.status).toBe(200);

    const portalRes = await workspaceGet(
      new Request(`http://localhost:3001/api/workspace?scope=portal&event=${updatedEvt.id}`)
    );
    const portalData = await portalRes.json();
    expect(portalData.events[0].phases).toHaveLength(2);

    // Submit links separately for Phase 1 and Phase 2 without overwriting Phase 1
    useStore.getState().submitMilestone({
      teamId: "tm-alpha",
      teamName: "Alpha Team",
      eventId: evt.id,
      phase: 1,
      phaseId: "ph-idea",
      phaseTitle: "Round 1: Architecture & Design Doc",
      problemStatement: "Design Spec",
      techStack: ["Docs"],
      githubRepoUrl: "https://slides.com/alpha-design",
      presentationDeckUrl: "https://slides.com/alpha-design",
      commitsCount: 1,
    });

    useStore.getState().submitMilestone({
      teamId: "tm-alpha",
      teamName: "Alpha Team",
      eventId: evt.id,
      phase: 2,
      phaseId: "ph-final",
      phaseTitle: "Final Round: Live Code & Deployment",
      problemStatement: "Production Build",
      techStack: ["Next.js"],
      githubRepoUrl: "https://github.com/alpha/prod",
      liveDemoUrl: "https://alpha.vercel.app",
      commitsCount: 12,
    });

    const subs = useStore.getState().submissions.filter((s) => s.teamId === "tm-alpha");
    expect(subs).toHaveLength(2);
    expect(subs.some((s) => s.phaseId === "ph-idea")).toBe(true);
    expect(subs.some((s) => s.phaseId === "ph-final")).toBe(true);
  });

  it("registers and logs in a participant separately and recovers enrolled squads by email", async () => {
    // Organizer creates on-spot participant registration for walk-in student
    const spotTeam = useStore.getState().registerTeam({
      eventId: "evt-walkin",
      registrationSource: "on_spot",
      teamName: "Walk-In Builders",
      leaderName: "Meera Nair",
      leaderEmail: "meera@college.edu",
      collegeName: "NIT Calicut",
      members: [
        { id: "m1", name: "Meera Nair", email: "meera@college.edu", college: "NIT Calicut", role: "lead" },
      ],
      paymentStatus: "free",
    });
    useStore.getState().checkInTeamMembers(spotTeam.id);
    expect(getNormalizedTeamMembers(useStore.getState().teams[0])[0].present).toBe(true);

    // Sync walk-in team to server
    const organizer = await makeOrganizer("organizer@nitc.edu");
    await send({ action: "upsertEvent", event: makeEvent("evt-walkin") }, organizer.cookie);
    const saved = await send(
      { action: "registerTeam", team: useStore.getState().teams[0] },
      organizer.cookie
    );
    expect(saved.status).toBe(200);

    // Participant creates a separate account
    const signupRes = await participantPost(
      new Request("http://localhost:3001/api/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          name: "Meera Nair",
          college: "NIT Calicut",
          email: "meera@college.edu",
          password: "Password123",
        }),
      })
    );
    const signupData = await signupRes.json();
    expect(signupRes.status).toBe(200);
    expect(signupData.ok).toBe(true);
    expect(signupData.participant.email).toBe("meera@college.edu");
    expect(signupData.participant.password).toBeUndefined();
    expect(signupData.teams).toHaveLength(1);
    expect(signupData.teams[0].teamName).toBe("Walk-In Builders");

    // Duplicate registration rejects cleanly
    const dupRes = await participantPost(
      new Request("http://localhost:3001/api/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          name: "Meera Nair",
          college: "NIT Calicut",
          email: "meera@college.edu",
          password: "Password123",
        }),
      })
    );
    expect(dupRes.status).toBe(400);

    // Wrong password rejected; valid login succeeds
    const badLoginRes = await participantPost(
      new Request("http://localhost:3001/api/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: "meera@college.edu",
          password: "WrongPassword",
        }),
      })
    );
    expect(badLoginRes.status).toBe(401);

    const loginRes = await participantPost(
      new Request("http://localhost:3001/api/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: "meera@college.edu",
          password: "Password123",
        }),
      })
    );
    const loginData = await loginRes.json();
    expect(loginRes.status).toBe(200);
    expect(loginData.participant.id).toBe(signupData.participant.id);

    const read = (cookie: string) =>
      participantGet(new Request("http://localhost:3001/api/participants", { headers: { cookie } }));
    expect((await read("none=1")).status).toBe(401);
    const wsRes = await read(await cookieFor("participant", loginData.participant));
    expect(wsRes.status).toBe(200);
    expect((await wsRes.json()).teams).toHaveLength(1);
  });
});
