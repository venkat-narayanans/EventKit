// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as accountPost } from "@/app/api/account/route";
import { GET as fileGet, POST as filePost } from "@/app/api/files/route";
import { openAccountsDbFor, startLocalPostgres } from "../localAccountsDb";
import { callAccounts, setAccountsDb } from "../accountsDb";
import { flushMail } from "../mail";
import { getServerWorkspace, registerServerParticipant, resetServerWorkspace, runWorkspaceTransaction, saveState } from "../serverStore";
import { apiRequest, cookieFor, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

type State = ReturnType<typeof getServerWorkspace>;
const edit = (change: (s: State) => Partial<State>) =>
  runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    saveState({ ...state, ...change(state) });
  });
const team = (id: string) => getServerWorkspace().teams.find((t) => t.id === id)!;
const PASSWORD = "StrongPass#2026";

async function student(name: string) {
  const email = `${name}@college.edu`;
  const made = await runWorkspaceTransaction(() => registerServerParticipant({ name, email, password: PASSWORD, college: "PSG Tech" } as Parameters<typeof registerServerParticipant>[0]));
  if (!made.ok) throw new Error();
  return cookieFor("participant", made.participant);
}

let owner: Awaited<ReturnType<typeof makeOrganizer>>;
const open = (changes = {}) => send({ action: "upsertEvent", event: makeEvent("e1", { title: "Hack Night", ...changes }) }, owner.cookie);
const openPaid = async () => {
  await open();
  await edit((s) => ({ events: s.events.map((e) => ({ ...e, isPaid: true, ticketPrice: 400 })) }));
};
const register = (id: string, more = {}, cookie = "") => send({ action: "registerTeam", team: makeTeam(id, "e1", more) }, cookie);
const decide = (teamId: string, decision: string, cookie = owner.cookie) => send({ action: "decideRegistration", teamId, decision }, cookie);
const work = (teamId: string, more = {}) => ({
  id: `sub-${teamId}`, teamId, teamName: "x", eventId: "e1", phase: 1, problemStatement: "First idea", techStack: [], githubRepoUrl: "https://github.com/a/b", commitsCount: 0, submittedAt: "", ...more,
});
const PDF = new TextEncoder().encode("%PDF-1.4 test");
const upload = (cookie: string, teamId: string, bytes: Uint8Array = PDF, name = "slides.pdf") => {
  const form = new FormData();
  form.set("file", new File([bytes as BlobPart], name));
  form.set("teamId", teamId);
  return filePost(new Request("http://localhost:3000/api/files", { method: "POST", body: form, headers: { origin: "http://localhost:3000", host: "localhost:3000", cookie: cookie || "none=1" } }));
};

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetServerWorkspace();
  owner = await makeOrganizer("owner@nitt.edu");
});

