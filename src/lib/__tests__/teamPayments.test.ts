import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accountGet, POST as accountPost } from "@/app/api/payments/account/route";
import { POST as teamPost } from "@/app/api/payments/team/route";
import { POST as webhookPost } from "@/app/api/payments/team/webhook/[ownerId]/route";
import { collectOwnData } from "../ownData";
import { openKeys, webhookSecret } from "../payees";
import { getServerWorkspace, resetServerWorkspace, saveState } from "../serverStore";
import { gatewayChargePaise, holdsPlace, PLACE_HELD_MS, squadPrice, upiPaymentLink } from "../teamFee";
import { setTestDbClient } from "../workspaceDb";
import { FakeSupabase, newServer, onServer, separateServerMemory } from "./support/fakeSupabase";
import { apiRequest, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

const PASSWORD = "StrongPass#2026";
const KEYS = { keyId: "rzp_test_abc12345", keySecret: "secretOfTheCollege" };
const OTHER_KEYS = { keyId: "rzp_test_other999", keySecret: "secretOfTheOther" };

/** A stand-in for Razorpay's server. Each key pair is its own account. */
class FakeRazorpay {
  accounts = new Map([KEYS, OTHER_KEYS].map((k) => [`Basic ${btoa(`${k.keyId}:${k.keySecret}`)}`, k.keyId]));
  orders = new Map<string, { body: Record<string, any>; keyId: string; payments: Array<Record<string, any>> }>();
  down = false;
  handle = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new Error("offline");
    const path = String(url).replace("https://api.razorpay.com/v1/", "");
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const keyId = this.accounts.get((init?.headers as Record<string, string>).Authorization);
    if (!keyId) return answer({ error: {} }, 401);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (path === "orders?count=1") return answer({ items: [] });
    if (path === "orders") {
      const id = `order_${String(this.orders.size + 1).padStart(8, "0")}`;
      this.orders.set(id, { body, keyId, payments: [] });
      return answer({ id });
    }
    const order = this.orders.get(/^orders\/(\w+)\/payments$/.exec(path)?.[1] || "");
    if (order) return order.keyId === keyId ? answer({ items: order.payments }) : answer({ error: {} }, 400);
    const captured = /^payments\/(\w+)\/capture$/.exec(path)?.[1];
    const payment = Array.from(this.orders.values()).flatMap((o) => o.payments).find((p) => p.id === captured);
    if (!payment) return answer({ error: {} }, 400);
    Object.assign(payment, { status: "captured", fee: 1204 });
    return answer(payment);
  };
  pay(orderId: string, status = "captured", amount?: number) {
    const order = this.orders.get(orderId)!;
    order.payments.push({
      id: `pay_${orderId}${order.payments.length}`,
      status,
      amount: amount ?? order.body.amount,
      currency: "INR",
      method: "upi",
      fee: status === "captured" ? 1204 : null,
    });
  }
}

// Attempts are counted per account and per address, so every test has its own.
let count = 0;

const team = async (body: Record<string, unknown>, cookie = "") => {
  const res = await teamPost(apiRequest("/api/payments/team", body, cookie, `10.0.3.${count}`));
  return { status: res.status, data: await res.json() };
};
const account = async (body: Record<string, unknown>, cookie: string, ip = `10.0.1.${count}`) => {
  const res = await accountPost(apiRequest("/api/payments/account", { currentPassword: PASSWORD, ...body }, cookie, ip));
  return { status: res.status, data: await res.json() };
};
const summaryFor = async (cookie: string) =>
  (await (await accountGet(apiRequest("/api/payments/account", undefined, cookie))).json()).summary;
