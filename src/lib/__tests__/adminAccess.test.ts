import { generate } from "otplib";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as actionPost } from "@/app/api/admin/action/route";
import { DELETE as stepDelete, GET as stepGet, POST as stepPost } from "@/app/api/admin/session/route";
import { GET as staffGet, POST as staffPost } from "@/app/api/admin/staff/route";
import { POST as organizerPost } from "@/app/api/auth/organizer/route";
import { callAccounts, setAccountsDb } from "../accountsDb";
import { openAccountsDbFor, startLocalPostgres } from "../localAccountsDb";
import { getServerWorkspace, resetServerWorkspace } from "../serverStore";
import { apiRequest, cookieFor, load, makeOrganizer } from "./support/api";

let googleEmail = "";
vi.mock("@/lib/supabase/server", () => ({
  isSupabaseServerConfigured: () => true,
  createSupabaseServerClient: async () => ({
    auth: { exchangeCodeForSession: async () => ({ error: null }), signOut: async () => ({}) },
  }),
}));
vi.mock("@/lib/supabase/googleUser", () => ({
  getGoogleUser: async () => ({ id: "u", googleId: `g-${googleEmail}`, email: googleEmail, metadata: {} }),
}));

const ADMIN = "boss@gmail.com";
const HELPER = "helper@gmail.com";
type Route = (request: Request) => Promise<Response>;
let pg: Awaited<ReturnType<typeof startLocalPostgres>>;

const call = async (route: Route, body?: unknown, cookie = "") => {
  const res = await route(apiRequest("/api/admin/x", body, cookie));
  const set = res.headers.getSetCookie().find((c) => c.startsWith("festra_staff_session="));
  return { status: res.status, data: await res.json(), cookie: set?.split(";")[0] || cookie };
};
const google = async (email: string) => {
  googleEmail = email;
  const { GET } = await import("@/app/auth/callback/route");
  const res = await GET(
    new NextRequest("http://localhost:3000/auth/callback?code=abc&role=staff", {
      headers: { cookie: "sb-code-verifier=v" },
    })
  );
  const set = res.headers.getSetCookie().find((c) => c.startsWith("festra_staff_session="));
  return { to: new URL(res.headers.get("location")!), cookie: set?.split(";")[0] || "", raw: set || "" };
};
/** A code for a moment `steps` × 30 seconds from now. Each step works only once. */
const codeFor = (secret: string, steps = 0) =>
  generate({ secret, epoch: Math.floor(Date.now() / 1000) + steps * 30 });

/** Signs in with Google and adds an authenticator app. */
async function enter(email: string) {
  const { cookie } = await google(email);
  const { secret } = (await call(stepPost, { action: "enrol" }, cookie)).data;
  const done = await call(stepPost, { action: "confirmEnrolment", code: await codeFor(secret, -1) }, cookie);
  expect(done.status).toBe(200);
  return { secret, before: cookie, cookie: done.cookie, recovery: done.data.recoveryCodes as string[] };
}
const agePassedStep = () => pg.exec("update app.sessions set confirmed_at = confirmed_at - interval '11 minutes'");