describe("Registration", () => {
  it("closes with the stage, and only the owner changes the stage", async () => {
    await open();
    const stranger = await makeOrganizer("other@nitt.edu");
    const setStage = (stage: string, cookie = owner.cookie) => send({ action: "setEventStage", eventId: "e1", stage }, cookie);
    expect((await setStage("draft", stranger.cookie)).status).toBe(403);
    for (const stage of ["draft", "published", "running", "archived"]) {
      expect((await setStage(stage)).status).toBe(200);
      expect([stage, (await register("t1")).status]).toEqual([stage, 403]);
    }
    expect((await setStage("nonsense")).status).toBe(400);
    await setStage("registration_open");
    expect((await register("t1")).status).toBe(200);
  });

  it("asks the organiser first when the event needs approval", async () => {
    await open({ needsApproval: true });
    await register("t1");
    expect(team("t1").admission).toBe("waiting");
    expect((await send({ action: "setCheckIn", teamId: "t1", checkedIn: true }, owner.cookie)).status).not.toBe(200);
    const stranger = await makeOrganizer("other@nitt.edu");
    expect((await decide("t1", "approved", stranger.cookie)).status).toBe(403);
    expect((await decide("t1", "approved", "")).status).toBe(401);
    expect((await decide("t1", "approved")).status).toBe(200);
    expect((await send({ action: "setCheckIn", teamId: "t1", checkedIn: true }, owner.cookie)).status).toBe(200);
  });

  it("gives the last place to one squad only, and the next one waits", async () => {
    await open({ maxTeams: 1 });
    const both = await Promise.all([register("t1"), register("t2")]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    await open({ maxTeams: 1, hasWaitlist: true });
    expect((await register("t3")).status).toBe(200);
    expect(team("t3").admission).toBe("waitlisted");
    expect((await decide("t3", "approved")).status).toBe(409);
    const first = getServerWorkspace().teams.find((t) => t.id !== "t3")!;
    expect((await send({ action: "cancelRegistration", teamId: first.id }, owner.cookie)).status).toBe(200);
    expect((await decide("t3", "approved")).status).toBe(200);
  });

  it("needs the answers the organiser asked for", async () => {
    await open({ questions: [{ id: "size", label: "T-shirt size", kind: "choice", options: ["S", "M"], required: true }] });
    expect((await register("t1")).status).toBe(400);
    expect((await register("t1", { answers: { size: "XXL" } })).status).toBe(400);
    expect((await register("t1", { answers: { size: "M", other: "x" } })).status).toBe(200);
    expect(team("t1").answers).toEqual({ size: "M" });
  });

  it("shows the online link only to squads with a place", async () => {
    await open({ needsApproval: true, onlineLink: "https://meet.example.com/room" });
    const asha = await student("asha");
    await register("t1", { leaderEmail: "asha@college.edu" }, asha);
    const sees = async (cookie: string) => JSON.stringify((await load("scope=portal&event=e1", cookie)).data).includes("meet.example.com");
    expect(await sees(asha)).toBe(false);
    const mine = async () => JSON.stringify((await send({ action: "syncWorkspace" }, asha)).data);
    expect(await mine()).not.toContain("meet.example.com");
    await decide("t1", "approved");
    expect(await sees("")).toBe(false);
  });
});

describe("Squads", () => {
  it("lets friends join with a link until the squad is full or registration closes", async () => {
    await open({ teamSizeMax: 2 });
    const [asha, bala, chitra] = await Promise.all(["asha", "bala", "chitra"].map(student));
    await register("t1", { leaderEmail: "asha@college.edu", members: [] }, asha);
    expect((await send({ action: "createInvite", teamId: "t1", asStudent: true }, bala)).status).toBe(404);
    const { inviteCode } = (await send({ action: "createInvite", teamId: "t1", asStudent: true }, asha)).data;
    expect((await send({ action: "joinWithInvite", inviteCode: "WRONG" }, bala)).status).toBe(404);
    expect((await send({ action: "joinWithInvite", inviteCode })).status).toBe(401);
    const both = await Promise.all([bala, chitra].map((c) => send({ action: "joinWithInvite", inviteCode }, c)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(team("t1").members).toHaveLength(2);
  });

  it("lets the leader hand over, a member leave, and nobody else change it", async () => {
    await open();
    const [asha, bala, chitra] = await Promise.all(["asha", "bala", "chitra"].map(student));
    await register("t1", { leaderEmail: "asha@college.edu", members: [] }, asha);
    const { inviteCode } = (await send({ action: "createInvite", teamId: "t1" }, asha)).data;
    await send({ action: "joinWithInvite", inviteCode }, bala);
    const [lead, member] = team("t1").members;
    expect((await send({ action: "removeMember", teamId: "t1", memberId: member.id }, chitra)).status).toBe(404);
    expect((await send({ action: "changeLeader", teamId: "t1", memberId: member.id }, bala)).status).toBe(403);
    expect((await send({ action: "removeMember", teamId: "t1", memberId: lead.id }, asha)).status).toBe(409);
    expect((await send({ action: "changeLeader", teamId: "t1", memberId: member.id }, asha)).status).toBe(200);
    expect(team("t1").leaderEmail).toBe("bala@college.edu");
    expect((await send({ action: "removeMember", teamId: "t1", memberId: lead.id }, asha)).status).toBe(200);
    await send({ action: "setEventStage", eventId: "e1", stage: "running" }, owner.cookie);
    expect((await send({ action: "createInvite", teamId: "t1", renew: true }, bala)).status).toBe(403);
  });
});

describe("Money", () => {
  const coupon = (more = {}) => send({ action: "saveCoupon", coupon: { eventId: "e1", code: "EARLY50", kind: "percent", value: 50, maxUses: 1, ...more } }, owner.cookie);

  it("takes the price and the coupon from the server, never from the browser", async () => {
    await openPaid();
    expect((await coupon()).status).toBe(200);
    expect((await send({ action: "saveCoupon", coupon: { eventId: "e1", code: "FREE", kind: "percent", value: 100, maxUses: 9 } })).status).toBe(401);
    expect((await send({ action: "checkCoupon", eventId: "e1", couponCode: "early50" })).data.price).toBe(200);
    expect((await register("t0", { couponCode: "MADE-UP" })).status).toBe(409);
    const both = await Promise.all(["t1", "t2"].map((id) => register(id, { couponCode: "EARLY50", discount: 400, paymentStatus: "verified", feeDue: 0 })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const saved = getServerWorkspace().teams;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ discount: 200, paymentStatus: "pending" });
    await coupon({ code: "OLD-ONE", expiresAt: "2020-01-01T00:00" });
    expect((await send({ action: "checkCoupon", eventId: "e1", couponCode: "OLD-ONE" })).status).toBe(409);
  });

  it("never refunds more than was paid, and only the organiser marks it sent", async () => {
    await openPaid();
    await register("t1");
    const refund = (rupees: number, cookie = owner.cookie) => send({ action: "recordRefund", teamId: "t1", amountPaise: rupees * 100, reason: "Clash with an exam" }, cookie);
    expect((await refund(100)).status).toBe(409);
    await edit((s) => ({ teams: s.teams.map((t) => ({ ...t, paymentStatus: "verified" as const })) }));
    const stranger = await makeOrganizer("other@nitt.edu");
    expect((await refund(100, stranger.cookie)).status).toBe(403);
    expect((await refund(401)).status).toBe(409);
    const both = await Promise.all([refund(300), refund(300)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const { id } = getServerWorkspace().refunds[0];
    expect((await send({ action: "markRefundSent", refundId: id, reference: "123" }, owner.cookie)).status).toBe(400);
    expect((await send({ action: "markRefundSent", refundId: id, reference: "412345678901" }, stranger.cookie)).status).toBe(404);
    expect((await send({ action: "markRefundSent", refundId: id, reference: "412345678901" }, owner.cookie)).status).toBe(200);
    expect(getServerWorkspace().refunds[0]).toMatchObject({ status: "sent", amountPaise: 30_000 });
  });
});

describe("Hand-in", () => {
  let asha = "";
  beforeEach(async () => {
    await open();
    asha = await student("asha");
    await register("t1", { leaderEmail: "asha@college.edu" }, asha);
  });

  it("keeps drafts apart, and keeps what was handed in before", async () => {
    await send({ action: "submitMilestone", submission: work("t1", { isDraft: true, githubRepoUrl: "" }) }, asha);
    expect(getServerWorkspace().submissions.filter((s) => !s.isDraft)).toHaveLength(0);
    expect((await send({ action: "submitMilestone", submission: work("t1") }, asha)).status).toBe(200);
    await send({ action: "submitMilestone", submission: work("t1", { problemStatement: "Better idea" }) }, asha);
    const sent = getServerWorkspace().submissions.find((s) => !s.isDraft)!;
    expect(sent.problemStatement).toBe("Better idea");
    expect(sent.versions?.map((v) => v.problemStatement)).toEqual(["First idea"]);
  });

  it("refuses late work, with and without phases", async () => {
    const hand = () => send({ action: "submitMilestone", submission: work("t1") }, asha);
    await send({ action: "setEventStage", eventId: "e1", stage: "judging" }, owner.cookie);
    expect((await hand()).status).toBe(403);
    expect((await upload(asha, "t1")).status).toBe(403);
    await edit((s) => ({ events: s.events.map((e) => ({ ...e, stage: undefined, startDate: "2020-01-01T09:00", endDate: "2020-01-02T09:00" })) }));
    expect((await hand()).status).toBe(403);
  });

  it("checks what a file really is, and opens it only for the squad and its organisers", async () => {
    const bala = await student("bala");
    expect((await upload(bala, "t1")).status).toBe(404);
    expect((await upload(asha, "t1", new TextEncoder().encode("<script>alert(1)</script>"), "slides.pdf")).status).toBe(415);
    const res = await upload(asha, "t1", PDF, "../../evil name.pdf");
    const { file } = await res.json();
    expect(file.name).not.toContain("/");
    const openAs = async (cookie: string) => (await fileGet(apiRequest(`/api/files?id=${file.id}`, undefined, cookie))).status;
    const stranger = await makeOrganizer("other@nitt.edu");
    expect(await openAs(asha)).toBe(302);
    expect(await openAs(owner.cookie)).toBe(302);
    for (const cookie of [bala, stranger.cookie, ""]) expect(await openAs(cookie)).toBe(404);
  });
});

describe("Judging and results", () => {
  const mark = (teamId: string, value: number, cookie = owner.cookie, more = {}) =>
    send({ action: "submitJudgeScore", judgeScore: { id: `s-${teamId}-${value}`, eventId: "e1", teamId, teamName: "x", judgeName: "Dr Rao", scores: { r1: value }, totalRaw: value, feedback: "Good", evaluatedAt: "", ...more } }, cookie);
  const everywhere = async (cookie = "") => JSON.stringify([(await load("scope=portal&event=e1", cookie)).data, (await load("event=e1", cookie)).data]);

  it("shows results to nobody before they are published, and writes down each later change", async () => {
    await open();
    await send({ action: "upsertRubric", rubric: { id: "r1", eventId: "e1", name: "Build", description: "", weightPercentage: 100, maxPoints: 100 } }, owner.cookie);
    await register("t1");
    await register("t2");
    await mark("t1", 91);
    await mark("t2", 64);
    const publish = (published: boolean, cookie = owner.cookie) => send({ action: "publishResults", eventId: "e1", published }, cookie);
    expect((await publish(true)).status).toBe(409);
    await send({ action: "finalizeLeaderboard", eventId: "e1", finalized: true }, owner.cookie);
    expect((await load("scope=portal&event=e1")).data.results?.e1).toBeUndefined();
    expect(await everywhere()).not.toMatch(/"normalized"|"avgRaw"/);
    expect((await publish(true, "")).status).toBe(401);
    expect((await publish(true)).status).toBe(200);
    const rows = (await load("scope=portal&event=e1")).data.results.e1;
    expect(rows.map((r: { teamName: string }) => r.teamName)).toEqual(["Team t1", "Team t2"]);
    expect(JSON.stringify(rows)).not.toMatch(/Dr Rao|Good/);
    await publish(false);
    expect((await load("scope=portal&event=e1")).data.results?.e1).toBeUndefined();
    await publish(true);
    expect(getServerWorkspace().resultChanges.map((c) => c.what)).toEqual(["changed", "hidden", "published"]);
  });
});

describe("Messages", () => {
  const message = (more = {}) => ({ eventId: "e1", audience: "everyone", subject: "Bring your ID", body: "Gate opens at 8 <b>sharp</b>", ...more });

  it("sends to one group once, and only when emails are switched on", async () => {
    const pg = await startLocalPostgres();
    setAccountsDb(await openAccountsDbFor(pg));
    owner = await makeOrganizer("mail@nitt.edu");
    await open({ hasWaitlist: true, maxTeams: 1 });
    expect((await send({ action: "sendMessage", message: message() }, owner.cookie)).status).toBe(409);
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("EMAIL_FROM_ADDRESS", "Hello <hello@example.com>");
    const sent: Array<{ to: string[] | string; html: string }> = [];
    const post = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      sent.push(...(Array.isArray(body) ? body : [body]));
      return Response.json({ data: (Array.isArray(body) ? body : [body]).map((_, i) => ({ id: String(i) })) });
    });
    await register("t1");
    await register("t2");
    await edit(() => ({ deliveries: [] }));
    expect((await send({ action: "sendMessage", message: message({ audience: "waitlisted" }) }, "")).status).toBe(401);
    expect((await send({ action: "sendMessage", message: message({ audience: "waitlisted" }) }, owner.cookie)).data.people).toBe(1);
    await flushMail();
    expect(sent).toHaveLength(0);
    expect(getServerWorkspace().deliveries.map((d) => d.status)).toEqual(["held"]);

    await callAccounts("app_first_admin", { p_email: "boss@gmail.com" });
    const { rows } = await pg.query<{ id: string }>("select id from app.users where email = 'boss@gmail.com'");
    await callAccounts("app_setting_set", { p_actor: rows[0].id, p_name: "emails", p_value: { v: true }, p_ip: "", p_device: "" });
    await send({ action: "sendMessage", message: message({ audience: "waitlisted" }) }, owner.cookie);
    await Promise.all([flushMail(), flushMail()]);
    await flushMail();
    expect(sent.map((m) => String(m.to))).toEqual(["t2@college.edu"]);
    expect(sent[0].html).toContain("&lt;b&gt;");
    post.mockRestore();
    setAccountsDb(null);
  });
});

describe("Own data", () => {
  const ask = (body: object, cookie: string) => accountPost(apiRequest("/api/account", { role: "participant", ...body }, cookie));

  it("downloads and deletes one person's data, with the password", async () => {
    await open();
    const [asha, bala] = await Promise.all(["asha", "bala"].map(student));
    await register("t1", { leaderEmail: "asha@college.edu", members: [] }, asha);
    const { inviteCode } = (await send({ action: "createInvite", teamId: "t1" }, asha)).data;
    await send({ action: "joinWithInvite", inviteCode }, bala);
    expect((await ask({ action: "downloadData" }, bala)).status).toBe(403);
    const text = await (await ask({ action: "downloadData", currentPassword: PASSWORD }, bala)).text();
    expect(text).toContain("bala@college.edu");
    expect(text).not.toMatch(/asha@college\.edu|scrypt/);
    const remove = () => ask({ action: "deleteAccount", currentPassword: PASSWORD }, bala);
    expect((await remove()).status).toBe(409);
    await send({ action: "setEventStage", eventId: "e1", stage: "results" }, owner.cookie);
    expect((await remove()).status).toBe(200);
    expect(JSON.stringify(getServerWorkspace())).not.toContain("bala@college.edu");
    expect(team("t1").members).toHaveLength(2);
    expect((await ask({ action: "downloadData", currentPassword: PASSWORD }, bala)).status).toBe(401);
  });
});
