import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as accountPost } from "@/app/api/payments/account/route";
import { POST as teamPost } from "@/app/api/payments/team/route";
import { getServerWorkspace, resetServerWorkspace, saveState } from "../serverStore";
import { squadCode } from "../statementMatch";
import { holdsPlace, PLACE_HELD_MS, REJECTED_HELD_MS } from "../teamFee";
import { apiRequest, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

const A = "635812345678";
const B = "635898765432";
const DAY = 86_400_000;
const day = (shift = 0) => new Date(Date.now() + 5.5 * 3_600_000 + shift * DAY).toISOString().slice(0, 10);

let count = 0;
let owner: Awaited<ReturnType<typeof makeOrganizer>>;

const account = async (body: Record<string, unknown>, cookie = owner.cookie) => {
  const res = await accountPost(
    apiRequest("/api/payments/account", { currentPassword: "StrongPass#2026", ...body }, cookie, `10.0.2.${count}`)
  );
  return { status: res.status, data: await res.json() };
};
const pay = async (body: Record<string, unknown>) => {
  const res = await teamPost(apiRequest("/api/payments/team", body));
  return { status: res.status, data: await res.json() };
};
const saved = (id: string) => getServerWorkspace().teams.find((t) => t.id === id)!;
const change = (id: string, changes: object) =>
  saveState({ ...getServerWorkspace(), teams: getServerWorkspace().teams.map((t) => (t.id === id ? { ...t, ...changes } : t)) });

/** Registers a squad that opened the payment page and sent this number. */
const squad = async (id: string, reference?: string, eventId = "e1") => {
  const res = await send({ action: "registerTeam", team: makeTeam(id, eventId) });
  expect(res.status).toBe(200);
  const ticketId = res.data.team.ticketId as string;
  await pay({ action: "start", teamId: id, ticketId });
  if (reference) expect((await pay({ action: "reference", teamId: id, ticketId, reference })).status).toBe(200);
  return ticketId;
};
const received = (reference: string, changes: object = {}) => ({ references: [reference], codes: [], paise: 50000, date: day(), ...changes });
const statement = async (entries: object[], extra: object = {}, cookie = owner.cookie) => {
  const { data } = await account({ action: "waitingReferences" }, cookie);
  return account({ action: "statement", entries, searched: data.references || [], from: day(-5), to: day(1), ...extra }, cookie);
};

beforeEach(async () => {
  resetServerWorkspace();
  owner = await makeOrganizer(`fees${++count}@nitt.edu`);
  await account({ action: "addUpi", upiId: "fest@sbi", name: "Techfest" });
  for (const id of ["e1", "e2"]) {
    await send({ action: "upsertEvent", event: makeEvent(id, { isPaid: true, ticketPrice: 500 }) }, owner.cookie);
  }
});
afterEach(() => resetServerWorkspace());

describe("confirming squads from a statement", () => {
  it("confirms a squad whose number, amount and date match, and only once", async () => {
    await squad("t1", A);
    const first = await statement([received(A)]);
    expect(first.data.report.confirmed).toMatchObject([{ teamId: "t1", paidPaise: 50000 }]);
    expect(saved("t1")).toMatchObject({ paymentStatus: "verified", paymentConfirmed: { by: "statement" } });
    const before = JSON.stringify(getServerWorkspace().teams);
    const again = await statement([received(A)]);
    expect(again.data.report).toEqual({ confirmed: [], problems: [], notCovered: 0 });
    expect(JSON.stringify(getServerWorkspace().teams)).toBe(before);
  });

  it("refuses a wrong amount, an old payment, money paid out and anything unclear", async () => {
    await squad("t1", A);
    const kinds = async (entry: object) => (await statement([entry])).data.report.problems.map((p: { kind: string }) => p.kind);
    expect(await kinds(received(A, { paise: 100 }))).toEqual(["amount"]);
    expect(saved("t1").paymentCheck).toMatchObject({ result: "amount", receivedPaise: 100 });
    await statement([]);
    expect(saved("t1").paymentCheck?.result).toBe("amount");
    expect(await kinds(received(A, { date: day(-3) }))).toEqual(["too_old"]);
    expect(await kinds(received(A, { paise: null }))).toEqual(["unclear"]);
    expect(await kinds(received(A, { date: null }))).toEqual(["unclear"]);
    expect(saved("t1").paymentStatus).toBe("pending");
    expect(await kinds(received(A, { paise: -50000 }))).toEqual(["returned"]);
    expect(saved("t1")).toMatchObject({ paymentStatus: "pending" });
    expect(saved("t1").utrNumber).toBeUndefined();
  });

  it("does not confirm a payment that came in and went back", async () => {
    await squad("t1", A);
    await statement([received(A), received(A, { paise: -50000 })]);
    expect(saved("t1").paymentStatus).toBe("pending");
  });

  it("confirms a full payment that follows a wrong one, and reports a second full one", async () => {
    await squad("t1", A);
    const codes = [squadCode("t1")];
    const { data } = await statement([received("635800000001", { paise: 100, codes }), received(A, { codes }), received(B, { codes })]);
    expect(data.report.confirmed).toHaveLength(1);
    expect(data.report.problems).toMatchObject([{ kind: "paid_twice", reference: B }]);
    expect(saved("t1")).toMatchObject({ paymentStatus: "verified", utrNumber: A });
  });

  it("keeps a payment used, also after its squad is deleted", async () => {
    await squad("t1", A);
    await statement([received(A)]);
    saveState({ ...getServerWorkspace(), teams: getServerWorkspace().teams.filter((t) => t.id !== "t1") });
    const ticketId = await squad("t2", undefined, "e2");
    expect((await pay({ action: "reference", teamId: "t2", ticketId, reference: A })).status).toBe(409);
    change("t2", { utrNumber: A });
    await statement([received(A)]);
    expect(saved("t2")).toMatchObject({ paymentStatus: "pending", paymentCheck: { result: "taken" } });
  });

  it("follows the code in the payment note, not whoever sends the number first", async () => {
    await squad("thief", A);
    await squad("t1");
    const { data } = await statement([received(A, { codes: [squadCode("t1")] })]);
    expect(data.report.confirmed).toMatchObject([{ teamId: "t1", reference: A }]);
    expect(saved("t1").paymentStatus).toBe("verified");
    expect(saved("thief")).toMatchObject({ paymentStatus: "pending", paymentCheck: { result: "taken" } });
  });

  it("uses the fee the squad was shown, even if the organiser changed it later", async () => {
    await squad("t1", A);
    await send({ action: "upsertEvent", event: makeEvent("e1", { isPaid: true, ticketPrice: 700, updatedAt: new Date().toISOString() }) }, owner.cookie);
    await statement([received(A)]);
    expect(saved("t1").paymentStatus).toBe("verified");
  });

  it("calls a number missing only when the statement covers that day and UPI ID", async () => {
    const ticketId = await squad("t1", B);
    expect((await statement([], { to: day() })).data.report).toMatchObject({ problems: [], notCovered: 1 });
    expect((await statement([], { from: day(1) })).data.report.notCovered).toBe(1);
    await account({ action: "addUpi", upiId: "backup@sbi", name: "Techfest" });
    expect((await statement([], { upiId: "backup@sbi" })).data.report.notCovered).toBe(1);
    expect(saved("t1").paymentCheck).toBeUndefined();

    expect((await statement([], { upiId: "fest@sbi" })).data.report.problems).toMatchObject([{ kind: "not_found" }]);
    const at = saved("t1").paymentCheck?.at;
    await new Promise((r) => setTimeout(r, 5));
    await statement([], { upiId: "fest@sbi" });
    expect(saved("t1").paymentCheck?.at).toBe(at);
    // The place is free again after a day, so made-up numbers cannot fill an event.
    change("t1", { registeredAt: new Date(Date.now() - 3 * DAY).toISOString(), payingSince: undefined });
    const event = getServerWorkspace().events.find((e) => e.id === "e1");
    expect(holdsPlace(saved("t1"), event)).toBe(true);
    expect(holdsPlace(saved("t1"), event, Date.now() + REJECTED_HELD_MS + PLACE_HELD_MS)).toBe(false);
    // Correcting the number starts over.
    const pasted = `Paid ₹500 to Techfest Committee from my bank account. UTR: ${A}`;
    expect((await pay({ action: "reference", teamId: "t1", ticketId, reference: pasted })).data.reference).toBe(A);
    expect(saved("t1").paymentCheck).toBeUndefined();
  });

  it("works for the owner only, and only for the owner's own squads", async () => {
    await squad("t1", A);
    const other = await makeOrganizer(`other${count}@nitt.edu`);
    expect((await account({ action: "waitingReferences" }, other.cookie)).data.references).toEqual([]);
    expect((await statement([received(A, { codes: [squadCode("t1")] })], { searched: [A] }, other.cookie)).data.report.confirmed).toEqual([]);
    expect((await account({ action: "statement", entries: [received(A)] }, "")).status).toBe(401);
    saveState({
      ...getServerWorkspace(),
      organizers: getServerWorkspace().organizers.map((o) =>
        o.id === other.id ? { ...o, accountRole: "volunteer", parentOrganizerId: owner.id, assignedPermissions: ["manage_events"] } : o
      ),
    });
    expect((await account({ action: "statement", entries: [received(A)] }, other.cookie)).status).toBe(403);
    expect(saved("t1").paymentStatus).toBe("pending");
  });

  it("asks for the money back when the squad cancelled, and never tells it that it has a pass", async () => {
    await squad("t1", A);
    change("t1", { cancelledAt: new Date().toISOString() });
    expect((await statement([])).data.report.problems).toEqual([]);
    const { data } = await statement([received(A), received(A)]);
    expect(data.report).toMatchObject({ confirmed: [], problems: [{ teamId: "t1", kind: "no_place", paidPaise: 50000 }] });
    // Written down as paid, so the refund can be recorded.
    expect(saved("t1").paymentStatus).toBe("verified");
    expect((await statement([received(A)])).data.report.problems).toEqual([]);
  });

  it("survives nonsense", async () => {
    await squad("t1", A);
    const res = await account({ action: "statement", entries: [null, 5, { references: "x", paise: "500" }], searched: {}, from: 7 });
    expect(res.status).toBe(200);
    expect(saved("t1").paymentStatus).toBe("pending");
  });
});

describe("a squad that has not paid", () => {
  it("cannot get in by any way of checking in", async () => {
    await squad("t1", A);
    const tries = [
      { action: "checkInTeam", teamId: "t1" },
      { action: "setCheckIn", teamId: "t1", checkedIn: true },
      { action: "toggleCheckIn", teamId: "t1" },
      { action: "setMemberPresence", teamId: "t1", memberId: "m1", present: true },
      { action: "toggleMemberPresence", teamId: "t1", memberId: "m1" },
    ];
    for (const body of tries) expect((await send(body, owner.cookie)).status, body.action).toBe(409);
    const scan = { id: "s1", clientScanId: "s1", eventId: "e1", teamId: "t1", checkpointId: "cp1", ticketId: saved("t1").ticketId, scannedAt: new Date().toISOString() };
    await send({ action: "recordCheckpointScan", scan }, owner.cookie);
    await send({ action: "syncWorkspace", workspace: { checkpointScans: [scan] } }, owner.cookie);
    expect(getServerWorkspace().checkpointScans).toEqual([]);
    expect(saved("t1").checkedIn).toBe(false);

    await statement([received(A)]);
    expect((await send(tries[0], owner.cookie)).status).toBe(200);
  });

  it("cannot say itself that it paid, and never learns who confirmed", async () => {
    const res = await send({ action: "registerTeam", team: makeTeam("t1", "e1", { paymentStatus: "verified", utrNumber: "junk-ref" }) });
    expect(res.status).toBe(400);
    const ok = await send({ action: "registerTeam", team: makeTeam("t1", "e1", { paymentStatus: "verified", checkedIn: true }) });
    expect(saved("t1")).toMatchObject({ paymentStatus: "pending", checkedIn: false });
    await send({ action: "setPaymentStatus", teamId: "t1", paymentStatus: "verified" }, owner.cookie);
    expect(saved("t1").paymentConfirmed).toMatchObject({ by: "person", name: "Lead Organizer" });
    expect(JSON.stringify(ok.data)).not.toContain("paymentConfirmed");
    expect(JSON.stringify((await load("scope=student")).data)).not.toContain("paymentConfirmed");
  });

  it("does not get in through a volunteer's saved copy", async () => {
    const helper = await makeOrganizer(`desk${count}@nitt.edu`);
    saveState({
      ...getServerWorkspace(),
      organizers: getServerWorkspace().organizers.map((o) =>
        o.id === helper.id ? { ...o, accountRole: "volunteer", parentOrganizerId: owner.id, assignedPermissions: ["on_spot_register"] } : o
      ),
    });
    const team = makeTeam("t9", "e1", { ticketId: "CF-TKT-ABCDEFGHJK", paymentStatus: "verified", checkedIn: true });
    await send({ action: "syncWorkspace", workspace: { teams: [team] } }, helper.cookie);
    expect(saved("t9")).toMatchObject({ paymentStatus: "pending", checkedIn: false });
  });
});