const hook = (orderId: string, id: string = crypto.randomUUID(), secret = webhookSecret(owner.id), ownerId = owner.id) => {
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { order_id: orderId, amount: 1, status: "captured" } } } });
  return webhookPost(
    new Request(`https://festra.app/api/payments/team/webhook/${ownerId}`, {
      method: "POST",
      headers: { "x-razorpay-signature": createHmac("sha256", secret).update(body).digest("hex"), "x-razorpay-event-id": id },
      body,
    }),
    { params: Promise.resolve({ ownerId }) }
  );
};
const savedTeam = (id: string) => getServerWorkspace().teams.find((t) => t.id === id)!;
const savedEvent = (id = "e1") => getServerWorkspace().events.find((e) => e.id === id)!;
const makeLate = (id: string) =>
  saveState({
    ...getServerWorkspace(),
    teams: getServerWorkspace().teams.map((t) =>
      t.id === id ? { ...t, registeredAt: new Date(Date.now() - PLACE_HELD_MS - 1000).toISOString() } : t
    ),
  });
/** Registers a squad and returns its pass number. */
const register = async (id: string, eventId = "e1") => {
  const res = await send({ action: "registerTeam", team: makeTeam(id, eventId) });
  expect(res.status).toBe(200);
  return res.data.team.ticketId as string;
};

let owner: Awaited<ReturnType<typeof makeOrganizer>>;
let razorpay: FakeRazorpay;

const addUpi = (upiId: string, extra: Record<string, unknown> = {}) =>
  account({ action: "addUpi", upiId, name: "Techfest Committee", ...extra }, owner.cookie);
const connect = (extra: Record<string, unknown> = {}, ip?: string) =>
  account({ action: "connect", ...KEYS, ...extra }, owner.cookie, ip);

beforeEach(async () => {
  resetServerWorkspace();
  razorpay = new FakeRazorpay();
  vi.stubGlobal("fetch", vi.fn(razorpay.handle));
  owner = await makeOrganizer(`owner${++count}@nitt.edu`);
});
afterEach(() => {
  resetServerWorkspace();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the price of an online entry fee", () => {
  it("covers the charge, and never by more than a rupee", () => {
    expect(squadPrice(500, 2)).toBe(513);
    for (const rate of [0, 0.5, 2, 3, 10]) {
      for (let wanted = 1; wanted <= 3000; wanted += 7) {
        const paise = squadPrice(wanted, rate) * 100;
        const kept = paise - gatewayChargePaise(paise, rate);
        expect(kept).toBeGreaterThanOrEqual(wanted * 100);
        expect(kept).toBeLessThan(wanted * 100 + 101);
      }
    }
  });
});

