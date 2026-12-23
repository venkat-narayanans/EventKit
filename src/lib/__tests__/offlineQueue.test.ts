import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyResponse,
  collectPendingIds,
  combineWithServer,
} from "../syncQueue";

type Store = typeof import("../store");

describe("Rules for changes waiting on the device", () => {
  it("retries when the server is busy, and stops when it says no", () => {
    expect(classifyResponse(200, true, 1)).toBe("saved");
    for (const status of [429, 502, 503, 504]) {
      expect(classifyResponse(status, true, 50)).toBe("retry");
    }
    expect(classifyResponse(401, true, 1)).toBe("signed_out");
    expect(classifyResponse(401, false, 1)).toBe("refused");
    for (const status of [400, 403, 404, 409, 410]) {
      expect(classifyResponse(status, true, 1)).toBe("refused");
    }
    expect(classifyResponse(500, true, 1)).toBe("retry");
    expect(classifyResponse(500, true, 5)).toBe("refused");
  });

  it("keeps pending edits and pending deletes when the server list arrives", () => {
    const pending = collectPendingIds([
      { action: "setCheckIn", teamId: "edited", checkedIn: true },
      { action: "deleteEvent", eventId: "removed" },
    ]);
    const merged = combineWithServer(
      [{ id: "edited", v: "server" }, { id: "removed", v: "server" }, { id: "new", v: "server" }],
      [{ id: "edited", v: "local" }, { id: "gone", v: "local" }],
      (i) => i.id,
      () => false,
      (k) => pending.has(k)
    );
    expect(merged).toEqual([{ id: "edited", v: "local" }, { id: "new", v: "server" }]);
  });
});

