import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accountGet, POST as accountPost } from "@/app/api/payments/account/route";
import { POST as teamPost } from "@/app/api/payments/team/route";
import { POST as webhookPost } from "@/app/api/payments/team/webhook/route";
import { getServerWorkspace, resetServerWorkspace, saveState } from "../serverStore";
import { gatewayChargePaise, holdsPlace, PLACE_HELD_MS, squadPrice, upiPaymentLink } from "../teamFee";
import { apiRequest, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

const PASSWORD = "StrongPass#2026";
const ACCOUNT_NUMBER = "000890289871772";
const PAN = "BNZAA2318J";

/** A stand-in for Cashfree's test server. */
class FakeCashfree {
  orders = new Map<string, { body: Record<string, any>; payments: Array<Record<string, unknown>> }>();
  vendors = new Map<string, { body: Record<string, any>; status: string }>();
  newVendorStatus = "ACTIVE";
  down = false;
  handle = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new Error("offline");
    const path = String(url).replace("https://sandbox.cashfree.com/pg/", "");
    const headers = init?.headers as Record<string, string>;
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (headers["x-client-id"] !== "TESTapp" || headers["x-client-secret"] !== "testSecret") return answer({}, 401);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (path === "easy-split/vendors") {
      if (body.bank.ifsc === "BADB0000000") return answer({ message: "bank.ifsc : invalid", code: "ifsc_invalid" }, 400);
      this.vendors.set(body.vendor_id, { body, status: this.newVendorStatus });
      return answer({ vendor_id: body.vendor_id, status: this.newVendorStatus });
    }
    const vendor = /^easy-split\/vendors\/(\w+)$/.exec(path);
    if (vendor) return answer({ status: this.vendors.get(vendor[1])?.status });
    if (path === "orders") {
      this.orders.set(body.order_id, { body, payments: [] });
      return answer({ order_id: body.order_id, payment_session_id: `session_${body.order_id}` });
    }
    const order = /^orders\/([\w-]+)\/payments$/.exec(path);
    return order ? answer(this.orders.get(order[1])?.payments || []) : answer({}, 404);
  };
  pay(orderId: string, status = "SUCCESS", amount?: number) {
    const order = this.orders.get(orderId)!;
    order.payments.push({
      cf_payment_id: `cf_${orderId}`,
      payment_status: status,
      order_amount: amount ?? order.body.order_amount,
      order_currency: "INR",
      payment_group: "upi_credit_card",
    });
  }
}

// Attempts are counted per account and per address, so every test has its own.
let count = 0;

const team = async (body: Record<string, unknown>, cookie = "") => {
  const res = await teamPost(apiRequest("/api/payments/team", body, cookie));
  return { status: res.status, data: await res.json() };
};
const account = async (body: Record<string, unknown>, cookie: string, ip = `10.0.1.${count}`) => {
  const res = await accountPost(apiRequest("/api/payments/account", { currentPassword: PASSWORD, ...body }, cookie, ip));
  return { status: res.status, data: await res.json() };
};
const summaryFor = async (cookie: string) =>
  (await (await accountGet(apiRequest("/api/payments/account", undefined, cookie))).json()).summary;