describe("where the money goes", () => {
  it("changes only with the password, and leaves a line in the history", async () => {
    expect((await addUpi("fest@sbi", { currentPassword: "" })).data.code).toBe("confirm");
    expect((await addUpi("fest@sbi", { currentPassword: "Wrong#12345" })).data.code).toBe("wrong_password");
    expect((await addUpi("fest at sbi")).status).toBe(400);
    expect(getServerWorkspace().payeeDetails).toHaveLength(0);

    expect((await addUpi("Fest@SBI")).data.summary).toMatchObject({ activeUpi: "fest@sbi", hasUpi: true });
    expect((await addUpi("fest@sbi")).status).toBe(409);
    // A second one waits until it is chosen.
    expect((await addUpi("spare@okaxis")).data.summary.activeUpi).toBe("fest@sbi");
    expect((await account({ action: "activateUpi", upiId: "spare@okaxis", currentPassword: "" }, owner.cookie)).status).toBe(403);
    expect((await account({ action: "activateUpi", upiId: "thief@okaxis" }, owner.cookie)).status).toBe(404);
    expect((await account({ action: "removeUpi", upiId: "fest@sbi" }, owner.cookie)).status).toBe(409);
    expect((await account({ action: "activateUpi", upiId: "spare@okaxis" }, owner.cookie)).status).toBe(200);
    // From another address, because eight attempts a minute is the limit.
    expect((await account({ action: "removeUpi", upiId: "fest@sbi" }, owner.cookie, "10.0.2.1")).status).toBe(200);
    const changes = getServerWorkspace().organizers.find((o) => o.id === owner.id)?.changes || [];
    expect(changes.map((c) => [c.from, c.to])).toEqual([
      ["fest@sbi", undefined],
      ["fest@sbi", "spare@okaxis"],
      [undefined, "spare@okaxis"],
      [undefined, "fest@sbi"],
    ]);
  });

  it("is closed to volunteers and strangers", async () => {
    await addUpi("fest@sbi");
    const helper = await makeOrganizer(`helper${count}@nitt.edu`);
    saveState({
      ...getServerWorkspace(),
      organizers: getServerWorkspace().organizers.map((o) =>
        o.id === helper.id
          ? { ...o, accountRole: "volunteer", parentOrganizerId: owner.id, assignedPermissions: ["manage_events"] }
          : o
      ),
    });
    expect((await account({ action: "addUpi", upiId: "thief@sbi", name: "Thief" }, helper.cookie)).status).toBe(403);
    expect((await account({ action: "addUpi", upiId: "thief@sbi", name: "Thief" }, "")).status).toBe(401);
    expect((await account({ action: "constructor" }, owner.cookie)).status).toBe(400);
    const seen = await summaryFor(helper.cookie);
    expect(seen.hasUpi).toBe(true);
    expect(seen.upiIds).toBeUndefined();
    expect(seen.payments).toBeUndefined();

    // Editing an event is not a way around it.
    const event = makeEvent("e1", { isPaid: true, ticketPrice: 500, upiId: "thief@sbi" });
    expect((await send({ action: "upsertEvent", event }, helper.cookie)).status).toBe(200);
    expect(savedEvent().upiId).toBe("fest@sbi");
  });

  it("connects an account only with keys that work, and never gives the secret back", async () => {
    expect((await connect({ currentPassword: "" })).status).toBe(403);
    // Without proof the keys were not even tried.
    expect(fetch).not.toHaveBeenCalled();
    expect((await connect({ keyId: "my key" })).status).toBe(400);
    expect((await connect({ keyId: "rzp_live_abc12345" })).status).toBe(409);
    expect((await connect({ keySecret: "wrongSecret" })).status).toBe(400);
    expect((await summaryFor(owner.cookie)).hasAccount).toBe(false);
    const res = await connect();
    expect(res.data.summary.account).toMatchObject({ keyId: KEYS.keyId, needsReconnect: false });
    expect(JSON.stringify(getServerWorkspace())).not.toContain(KEYS.keySecret);
    const sealed = getServerWorkspace().payeeDetails[0].account!.sealedSecret;
    for (const seen of [res.data, (await load("scope=organizer", owner.cookie)).data, collectOwnData("organizer", owner)]) {
      expect(JSON.stringify(seen)).not.toContain(sealed);
    }
  });

  it("cannot use a secret that was copied into another college's record", async () => {
    await connect();
    const thief = await makeOrganizer(`thief${count}@nitt.edu`);
    const [mine] = getServerWorkspace().payeeDetails;
    saveState({ ...getServerWorkspace(), payeeDetails: [mine, { ...mine, ownerId: thief.id }] });
    expect(openKeys(owner.id)).toEqual(KEYS);
    expect(openKeys(thief.id)).toBeNull();
    expect((await summaryFor(thief.cookie)).account.needsReconnect).toBe(true);
  });
});

