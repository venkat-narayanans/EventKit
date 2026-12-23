import { POST as workspacePost, GET as workspaceGet } from "@/app/api/workspace/route";
import {
  PARTICIPANT_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "../../serverSecurity";
import { registerServerOrganizer, runWorkspaceTransaction } from "../../serverStore";
import type { Event, RegisteredTeam } from "@/types";

const BASE = "http://localhost:3000";

export function cookieFor(
  role: "organizer" | "participant",
  account: { id: string; email: string }
): string {
  const name = role === "organizer" ? SESSION_COOKIE_NAME : PARTICIPANT_COOKIE_NAME;
  return `${name}=${signSessionToken({ userId: account.id, email: account.email, role })}`;
}

export function apiRequest(path: string, body?: unknown, cookie = "", ip = "10.0.0.1"): Request {
  return new Request(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      origin: BASE,
      host: "localhost:3000",
      "x-forwarded-for": ip,
      // Always set, so a test without a login is really signed out.
      cookie: cookie || "none=1",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export async function send(body: Record<string, unknown>, cookie = "", ip?: string) {
  const res = await workspacePost(apiRequest("/api/workspace", body, cookie, ip));
  return { status: res.status, data: await res.json() };
}

export async function load(query: string, cookie = "") {
  const res = await workspaceGet(apiRequest(`/api/workspace?${query}`, undefined, cookie));
  return { status: res.status, data: await res.json() };
}

/** Creates a real organizer account and returns it with a signed login cookie. */
export async function makeOrganizer(email: string) {
  const result = await runWorkspaceTransaction(() =>
    registerServerOrganizer({
      email,
      password: "StrongPass#2026",
      name: "Lead Organizer",
      institution: "NIT Trichy",
    })
  );
  if (!result.ok) throw new Error(result.error);
  return { ...result.organizer, cookie: cookieFor("organizer", result.organizer) };
}

export function makeEvent(id: string, changes: Partial<Event> = {}): Event {
  return {
    id,
    festId: "fest-1",
    title: `Event ${id}`,
    category: "hackathon",
    tagline: "24h build",
    description: "Build something",
    accentColor: "#2563eb",
    venue: "Main Hall",
    startDate: "2099-12-15T09:00",
    endDate: "2099-12-16T09:00",
    registrationDeadline: "2099-12-14T23:59",
    teamSizeMin: 1,
    teamSizeMax: 4,
    maxTeams: 100,
    currentTeamsCount: 0,
    isPaid: false,
    ticketPrice: 0,
    prizes: { first: "1", second: "2", third: "3", pool: "6" },
    rules: [],
    ...changes,
  };
}

export function makeTeam(
  id: string,
  eventId: string,
  changes: Partial<RegisteredTeam> = {}
): RegisteredTeam {
  const leaderEmail = `${id}@college.edu`;
  return {
    id,
    eventId,
    registrationSource: "portal",
    teamName: `Team ${id}`,
    leaderName: "Riya Verma",
    leaderEmail,
    collegeName: "NIT Surathkal",
    members: [
      { id: "m1", name: "Riya Verma", email: leaderEmail, college: "NIT Surathkal", role: "lead" },
    ],
    ticketId: "",
    paymentStatus: "free",
    registeredAt: "2026-12-01T10:00:00Z",
    checkedIn: false,
    ...changes,
  };
}