const hook = (orderId: string, id = crypto.randomUUID(), secret = "testSecret") => {
  const body = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { order: { order_id: orderId, order_amount: 1 }, payment: { payment_status: "SUCCESS" } },
  });
  const time = String(Date.now());
  const signature = createHmac("sha256", secret).update(time + body).digest("base64");
  return webhookPost(
    new Request("https://festra.app/api/payments/team/webhook", {
      method: "POST",
      headers: { "x-webhook-signature": signature, "x-webhook-timestamp": time, "x-idempotency-header": id },
      body,
    })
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
let cashfree: FakeCashfree;

const addUpi = (upiId: string, extra: Record<string, unknown> = {}) =>
  account({ action: "addUpi", upiId, name: "Techfest Committee", ...extra }, owner.cookie);
const setBank = (extra: Record<string, unknown> = {}) =>
  account(
    {
      action: "setBank", ownedBy: "organisation", name: "NIT Trichy", holder: "NIT Trichy", phone: "+91 98765 43210",
      pan: PAN.toLowerCase(), accountNumber: ACCOUNT_NUMBER, ifsc: "scbl0036078", ...extra,
    },
    owner.cookie
  );

beforeEach(async () => {
  resetServerWorkspace();
  cashfree = new FakeCashfree();
  vi.stubGlobal("fetch", vi.fn(cashfree.handle));
  vi.stubEnv("CASHFREE_APP_ID", "TESTapp");
  vi.stubEnv("CASHFREE_SECRET_KEY", "testSecret");
  owner = await makeOrganizer(`owner${++count}@nitt.edu`);
});
afterEach(() => {
  resetServerWorkspace();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the price of an online entry fee", () => {
  it("covers the charge, and never by more than a rupee", () => {
    expect(squadPrice(500, 2.15)).toBe(514);
    for (const rate of [0, 0.5, 2.15, 3, 10]) {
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

  it("keeps only the last digits of a bank account", async () => {
    expect((await setBank({ currentPassword: "" })).status).toBe(403);
    expect(cashfree.vendors.size).toBe(0);
    expect((await setBank({ pan: "123" })).status).toBe(400);
    expect((await setBank({ ifsc: "BADB0000000" })).data.error).toContain("bank.ifsc : invalid");
    const res = await setBank();
    expect(res.status).toBe(200);
    expect(res.data.summary.bank).toEqual({ holder: "NIT Trichy", lastDigits: "1772", status: "active" });
    const vendor = Array.from(cashfree.vendors.values())[0].body;
    expect(vendor).toMatchObject({ phone: "9876543210", bank: { account_number: ACCOUNT_NUMBER, ifsc: "SCBL0036078" }, kyc_details: { pan: PAN } });
    const stored = JSON.stringify(getServerWorkspace());
    expect(stored).not.toContain(ACCOUNT_NUMBER);
    expect(stored).not.toContain(PAN);
    expect(JSON.stringify((await load("scope=organizer", owner.cookie)).data)).not.toContain(vendor.vendor_id);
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
  const phone = "98765 43210";
  const start = async (id: string, ticketId: string, extra: Record<string, unknown> = { phone }) =>
    team({ action: "start", teamId: id, ticketId, ...extra });
  const orderOf = (session: string) => session.replace("session_", "");

  it("needs a bank account, and Feztra's own gateway account", async () => {
    expect((await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie)).status).toBe(409);
    vi.stubEnv("CASHFREE_SECRET_KEY", "");
    expect((await setBank()).status).toBe(503);
    expect((await summaryFor(owner.cookie)).onlineAvailable).toBe(false);
  });

  it("waits until the bank account is checked", async () => {
    cashfree.newVendorStatus = "IN_BENE_CREATION";
    await setBank();
    await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie);
    const ticketId = await register("t1");
    expect((await start("t1", ticketId)).status).toBe(409);
    cashfree.vendors.forEach((v) => (v.status = "ACTIVE"));
    expect((await start("t1", ticketId)).status).toBe(200);
    expect((await summaryFor(owner.cookie)).bank.status).toBe("active");
  });

  describe("with an open event", () => {
    beforeEach(async () => {
      await setBank();
      await send({ action: "upsertEvent", event: makeEvent("e1", online) }, owner.cookie);
    });

    it("sends the college its whole fee and confirms the squad", async () => {
      expect(savedEvent().ticketPrice).toBe(514);
      const ticketId = await register("t1");
      expect((await start("t1", "")).status).toBe(404);
      expect((await start("t1", ticketId, {})).status).toBe(400);
      const first = await start("t1", ticketId);
      expect(first.data).toMatchObject({ way: "online", mode: "test", gateway: "cashfree" });
      const id = orderOf(first.data.session);
      const vendorId = Array.from(cashfree.vendors.keys())[0];
      expect(cashfree.orders.get(id)?.body).toMatchObject({
        order_amount: 514,
        order_splits: [{ vendor_id: vendorId, amount: 500 }],
        customer_details: { customer_phone: "9876543210" },
      });
      // A second press, or a second phone, gets the same order.
      expect((await start("t1", ticketId)).data.session).toBe(first.data.session);
      expect(cashfree.orders.size).toBe(1);
      expect(JSON.stringify(getServerWorkspace())).not.toContain("9876543210");

      expect((await team({ action: "check", teamId: "t1", ticketId, justPaid: true })).data.paid).toBe(false);
      cashfree.pay(id);
      expect((await team({ action: "check", teamId: "t1", ticketId, justPaid: true })).data.paid).toBe(true);
      expect(savedTeam("t1")).toMatchObject({ paymentStatus: "verified", paidOnline: true });
      expect((await start("t1", ticketId)).data.paid).toBe(true);
      expect((await summaryFor(owner.cookie)).payments[0]).toMatchObject({ amountPaise: 51400, collegePaise: 50000, method: "upi", extra: false });
    });

    it("does not believe a webhook, a wrong amount or a sent reference", async () => {
      const ticketId = await register("t1");
      const id = orderOf((await start("t1", ticketId)).data.session);
      expect((await hook(id)).status).toBe(200);
      cashfree.pay(id, "SUCCESS", 1);
      cashfree.pay(id, "FAILED");
      await hook(id);
      expect((await team({ action: "reference", teamId: "t1", ticketId, reference: "432190887123" })).status).toBe(409);
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      // A reference in the registration itself does not hold a place either.
      const res = await send({ action: "registerTeam", team: makeTeam("t2", "e1", { utrNumber: "432190887123" }) });
      expect(res.data.team.utrNumber).toBeUndefined();
    });

    it("refuses a webhook with a wrong signature, and counts a repeated one once", async () => {
      const id = orderOf((await start("t1", await register("t1"))).data.session);
      cashfree.pay(id);
      expect((await hook(id, "a", "guess")).status).toBe(401);
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      await hook(id, "same");
      const asked = vi.mocked(fetch).mock.calls.length;
      expect((await hook(id, "same")).status).toBe(200);
      // The second one did not even ask the gateway.
      expect(vi.mocked(fetch).mock.calls.length).toBe(asked);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
    });

    it("confirms by webhook or by the organiser when the phone went offline", async () => {
      const one = orderOf((await start("t1", await register("t1"))).data.session);
      const two = orderOf((await start("t2", await register("t2"))).data.session);
      cashfree.pay(one);
      cashfree.down = true;
      expect((await hook(one)).status).toBe(503);
      cashfree.down = false;
      await hook(one);
      await hook(one);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
      cashfree.pay(two);
      expect((await account({ action: "refresh" }, owner.cookie)).data.found).toBe(1);
      expect(savedTeam("t2").paymentStatus).toBe("verified");
      expect(getServerWorkspace().feeOrders.every((o) => !o.extra)).toBe(true);
    });

    it("makes a new order for a new bank account and flags a second payment", async () => {
      const ticketId = await register("t1");
      const first = orderOf((await start("t1", ticketId)).data.session);
      await setBank({ accountNumber: "00011020001772", ifsc: "HDFC0000001" });
      const second = orderOf((await start("t1", ticketId)).data.session);
      expect(second).not.toBe(first);
      cashfree.pay(first);
      cashfree.pay(second);
      await hook(first);
      await hook(second);
      expect(getServerWorkspace().feeOrders.find((o) => o.id === second)?.extra).toBe(true);
    });

    it("never uses a test bank account for real money", async () => {
      const ticketId = await register("t1");
      vi.stubEnv("FESTRA_ALLOW_LIVE_FEES", "true");
      expect((await start("t1", ticketId)).status).toBe(409);
      expect((await summaryFor(owner.cookie)).hasBank).toBe(false);
    });

    it("says so when the gateway is down or the bank account was removed", async () => {
      const ticketId = await register("t1");
      cashfree.down = true;
      expect((await start("t1", ticketId)).status).toBe(502);
      cashfree.down = false;
      await account({ action: "removeBank" }, owner.cookie);
      expect((await start("t1", ticketId)).status).toBe(409);
      // The event can still be edited.
      expect((await send({ action: "upsertEvent", event: { ...savedEvent(), venue: "Hall 2" } }, owner.cookie)).status).toBe(200);
    });
  });
});