describe("paying a UPI ID", () => {
  const paid = { isPaid: true, ticketPrice: 500 };

  it("needs a UPI ID, and shows a new one in every event at once", async () => {
    expect((await send({ action: "upsertEvent", event: makeEvent("e1", paid) }, owner.cookie)).status).toBe(409);
    await addUpi("fest@sbi");
    await addUpi("spare@okaxis");
    expect((await send({ action: "upsertEvent", event: makeEvent("e1", paid) }, owner.cookie)).status).toBe(200);
    await send({ action: "upsertEvent", event: makeEvent("free") }, owner.cookie);
    const ticketId = await register("t1");
    const before = await team({ action: "start", teamId: "t1", ticketId });
    expect(before.data).toMatchObject({ way: "upi", upiId: "fest@sbi", name: "Techfest Committee", amountPaise: 50000 });
    await account({ action: "activateUpi", upiId: "spare@okaxis" }, owner.cookie);
    expect(savedEvent().upiId).toBe("spare@okaxis");
    expect(savedEvent("free").upiId).toBeUndefined();
    // The organiser still sees which ID the squad was shown when it paid.
    expect(savedTeam("t1").paidTo).toBe("fest@sbi");
    expect((await team({ action: "start", teamId: "t1", ticketId })).data.upiId).toBe("spare@okaxis");
  });

  it("keeps the UPI ID of an event from before the Payments page", async () => {
    saveState({ ...getServerWorkspace(), events: [{ ...makeEvent("e1", { ...paid, upiId: "old@sbi" }), ownerId: owner.id }] });
    const event = { ...savedEvent(), venue: "Hall 2", upiId: "thief@sbi" };
    expect((await send({ action: "upsertEvent", event }, owner.cookie)).status).toBe(200);
    expect(savedEvent()).toMatchObject({ venue: "Hall 2", upiId: "old@sbi" });
    const ticketId = await register("t1");
    expect((await team({ action: "start", teamId: "t1", ticketId })).data).toMatchObject({ upiId: "old@sbi", name: "Event e1" });
  });

  it("lets the pass work only after the organiser finds the payment", async () => {
    await addUpi("fest@sbi");
    await send({ action: "upsertEvent", event: makeEvent("e1", paid) }, owner.cookie);
    await send({ action: "upsertEvent", event: makeEvent("e2", paid) }, owner.cookie);
    const ticketId = await register("t1");
    const reference = (value: string, id = "t1", ticket = ticketId) =>
      team({ action: "reference", teamId: id, ticketId: ticket, reference: value });
    expect((await reference("432190887123", "t1", "")).status).toBe(404);
    expect((await reference("12345")).status).toBe(400);
    expect((await reference("4321 9088 7123")).data.reference).toBe("432190887123");
    expect(savedTeam("t1")).toMatchObject({ paymentStatus: "pending", utrNumber: "432190887123" });
    // One payment cannot pay for two squads, also not in another event.
    const other = await register("t2", "e2");
    expect((await reference("432190887123", "t2", other)).status).toBe(409);

    expect((await send({ action: "setPaymentStatus", teamId: "t1", paymentStatus: "verified" })).status).toBe(401);
    await send({ action: "setPaymentStatus", teamId: "t1", paymentStatus: "not_received" }, owner.cookie);
    expect(savedTeam("t1").paymentStatus).toBe("pending");
    expect(savedTeam("t1").utrNumber).toBeUndefined();
    expect(savedTeam("t1").paymentRejectedAt).toBeTruthy();
    makeLate("t1");
    expect(holdsPlace(savedTeam("t1"), savedEvent())).toBe(true);

    expect((await reference("432190887124")).status).toBe(200);
    await send({ action: "setPaymentStatus", teamId: "t1", paymentStatus: "verified" }, owner.cookie);
    expect(savedTeam("t1").paymentStatus).toBe("verified");
    expect((await reference("432190887125")).status).toBe(409);
  });

  it("frees the place of a squad that never paid, but takes a late reference", async () => {
    await addUpi("fest@sbi");
    await send({ action: "upsertEvent", event: makeEvent("e1", { ...paid, maxTeams: 1 }) }, owner.cookie);
    const ticketId = await register("t1");
    expect((await send({ action: "registerTeam", team: makeTeam("t2", "e1") })).status).toBe(409);
    makeLate("t1");
    await register("t2");
    expect((await team({ action: "start", teamId: "t1", ticketId })).status).toBe(409);
    expect((await team({ action: "reference", teamId: "t1", ticketId, reference: "432190887123" })).status).toBe(200);
  });

  it("fills in the exact amount and cannot be bent by a squad name", () => {
    const link = upiPaymentLink({ upiId: "fest@sbi", name: "NIT & Co", amountPaise: 50050, note: "Team&pa=thief@sbi" });
    expect(link).toBe("upi://pay?pa=fest@sbi&pn=NIT%20Co&am=500.50&cu=INR&tn=Team%20pa%20thief%20sbi");
  });
});

