import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { GET as workspaceGet, POST as workspacePost } from "@/app/api/workspace/route";
import { resetServerWorkspace } from "../serverStore";
import { makeOrganizer } from "./support/api";
import { Event, RegisteredTeam } from "@/types";

describe("Cross-Device Workspace Synchronization API (/api/workspace)", () => {
  beforeEach(() => {
    resetServerWorkspace();
  });

  afterAll(() => {
    resetServerWorkspace();
  });

  it("exposes organizer-created events to mobile student browsers scanning the QR code without leaking participant emails", async () => {
    const organizer = await makeOrganizer("organizer@nitk.edu");
    const evt: Event = {
      id: "evt-sync-1",
      festId: "fest-1",
      title: "Robotics Autonomous Arena",
      category: "hackathon",
      tagline: "24h hardware & embedded systems buildathon",
      description: "Build autonomous rovers",
      accentColor: "#2563eb",
      venue: "Robotics Lab Block C",
      startDate: "2099-12-15T09:00",
      endDate: "2099-12-16T09:00",
      registrationDeadline: "2099-12-14T23:59",
      teamSizeMin: 2,
      teamSizeMax: 4,
      maxTeams: 30,
      currentTeamsCount: 0,
      isPaid: false,
      ticketPrice: 0,
      prizes: {
        first: "₹20,000",
        second: "₹10,000",
        third: "₹5,000",
        pool: "₹35,000",
      },
      rules: ["Bring controller hardware"],
    };

    // 1. Organizer PC creates/syncs event to server
    const createReq = new Request("http://192.168.1.50:3001/api/workspace", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://192.168.1.50:3001",
        host: "192.168.1.50:3001",
        cookie: organizer.cookie,
      },
      body: JSON.stringify({ action: "upsertEvent", event: evt }),
    });
    const createRes = await workspacePost(createReq);
    expect(createRes.status).toBe(200);

    // 2. Fresh iPhone scanning QR queries ?scope=portal
    const portalReq = new Request(
      "http://192.168.1.50:3001/api/workspace?scope=portal&event=evt-sync-1"
    );
    const portalRes = await workspaceGet(portalReq);
    const portalData = await portalRes.json();

    expect(portalRes.status).toBe(200);
    expect(portalData.ok).toBe(true);
    expect(portalData.events).toHaveLength(1);
    expect(portalData.events[0].id).toBe("evt-sync-1");
    expect(portalData.teams).toBeUndefined(); // No PII leaked to public portal

    // 3. Student submits registration from iPhone
    const team: RegisteredTeam = {
      id: "tm-iphone-1",
      eventId: "evt-sync-1",
      teamName: "Servo Pilots",
      leaderName: "Riya Verma",
      leaderEmail: "riya@nitk.edu",
      collegeName: "NIT Surathkal",
      members: [
        { id: "m1", name: "Riya Verma", email: "riya@nitk.edu", college: "NIT Surathkal", role: "lead", present: false },
        { id: "m2", name: "Arjun Nair", email: "", college: "NIT Surathkal", role: "member", present: false },
      ],
      ticketId: "CF-TKT-4411",
      paymentStatus: "free",
      registeredAt: "2026-12-01T14:00:00Z",
      checkedIn: false,
    };

    const regReq = new Request("http://192.168.1.50:3001/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "registerTeam", team }),
    });
    const regRes = await workspacePost(regReq);
    expect(regRes.status).toBe(200);

    // 4. Organizer checks Gate Scanner & marks squad present -> synced for Organizer dashboard
    const checkInReq = new Request("http://192.168.1.50:3001/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: organizer.cookie },
      body: JSON.stringify({ action: "checkInTeam", teamId: "tm-iphone-1" }),
    });
    await workspacePost(checkInReq);

    const orgReq = new Request(
      "http://192.168.1.50:3001/api/workspace?scope=organizer",
      { headers: { cookie: organizer.cookie } }
    );
    const orgRes = await workspaceGet(orgReq);
    const orgData = await orgRes.json();

    expect(orgRes.status).toBe(200);
    expect(orgData.events[0].currentTeamsCount).toBe(1);
    expect(orgData.teams).toHaveLength(1);
    expect(orgData.teams[0].checkedIn).toBe(true);
    expect(orgData.teams[0].members.every((m: { present?: boolean }) => m.present === true)).toBe(true);
  });
});
