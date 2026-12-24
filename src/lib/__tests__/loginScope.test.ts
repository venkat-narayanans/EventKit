import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { readSessions, resolveActor } from "../apiSession";
import {
  registerServerOrganizer,
  registerServerParticipant,
  resetServerWorkspace,
} from "../serverStore";
import { signSessionToken, verifySessionToken } from "../serverSecurity";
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

const actorFor = (cookie: string, role: "organizer" | "participant") =>
  resolveActor(readSessions(apiRequest("/api/workspace", undefined, cookie)))[role];

describe("A login works only where it was made, for one exact account", () => {
  beforeEach(() => {
    resetServerWorkspace();
    vi.stubEnv("FESTRA_SIGNING_SECRET", "one-secret-shared-by-both-places");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["preview", "production"],
    ["production", "preview"],
    ["", "production"],
  ])("refuses a login made in '%s' when used in '%s'", (from, to) => {
    vi.stubEnv("VERCEL_ENV", from);
    const token = signSessionToken({ userId: "acc-1", email: EMAIL, role: "organizer" });
    expect(verifySessionToken(token)?.email).toBe(EMAIL);
    vi.stubEnv("VERCEL_ENV", to);
    expect(verifySessionToken(token)).toBeNull();
  });

  it.each(["organizer", "participant"] as const)(
    "does not open another %s account that has the same email",
    async (role) => {
      const elsewhere = register(role);
      const cookie = cookieFor(role, elsewhere);
      expect(actorFor(cookie, role)?.id).toBe(elsewhere.id);

      resetServerWorkspace();
      const real = register(role);
      expect(real.id).not.toBe(elsewhere.id);
      expect(actorFor(cookie, role)).toBeNull();
      const res = await sessionGet(apiRequest(`/api/auth/session?role=${role}`, undefined, cookie));
      expect((await res.json()).authenticated).toBe(false);
      expect(actorFor(cookieFor(role, real), role)?.id).toBe(real.id);
    }
  );
});