describe("paying online", () => {
  const online = { isPaid: true, feeMethod: "online" as const, feeReceives: 500, ticketPrice: 1, maxTeams: 2 };
  const start = (id: string, ticketId: string) => team({ action: "start", teamId: id, ticketId });
  const check = (id: string, ticketId: string) => team({ action: "check", teamId: id, ticketId, justPaid: true });
  const open = async (id: string) => (await start(id, await register(id))).data.orderId as string;

  it("needs a connected account", async () => {
    expect((await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie)).status).toBe(409);
    await connect();
    expect((await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie)).status).toBe(200);
  });

  describe("with an open event", () => {
    beforeEach(async () => {
      await connect();
      await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie);
    });

    it("takes the money into the college's account and confirms the squad", async () => {
      expect(savedEvent().ticketPrice).toBe(513);
      const ticketId = await register("t1");
      expect((await start("t1", "")).status).toBe(404);
      const first = await start("t1", ticketId);
      expect(first.data).toMatchObject({ way: "online", mode: "test", gateway: "razorpay", keyId: KEYS.keyId, amountPaise: 51300 });
      expect(JSON.stringify(first.data)).not.toContain(KEYS.keySecret);
      const id = first.data.orderId;
      expect(razorpay.orders.get(id)).toMatchObject({ keyId: KEYS.keyId, body: { amount: 51300, payment: { capture: "automatic" } } });
      // A second press, or a second phone, gets the same order.
      expect((await start("t1", ticketId)).data.orderId).toBe(id);
      expect(razorpay.orders.size).toBe(1);

      expect((await check("t1", ticketId)).data.paid).toBe(false);
      razorpay.pay(id);
      expect((await check("t1", ticketId)).data.paid).toBe(true);
      expect(savedTeam("t1")).toMatchObject({ paymentStatus: "verified", paidOnline: true });
      expect((await start("t1", ticketId)).data.paid).toBe(true);
      // The exact charge replaces the estimate.
      expect((await summaryFor(owner.cookie)).payments[0]).toMatchObject({ amountPaise: 51300, collegePaise: 50096, method: "upi", extra: false });
    });

    it("collects a payment that the bank only approved", async () => {
      const ticketId = await register("t1");
      razorpay.pay((await start("t1", ticketId)).data.orderId, "authorized");
      expect((await check("t1", ticketId)).data.paid).toBe(true);
    });

    it("does not believe a webhook, a wrong amount or a sent reference", async () => {
      const ticketId = await register("t1");
      const id = (await start("t1", ticketId)).data.orderId;
      expect((await hook(id)).status).toBe(200);
      razorpay.pay(id, "captured", 100);
      razorpay.pay(id, "failed");
      razorpay.pay(id, "refunded");
      await hook(id);
      expect((await team({ action: "reference", teamId: "t1", ticketId, reference: "432190887123" })).status).toBe(409);
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      // A reference in the registration itself does not hold a place either.
      const res = await send({ action: "registerTeam", team: makeTeam("t2", "e1", { utrNumber: "432190887123" }) });
      expect(res.data.team.utrNumber).toBeUndefined();
    });

    it("refuses a webhook with a wrong signature or from another college, and counts a repeated one once", async () => {
      const id = await open("t1");
      razorpay.pay(id);
      expect((await hook(id, "a", "guess")).status).toBe(401);
      expect((await hook(id, "b", webhookSecret("someone"))).status).toBe(401);
      await hook(id, "c", webhookSecret("someone"), "someone");
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      await hook(id, "same");
      const asked = vi.mocked(fetch).mock.calls.length;
      expect((await hook(id, "same")).status).toBe(200);
      // The second one did not even ask the gateway.
      expect(vi.mocked(fetch).mock.calls.length).toBe(asked);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
    });

    it("confirms by webhook or by the organiser when the phone went offline", async () => {
      const one = await open("t1");
      const two = await open("t2");
      razorpay.pay(one);
      razorpay.down = true;
      expect((await hook(one)).status).toBe(503);
      razorpay.down = false;
      await hook(one);
      await hook(one);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
      razorpay.pay(two);
      expect((await account({ action: "refresh" }, owner.cookie)).data.found).toBe(1);
      expect(savedTeam("t2").paymentStatus).toBe("verified");
      expect(getServerWorkspace().feeOrders.every((o) => !o.extra)).toBe(true);
    });

    it("finds a payment before the keys change, and makes new orders in the new account", async () => {
      const one = await open("t1");
      const ticketId = await register("t2");
      const two = (await start("t2", ticketId)).data.orderId;
      razorpay.pay(one);
      expect((await connect(OTHER_KEYS)).status).toBe(200);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
      const next = (await start("t2", ticketId)).data;
      expect(next).toMatchObject({ keyId: OTHER_KEYS.keyId });
      expect(next.orderId).not.toBe(two);
      razorpay.pay(next.orderId);
      expect((await check("t2", ticketId)).data.paid).toBe(true);
    });

    it("flags a second payment of the same squad", async () => {
      const ticketId = await register("t1");
      const first = (await start("t1", ticketId)).data.orderId;
      await send({ action: "upsertEvent", event: { ...savedEvent(), feeReceives: 600 } }, owner.cookie);
      const second = (await start("t1", ticketId)).data.orderId;
      expect(second).not.toBe(first);
      razorpay.pay(first);
      razorpay.pay(second);
      await hook(first);
      await hook(second);
      expect(getServerWorkspace().feeOrders.find((o) => o.id === second)?.extra).toBe(true);
    });

    it("never uses test keys for real money", async () => {
      const ticketId = await register("t1");
      vi.stubEnv("FESTRA_ALLOW_LIVE_FEES", "true");
      expect((await start("t1", ticketId)).status).toBe(409);
      expect((await summaryFor(owner.cookie)).hasAccount).toBe(false);
      expect((await connect()).status).toBe(409);
    });

    it("asks for the money back when the squad cancelled, was removed or lost its event", async () => {
      for (const id of ["t1", "t2"]) {
        const orderId = await open(id);
        if (id === "t1") {
          saveState({
            ...getServerWorkspace(),
            teams: getServerWorkspace().teams.map((t) => (t.id === id ? { ...t, cancelledAt: new Date().toISOString() } : t)),
          });
        } else await send({ action: "deleteEvent", eventId: "e1" }, owner.cookie);
        razorpay.pay(orderId);
        await hook(orderId);
        expect(getServerWorkspace().feeOrders.find((o) => o.id === orderId)).toMatchObject({ status: "paid", extra: true });
        expect(savedTeam(id).paymentStatus).toBe("pending");
      }
    });

    it("keeps trying when the answer cannot be read", async () => {
      const ticketId = await register("t1");
      const orderId = (await start("t1", ticketId)).data.orderId;
      for (const answer of ["<html>", "null", '{"items":5}']) {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(answer)));
        expect((await check("t1", ticketId)).status).toBe(502);
        expect((await hook(orderId, "e-unread")).status).toBe(503);
      }
      vi.stubGlobal("fetch", vi.fn(razorpay.handle));
      razorpay.pay(orderId);
      await hook(orderId, "e-unread");
      expect(savedTeam("t1").paymentStatus).toBe("verified");
    });

    it("says so when the gateway is down, the keys were withdrawn or the account was disconnected", async () => {
      const ticketId = await register("t1");
      razorpay.down = true;
      expect((await start("t1", ticketId)).status).toBe(502);
      razorpay.down = false;
      const { accounts } = razorpay;
      razorpay.accounts = new Map();
      expect((await start("t1", ticketId)).data.error).toContain("organiser's payment account");
      razorpay.accounts = accounts;
      await account({ action: "disconnect" }, owner.cookie);
      expect((await start("t1", ticketId)).status).toBe(409);
      // The event can still be edited.
      expect((await send({ action: "upsertEvent", event: { ...savedEvent(), venue: "Hall 2" } }, owner.cookie)).status).toBe(200);
    }, 20_000);
  });
});

