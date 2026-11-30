import { describe, it, expect, beforeEach } from "vitest";
import { useStore, getOrganizerEvents, getNormalizedTeamMembers } from "../store";

describe("Production Store Isolation & Zero-Synthetic Clean Slate", () => {
  beforeEach(() => {
    useStore.getState().resetAll();
    useStore.setState({ currentUser: null, viewMode: "landing" });
  });

  it("starts with zero synthetic or static demo data", () => {
    const state = useStore.getState();
    expect(state.events).toHaveLength(0);
    expect(state.teams).toHaveLength(0);
    expect(state.submissions).toHaveLength(0);
    expect(state.rubrics).toHaveLength(0);
    expect(state.judgeScores).toHaveLength(0);
    expect(state.selectedEventId).toBe("");
    expect(state.currentUser).toBeNull();
  });

  it("gives newly created accounts an isolated empty workspace and scopes events by ownerId", () => {
    const regA = useStore.getState().registerAccount({
      email: "alice@collegea.edu",
      password: "Password123",
      name: "Alice",
      institution: "College A",
      plan: "pro",
    });
    expect(regA.ok).toBe(true);

    const userA = useStore.getState().currentUser!;
    expect(getOrganizerEvents(useStore.getState().events, userA.id)).toHaveLength(0);

    // Alice creates a real event
    useStore.getState().createEvent({
      festId: "fest-a",
      title: "AI Innovation Challenge",
      category: "hackathon",
      tagline: "Build AI tools",
      description: "24h hackathon",
      accentColor: "#2563eb",
      venue: "Main Hall",
      startDate: "2026-12-01T09:00",
      endDate: "2026-12-02T09:00",
      registrationDeadline: "2026-11-30T23:59",
      teamSizeMin: 2,
      teamSizeMax: 4,
      maxTeams: 40,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹10,000", second: "₹5,000", third: "₹2,500", pool: "₹17,500" },
      rules: [],
    });

    expect(getOrganizerEvents(useStore.getState().events, userA.id)).toHaveLength(1);

    // Alice logs out and Bob registers a brand new account
    useStore.getState().logout();
    const regB = useStore.getState().registerAccount({
      email: "bob@collegeb.edu",
      password: "Password123",
      name: "Bob",
      institution: "College B",
      plan: "single",
    });
    expect(regB.ok).toBe(true);

    const userB = useStore.getState().currentUser!;
    expect(getOrganizerEvents(useStore.getState().events, userB.id)).toHaveLength(0);
    expect(useStore.getState().selectedEventId).toBe("");

    // Log back in as Alice -> Alice's event is restored cleanly
    useStore.getState().logout();
    const loginA = useStore.getState().loginAccount("alice@collegea.edu", "Password123");
    expect(loginA.ok).toBe(true);
    expect(getOrganizerEvents(useStore.getState().events, userA.id)).toHaveLength(1);
    expect(useStore.getState().selectedEventId).toMatch(/^evt-/);
  });

  it("marks every member of a squad present upon gate check-in and supports individual toggling", () => {
    const team = useStore.getState().registerTeam({
      eventId: "evt-gate-test",
      teamName: "Quantum Crew",
      leaderName: "Aarav",
      leaderEmail: "aarav@nitt.edu",
      collegeName: "NIT Trichy",
      members: [
        { id: "m1", name: "Aarav", email: "aarav@nitt.edu", college: "NIT Trichy", role: "lead" },
        { id: "m2", name: "Meera", email: "meera@nitt.edu", college: "NIT Trichy", role: "member" },
        { id: "m3", name: "Rohan", email: "rohan@nitt.edu", college: "NIT Trichy", role: "member" },
      ],
      paymentStatus: "verified",
    });

    // Initially all members are awaiting check-in
    const beforeMembers = getNormalizedTeamMembers(useStore.getState().teams[0]);
    expect(beforeMembers.every((m) => m.present === false)).toBe(true);

    // Gate scan checks in squad -> every member marked present automatically
    useStore.getState().checkInTeamMembers(team.id);
    const checkedTeam = useStore.getState().teams.find((t) => t.id === team.id)!;
    expect(checkedTeam.checkedIn).toBe(true);
    const afterMembers = getNormalizedTeamMembers(checkedTeam);
    expect(afterMembers).toHaveLength(3);
    expect(afterMembers.every((m) => m.present === true && Boolean(m.checkedInAt))).toBe(true);

    // Toggle one late/absent member -> only m3 flips, team remains checked in
    useStore.getState().toggleMemberPresence(team.id, "m3");
    const adjustedTeam = useStore.getState().teams.find((t) => t.id === team.id)!;
    const adjustedMembers = getNormalizedTeamMembers(adjustedTeam);
    expect(adjustedMembers.find((m) => m.id === "m1")?.present).toBe(true);
    expect(adjustedMembers.find((m) => m.id === "m2")?.present).toBe(true);
    expect(adjustedMembers.find((m) => m.id === "m3")?.present).toBe(false);
    expect(adjustedTeam.checkedIn).toBe(true);
  });
});
