import { beforeEach, describe, expect, it } from "vitest";
import {
  createServerVolunteer,
  deleteServerVolunteer,
  getOrganizerWorkspaceSnapshot,
  loginServerOrganizer,
  registerServerOrganizer,
  resetServerWorkspace,
  updateServerVolunteer,
  upsertServerEvent,
} from "../serverStore";
import {
  canVolunteerPerformWorkspaceAction,
  getAllowedSections,
  getDefaultSectionForUser,
  hasPermission,
  VOLUNTEER_ROLE_PRESETS,
} from "../permissions";
import { useStore, getOrganizerEvents } from "../store";

describe("Volunteer Accounts & Role-Based Access Control (RBAC)", () => {
  beforeEach(() => {
    resetServerWorkspace();
    useStore.getState().resetAll();
    useStore.setState({ accounts: [], currentUser: null, volunteers: [] });
  });

  it("creates a Registration Desk volunteer restricted strictly to Gate Scanner, On-Spot Register, and Name List", () => {
    const ownerRes = registerServerOrganizer({
      email: "owner@nitt.edu",
      password: "Password123",
      name: "Chief Coordinator",
      institution: "NIT Trichy",
    });
    expect(ownerRes.ok).toBe(true);
    if (!ownerRes.ok) return;
    const ownerId = ownerRes.organizer.id;

    upsertServerEvent({
      id: "evt-1",
      ownerId,
      festId: "fest-1",
      title: "AI Hackathon",
      category: "hackathon",
      tagline: "24h sprint",
      description: "Build",
      accentColor: "#2563eb",
      venue: "Main Hall",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T09:00",
      registrationDeadline: "2026-12-09T23:59",
      teamSizeMin: 2,
      teamSizeMax: 4,
      maxTeams: 40,
      currentTeamsCount: 0,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹20,000", second: "₹10,000", third: "₹5,000", pool: "₹35,000" },
      rules: [],
    });

    const volRes = createServerVolunteer({
      ownerId,
      name: "Volunteer 1",
      email: "vol1@nitt.edu",
      password: "VolPass123",
      volunteerRole: "registration_desk",
    });
    expect(volRes.ok).toBe(true);
    if (!volRes.ok) return;

    expect(volRes.volunteer.accountRole).toBe("volunteer");
    expect(volRes.volunteer.parentOrganizerId).toBe(ownerId);
    expect(volRes.volunteer.assignedPermissions).toEqual(
      VOLUNTEER_ROLE_PRESETS.registration_desk.permissions
    );

    const loginRes = loginServerOrganizer("vol1@nitt.edu", "VolPass123");
    expect(loginRes.ok).toBe(true);
    if (!loginRes.ok) return;

    // Shares parent organizer's event while restricted to registration_desk permissions
    expect(loginRes.workspace.events.map((e) => e.id)).toEqual(["evt-1"]);
    expect(getAllowedSections(loginRes.organizer)).toEqual(["events", "scanner"]);
    expect(getDefaultSectionForUser(loginRes.organizer)).toBe("scanner");

    expect(hasPermission(loginRes.organizer, "gate_scanner")).toBe(true);
    expect(hasPermission(loginRes.organizer, "on_spot_register")).toBe(true);
    expect(hasPermission(loginRes.organizer, "name_list")).toBe(true);
    expect(hasPermission(loginRes.organizer, "manage_events")).toBe(false);
    expect(hasPermission(loginRes.organizer, "judging")).toBe(false);
    expect(hasPermission(loginRes.organizer, "certificates")).toBe(false);
    expect(hasPermission(loginRes.organizer, "naac_dossier")).toBe(false);

    // Server workspace action guard allows gate & on-spot actions, blocks admin/judging/cert mutations
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "registerTeam").allowed).toBe(true);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "checkInTeam").allowed).toBe(true);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "toggleMemberPresence").allowed).toBe(true);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "upsertEvent").allowed).toBe(false);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "deleteEvent").allowed).toBe(false);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "submitJudgeScore").allowed).toBe(false);
    expect(canVolunteerPerformWorkspaceAction(loginRes.organizer, "syncCertificateIndex").allowed).toBe(false);
  });

  it("enforces distinct roles (gate_only vs judging_panel vs certificate_desk) and blocks escalation", () => {
    const ownerRes = registerServerOrganizer({
      email: "lead@college.edu",
      password: "Password123",
      name: "Lead",
      institution: "Campus Tech",
    });
    if (!ownerRes.ok) throw new Error(ownerRes.error);
    const ownerId = ownerRes.organizer.id;

    upsertServerEvent({
      id: "evt-a",
      ownerId,
      festId: "fest-2",
      title: "RoboWars",
      category: "robotics",
      tagline: "Bots",
      description: "Fight",
      accentColor: "#2563eb",
      venue: "Arena",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T09:00",
      registrationDeadline: "2026-12-09T23:59",
      teamSizeMin: 2,
      teamSizeMax: 5,
      maxTeams: 30,
      currentTeamsCount: 0,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹20,000", second: "₹10,000", third: "₹5,000", pool: "₹35,000" },
      rules: [],
    });

    upsertServerEvent({
      id: "evt-b",
      ownerId,
      festId: "fest-2",
      title: "Code Sprint",
      category: "coding_contest",
      tagline: "Algorithms",
      description: "Code",
      accentColor: "#2563eb",
      venue: "Lab 2",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T09:00",
      registrationDeadline: "2026-12-09T23:59",
      teamSizeMin: 1,
      teamSizeMax: 2,
      maxTeams: 60,
      currentTeamsCount: 0,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹10,000", second: "₹5,000", third: "₹2,000", pool: "₹17,000" },
      rules: [],
    });

    const gateOnly = createServerVolunteer({
      ownerId,
      name: "Gate Volunteer",
      email: "gate@college.edu",
      password: "Password123",
      volunteerRole: "gate_only",
      assignedEventIds: ["evt-a"],
    });
    expect(gateOnly.ok).toBe(true);
    if (!gateOnly.ok) return;

    expect(getAllowedSections(gateOnly.volunteer)).toEqual(["scanner"]);
    const gateSnap = getOrganizerWorkspaceSnapshot(gateOnly.volunteer.id);
    expect(gateSnap.events.map((e) => e.id)).toEqual(["evt-a"]);
    expect(canVolunteerPerformWorkspaceAction(gateOnly.volunteer, "registerTeam").allowed).toBe(false);

    // Volunteers cannot create nested volunteers
    const escalationAttempt = createServerVolunteer({
      ownerId: gateOnly.volunteer.id,
      name: "Rogue Staff",
      email: "rogue@college.edu",
      password: "Password123",
      volunteerRole: "registration_desk",
    });
    expect(escalationAttempt.ok).toBe(false);

    const judgeVol = createServerVolunteer({
      ownerId,
      name: "Jury Member",
      email: "judge@college.edu",
      password: "Password123",
      volunteerRole: "judging_panel",
    });
    expect(judgeVol.ok).toBe(true);
    if (!judgeVol.ok) return;
    expect(getAllowedSections(judgeVol.volunteer)).toEqual([
      "submissions",
      "judging",
      "leaderboard",
    ]);
    expect(getDefaultSectionForUser(judgeVol.volunteer)).toBe("judging");

    // Deactivating a volunteer blocks login cleanly
    const pauseRes = updateServerVolunteer({
      ownerId,
      volunteerId: gateOnly.volunteer.id,
      active: false,
    });
    expect(pauseRes.ok).toBe(true);
    const blockedLogin = loginServerOrganizer("gate@college.edu", "Password123");
    expect(blockedLogin.ok).toBe(false);

    // Deleting removes volunteer account
    const delRes = deleteServerVolunteer({
      ownerId,
      volunteerId: gateOnly.volunteer.id,
    });
    expect(delRes.ok).toBe(true);
  });

  it("supports offline/client store volunteer login, event scoping, and automatic landing on assigned section", () => {
    useStore.getState().registerAccount({
      email: "admin@campus.edu",
      password: "Password123",
      name: "Main Organizer",
      institution: "Campus University",
      plan: "pro",
    });

    useStore.getState().createEvent({
      festId: "fest-c",
      title: "Design Jam",
      category: "project_expo",
      tagline: "UX challenge",
      description: "Prototype",
      accentColor: "#2563eb",
      venue: "Studio A",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T09:00",
      registrationDeadline: "2026-12-09T23:59",
      teamSizeMin: 1,
      teamSizeMax: 3,
      maxTeams: 20,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹10,000", second: "₹5,000", third: "₹2,000", pool: "₹17,000" },
      rules: [],
    });

    const createdVol = useStore.getState().createVolunteerAccount({
      name: "Desk Volunteer",
      email: "desk@campus.edu",
      password: "Password123",
      volunteerRole: "registration_desk",
    });
    expect(createdVol.ok).toBe(true);

    useStore.getState().logout();
    const volLogin = useStore.getState().loginAccount("desk@campus.edu", "Password123");
    expect(volLogin.ok).toBe(true);

    const state = useStore.getState();
    expect(state.activeSection).toBe("scanner");
    expect(getOrganizerEvents(state.events, state.currentUser).length).toBe(1);

    // Volunteer without manage_events cannot mutate events in store
    state.deleteEvent(state.events[0].id);
    expect(useStore.getState().events.length).toBe(1);
  });
});