describe("the live site before real payments are switched on", () => {
  it("takes no test keys, so nobody gets a pass with a test payment", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    owner = await makeOrganizer(`live${count}@nitt.edu`);
    const refused = await connect();
    expect(refused.status).toBe(409);
    expect(refused.data.error).toContain("not switched on");
    expect(await summaryFor(owner.cookie)).toMatchObject({ onlineAvailable: false, hasAccount: false });
    const event = makeEvent("e1", { isPaid: true, feeMethod: "online", feeReceives: 500, ticketPrice: 1 });
    expect((await send({ action: "upsertEvent", event }, owner.cookie)).status).toBe(409);
    // UPI IDs work as before.
    expect((await addUpi("fest@sbi")).status).toBe(200);
  });

  it("takes live keys once they are, and asks only for real payments", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("FESTRA_ALLOW_LIVE_FEES", "true");
    owner = await makeOrganizer(`live${count}@nitt.edu`);
    const live = { keyId: "rzp_live_abc12345", keySecret: "liveSecretOfCollege" };
    razorpay.accounts.set(`Basic ${btoa(`${live.keyId}:${live.keySecret}`)}`, live.keyId);
    expect((await connect()).status).toBe(409);
    expect((await connect(live)).status).toBe(200);
    await send({ action: "upsertEvent", event: makeEvent("e1", { isPaid: true, feeMethod: "online", feeReceives: 500, ticketPrice: 1 }) }, owner.cookie);
    const ticketId = await register("t1");
    const { data } = await team({ action: "start", teamId: "t1", ticketId });
    expect(data).toMatchObject({ mode: "live", keyId: live.keyId });
    razorpay.pay(data.orderId);
    expect((await team({ action: "check", teamId: "t1", ticketId })).data.paid).toBe(true);
  });
});

