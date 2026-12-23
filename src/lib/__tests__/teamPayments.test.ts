import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accountGet, POST as accountPost } from "@/app/api/payments/account/route";
import { POST as teamPost } from "@/app/api/payments/team/route";
import { POST as webhookPost } from "@/app/api/payments/team/webhook/route";
import { getServerWorkspace, resetServerWorkspace, saveState } from "../serverStore";
import { gatewayChargePaise, holdsPlace, PLACE_HELD_MS, squadPrice } from "../teamFee";
import { openSealedValue, sealValue } from "../serverSecurity";
import { apiRequest, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

const SECRET = "testSecret1234567890";
const KEY = "rzp_test_abcDEF123456";
const PASSWORD = "StrongPass#2026";

/** A stand-in for Razorpay's server. */
class FakeRazorpay {
  orders = new Map<string, { id: string; amount: number; payments: Array<Record<string, unknown>> }>();
  down = false;
  created = 0;
  handle = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new Error("offline");
    const path = String(url).replace("https://api.razorpay.com/v1/", "");
    const auth = (init?.headers as Record<string, string>).Authorization;
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (auth !== `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString("base64")}`) return answer({}, 401);
    if (path === "orders?count=1") return answer({ items: [] });
    if (path === "orders") {
      const { amount } = JSON.parse(String(init?.body));
      const id = `order_fake${++this.created}xx`;
      this.orders.set(id, { id, amount, payments: [] });
      return answer({ id, amount });
    }
    const order = /^orders\/(\w+)\/payments$/.exec(path);
    if (order) return answer({ items: this.orders.get(order[1])?.payments || [] });
    const capture = /^payments\/(\w+)\/capture$/.exec(path);
    if (capture) {
      for (const o of Array.from(this.orders.values())) {
        const p = o.payments.find((x) => x.id === capture[1]);
        if (p) return answer(Object.assign(p, { status: "captured", fee: 1211 }));
      }
    }
    return answer({}, 404);
  };
  pay(orderId: string, status = "captured", amount?: number) {
    const order = this.orders.get(orderId)!;
    const id = `pay_${orderId.slice(6)}`;
    order.payments.push({ id, amount: amount ?? order.amount, status, method: "upi", fee: status === "captured" ? 1211 : null });
    return id;
  }
}

const sign = (orderId: string, paymentId: string) =>
  crypto.createHmac("sha256", SECRET).update(`${orderId}|${paymentId}`).digest("hex");

const team = async (body: Record<string, unknown>, cookie = "") => {
  const res = await teamPost(apiRequest("/api/payments/team", body, cookie));
  return { status: res.status, data: await res.json() };
};
const account = async (body: Record<string, unknown>, cookie: string) => {
  const res = await accountPost(apiRequest("/api/payments/account", body, cookie));
  return { status: res.status, data: await res.json() };
};
const hook = (orderId: string) =>
  webhookPost(
    apiRequest("/api/payments/team/webhook", {
      event: "payment.captured",
      payload: { payment: { entity: { order_id: orderId, status: "captured", amount: 1 } } },
    })
  );
const savedTeam = (id: string) => getServerWorkspace().teams.find((t) => t.id === id)!;

describe("the price of an online entry fee", () => {
  it("leaves the college exactly what it asked for, or up to a rupee more", () => {
    expect(squadPrice(500, 2)).toBe(513);
    for (const rate of [0, 0.5, 2, 2.15, 3, 10]) {
      for (let wanted = 1; wanted <= 3000; wanted += 7) {
        const paise = squadPrice(wanted, rate) * 100;
        const kept = paise - gatewayChargePaise(paise, rate);
        expect(kept).toBeGreaterThanOrEqual(wanted * 100);
        expect(kept).toBeLessThan(wanted * 100 + 101);
      }
    }
  });
});

describe("sealed values", () => {
  it("open only unchanged and only for their own account", () => {
    const sealed = sealValue(SECRET, "a");
    expect(sealed).not.toContain(SECRET);
    expect(openSealedValue(sealed, "a")).toBe(SECRET);
    expect(openSealedValue(sealed, "b")).toBeNull();
    expect(openSealedValue(`${sealed.slice(0, -2)}xx`, "a")).toBeNull();
  });
});

