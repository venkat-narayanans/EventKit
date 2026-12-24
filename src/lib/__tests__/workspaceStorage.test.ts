// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTestDbClient } from "../workspaceDb";
import { FakeSupabase, newServer, onServer, separateServerMemory } from "./support/fakeSupabase";
import { load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

describe("Saving to the database", () => {
  let db: FakeSupabase;
  let restore: () => void;

  beforeEach(() => {
    restore = separateServerMemory();
    db = new FakeSupabase();
    setTestDbClient(db.client);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setTestDbClient(null);
    restore();
  });

  const setup = async (changes = {}) => {
    const org = await onServer(newServer(), () => makeOrganizer("lead@nitt.edu"));
    const event = makeEvent("evt-1", changes);
    const saved = await onServer(newServer(), () =>
      send({ action: "upsertEvent", event }, org.cookie)
    );
    expect(saved.status).toBe(200);
    return org;
  };
  const teamsSeenByNewServer = async (cookie: string) =>
    (await onServer(newServer(), () => load("scope=organizer", cookie))).data.teams;

  it("keeps all 40 registrations sent to 4 servers at the same moment", async () => {
    const org = await setup();
    const servers = [newServer(), newServer(), newServer(), newServer()];
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        onServer(servers[i % 4], () =>
          send({ action: "registerTeam", team: makeTeam(`tm-${i}`, "evt-1") }, "", `10.1.0.${i}`)
        )
      )
    );
    expect(results.map((r) => r.status)).toEqual(Array(40).fill(200));
    const teams = await teamsSeenByNewServer(org.cookie);
    expect(teams).toHaveLength(40);
    expect(new Set(teams.map((t: { ticketId: string }) => t.ticketId)).size).toBe(40);
  });

  it("answers a refresh in a few bytes until something changes", async () => {
    const org = await setup();
    const server = newServer();
    const first = await onServer(server, () => load("scope=organizer", org.cookie));
    const again = `scope=organizer&known=${first.data.version}`;
    expect((await onServer(server, () => load(again, org.cookie))).data).toEqual({
      ok: true,
      unchanged: true,
      version: first.data.version,
    });
    await onServer(server, () => send({ action: "registerTeam", team: makeTeam("tm-new", "evt-1") }));
    const changed = await onServer(server, () => load(again, org.cookie));
    expect(changed.data.teams).toHaveLength(1);
    expect(changed.data.version).not.toBe(first.data.version);
  });

  it("keeps both edits when two servers change the same team", async () => {
    const org = await setup();
    const members = ["a", "b", "c", "d"].map((id, i) => ({
      id,
      name: `Member ${id}`,
      email: "",
      college: "NIT",
      role: i === 0 ? ("lead" as const) : ("member" as const),
    }));
    const servers = [newServer(), newServer(), newServer(), newServer()];
    await onServer(servers[0], () =>
      send({ action: "registerTeam", team: makeTeam("tm-1", "evt-1", { members }) })
    );
    await Promise.all(servers.map((s) => onServer(s, () => load("scope=organizer", org.cookie))));
    const results = await Promise.all(
      members.map((m, i) =>
        onServer(servers[i], () =>
          send(
            { action: "setMemberPresence", teamId: "tm-1", memberId: m.id, present: true },
            org.cookie
          )
        )
      )
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const [team] = await teamsSeenByNewServer(org.cookie);
    expect(team.members.map((m: { present: boolean }) => m.present)).toEqual(Array(4).fill(true));
  });

  it("never goes over the team limit when two servers take the last place", async () => {
    const org = await setup({ maxTeams: 3 });
    const servers = [newServer(), newServer(), newServer()];
    const results = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        onServer(servers[i % 3], () =>
          send({ action: "registerTeam", team: makeTeam(`tm-${i}`, "evt-1") }, "", `10.2.0.${i}`)
        )
      )
    );
    const accepted = results.filter((r) => r.status === 200).length;
    const teams = await teamsSeenByNewServer(org.cookie);
    expect(teams.length).toBeLessThanOrEqual(3);
    // Every student who was told "registered" really is.
    expect(teams).toHaveLength(accepted);
  });

  it("answers 503 and loses nothing when the database cannot be read", async () => {
    const org = await setup();
    for (let i = 0; i < 5; i++) {
      await onServer(newServer(), () =>
        send({ action: "registerTeam", team: makeTeam(`tm-${i}`, "evt-1") })
      );
    }
    db.failReads = true;
    const failed = await onServer(newServer(), () =>
      send({ action: "registerTeam", team: makeTeam("tm-late", "evt-1") })
    );
    expect(failed.status).toBe(503);
    expect(failed.data.retry).toBe(true);
    db.failReads = false;
    expect(await teamsSeenByNewServer(org.cookie)).toHaveLength(5);
  });

  it("does not say 'saved' when the write failed, and accepts the retry", async () => {
    const org = await setup();
    const server = newServer();
    const team = makeTeam("tm-1", "evt-1");
    await onServer(server, () => load("scope=organizer", org.cookie));
    db.failWrites = true;
    expect((await onServer(server, () => send({ action: "registerTeam", team }))).status).toBe(503);
    db.failWrites = false;
    expect(await teamsSeenByNewServer(org.cookie)).toHaveLength(0);
    expect((await onServer(server, () => send({ action: "registerTeam", team }))).status).toBe(200);
    expect(await teamsSeenByNewServer(org.cookie)).toHaveLength(1);
  });

  it("copies the old all-in-one rows once and leaves them as a backup", async () => {
    const now = new Date().toISOString();
    const old = {
      events: [makeEvent("evt-old", { ownerId: "acc-old" })],
      teams: [makeTeam("tm-old", "evt-old", { ticketId: "CF-TKT-4411" })],
    };
    const accounts = {
      organizers: [
        {
          id: "acc-old",
          email: "old@nitt.edu",
          password: "x",
          name: "Old",
          institution: "NIT",
          plan: "pro",
          createdAt: now,
        },
      ],
    };
    db.rows.set("default", { id: "default", payload: old, updated_at: now });
    db.rows.set("auth_accounts", { id: "auth_accounts", payload: accounts, updated_at: now });
    const before = JSON.stringify(db.rows.get("default"));

    const { cookieFor } = await import("./support/api");
    const cookie = await cookieFor("organizer", { id: "acc-old", email: "old@nitt.edu" });
    // Two servers start at the same time.
    const seen = await Promise.all(
      [newServer(), newServer()].map((s) => onServer(s, () => load("scope=organizer", cookie)))
    );
    for (const { status, data } of seen) {
      expect(status).toBe(200);
      expect(data.teams.map((t: { id: string }) => t.id)).toEqual(["tm-old"]);
    }
    expect(JSON.stringify(db.rows.get("default"))).toBe(before);

    // A deleted record does not come back from the old row.
    await onServer(newServer(), () => send({ action: "deleteEvent", eventId: "evt-old" }, cookie));
    const after = await onServer(newServer(), () => load("scope=organizer", cookie));
    expect(after.data.events).toHaveLength(0);
  });

  it("counts password attempts across servers", async () => {
    await setup();
    const { POST } = await import("@/app/api/auth/organizer/route");
    const { apiRequest } = await import("./support/api");
    const { checkSharedRateLimit } = await import("../sharedRateLimit");
    const attempt = async (ip: string) =>
      (
        await onServer(newServer(), () =>
          POST(
            apiRequest(
              "/api/auth/organizer",
              { action: "login", email: "lead@nitt.edu", password: "Wrong#pass2026" },
              "",
              ip
            )
          )
        )
      ).status;
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) statuses.push(await attempt("10.9.0.1"));
    expect(statuses).toEqual([...Array(8).fill(401), 429]);

    // Changing the network address helps only up to the limit for the account.
    expect(await attempt("10.9.0.2")).toBe(401);
    for (let i = 0; i < 100; i++) {
      await checkSharedRateLimit("login-org-all:lead@nitt.edu", 100, 60 * 60_000);
    }
    expect(await attempt("10.9.0.3")).toBe(429);
    expect(Array.from(db.rows.keys()).some((id) => id.includes("lead@nitt.edu") && id.startsWith("rate:"))).toBe(false);
  }, 20_000);
});
