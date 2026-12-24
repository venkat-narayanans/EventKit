import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as sessionDelete, GET as sessionGet } from "@/app/api/auth/session/route";
import { readSessions, resolveActor } from "../apiSession";
import { registerServerOrganizer, registerServerParticipant, resetServerWorkspace } from "../serverStore";
import { apiRequest, cookieFor } from "./support/api";

const EMAIL = "lead@college.edu";
const PASSWORD = "StrongPass#2026";

function register(role: "organizer" | "participant") {
  if (role === "organizer") {
    const res = registerServerOrganizer({ email: EMAIL, password: PASSWORD, name: "A", institution: "NIT" });
    if (!res.ok) throw new Error(res.error);
    return res.organizer;
  }
  const res = registerServerParticipant({ email: EMAIL, password: PASSWORD, name: "A", college: "NIT" });
  if (!res.ok) throw new Error(res.error);
  return res.participant;
}

const actorFor = async (cookie: string, role: "organizer" | "participant") =>
  resolveActor(await readSessions(apiRequest("/api/workspace", undefined, cookie)))[role];

describe("A login works only where it was made, for one exact account", () => {
  beforeEach(() => resetServerWorkspace());
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["preview", "production"],
    ["production", "preview"],
    ["", "production"],
  ])("refuses a login made in '%s' when used in '%s'", async (from, to) => {
    vi.stubEnv("VERCEL_ENV", from);
    const cookie = await cookieFor("organizer", { id: "acc-1", email: EMAIL });
    const request = apiRequest("/", undefined, cookie);
    expect((await readSessions(request)).organizer?.email).toBe(EMAIL);
    vi.stubEnv("VERCEL_ENV", to);
    expect((await readSessions(request)).organizer).toBeNull();
  });

  it.each(["organizer", "participant"] as const)(
    "does not open another %s account that has the same email",
    async (role) => {
      const elsewhere = register(role);
      const cookie = await cookieFor(role, elsewhere);
      expect((await actorFor(cookie, role))?.id).toBe(elsewhere.id);

      resetServerWorkspace();
      const real = register(role);
      expect(real.id).not.toBe(elsewhere.id);
      expect(await actorFor(cookie, role)).toBeNull();
      const res = await sessionGet(apiRequest(`/api/auth/session?role=${role}`, undefined, cookie));
      expect((await res.json()).authenticated).toBe(false);
      expect((await actorFor(await cookieFor(role, real), role))?.id).toBe(real.id);
    }
  );

  it("does not accept a student's token in the organizer cookie, or a made-up token", async () => {
    const token = (await cookieFor("participant", register("participant"))).split("=")[1];
    for (const value of [token, "x".repeat(43), "' or 1=1 --"]) {
      const found = await readSessions(apiRequest("/", undefined, `festra_session=${value}`));
      expect(found.organizer).toBeNull();
    }
  });

  it("ends the login itself on sign-out, so a copied cookie stops working", async () => {
    const cookie = await cookieFor("organizer", register("organizer"));
    const other = await cookieFor("organizer", (await actorFor(cookie, "organizer"))!);
    const request = new Request("http://localhost:3000/api/auth/session", {
      method: "DELETE",
      headers: { origin: "http://localhost:3000", host: "localhost:3000", cookie },
    });
    expect((await sessionDelete(request)).status).toBe(200);
    expect(await actorFor(cookie, "organizer")).toBeNull();
    // The person's other phone stays signed in.
    expect(await actorFor(other, "organizer")).not.toBeNull();
  });
});
