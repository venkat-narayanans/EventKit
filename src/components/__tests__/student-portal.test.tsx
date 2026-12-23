// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudentPortal } from "@/components/portal/StudentPortal";
import { useStore } from "@/lib/store";
import type { Event, RegisteredTeam } from "@/types";

const event = (id: string, title: string, orgId: string): Event => ({
  id,
  orgId,
  festId: "fest",
  title,
  category: "hackathon",
  tagline: title,
  description: title,
  accentColor: "#ffb81f",
  venue: "Main hall",
  startDate: "2099-01-10T09:00",
  endDate: "2099-01-11T09:00",
  registrationDeadline: "2099-01-09T09:00",
  teamSizeMin: 1,
  teamSizeMax: 4,
  maxTeams: 10,
  currentTeamsCount: 0,
  isPaid: false,
  ticketPrice: 0,
  prizes: { first: "", second: "", third: "", pool: "" },
  rules: [],
});

const squad: RegisteredTeam = {
  id: "squad-1",
  eventId: "b1",
  teamName: "Night Owls",
  leaderName: "Asha",
  leaderEmail: "asha@example.test",
  collegeName: "College A",
  members: [],
  paymentStatus: "free",
  ticketId: "CF-TKT-TESTTEST22",
  checkedIn: false,
  registeredAt: "2026-12-01T09:00:00.000Z",
} as unknown as RegisteredTeam;

beforeEach(() => {
  window.scrollTo = vi.fn();
  window.history.replaceState({}, "", "/?view=portal&org=org-a");
  useStore.setState({
    events: [event("a1", "Hack A", "org-a"), event("a2", "Dance A", "org-a"), event("b1", "Music B", "org-b")],
    teams: [],
    studentTeamIds: [],
    eventAlerts: [],
    currentParticipant: null,
    currentUser: null,
    portalOrg: { id: "org-a", name: "College A" },
    portalStatus: "ready",
  });
});
afterEach(cleanup);

describe("Student portal", () => {
  it("lists only the scanned college's events", () => {
    render(<StudentPortal />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("College A");
    expect(screen.getByText("Hack A")).toBeTruthy();
    expect(screen.getByText("Dance A")).toBeTruthy();
    expect(screen.queryByText("Music B")).toBeNull();
  });

  it("asks for a poster when no college is known", () => {
    window.history.replaceState({}, "", "/?view=portal");
    useStore.setState({ portalOrg: null, portalStatus: "no_code" });
    render(<StudentPortal />);
    expect(screen.getByRole("button", { name: "Scan a poster" })).toBeTruthy();
    expect(screen.queryByText("Hack A")).toBeNull();
  });

  it("keeps a pass from another college under Passes, not in the list", () => {
    useStore.setState({ teams: [squad], studentTeamIds: ["squad-1"] });
    render(<StudentPortal />);
    expect(screen.queryByText("Music B")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Passes" })[0]);
    expect(screen.getByText("Night Owls")).toBeTruthy();
    expect(screen.getByText("Music B")).toBeTruthy();
    expect(window.location.search).not.toContain("CF-TKT");
  });

  it("keeps a half-filled form while the details are open", () => {
    render(<StudentPortal />);
    fireEvent.click(screen.getByText("Hack A"));
    expect(window.location.search).toContain("event=a1");
    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    fireEvent.change(screen.getByPlaceholderText("Team Kaveri"), { target: { value: "Owls" } });
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    expect((screen.getByPlaceholderText("Team Kaveri") as HTMLInputElement).value).toBe("Owls");
  });
});