describe("Sending changes from the app", () => {
  let mod: Store;
  let calls: Array<Record<string, unknown>>;
  let answer: (body: Record<string, unknown>) => { status: number; body?: unknown } | "offline";

  beforeEach(async () => {
    // The store does not contact a server inside tests unless this is unset.
    vi.stubEnv("VITEST", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.resetModules();
    calls = [];
    answer = () => ({ status: 200, body: { ok: true } });
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : { action: "GET" };
      calls.push(body);
      const result = answer(body);
      if (result === "offline") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(result.body ?? { ok: false, error: "No" }), {
        status: result.status,
      });
    });
    mod = await import("../store");
    mod.useStore.getState().resetAll();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const register = () =>
    mod.useStore.getState().registerTeam({
      eventId: "evt-1",
      registrationSource: "portal",
      teamName: "Alpha",
      leaderName: "A",
      leaderEmail: "a@x.edu",
      collegeName: "NIT",
      members: [],
      paymentStatus: "free",
    });

  it("contacts the server in these tests", () => {
    expect(mod.canSyncWithServer()).toBe(true);
  });

  it("uses the pass number and payment status that the server decided", async () => {
    answer = (b) => ({
      status: 200,
      body: { ok: true, team: { ...(b.team as object), ticketId: "CF-TKT-SERVER1234", paymentStatus: "pending" } },
    });
    const team = register();
    expect((await mod.waitForRegistration(team.id)).status).toBe("saved");
    await Promise.resolve();
    const saved = mod.useStore.getState().teams.find((t) => t.id === team.id);
    expect(saved).toMatchObject({ ticketId: "CF-TKT-SERVER1234", paymentStatus: "pending" });
    expect(mod.useStore.getState().offlineWorkspaceOps).toHaveLength(0);
  });

  it("takes back a refused registration and gives the reason", async () => {
    answer = () => ({ status: 409, body: { ok: false, error: "This event is full." } });
    const team = register();
    const outcome = await mod.waitForRegistration(team.id);
    expect(outcome).toMatchObject({ status: "refused", error: "This event is full." });
    expect(mod.useStore.getState().teams).toHaveLength(0);
    expect(mod.useStore.getState().offlineWorkspaceOps).toHaveLength(0);
  });

  it("keeps changes in order while the server is down, then sends each once", async () => {
    let down = true;
    answer = () => (down ? "offline" : { status: 200, body: { ok: true } });
    const team = register();
    expect((await mod.waitForRegistration(team.id)).status).toBe("queued");
    void mod.useStore.getState().submitMilestone({
      teamId: team.id, teamName: "Alpha", eventId: "evt-1", phase: 1,
      problemStatement: "x", techStack: [], githubRepoUrl: "https://x.dev", commitsCount: 1,
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(mod.useStore.getState().offlineWorkspaceOps).toHaveLength(2);

    down = false;
    calls = [];
    await mod.useStore.getState().syncOfflineWorkspaceOps();
    expect(calls.map((c) => c.action)).toEqual(["registerTeam", "submitMilestone"]);
    expect(mod.useStore.getState().offlineWorkspaceOps).toHaveLength(0);
    // The queue's own bookkeeping is not sent.
    expect(Object.keys(calls[0]).some((k) => k.startsWith("_"))).toBe(false);
  });

  it("does not lose a change made while others are being sent", async () => {
    answer = (b) => {
      if (b.action === "first") mod.useStore.getState().enqueueOfflineWorkspaceOp({ action: "second" });
      return { status: 200, body: { ok: true } };
    };
    mod.useStore.getState().enqueueOfflineWorkspaceOp({ action: "first" });
    await mod.useStore.getState().syncOfflineWorkspaceOps();
    expect(calls.map((c) => c.action)).toEqual(["first", "second"]);
  });

  it("keeps an organizer's changes when the login ended, and says so", async () => {
    mod.useStore.setState({
      currentUser: { id: "org-1", email: "o@x.edu", name: "O", institution: "NIT", plan: "pro", subscriptionStatus: "verified", createdAt: "" },
      teams: [{ id: "tm-1", eventId: "evt-1", teamName: "A", leaderName: "A", leaderEmail: "a@x.edu", collegeName: "", members: [], ticketId: "CF-TKT-ABCDEFGHJK", paymentStatus: "free", registeredAt: "", checkedIn: false }],
    });
    answer = () => ({ status: 401, body: { ok: false } });
    mod.useStore.getState().toggleCheckIn("tm-1");
    await vi.advanceTimersByTimeAsync(20);
    expect(mod.useStore.getState().offlineWorkspaceOps).toHaveLength(1);
    expect(mod.useStore.getState().offlineWorkspaceOps[0]).toMatchObject({ action: "setCheckIn", checkedIn: true });
    expect(mod.useStore.getState().syncNotice?.kind).toBe("signed_out");
  });

  it("removes what the server deleted, but only after offering its own records", async () => {
    const event = { id: "evt-1", ownerId: "org-1", title: "E", updatedAt: "2026-01-01" };
    mod.useStore.setState({
      currentUser: { id: "org-1", email: "o@x.edu", name: "O", institution: "NIT", plan: "pro", subscriptionStatus: "verified", createdAt: "" },
      events: [event as never],
    });
    const workspace = { ok: true, events: [], teams: [], submissions: [], rubrics: [], judgeScores: [] };
    answer = () => ({ status: 200, body: workspace });
    await mod.fetchOrganizerWorkspaceFromServer("org-1");
    expect(mod.useStore.getState().events).toHaveLength(1);

    expect(await mod.pushWorkspaceToServer()).toBe(true);
    expect(calls.some((c) => c.action === "syncWorkspace")).toBe(true);
    await mod.fetchOrganizerWorkspaceFromServer("org-1");
    expect(mod.useStore.getState().events).toHaveLength(0);
  });

  it("hides the roster after the organizer signs out on a shared device", async () => {
    answer = () => ({
      status: 200,
      body: {
        ok: true,
        events: [{ id: "evt-1", ownerId: "org-1", title: "E" }],
        teams: [{ id: "tm-1", eventId: "evt-1", teamName: "A", leaderEmail: "a@x.edu", members: [], ticketId: "T" }],
      },
    });
    mod.useStore.setState({
      currentUser: { id: "org-1", email: "o@x.edu", name: "O", institution: "NIT", plan: "pro", subscriptionStatus: "verified", createdAt: "" },
    });
    await mod.pushWorkspaceToServer();
    await mod.fetchOrganizerWorkspaceFromServer("org-1");
    expect(mod.useStore.getState().teams).toHaveLength(1);
    expect(mod.getMyTeams(mod.useStore.getState())).toHaveLength(0);
    mod.useStore.getState().logout();
    expect(mod.useStore.getState().teams).toHaveLength(0);
  });
});