describe("The admin panel", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    setAccountsDb(await openAccountsDbFor(pg));
  });
  beforeEach(async () => {
    resetServerWorkspace();
    await pg.exec(`reset role;
      truncate app.users, app.user_roles, app.sessions, app.second_steps, app.recovery_codes, app.rate_limits,
        app.staff_notes, app.alerts, app.settings;
      set role service_role`);
    expect(await callAccounts("app_first_admin", { p_email: ADMIN })).toEqual({ ok: true });
  });

  it("makes the first admin only once", async () => {
    expect(await callAccounts("app_first_admin", { p_email: "thief@gmail.com" })).toMatchObject({ reason: "exists" });
  });

  it("lets nobody in with Google unless they are staff, and makes no account for them", async () => {
    const stranger = await google("stranger@gmail.com");
    expect(stranger.cookie).toBe("");
    expect(stranger.to.pathname).toBe("/admin");
    expect(stranger.to.searchParams.get("auth_error")).toContain("no access");
    await google(ADMIN);
    expect(getServerWorkspace().organizers).toHaveLength(0);
    const { rows } = await pg.query("select 1 from app.users where email = 'stranger@gmail.com'");
    expect(rows).toHaveLength(0);
  });

  it("refuses every admin address without a login, for students and organisers, and before the second step", async () => {
    const organizer = await makeOrganizer("owner@nitt.edu");
    const student = await cookieFor("participant", { id: "p1", email: "asha@college.edu" });
    const { cookie: halfway } = await google(ADMIN);
    const disguised = organizer.cookie.replace("festra_session", "festra_staff_session");
    const routes: Array<[Route, unknown]> = [
      [staffGet, undefined],
      [staffPost, { email: "x@y.edu", role: "platform_admin" }],
      [actionPost, { name: "user.suspend", target: "x@y.edu", values: { reason: "r" } }],
    ];
    for (const [route, body] of routes) {
      for (const cookie of ["", organizer.cookie, student, disguised, halfway]) {
        expect((await call(route, body, cookie)).status).toBe(401);
      }
    }
    expect((await call(staffGet, undefined, halfway)).data.code).toBe("second_step");
  });

  it("opens after the authenticator app, with a new token", async () => {
    const admin = await enter(ADMIN);
    expect(admin.recovery).toHaveLength(10);
    expect(admin.cookie).not.toBe(admin.before);
    expect((await call(staffGet, undefined, admin.before)).status).toBe(401);
    expect((await call(staffGet, undefined, admin.cookie)).data.staff).toMatchObject([{ email: ADMIN }]);
  });

  it("asks for a code at every sign-in, and accepts each code once", async () => {
    const admin = await enter(ADMIN);
    const [one, two] = [await google(ADMIN), await google(ADMIN)];
    const code = await codeFor(admin.secret);
    expect((await call(staffGet, undefined, one.cookie)).status).toBe(401);
    // A login without the second step cannot swap the authenticator app for its own.
    expect((await call(stepPost, { action: "enrol" }, one.cookie)).status).toBe(403);
    expect((await call(stepPost, { action: "code", code: "000000" }, one.cookie)).status).toBe(401);
    const passed = await call(stepPost, { action: "code", code }, one.cookie);
    expect(passed.status).toBe(200);
    expect((await call(staffGet, undefined, passed.cookie)).status).toBe(200);
    expect((await call(stepPost, { action: "code", code }, two.cookie)).status).toBe(401);
  });

  it("blocks guessing the code, even with the right one afterwards", async () => {
    const admin = await enter(ADMIN);
    const { cookie } = await google(ADMIN);
    for (let i = 0; i < 6; i++) await call(stepPost, { action: "code", code: "000000" }, cookie);
    const right = await call(stepPost, { action: "code", code: await codeFor(admin.secret) }, cookie);
    expect(right.status).toBe(429);
  });

  it("accepts each recovery code once, and only from its owner", async () => {
    const admin = await enter(ADMIN);
    const [one, two] = [await google(ADMIN), await google(ADMIN)];
    const recovery = { action: "recovery", code: admin.recovery[0].toUpperCase() };
    expect((await call(stepPost, recovery, one.cookie)).status).toBe(200);
    expect((await call(stepPost, recovery, two.cookie)).status).toBe(401);
    await callAccounts("app_staff_role_set", {
      p_actor: (await pg.query<{ id: string }>("select id from app.users")).rows[0].id,
      p_email: HELPER, p_role: "support", p_ip: "", p_device: "",
    });
    const helper = await google(HELPER);
    const stolen = { action: "recovery", code: admin.recovery[1] };
    expect((await call(stepPost, stolen, helper.cookie)).status).toBe(401);
  });

  it("stores no code, token or secret that could be used if the database leaked", async () => {
    const admin = await enter(ADMIN);
    let text = "";
    for (const table of ["sessions", "second_steps", "recovery_codes", "audit_log"]) {
      text += JSON.stringify((await pg.query(`select * from app.${table}`)).rows);
    }
    expect(text).not.toContain(admin.secret);
    expect(text).not.toContain(admin.cookie.split("=")[1]);
    for (const code of admin.recovery) expect(text).not.toContain(code.replace(/-/g, ""));
  });

  it("keeps support away from roles and suspensions", async () => {
    const admin = await enter(ADMIN);
    expect((await call(staffPost, { email: HELPER, role: "support" }, admin.cookie)).status).toBe(200);
    const helper = await enter(HELPER);
    expect((await call(stepGet, undefined, helper.cookie)).data).toMatchObject({ step: "open", role: "support" });
    for (const [route, body] of [
      [staffGet, undefined],
      [staffPost, { email: HELPER, role: "platform_admin" }],
      [actionPost, { name: "user.suspend", target: "a@b.edu", values: { reason: "r" } }],
    ] as Array<[Route, unknown]>) {
      expect((await call(route, body, helper.cookie)).status).toBe(403);
    }
  });

  it("wants a new code before risky changes, and signs people out when their role changes", async () => {
    const admin = await enter(ADMIN);
    await call(staffPost, { email: HELPER, role: "support" }, admin.cookie);
    const helper = await enter(HELPER);
    await agePassedStep();
    const change = { email: HELPER, role: "platform_admin" };
    expect((await call(staffPost, change, admin.cookie)).data.code).toBe("confirm");
    const fresh = await call(stepPost, { action: "code", code: await codeFor(admin.secret) }, admin.cookie);
    expect((await call(staffPost, change, fresh.cookie)).status).toBe(200);
    expect((await call(stepGet, undefined, helper.cookie)).data.step).toBe("google");
    // Removing the role shuts the door at once.
    expect((await call(staffPost, { email: HELPER, role: null }, fresh.cookie)).status).toBe(200);
    expect((await google(HELPER)).cookie).toBe("");
  });

  it("never loses the last admin", async () => {
    const admin = await enter(ADMIN);
    expect((await call(staffPost, { email: ADMIN, role: null }, admin.cookie)).status).toBe(409);
    expect((await call(staffPost, { email: ADMIN, role: "support" }, admin.cookie)).status).toBe(409);
  });

  it("signs a suspended person out everywhere and keeps them out until they are let back in", async () => {
    const admin = await enter(ADMIN);
    const owner = await makeOrganizer("owner@nitt.edu");
    const set = (status: string) =>
      call(actionPost, { name: status === "active" ? "user.restore" : "user.suspend", target: "owner@nitt.edu", values: { reason: "Fake event" } }, admin.cookie);
    const login = () =>
      organizerPost(
        apiRequest("/api/auth/organizer", { action: "login", email: "owner@nitt.edu", password: "StrongPass#2026" })
      );
    expect((await load("scope=organizer", owner.cookie)).status).toBe(200);
    expect((await set("suspended")).status).toBe(200);
    expect((await load("scope=organizer", owner.cookie)).status).toBe(401);
    const refused = await login();
    expect(refused.status).toBe(403);
    expect(refused.headers.getSetCookie().join()).not.toContain("festra_session=");
    expect((await refused.json()).organizer).toBeUndefined();
    expect((await set("active")).status).toBe(200);
    expect((await login()).status).toBe(200);
    expect((await call(actionPost, { name: "user.suspend", target: ADMIN, values: { reason: "r" } }, admin.cookie)).status).toBe(409);
  });

  it("refuses changes sent from another website or without an address", async () => {
    const admin = await enter(ADMIN);
    for (const origin of ["https://evil.example", "https://festra.app", null]) {
      const request = new Request("http://localhost:3000/api/admin/staff", {
        method: "POST",
        headers: { host: "localhost:3000", cookie: admin.cookie, ...(origin ? { origin } : {}) },
        body: JSON.stringify({ email: "x@y.edu", role: "platform_admin" }),
      });
      expect((await staffPost(request)).status).toBe(403);
    }
  });

  it("ends a staff login after 30 minutes without use, after 8 hours, and on sign-out", async () => {
    const step = async (cookie: string) => (await call(stepGet, undefined, cookie)).data.step;
    const idle = await enter(ADMIN);
    await pg.exec("update app.sessions set last_used_at = now() - interval '31 minutes'");
    expect(await step(idle.cookie)).toBe("google");
    const { cookie, raw } = await google(ADMIN);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=lax/i);
    const { rows } = await pg.query<{ hours: number }>(
      "select extract(epoch from expires_at - signed_in_at)::int / 3600.0 as hours from app.sessions order by expires_at desc limit 1"
    );
    expect(Math.round(Number(rows[0].hours))).toBe(8);
    expect(await step(cookie)).toBe("code");
    await stepDelete(
      new Request("http://localhost:3000/api/admin/session", {
        method: "DELETE",
        headers: { host: "localhost:3000", origin: "http://localhost:3000", cookie },
      })
    );
    expect(await step(cookie)).toBe("google");
  });

  it("writes changes to a log that the server itself cannot edit or empty", async () => {
    const admin = await enter(ADMIN);
    await call(staffPost, { email: HELPER, role: "support" }, admin.cookie);
    const { rows } = await pg.query<{ actor_email: string; before: unknown; after: { role: string } }>(
      "select * from app.audit_log where action = 'staff.role' order by id desc limit 1"
    );
    expect(rows[0]).toMatchObject({ actor_email: ADMIN, after: { email: HELPER, role: "support" } });
    await expect(pg.exec("update app.audit_log set action = 'x'")).rejects.toThrow();
    await expect(pg.exec("delete from app.audit_log")).rejects.toThrow();
    await pg.exec("reset role");
    await expect(pg.exec("delete from app.audit_log")).rejects.toThrow(/cannot be changed/);
    await expect(pg.exec("truncate app.audit_log")).rejects.toThrow(/cannot be changed/);
    await pg.exec("set role service_role");
  });

  it("gives the public database key no way to people, logins or roles", async () => {
    const { rows } = await pg.query<{ name: string }>(
      "select p.oid::regprocedure::text as name from pg_proc p where p.proname like 'app\\_%'"
    );
    expect(rows.length).toBeGreaterThan(15);
    for (const role of ["anon", "authenticated"]) {
      for (const { name } of rows) {
        const can = await pg.query<{ can: boolean }>("select has_function_privilege($1, $2, 'execute') as can", [role, name]);
        expect(can.rows[0].can, `${role} ${name}`).toBe(false);
      }
      await pg.exec(`reset role; set role ${role}`);
      await expect(pg.query("select * from app.users")).rejects.toThrow(/permission denied/);
      await expect(pg.query("select public.app_first_admin('live', 'a@b.edu')")).rejects.toThrow(/permission denied/);
      await pg.exec("reset role; set role service_role");
    }
  });
});
