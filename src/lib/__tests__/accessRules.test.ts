import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createServerVolunteer,
  getServerWorkspace,
  resetServerWorkspace,
  runWorkspaceTransaction,
  saveState,
} from "../serverStore";
import { POST as organizerPost } from "@/app/api/auth/organizer/route";
import { GET as participantGet, POST as participantPost } from "@/app/api/participants/route";
import { POST as alertPost } from "@/app/api/alerts/dispatch/route";
import { POST as dispatchPost } from "@/app/api/certificates/dispatch/route";
import { apiRequest, cookieFor, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

describe("Who may read and change what", () => {
  let owner: Awaited<ReturnType<typeof makeOrganizer>>;
  let rival: Awaited<ReturnType<typeof makeOrganizer>>;

  beforeEach(async () => {
    resetServerWorkspace();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    owner = await makeOrganizer("owner@nitt.edu");
    rival = await makeOrganizer("rival@other.edu");
    await send({ action: "upsertEvent", event: makeEvent("evt-1") }, owner.cookie);
    await send({ action: "registerTeam", team: makeTeam("tm-1", "evt-1") });
  });
  const team = () => getServerWorkspace().teams.find((t) => t.id === "tm-1")!;

  it("shows a workspace only to its own organizer", async () => {
    expect((await load(`scope=organizer&organizerId=${owner.id}`)).status).toBe(401);
    const other = await load(`scope=organizer&organizerId=${owner.id}`, rival.cookie);
    expect(other.data.teams).toHaveLength(0);
    expect(other.data.events).toHaveLength(0);
    expect((await load("scope=organizer", owner.cookie)).data.teams).toHaveLength(1);
  });

  it("does not publish who owns an event, or any participant", async () => {
    const { data } = await load("scope=portal&event=evt-1");
    expect(data.events).toHaveLength(1);
    const text = JSON.stringify(data);
    expect(text).not.toContain(owner.id);
    expect(text).not.toContain("tm-1@college.edu");
    expect(text).not.toContain(team().ticketId);
  });

  it("refuses a forged login cookie", async () => {
    const forged = `${owner.cookie.slice(0, -3)}abc`;
    expect((await load("scope=organizer", forged)).status).toBe(401);
  });

  it("refuses every organizer action when signed out or not the owner", async () => {
    const actions = [
      { action: "upsertEvent", event: makeEvent("evt-1", { title: "Hacked" }) },
      { action: "deleteEvent", eventId: "evt-1" },
      { action: "checkInTeam", teamId: "tm-1" },
      { action: "setCheckIn", teamId: "tm-1", checkedIn: true },
      { action: "toggleCheckIn", teamId: "tm-1" },
      { action: "setPaymentStatus", teamId: "tm-1", paymentStatus: "verified" },
      { action: "finalizeLeaderboard", eventId: "evt-1", finalized: true },
      {
        action: "submitJudgeScore",
        judgeScore: { id: "s1", eventId: "evt-1", teamId: "tm-1", teamName: "x", judgeName: "x", scores: {}, totalRaw: 100 },
      },
      { action: "registerTeam", team: makeTeam("tm-x", "evt-1", { registrationSource: "on_spot" }) },
      {
        action: "syncCertificateIndex",
        certificates: [{ id: "c1", eventId: "evt-1", certificateCode: "FST-FAKE-1", recipientName: "Me", eventTitle: "x", batchType: "winner" }],
      },
    ];
    const before = JSON.stringify(getServerWorkspace());
    for (const action of actions) {
      const anonymous = await send(action);
      expect([401, 403], `${action.action} signed out`).toContain(anonymous.status);
      const foreign = await send(action, rival.cookie);
      expect([200, 401, 403, 404], `${action.action} rival`).toContain(foreign.status);
      expect(JSON.stringify(getServerWorkspace()), `${action.action} changed data`).toBe(before);
    }
    expect((await load("verifyCode=FST-FAKE-1")).data.ok).toBe(false);
  });

  it("does not hand over an account to someone who signs up with its id or email", async () => {
    const signUp = async (email: string, extra = {}) => {
      const res = await organizerPost(
        apiRequest("/api/auth/organizer", {
          action: "register", email, password: "Another#Pass2026", name: "X", institution: "Y", ...extra,
        })
      );
      return { status: res.status, data: await res.json() };
    };
    const withId = await signUp("new@evil.example", { id: owner.id });
    expect(withId.data.organizer.id).not.toBe(owner.id);
    expect((await signUp("owner@nitt.edu")).status).toBe(400);
  });

  it("shows a student only their own squads", async () => {
    const res = await participantGet(
      apiRequest("/api/participants?participantId=x&email=tm-1@college.edu")
    );
    expect(res.status).toBe(401);

    const sync = async (passes: unknown[], cookie = "") =>
      (await participantPost(apiRequest("/api/participants", { action: "sync", passes }, cookie))).json();
    expect((await sync([{ teamId: "tm-1", ticketId: "CF-TKT-WRONG12345" }])).teams).toHaveLength(0);
    expect((await sync([{ teamId: "tm-1", ticketId: team().ticketId }])).teams).toHaveLength(1);
    const fake = await cookieFor("participant", { id: "part-none", email: "tm-1@college.edu" });
    expect((await sync([], fake)).teams).toHaveLength(0);
  });

  it("does not accept an old four-digit pass number as proof", async () => {
    await send(
      { action: "registerTeam", team: makeTeam("tm-old", "evt-1", { registrationSource: "on_spot", ticketId: "CF-TKT-4411" }) },
      owner.cookie
    );
    const res = await participantPost(
      apiRequest("/api/participants", { action: "sync", passes: [{ teamId: "tm-old", ticketId: "CF-TKT-4411" }] })
    );
    expect((await res.json()).teams).toHaveLength(0);
  });

  it("decides payment, price, size and dates on the server", async () => {
    saveState({ ...getServerWorkspace(), payeeDetails: [{ ownerId: owner.id, upiIds: [], activeUpi: "fest@sbi" }] });
    await send({ action: "upsertEvent", event: makeEvent("evt-paid", { isPaid: true, ticketPrice: 500 }) }, owner.cookie);
    await send({ action: "upsertEvent", event: makeEvent("evt-old", { registrationDeadline: "2020-01-01T10:00" }) }, owner.cookie);
    await send({ action: "upsertEvent", event: makeEvent("evt-pair", { teamSizeMin: 2, teamSizeMax: 2 }) }, owner.cookie);

    const paid = (id: string, utrNumber?: string) =>
      send({ action: "registerTeam", team: makeTeam(id, "evt-paid", { paymentStatus: "verified", checkedIn: true, utrNumber }) });
    expect((await paid("tm-p0")).data.team.paymentStatus).toBe("pending");
    expect((await paid("tm-p3", "123")).status).toBe(400);
    const first = await paid("tm-p1", "432190887123");
    expect(first.data.team.paymentStatus).toBe("pending");
    expect(first.data.team.checkedIn).toBe(false);
    expect((await paid("tm-p2", "432190887123")).status).toBe(409);

    await send({ action: "setPaymentStatus", teamId: "tm-p1", paymentStatus: "verified" }, owner.cookie);
    expect(getServerWorkspace().teams.find((t) => t.id === "tm-p1")?.paymentStatus).toBe("verified");

    expect((await send({ action: "registerTeam", team: makeTeam("tm-l", "evt-old") })).status).toBe(403);
    expect((await send({ action: "registerTeam", team: makeTeam("tm-s", "evt-pair") })).status).toBe(400);
  });

  it("treats a repeated registration or check-in as one", async () => {
    const again = await send({ action: "registerTeam", team: makeTeam("tm-1", "evt-1") });
    expect(again.status).toBe(200);
    expect(again.data.team.ticketId).toBe(team().ticketId);
    expect(getServerWorkspace().teams).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      await send({ action: "setCheckIn", teamId: "tm-1", checkedIn: true }, owner.cookie);
    }
    expect(team().checkedIn).toBe(true);
  });

  it("does not bring a deleted event or squad back from an old device", async () => {
    await send({ action: "deleteEvent", eventId: "evt-1" }, owner.cookie);
    await send(
      { action: "syncWorkspace", workspace: { events: [makeEvent("evt-1")], teams: [makeTeam("tm-1", "evt-1")] } },
      owner.cookie
    );
    const { data } = await load("scope=organizer", owner.cookie);
    expect(data.events).toHaveLength(0);
    expect(data.teams).toHaveLength(0);
  });

  it("limits a volunteer to the assigned event and role", async () => {
    await send({ action: "upsertEvent", event: makeEvent("evt-2") }, owner.cookie);
    await send({ action: "registerTeam", team: makeTeam("tm-2", "evt-2") });
    const created = await runWorkspaceTransaction(() =>
      createServerVolunteer({
        ownerId: owner.id, name: "Gate", email: "gate@nitt.edu", password: "Turnstile#2026",
        volunteerRole: "gate_only", assignedEventIds: ["evt-1"],
      })
    );
    if (!created.ok) throw new Error(created.error);
    const cookie = await cookieFor("organizer", created.volunteer);
    expect((await send({ action: "setCheckIn", teamId: "tm-1", checkedIn: true }, cookie)).status).toBe(200);
    expect((await send({ action: "setCheckIn", teamId: "tm-2", checkedIn: true }, cookie)).status).toBe(403);
    expect((await send({ action: "deleteEvent", eventId: "evt-1" }, cookie)).status).toBe(403);
    expect((await load("scope=organizer", cookie)).data.events.map((e: { id: string }) => e.id)).toEqual(["evt-1"]);
  });

  it("shows a judge only their own squads and marks until the results are final", async () => {
    for (const id of ["tm-2", "tm-3"]) await send({ action: "registerTeam", team: makeTeam(id, "evt-1") });
    const judge = async (name: string) => {
      const made = await runWorkspaceTransaction(() =>
        createServerVolunteer({
          ownerId: owner.id, name, email: `${name}@jury.org`, password: "Turnstile#2026", volunteerRole: "judging_panel",
        })
      );
      if (!made.ok) throw new Error(made.error);
      return { ...made.volunteer, cookie: await cookieFor("organizer", made.volunteer) };
    };
    const [asha, ravi] = [await judge("asha"), await judge("ravi")];
    const assign = (who: typeof asha, teamId: string) => ({
      id: `as-${who.id}-${teamId}`, eventId: "evt-1", judgeId: who.id, judgeName: who.name, judgeEmail: who.email,
      teamId, isConflictBlocked: false, assignedAt: "2026-12-01T10:00:00Z",
    });
    const assignments = [assign(asha, "tm-1"), assign(ravi, "tm-1"), assign(ravi, "tm-2")];
    await send({ action: "upsertJudgeAssignment", eventId: "evt-1", assignments }, owner.cookie);
    const own = { ...makeTeam("x", "evt-1") };
    saveState({
      ...getServerWorkspace(),
      submissions: ["tm-1", "tm-2", "tm-3"].map((teamId) => ({
        id: `sub-${teamId}`, teamId, teamName: own.teamName, eventId: "evt-1", phase: 1, problemStatement: "p",
        techStack: [], githubRepoUrl: "https://github.com/a/b", commitsCount: 1, submittedAt: "2026-12-01T10:00:00Z",
      })),
    });
    const score = (teamId: string) => ({
      action: "submitJudgeScore",
      judgeScore: { id: `s-${teamId}-${Math.random()}`, eventId: "evt-1", teamId, scores: {}, totalRaw: 70, feedback: "private note" },
    });
    expect((await send(score("tm-1"), asha.cookie)).status).toBe(200);
    expect((await send(score("tm-1"), ravi.cookie)).status).toBe(200);
    expect((await send(score("tm-2"), asha.cookie)).status).toBe(403);

    const ids = (list: Array<{ id?: string; teamId?: string }>) => list.map((x) => x.teamId || x.id).sort();
    const { data } = await load("scope=organizer", asha.cookie);
    expect(ids(data.teams)).toEqual(["tm-1"]);
    expect(ids(data.submissions)).toEqual(["tm-1"]);
    expect(data.judgeScores.map((s: { judgeName: string }) => s.judgeName)).toEqual(["asha"]);
    expect(ids(data.judgeAssignments)).toEqual(["tm-1"]);
    expect(JSON.stringify(data)).not.toMatch(/ravi|@college\.edu/);
    expect(JSON.stringify(data)).not.toContain(team().ticketId);

    // A judge cannot open the results early, or hand themselves more squads.
    const finish = { action: "finalizeLeaderboard", eventId: "evt-1", finalized: true };
    expect((await send(finish, asha.cookie)).status).toBe(403);
    const more = { action: "upsertJudgeAssignment", eventId: "evt-1", assignments: [assign(asha, "tm-3")] };
    expect((await send(more, asha.cookie)).status).toBe(403);

    expect((await send(finish, owner.cookie)).status).toBe(200);
    const after = (await load("scope=organizer", asha.cookie)).data;
    expect(after.judgeScores).toHaveLength(2);
    expect(after.frozenLeaderboards["evt-1"]).toHaveLength(1);
    expect(ids(after.submissions)).toEqual(["tm-1"]);
  });

  it("sends alerts and certificates only for the owner", async () => {
    const alert = { id: "al-1", eventId: "evt-1", title: "Lunch", message: "Now", category: "general", channel: "in_app" };
    expect((await alertPost(apiRequest("/api/alerts/dispatch", { alert }))).status).toBe(401);
    expect((await alertPost(apiRequest("/api/alerts/dispatch", { alert }, rival.cookie))).status).toBe(403);
    expect((await alertPost(apiRequest("/api/alerts/dispatch", { alert }, owner.cookie))).status).toBe(200);
    const mail = { certificates: [{ id: "c", recipientEmail: "victim@x.com", recipientName: "V", certificateCode: "NOPE-1" }] };
    expect((await dispatchPost(apiRequest("/api/certificates/dispatch", mail))).status).toBe(401);
    expect((await dispatchPost(apiRequest("/api/certificates/dispatch", mail, owner.cookie))).status).not.toBe(200);
  });

  it("keeps matchmaking and mentor help working for real students", async () => {
    const signUp = await participantPost(
      apiRequest("/api/participants", {
        action: "register", name: "Solo Sam", college: "NIT", email: "solo@nitt.edu", password: "Builder#2026",
      })
    );
    const solo = (await signUp.json()).participant;
    const cookie = await cookieFor("participant", solo);
    const joinRequest = {
      id: "jr-1", eventId: "evt-1", teamId: "tm-1", teamName: "x", applicantName: "Solo Sam",
      applicantEmail: "someone-else@x.com", applicantCollege: "NIT", skills: [], note: "hi", status: "PENDING",
    };
    expect((await send({ action: "createJoinRequest", joinRequest })).status).toBe(401);
    expect((await send({ action: "createJoinRequest", joinRequest }, cookie)).status).toBe(200);
    expect(getServerWorkspace().teamJoinRequests[0].applicantEmail).toBe("solo@nitt.edu");

    const answer = { action: "respondJoinRequest", requestId: "jr-1", requestStatus: "ACCEPTED" };
    expect([401, 403]).toContain((await send(answer, cookie)).status);
    expect((await send({ ...answer, ticketId: team().ticketId })).status).toBe(200);
    expect(team().members.map((m) => m.email)).toContain("solo@nitt.edu");

    const ticket = {
      id: "mt-1", eventId: "evt-1", teamId: "tm-1", teamName: "x", tableLocation: "A1",
      topicTag: "AI / ML", description: "help", status: "OPEN", createdAt: "2026-12-01T10:00:00Z",
    };
    expect((await send({ action: "createMentorTicket", ticket })).status).not.toBe(200);
    expect((await send({ action: "createMentorTicket", ticket, ticketId: team().ticketId })).status).toBe(200);
  });
});