describe("team fees paid online", () => {
  // Password attempts are counted per account, so every test has its own.
  let count = 0;
  let razorpay: FakeRazorpay;
  let owner: Awaited<ReturnType<typeof makeOrganizer>>;
  const connect = (extra: Record<string, unknown> = {}) =>
    account(
      { action: "connect", gateway: "razorpay", keyId: KEY, keySecret: SECRET, chargePercent: 2, currentPassword: PASSWORD, ...extra },
      owner.cookie
    );
  const online = { isPaid: true, feeMethod: "online" as const, feeReceives: 500, ticketPrice: 1 };
  /** Registers a squad and returns its pass number. */
  const register = async (id: string) => {
    const res = await send({ action: "registerTeam", team: makeTeam(id, "e1") });
    expect(res.status).toBe(200);
    return res.data.team.ticketId as string;
  };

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

  it("connects only with the password, working keys and test mode", async () => {
    expect((await connect({ currentPassword: "" })).data.code).toBe("confirm");
    expect((await connect({ currentPassword: "Wrong#12345" })).data.code).toBe("wrong_password");
    expect((await connect({ keySecret: "anotherSecret123" })).status).toBe(400);
    expect((await connect({ keyId: "rzp_live_abcDEF123456" })).status).toBe(409);
    expect((await connect({ gateway: "constructor" })).status).toBe(400);
    expect(getServerWorkspace().payoutAccounts).toHaveLength(0);

    const res = await connect();
    expect(res.status).toBe(200);
    expect(res.data.summary).toMatchObject({ connected: true, mode: "test", keyId: KEY });
    // The secret leaves the server in no answer and is not stored readable.
    expect(JSON.stringify(res.data)).not.toContain(SECRET);
    expect(JSON.stringify(getServerWorkspace())).not.toContain(SECRET);
    const snapshot = JSON.stringify((await load("scope=organizer", owner.cookie)).data);
    expect(snapshot).not.toContain("sealedSecret");
    expect(snapshot).not.toContain(KEY);
  });

  it("keeps volunteers and strangers away from the payment account", async () => {
    await connect();
    expect((await account({ action: "disconnect" }, "")).status).toBe(401);
    expect((await accountGet(apiRequest("/api/payments/account"))).status).toBe(401);
    const state = getServerWorkspace();
    const other = await makeOrganizer("other@nitt.edu");
    saveState({
      ...getServerWorkspace(),
      organizers: getServerWorkspace().organizers.map((o) =>
        o.id === other.id
          ? { ...o, accountRole: "volunteer", parentOrganizerId: owner.id, assignedPermissions: ["manage_events"] }
          : o
      ),
    });
    expect(state.payoutAccounts).toHaveLength(1);
    expect((await account({ action: "disconnect", currentPassword: PASSWORD }, other.cookie)).status).toBe(403);
    const seen = await (await accountGet(apiRequest("/api/payments/account", undefined, other.cookie))).json();
    expect(seen.summary.connected).toBe(true);
    expect(seen.summary.keyId).toBeUndefined();
    expect(seen.summary.payments).toBeUndefined();
  });

  it("works out the price on the server and needs a connected account", async () => {
    const event = makeEvent("e1", online);
    expect((await send({ action: "upsertEvent", event }, owner.cookie)).status).toBe(409);
    await connect();
    expect((await send({ action: "upsertEvent", event }, owner.cookie)).status).toBe(200);
    expect(getServerWorkspace().events[0].ticketPrice).toBe(513);
    await account({ action: "setCharge", chargePercent: 3 }, owner.cookie);
    expect(getServerWorkspace().events[0].ticketPrice).toBe(squadPrice(500, 3));
    // Turning the fee off clears the old settings.
    await send({ action: "upsertEvent", event: makeEvent("e1") }, owner.cookie);
    expect(getServerWorkspace().events[0].feeMethod).toBeUndefined();
  });

  describe("with an open event", () => {
    beforeEach(async () => {
      await connect();
      await send({ action: "upsertEvent", event: makeEvent("e1", { ...online, maxTeams: 2 }) }, owner.cookie);
    });

    it("confirms a squad once the gateway says it is paid", async () => {
      const ticketId = await register("t1");
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      expect((await team({ action: "start", teamId: "t1" })).status).toBe(404);

      const start = await team({ action: "start", teamId: "t1", ticketId });
      expect(start.data).toMatchObject({ paid: false, keyId: KEY, amountPaise: 51300, mode: "test" });
      const orderId = start.data.orderId as string;
      // A second press, or a second phone, gets the same order.
      expect((await team({ action: "start", teamId: "t1", ticketId })).data.orderId).toBe(orderId);
      expect(razorpay.created).toBe(1);
      expect((await team({ action: "check", teamId: "t1", ticketId })).data.paid).toBe(false);

      const paymentId = razorpay.pay(orderId);
      const bad = await team({ action: "check", teamId: "t1", ticketId, orderId, paymentId, signature: "nope" });
      expect(bad.status).toBe(401);
      expect(savedTeam("t1").paymentStatus).toBe("pending");
      const good = await team({ action: "check", teamId: "t1", ticketId, orderId, paymentId, signature: sign(orderId, paymentId) });
      expect(good.data.paid).toBe(true);
      expect(savedTeam("t1")).toMatchObject({ paymentStatus: "verified", paidOnline: true });
      expect((await team({ action: "start", teamId: "t1", ticketId })).data.paid).toBe(true);

      const summary = (await (await accountGet(apiRequest("/api/payments/account", undefined, owner.cookie))).json()).summary;
      expect(summary.payments).toHaveLength(1);
      expect(summary.payments[0]).toMatchObject({ amountPaise: 51300, chargePaise: 1211, extra: false });
    });

    it("does not accept a signed return, a webhook or a wrong amount without the money", async () => {
      const ticketId = await register("t1");
      const { orderId } = (await team({ action: "start", teamId: "t1", ticketId })).data;
      const signed = await team({ action: "check", teamId: "t1", ticketId, orderId, paymentId: "pay_x", signature: sign(orderId, "pay_x") });
      expect(signed.data.paid).toBe(false);
      expect((await hook(orderId)).status).toBe(200);
      razorpay.pay(orderId, "captured", 100);
      await hook(orderId);
      razorpay.pay(orderId, "failed");
      await hook(orderId);
      expect(savedTeam("t1").paymentStatus).toBe("pending");
    });

    it("confirms by webhook or by the organiser when the phone went offline", async () => {
      const one = await register("t1");
      const two = await register("t2");
      const first = (await team({ action: "start", teamId: "t1", ticketId: one })).data.orderId;
      const second = (await team({ action: "start", teamId: "t2", ticketId: two })).data.orderId;
      razorpay.pay(first, "authorized");
      razorpay.down = true;
      expect((await hook(first)).status).toBe(503);
      razorpay.down = false;
      await hook(first);
      await hook(first);
      expect(savedTeam("t1").paymentStatus).toBe("verified");
      razorpay.pay(second);
      expect((await account({ action: "refresh" }, owner.cookie)).data.found).toBe(1);
      expect(savedTeam("t2").paymentStatus).toBe("verified");
      expect(getServerWorkspace().feeOrders.every((o) => !o.extra)).toBe(true);
    });

    it("flags a second payment instead of hiding it", async () => {
      const ticketId = await register("t1");
      const first = (await team({ action: "start", teamId: "t1", ticketId })).data.orderId;
      await account({ action: "setCharge", chargePercent: 3 }, owner.cookie);
      const second = (await team({ action: "start", teamId: "t1", ticketId })).data.orderId;
      expect(second).not.toBe(first);
      razorpay.pay(first);
      razorpay.pay(second);
      await hook(first);
      await hook(second);
      expect(getServerWorkspace().feeOrders.find((o) => o.id === second)?.extra).toBe(true);
    });

    it("gives the place of a squad that never paid to the next one", async () => {
      const ticketId = await register("t1");
      await register("t2");
      expect((await send({ action: "registerTeam", team: makeTeam("t3", "e1") })).status).toBe(409);
      const old = new Date(Date.now() - PLACE_HELD_MS - 1000).toISOString();
      saveState({
        ...getServerWorkspace(),
        teams: getServerWorkspace().teams.map((t) => (t.id === "t1" ? { ...t, registeredAt: old } : t)),
      });
      expect(holdsPlace(savedTeam("t1"), getServerWorkspace().events[0])).toBe(false);
      await register("t3");
      // The late squad cannot pay for a place that is gone.
      expect((await team({ action: "start", teamId: "t1", ticketId })).status).toBe(409);
      expect(razorpay.created).toBe(0);
    });

    it("says so when the college disconnected or the gateway is down", async () => {
      const ticketId = await register("t1");
      razorpay.down = true;
      expect((await team({ action: "start", teamId: "t1", ticketId })).status).toBe(502);
      razorpay.down = false;
      await account({ action: "disconnect", currentPassword: PASSWORD }, owner.cookie);
      expect((await team({ action: "start", teamId: "t1", ticketId })).status).toBe(409);
      // The event can still be edited.
      const event = { ...getServerWorkspace().events[0], venue: "Hall 2" };
      expect((await send({ action: "upsertEvent", event }, owner.cookie)).status).toBe(200);
    });
  });
});