describe("many squads paying at the same moment, on several servers", () => {
  it("confirms each one once and loses none", async () => {
    const restore = separateServerMemory();
    setTestDbClient(new FakeSupabase().client);
    try {
      const servers = [newServer(), newServer(), newServer()];
      const on = <T,>(i: number, run: () => Promise<T>) => onServer(servers[i % 3], run);
      owner = await on(0, () => makeOrganizer(`many${count}@nitt.edu`));
      await on(0, () => connect());
      await on(1, () => send({ action: "upsertEvent", event: makeEvent("e1", { isPaid: true, feeMethod: "online", feeReceives: 500, ticketPrice: 1, maxTeams: 0 }) }, owner.cookie));
      const ids = Array.from({ length: 20 }, (_, i) => `t${i}`);
      const results = await Promise.all(
        ids.map(async (id, i) => {
          const made = await on(i, () => send({ action: "registerTeam", team: makeTeam(id, "e1") }, "", `10.9.0.${i}`));
          const ticketId = made.data.team.ticketId as string;
          const both = await Promise.all([1, 2].map((n) => on(i + n, () => team({ action: "start", teamId: id, ticketId }))));
          const orderIds = new Set(both.map((b) => b.data.orderId));
          const [orderId] = Array.from(orderIds);
          razorpay.pay(orderId);
          await Promise.all([
            on(i, () => hook(orderId)),
            on(i + 1, () => team({ action: "check", teamId: id, ticketId, justPaid: true })),
            on(i + 2, () => hook(orderId)),
          ]);
          return orderIds.size;
        })
      );
      expect(results).toEqual(ids.map(() => 1));
      const summary = await onServer(newServer(), () => summaryFor(owner.cookie));
      expect(summary.payments).toHaveLength(20);
      expect(summary.payments.some((p: { extra: boolean }) => p.extra)).toBe(false);
      const { data } = await onServer(newServer(), () => load("scope=organizer", owner.cookie));
      expect(data.teams.filter((t: { paymentStatus: string }) => t.paymentStatus === "verified")).toHaveLength(20);
    } finally {
      setTestDbClient(null);
      restore();
    }
  }, 60_000);
});
