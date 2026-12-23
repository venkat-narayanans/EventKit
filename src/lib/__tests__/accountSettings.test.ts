import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as accountGet, POST as accountPost } from "@/app/api/account/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as organizerPost } from "@/app/api/auth/organizer/route";
import { GET as participantGet, POST as participantPost } from "@/app/api/participants/route";
import {
  createServerVolunteer,
  getServerWorkspace,
  registerServerParticipant,
  resetServerWorkspace,
  runWorkspaceTransaction,
  updateServerVolunteer,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "../serverStore";
import { apiRequest, cookieFor, load, makeOrganizer } from "./support/api";

/** The Supabase login in this browser: which address, how, and when. */
let supabaseLogin: { email: string; method: string; at: number } | null = null;
const signOut = vi.fn(async () => ({}));

vi.mock("@/lib/supabase/server", () => ({
  isSupabaseServerConfigured: () => true,
  createSupabaseServerClient: async () => {
    const claims = supabaseLogin && {
      amr: [{ method: supabaseLogin.method, timestamp: Math.floor(supabaseLogin.at / 1000) }],
    };
    const token = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
    return {
      auth: {
        exchangeCodeForSession: async () => ({ error: null }),
        signOut,
        getSession: async () => ({ data: { session: supabaseLogin && { access_token: token } } }),
        getUser: async () => ({
          data: {
            user: supabaseLogin && {
              id: "u1",
              email: supabaseLogin.email,
              app_metadata: { provider: "google", providers: ["email", "google"] },
              user_metadata: { full_name: "Google Name" },
            },
          },
          error: null,
        }),
      },
    };
  },
}));

const OLD = "Festival2026";
const NEW = "Monsoon2027x";
const STUDENT = "asha@college.edu";

const edit = async (body: Record<string, unknown>, cookie = "", ip?: string) => {
  const res = await accountPost(apiRequest("/api/account", body, cookie, ip));
  return { status: res.status, data: await res.json(), cookies: res.headers.getSetCookie() };
};
const settings = async (role: string, cookie: string) =>
  (await accountGet(apiRequest(`/api/account?role=${role}`, undefined, cookie))).json();
const firstCookie = (cookies: string[], name: string) =>
  cookies.find((c) => c.startsWith(`${name}=`))!.split(";")[0];

describe("Editing an account", () => {
  let cookie: string;
  let ip = 0;
  let from: string;

  beforeEach(async () => {
    resetServerWorkspace();
    supabaseLogin = null;
    signOut.mockClear();
    from = `10.1.0.${++ip}`;
    const res = await runWorkspaceTransaction(() =>
      registerServerParticipant({ email: STUDENT, password: OLD, name: "Asha", college: "NIT" })
    );
    if (!res.ok) throw new Error(res.error);
    cookie = cookieFor("participant", res.participant);
  });
  const student = () => getServerWorkspace().participants.find((p) => p.email === STUDENT)!;
  const details = { role: "participant", action: "updateDetails", name: "Asha R", organisation: "NIT Trichy" };

  it("saves new details with the current password and records them", async () => {
    const res = await edit({ ...details, currentPassword: OLD }, cookie, from);
    expect(res.status).toBe(200);
    expect(student()).toMatchObject({ name: "Asha R", college: "NIT Trichy", email: STUDENT });
    const own = await settings("participant", cookie);
    expect(own.settings.changes.map((c: { what: string }) => c.what)).toEqual(["name", "organisation"]);
    expect(own.settings.changes[0]).toMatchObject({ from: "Asha", to: "Asha R" });
  });

  it("refuses without a login, without a password, and with a wrong one", async () => {
    const before = JSON.stringify(getServerWorkspace());
    expect((await edit({ ...details, currentPassword: OLD }, "", from)).status).toBe(401);
    expect((await edit(details, cookie, from)).data.code).toBe("confirm");
    expect((await edit({ ...details, currentPassword: "Wrong12345" }, cookie, from)).data.code).toBe("wrong_password");
    expect((await edit({ ...details, currentPassword: { a: 1 } }, cookie, from)).status).toBe(403);
    expect(JSON.stringify(getServerWorkspace())).toBe(before);
  });

  it("refuses a request sent from another website", async () => {
    const res = await accountPost(
      new Request("http://localhost:3000/api/account", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000", cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ ...details, currentPassword: OLD }),
      })
    );
    expect(res.status).toBe(403);
    expect(student().name).toBe("Asha");
  });

  it("ignores an email, id or role in the request", async () => {
    await edit({ ...details, currentPassword: OLD, email: "x@y.edu", id: "p", accountRole: "owner", plan: "pro" }, cookie, from);
    expect(student()).toMatchObject({ email: STUDENT, name: "Asha R" });
    expect(student()).not.toHaveProperty("plan");
    // A student login never opens an organizer account.
    expect((await edit({ ...details, role: "organizer", currentPassword: OLD }, cookie, from)).status).toBe(401);
  });

  it("stops password guessing, counted together with the login form", async () => {
    for (let i = 0; i < 8; i++) {
      await edit({ ...details, currentPassword: `Wrong1234${i}` }, cookie, from);
    }
    expect((await edit({ ...details, currentPassword: OLD }, cookie, from)).status).toBe(429);
    const login = await participantPost(
      apiRequest("/api/participants", { action: "login", email: STUDENT, password: OLD }, "", from)
    );
    expect(login.status).toBe(429);
  });

  it("signs out every other device after a password change, but not this one", async () => {
    const change = { role: "participant", action: "changePassword", currentPassword: OLD };
    for (const weak of ["short1", "onlyletters", "asha12345678", OLD]) {
      expect((await edit({ ...change, newPassword: weak }, cookie, from)).status, weak).toBe(400);
    }
    await new Promise((r) => setTimeout(r, 5));
    const res = await edit({ ...change, newPassword: NEW }, cookie, from);
    expect(res.status).toBe(200);
    const fresh = firstCookie(res.cookies, "festra_participant_session");
    const get = async (c: string) =>
      (await participantGet(apiRequest("/api/participants", undefined, c))).status;
    expect(await get(cookie)).toBe(401);
    expect(await get(fresh)).toBe(200);
    expect((await edit({ ...details, currentPassword: NEW }, cookie, from)).status).toBe(401);

    const login = async (password: string) =>
      (await participantPost(apiRequest("/api/participants", { action: "login", email: STUDENT, password }, "", from))).status;
    expect(await login(OLD)).toBe(401);
    expect(await login(NEW)).toBe(200);
  });

  it("does not let an older Google login back in after devices were signed out", async () => {
    supabaseLogin = { email: STUDENT, method: "oauth", at: Date.now() - 60 * 60_000 };
    const session = async () =>
      (await sessionGet(apiRequest("/api/auth/session?role=participant"))).json();
    expect((await session()).authenticated).toBe(true);
    await edit({ role: "participant", action: "signOutOthers", currentPassword: OLD }, cookie, from);
    expect((await session()).authenticated).toBe(false);
    supabaseLogin.at = Date.now() + 1000;
    expect((await session()).authenticated).toBe(true);
  });

  it("accepts a recent Google sign-in for the same address only", async () => {
    supabaseLogin = { email: "someone@else.edu", method: "oauth", at: Date.now() };
    expect((await edit(details, cookie, from)).data.code).toBe("confirm");
    supabaseLogin = { email: STUDENT, method: "oauth", at: Date.now() - 11 * 60_000 };
    expect((await edit(details, cookie, from)).data.code).toBe("confirm");
    // A Supabase password is not Google, even for a person who also uses Google.
    supabaseLogin = { email: STUDENT, method: "password", at: Date.now() };
    expect((await edit(details, cookie, from)).data.code).toBe("confirm");
    supabaseLogin = { email: STUDENT, method: "oauth", at: Date.now() };
    expect((await edit(details, cookie, from)).status).toBe(200);
  });

  it("lets a student who only uses Google set a password", async () => {
    const google = await runWorkspaceTransaction(
      () => upsertOAuthServerParticipant({ email: "g@college.edu", name: "G" }).participant
    );
    const own = cookieFor("participant", google);
    expect((await settings("participant", own)).settings.hasPassword).toBe(false);
    const body = { role: "participant", action: "changePassword", newPassword: NEW };
    expect((await edit({ ...body, currentPassword: "Anything123" }, own, from)).data.code).toBe("confirm");
    supabaseLogin = { email: "g@college.edu", method: "oauth", at: Date.now() };
    expect((await edit(body, own, from)).status).toBe(200);
    expect((await settings("participant", own)).ok).toBe(false);
  });

  it("never sends the history or the sign-out time with an account", async () => {
    const res = await edit({ role: "participant", action: "changePassword", currentPassword: OLD, newPassword: NEW }, cookie, from);
    const login = await participantPost(
      apiRequest("/api/participants", { action: "login", email: STUDENT, password: NEW }, "", from)
    );
    const text = JSON.stringify(res.data) + JSON.stringify(await login.json());
    expect(text).not.toMatch(/sessionsValidFrom|"changes"|scrypt/);
  });

  it("does not replace the signed-in person when another Google account is chosen", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const back = async (email: string) => {
      supabaseLogin = { email, method: "oauth", at: Date.now() };
      return GET(
        new NextRequest("http://localhost:3000/auth/callback?code=abc&role=participant", {
          headers: { cookie: `${cookie}; festra_oauth_confirm=1; sb-code-verifier=v` },
        })
      );
    };
    const other = await back("someone@else.edu");
    expect(new URL(other.headers.get("location")!).searchParams.get("confirm")).toBe("other");
    expect(other.headers.getSetCookie().join()).not.toContain("festra_participant_session=");
    expect(signOut).toHaveBeenCalled();
    expect(getServerWorkspace().participants).toHaveLength(1);

    const same = new URL((await back(STUDENT)).headers.get("location")!);
    expect(same.searchParams.get("confirm")).toBe("done");
    expect(same.searchParams.get("tab")).toBe("account");
  });

  describe("in the dashboard", () => {
    it("renames the college for the owner's volunteers too, and keeps the name after Google", async () => {
      const owner = await makeOrganizer("owner@nitt.edu");
      const rival = await makeOrganizer("rival@other.edu");
      const volunteer = (ownerId: string, email: string) =>
        runWorkspaceTransaction(() =>
          createServerVolunteer({ ownerId, email, password: OLD, name: "V", volunteerRole: "gate_only" })
        );
      await volunteer(owner.id, "v1@nitt.edu");
      await volunteer(rival.id, "v2@other.edu");
      supabaseLogin = { email: "owner@nitt.edu", method: "oauth", at: Date.now() };
      const res = await edit({ role: "organizer", action: "updateDetails", name: "Dr Rao", organisation: "NITT Fest Office" }, owner.cookie, from);
      expect(res.status).toBe(200);
      const org = (email: string) => getServerWorkspace().organizers.find((o) => o.email === email)!;
      expect(org("v1@nitt.edu").institution).toBe("NITT Fest Office");
      expect(org("v2@other.edu").institution).not.toBe("NITT Fest Office");
      await runWorkspaceTransaction(() =>
        upsertOAuthServerOrganizer({ email: "owner@nitt.edu", name: "Google Name", authProvider: "google" })
      );
      expect(org("owner@nitt.edu").name).toBe("Dr Rao");
    });

    it("lets a volunteer change only the password, and a reset by the owner signs them out", async () => {
      const owner = await makeOrganizer("owner@nitt.edu");
      const made = await runWorkspaceTransaction(() =>
        createServerVolunteer({ ownerId: owner.id, email: "v@nitt.edu", password: OLD, name: "V", volunteerRole: "gate_only" })
      );
      if (!made.ok) throw new Error(made.error);
      const own = cookieFor("organizer", made.volunteer);
      const rename = await edit({ role: "organizer", action: "updateDetails", name: "Chief Judge", organisation: "X", currentPassword: OLD }, own, from);
      expect(rename.status).toBe(403);
      await new Promise((r) => setTimeout(r, 5));
      const changed = await edit({ role: "organizer", action: "changePassword", newPassword: NEW, currentPassword: OLD }, own, from);
      expect(changed.status).toBe(200);
      const fresh = firstCookie(changed.cookies, "festra_session");
      expect((await load("scope=organizer", own)).status).toBe(401);
      expect((await load("scope=organizer", fresh)).status).toBe(200);

      await new Promise((r) => setTimeout(r, 5));
      await runWorkspaceTransaction(() =>
        updateServerVolunteer({ ownerId: owner.id, volunteerId: made.volunteer.id, password: "Another2027y" })
      );
      expect((await load("scope=organizer", fresh)).status).toBe(401);
      const list = await organizerPost(apiRequest("/api/auth/organizer", { action: "listVolunteers" }, owner.cookie, from));
      expect(JSON.stringify(await list.json())).not.toMatch(/sessionsValidFrom|"changes"/);
    });
  });
});
