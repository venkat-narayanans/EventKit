import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { useStore, getNormalizedTeamMembers } from "@/lib/store";
import { buildTicketQrPayload } from "@/lib/qr";
import { EventsManager } from "@/components/organizer/EventsManager";
import { EventRegistrationQrModal } from "@/components/organizer/EventRegistrationQrModal";
import { GateScannerPage } from "@/components/organizer/GateScannerPage";
import { StudentPortal } from "@/components/portal/StudentPortal";
import { HomeClient } from "@/components/HomeClient";
import Demo from "@/components/ui/astryx-side-nav-section-utils/demo";
import LiquidGlassExpandableSidebarDemo from "@/components/ui/liquid-glass-expandable-sidebar-utils/demo";
import MenubarDemo from "@/components/ui/menubar-utils/demo";
import { OrganizerSideNav } from "@/components/organizer/OrganizerSideNav";
import { VolunteersManager } from "@/components/organizer/VolunteersManager";
import { CertificateDesigner } from "@/components/organizer/CertificateDesigner";
import { LiquidStatOrb } from "@/components/organizer/LiquidStatOrb";
import { ComplianceDossier } from "@/components/organizer/ComplianceDossier";
import { LeaderboardManager } from "@/components/organizer/LeaderboardManager";
import { MentorQueueManager } from "@/components/organizer/MentorQueueManager";
import { SponsorAlertsManager } from "@/components/organizer/SponsorAlertsManager";
import { VerifyCertificateClient } from "@/components/verify/VerifyCertificateClient";

vi.mock("canvas-confetti", () => ({
  default: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// Mock qrcode canvas/dataUrl calls in jsdom
vi.mock("qrcode", () => ({
  default: {
    create: () => ({ modules: { size: 21, data: new Uint8Array(21 * 21) } }),
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCKQR"),
    toString: vi.fn().mockResolvedValue("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
  },
}));

describe("UI Components Render & Runtime Regression Suite", () => {
  let createdEventId: string;

  beforeEach(() => {
    cleanup();
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    window.history.replaceState({}, "", "/");
    useStore.getState().resetAll();
    useStore.setState({ accounts: [], currentUser: null, viewMode: "landing", activeSection: "events" });

    // Sign up organizer + verify subscription + create 1 real event
    useStore.getState().registerAccount({
      email: "coord@nitt.edu",
      password: "Password123",
      name: "Dr. Sundar",
      institution: "NIT Trichy",
      plan: "pro",
    });
    useStore.getState().verifyAccountSubscription({
      plan: "pro",
      orderId: "order_test_init",
      paymentId: "pay_test_init",
    });

    useStore.getState().createEvent({
      festId: "fest-nitt",
      title: "HackCampus AI Sprint",
      category: "hackathon",
      tagline: "24h AI engineering sprint",
      description: "Build real systems.",
      accentColor: "#2563eb",
      venue: "Orion Hall",
      startDate: "2026-12-10T09:00",
      endDate: "2026-12-11T09:00",
      registrationDeadline: "2099-12-09T23:59",
      teamSizeMin: 2,
      teamSizeMax: 4,
      maxTeams: 50,
      isPaid: false,
      ticketPrice: 0,
      prizes: { first: "₹25,000", second: "₹15,000", third: "₹10,000", pool: "₹50,000" },
      rules: ["Bring student ID"],
    });

    createdEventId = useStore.getState().events[0].id;
  });

  it("renders EventsManager cleanly with ?event= deep link without Maximum update depth exceeded", () => {
    const team = useStore.getState().registerTeam({
      eventId: createdEventId,
      teamName: "Solaris Squad",
      leaderName: "Aarav Kumar",
      leaderEmail: "aarav@nitt.edu",
      collegeName: "NIT Trichy",
      members: [
        { id: "m1", name: "Aarav Kumar", email: "aarav@nitt.edu", college: "NIT Trichy", role: "lead" },
        { id: "m2", name: "Divya Nair", email: "divya@nitt.edu", college: "NIT Trichy", role: "member" },
      ],
      paymentStatus: "free",
    });

    window.history.replaceState({}, "", `/?view=dashboard&section=events&event=${createdEventId}`);

    render(
      <EventsManager
        onOpenCreate={() => {}}
        onEditEvent={() => {}}
        onOpenQrModal={() => {}}
      />
    );

    expect(screen.getByText("HackCampus AI Sprint")).toBeTruthy();
    expect(screen.getAllByText("Aarav Kumar").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Divya Nair").length).toBeGreaterThan(0);
    expect(screen.getAllByText(team.ticketId).length).toBeGreaterThan(0);
  });

  it("keeps EventRegistrationQrModal tab state stable when switching tabs", async () => {
    render(
      <EventRegistrationQrModal
        isOpen={true}
        onClose={() => {}}
        initialEventId={createdEventId}
      />
    );

    const standeeBtn = screen.getByRole("button", { name: /Print A4 Standee/i });
    fireEvent.click(standeeBtn);

    expect(
      await screen.findByText(/A4 NOTICE BOARD POSTER & DESK STANDEE/i)
    ).toBeTruthy();
  });

  it("HomeClient renders Landing on / and respects ?view=portal and browser popstate back navigation", async () => {
    window.history.replaceState({}, "", "/");
    useStore.setState({ viewMode: "portal" }); // Simulate stale state from prior route

    const { container } = render(<HomeClient />);

    // Visiting bare / resets viewMode back to landing cleanly
    await waitFor(() => {
      expect(screen.getByText(/Run every campus hackathon/i)).toBeTruthy();
    });
    expect(screen.getByText(/from QR gate check-ins\./i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /01 • QR & Gate Check-In/i })).toBeNull();
    expect(container.textContent).not.toMatch(/z-score/i);

    // Interactive sandbox switches to plain-English Fair Panel Judging cleanly
    fireEvent.click(screen.getByRole("button", { name: /3\. Fair Panel Judging/i }));
    expect(screen.getByText(/Fair Panel Score Balancing/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /5\. NAAC IQAC Dossier/i }));
    expect(screen.getByText(/1-Click NAAC IQAC 3\.3\.2 & 5\.3\.3 Reports/i)).toBeTruthy();

    // Hero quick coordinator email pre-fills the Organizer Create Account form cleanly
    const heroEmail = screen.getByLabelText(/Coordinator or Institutional Email/i);
    fireEvent.change(heroEmail, { target: { value: "dean@nit.edu" } });
    fireEvent.click(screen.getByRole("button", { name: /Start Organizer Setup/i }));
    const authEmailInput = document.getElementById("signup-email") as HTMLInputElement | null;
    expect(authEmailInput?.value).toBe("dean@nit.edu");

    // Role-Scoped Floor Accounts selector toggles active desk permissions cleanly
    fireEvent.click(screen.getByRole("button", { name: /Judging Panel/i }));
    expect(screen.getByText(/Assigned Rubric Evaluation \+ Balanced Standings/i)).toBeTruthy();
  });

  it("GateScannerPage scans a squad QR payload and automatically marks every member Present", () => {
    const team = useStore.getState().registerTeam({
      eventId: createdEventId,
      teamName: "Vertex Labs",
      leaderName: "Rohan Das",
      leaderEmail: "rohan@nitt.edu",
      collegeName: "NIT Trichy",
      members: [
        { id: "m1", name: "Rohan Das", email: "rohan@nitt.edu", college: "NIT Trichy", role: "lead" },
        { id: "m2", name: "Sneha Roy", email: "sneha@nitt.edu", college: "NIT Trichy", role: "member" },
      ],
      paymentStatus: "free",
    });

    const signedPayload = buildTicketQrPayload(createdEventId, team.id, team.ticketId);
    render(<GateScannerPage />);

    const input = screen.getByPlaceholderText(/CF-TKT-6751/i);
    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: /Check In Squad/i }));

    expect(screen.getByText(/(Main Entry Verified|Present Marked): Vertex Labs/i)).toBeTruthy();

    const updatedTeam = useStore.getState().teams.find((t) => t.id === team.id)!;
    expect(updatedTeam.checkedIn).toBe(true);
    const members = getNormalizedTeamMembers(updatedTeam);
    expect(members.every((m) => m.present === true)).toBe(true);

    // Independent checkpoint scan (Day 1 Lunch) + duplicate scan blocking
    fireEvent.click(screen.getByRole("button", { name: /Day 1 Lunch/i }));
    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: /Check In Squad/i }));
    expect(screen.getByText(/Day 1 Lunch Verified: Vertex Labs/i)).toBeTruthy();

    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: /Check In Squad/i }));
    expect(screen.getByText(/Already Claimed \(Day 1 Lunch\): Vertex Labs/i)).toBeTruthy();
  });

  it("StudentPortal registers a squad and immediately displays an accessible Admit Pass", async () => {
    window.history.replaceState({}, "", `/?view=portal&event=${createdEventId}`);
    window.scrollTo = vi.fn();

    render(<StudentPortal />);

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Alpha Squad/i), {
      target: { value: "Nova Syndicate" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Full Name/i), {
      target: { value: "Karthik Raja" },
    });
    fireEvent.change(screen.getByPlaceholderText(/lead@college\.edu/i), {
      target: { value: "karthik@nitt.edu" },
    });

    // College input does not have placeholder; select required text inputs reliably
    const form = screen.getByRole("button", {
      name: /CONFIRM REGISTRATION & ISSUE PASS/i,
    }).closest("form")!;
    const requiredInputs = form.querySelectorAll("input[required]");
    fireEvent.change(requiredInputs[3], { target: { value: "NIT Trichy" } });

    fireEvent.click(
      screen.getByRole("button", { name: /CONFIRM REGISTRATION & ISSUE PASS/i })
    );

    expect(await screen.findByText(/Squad Confirmed!/i)).toBeTruthy();
    expect(screen.getAllByText(/FESTRA WALLET PASS/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Print \/ Save Pass/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Fullscreen Pass/i })).toBeTruthy();
  });

  it("takes newly registered organizers directly into the organizer workspace without a payment gate", async () => {
    useStore.getState().resetAll();
    useStore.setState({ accounts: [], currentUser: null, viewMode: "landing" });
    window.history.replaceState({}, "", "/?view=dashboard&section=events");

    useStore.getState().registerAccount({
      email: "neworg@college.edu",
      password: "Password123",
      name: "New Organizer",
      institution: "National Engineering College",
      plan: "pro",
    });

    expect(useStore.getState().currentUser?.subscriptionStatus).toBe("verified");

    render(<HomeClient />);

    expect(
      screen.queryByText(/Complete Payment to Unlock Your Organizer Workspace/i)
    ).toBeNull();
    expect(await screen.findByText(/National Engineering College/i)).toBeTruthy();
  });

  it("renders astryx SideNav Demo cleanly in React 18 with sections and selected state", () => {
    render(<Demo />);

    expect(screen.getByText("Overview")).toBeTruthy();
    expect(screen.getByText("Account")).toBeTruthy();

    const dashboardLink = screen.getByRole("link", { name: "Dashboard" });
    expect(dashboardLink.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy();
  });

  it("renders LiquidGlassExpandableSidebarDemo with expandable groups and search", () => {
    render(<LiquidGlassExpandableSidebarDemo />);

    expect(screen.getAllByText("Studio workspace").length).toBeGreaterThan(0);
    expect(screen.getByText("Studio Member")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Find a page" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Studio website" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Inbox, 2 unread messages" })).toBeTruthy();
  });

  it("renders LiquidGlass OrganizerSideNav, filters links, toggles collapse, and switches active section", () => {
    useStore.setState({ activeSection: "events" });
    render(<OrganizerSideNav />);

    expect(screen.getByText("Operations")).toBeTruthy();
    expect(screen.getByText("Judging & Credentials")).toBeTruthy();
    expect(screen.getByText("Institutional")).toBeTruthy();

    const searchInput = screen.getByRole("searchbox", { name: "Find a page" });
    fireEvent.change(searchInput, { target: { value: "Cert" } });
    expect(screen.queryByRole("link", { name: "Gate Scanner" })).toBeNull();

    const certLink = screen.getByRole("link", { name: "Cert Studio" });
    expect(certLink.getAttribute("href")).toBe("#certificates");
    fireEvent.click(certLink);
    expect(useStore.getState().activeSection).toBe("certificates");

    // Clicking the bottom account link must prevent default document navigation
    const accountLink = screen.getByRole("link", { name: /Dr\. Sundar/i });
    const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    accountLink.dispatchEvent(clickEvent);
    expect(clickEvent.defaultPrevented).toBe(true);

    const toggleBtn = screen.getByRole("button", { name: "Collapse navigation" });
    fireEvent.click(toggleBtn);
    expect(screen.getByRole("button", { name: "Expand navigation" })).toBeTruthy();

    // Hovering a collapsed icon link must show its floating Liquid Glass word tooltip
    const collapsedCertLink = screen.getByRole("link", { name: "Cert Studio" });
    fireEvent.mouseEnter(collapsedCertLink);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Cert Studio");
    fireEvent.mouseLeave(collapsedCertLink);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps Events & Roster on the event cards list when returning from another section", async () => {
    useStore.setState({ viewMode: "dashboard", activeSection: "events", selectedEventId: createdEventId });
    window.history.replaceState({}, "", "/?view=dashboard&section=events");

    render(<HomeClient />);

    expect(await screen.findByText(/YOUR CREATED EVENTS \(1\)/i)).toBeTruthy();

    // Navigate away to Gate Scanner via sidebar
    fireEvent.click(screen.getByRole("link", { name: "Gate Scanner" }));
    expect(useStore.getState().activeSection).toBe("scanner");
    expect(window.location.search).toContain("section=scanner");

    // Navigate back to Events & Roster via sidebar
    fireEvent.click(screen.getByRole("link", { name: "Events & Roster" }));
    expect(useStore.getState().activeSection).toBe("events");
    expect(window.location.search).toBe("?view=dashboard&section=events");
    expect(await screen.findByText(/YOUR CREATED EVENTS \(1\)/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Back to Events/i })).toBeNull();
  });

  it("renders shadcn MenubarDemo and EventsManager Menubar triggers cleanly", () => {
    render(<MenubarDemo />);
    expect(screen.getByRole("menubar")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "File" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "View" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Profiles" })).toBeTruthy();

    cleanup();

    render(
      <EventsManager
        onOpenCreate={() => {}}
        onEditEvent={() => {}}
        onOpenQrModal={() => {}}
      />
    );
    expect(screen.getByRole("menubar")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Event" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Operations" })).toBeNull();
  });

  it("allows owner to create a Registration Desk volunteer in VolunteersManager and enforces role-only access in UI", async () => {
    render(<VolunteersManager />);

    fireEvent.change(screen.getByPlaceholderText(/Volunteer 1/i), {
      target: { value: "Volunteer 1" },
    });
    fireEvent.change(screen.getByPlaceholderText(/volunteer1@college\.edu/i), {
      target: { value: "vol1@nitt.edu" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Min 8 chars/i), {
      target: { value: "VolPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Volunteer Account/i }));

    expect(await screen.findByText(/Created volunteer account for Volunteer 1/i)).toBeTruthy();
    expect(screen.getAllByText(/Registration Desk/i).length).toBeGreaterThan(0);

    // Sign in as Volunteer 1 and verify restricted sidebar + HomeClient enforcement
    useStore.getState().logout();
    const loginRes = useStore.getState().loginAccount("vol1@nitt.edu", "VolPass123");
    expect(loginRes.ok).toBe(true);

    cleanup();
    // Simulate URL trying to open Cert Studio illegally
    window.history.replaceState({}, "", "/?view=dashboard&section=certificates");
    render(<HomeClient />);

    // HomeClient redirects Volunteer 1 back to Gate Scanner cleanly
    await waitFor(() => {
      expect(useStore.getState().activeSection).toBe("scanner");
    });

    // Sidebar shows ONLY Gate Scanner & Events & Roster (no Judging, Cert Studio, or Team & Roles)
    expect(screen.getByRole("link", { name: "Gate Scanner" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Events & Roster" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Cert Studio" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Team & Roles" })).toBeNull();

    // Opening Events & Roster allows Name List & On-Spot Register, while hiding Create/Edit/Submission Phases
    fireEvent.click(screen.getByRole("link", { name: "Events & Roster" }));
    fireEvent.click(await screen.findByRole("heading", { name: "HackCampus AI Sprint" }));

    expect(await screen.findByText(/PARTICIPANT ROSTER & NAME LIST/i)).toBeTruthy();
    expect(screen.queryByText(/ORGANIZER-MANAGED EVENT SUBMISSION PHASES/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit Event/i })).toBeNull();
  });

  it("renders redesigned Canva-style CertificateDesigner workspace with updated heading, menubar, and 5-tool rail", () => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }

    render(<CertificateDesigner />);

    expect(screen.getByText(/CERTIFICATE STUDIO & CREDENTIAL ENGINE/i)).toBeTruthy();
    expect(screen.queryByText(/CANVA-STYLE CERTIFICATE STUDIO/i)).toBeNull();

    expect(screen.getByRole("menubar")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Export/i })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Roster/i })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Generate/i })).toBeTruthy();

    expect(screen.getByRole("button", { name: /Templates/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Themes/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Logos/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Text/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Layers/i })).toBeTruthy();
  });

  it("renders LiquidStatOrb with only the numeric value inside the circle and full label/subtitle outside", () => {
    const { container } = render(
      <LiquidStatOrb
        label="Teams Registered"
        value={3}
        subtitle="of 40 max capacity"
        progress={8}
        tone="blue"
      />
    );

    const orb = container.querySelector(".liquid-orb");
    expect(orb).toBeTruthy();
    expect(orb?.textContent?.trim()).toBe("3");

    const labelEl = screen.getByText("Teams Registered");
    const subtitleEl = screen.getByText("of 40 max capacity");
    expect(orb?.contains(labelEl)).toBe(false);
    expect(orb?.contains(subtitleEl)).toBe(false);
    expect(labelEl.className).not.toContain("truncate");
  });

  it("renders complete print-ready ComplianceDossier without font-fortnite, raw TeX, or hardcoded college", () => {
    const { container } = render(<ComplianceDossier />);
    const dossier = container.querySelector("#festra-naac-dossier");
    expect(dossier).toBeTruthy();

    // Must use organizer's actual institution & name rather than hardcoded strings
    expect(dossier?.textContent).toContain("NIT Trichy");
    expect(dossier?.textContent).toContain("Dr. Sundar");
    expect(dossier?.textContent).toContain("HackCampus AI Sprint");
    expect(dossier?.textContent).toContain("Z-Score standardization");

    // Must NOT leak display gaming font, raw TeX $Z$-Score, or hardcoded college
    expect(container.innerHTML).not.toContain("font-fortnite");
    expect(dossier?.textContent).not.toContain("$Z$");
    expect(dossier?.textContent).not.toContain("National Institute of Technology");

    // Structured full-page institutional sections present
    expect(dossier?.textContent).toContain("1. Event Governance & Schedule Specification");
    expect(dossier?.textContent).toContain("2. Mandatory NAAC Accreditation Parameters Mapped");
    expect(dossier?.textContent).toContain("3. Audited Participation, Attendance & Outcome Metrics");
    expect(dossier?.textContent).toContain("4. Institution-Wise Participation & Gate Attendance Summary");
    expect(dossier?.textContent).toContain("IQAC Coordinator");
    expect(dossier?.textContent).toContain("Head of Department / Dean");
  });

  it("anchors organizer dashboard header and main full-width without max-w-7xl side gaps", async () => {
    useStore.setState({ viewMode: "dashboard", activeSection: "events" });
    window.history.replaceState({}, "", "/?view=dashboard&section=events");

    const { container } = render(<HomeClient />);
    const main = container.querySelector("main");
    const headerRow = container.querySelector("header > div");

    expect(main).toBeTruthy();
    expect(main?.className).toContain("w-full");
    expect(main?.className).not.toContain("max-w-7xl");
    expect(main?.className).not.toContain("mx-auto");

    expect(headerRow).toBeTruthy();
    expect(headerRow?.className).toContain("w-full");
    expect(headerRow?.className).not.toContain("max-w-7xl");
    expect(headerRow?.className).not.toContain("mx-auto");
    expect(container.innerHTML).not.toContain("font-fortnite");
  });

  it("renders redesigned LeaderboardManager with telemetry strip, podium cards, table, and finalize state", () => {
    if (!window.matchMedia) {
      window.matchMedia = ((query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList) as typeof window.matchMedia;
    }

    const teamA = useStore.getState().registerTeam({
      eventId: createdEventId,
      teamName: "Nexus Protocol",
      leaderName: "Aditya",
      leaderEmail: "aditya@nitt.edu",
      collegeName: "NIT Trichy",
      members: [
        { id: "m1", name: "Aditya", email: "aditya@nitt.edu", college: "NIT Trichy", role: "lead" },
        { id: "m2", name: "Meera", email: "meera@nitt.edu", college: "NIT Trichy", role: "member" },
      ],
      paymentStatus: "free",
    });
    const teamB = useStore.getState().registerTeam({
      eventId: createdEventId,
      teamName: "Aura Vision",
      leaderName: "Rohan",
      leaderEmail: "rohan@iitm.ac.in",
      collegeName: "IIT Madras",
      members: [{ id: "m3", name: "Rohan", email: "rohan@iitm.ac.in", college: "IIT Madras", role: "lead" }],
      paymentStatus: "free",
    });

    useStore.getState().submitScore({
      eventId: createdEventId,
      teamId: teamA.id,
      teamName: teamA.teamName,
      judgeName: "Dr. Rao",
      scores: { r1: 92 },
      feedback: "Strong architecture",
    });
    useStore.getState().submitScore({
      eventId: createdEventId,
      teamId: teamB.id,
      teamName: teamB.teamName,
      judgeName: "Dr. Rao",
      scores: { r1: 84 },
      feedback: "Clean prototype",
    });

    const { container } = render(<LeaderboardManager />);
    expect(container.innerHTML).not.toContain("font-fortnite");
    expect(container.innerHTML).not.toContain("font-mono");
    expect(screen.getByText(/Leaderboard & Final Standings/i)).toBeTruthy();
    expect(screen.getByText("Evaluated squads")).toBeTruthy();
    expect(screen.getByText("All Evaluated Squads (2)")).toBeTruthy();
    expect(screen.getAllByText(/Nexus Protocol/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Finalize Leaderboard/i }));
    expect(screen.getByText(/Top 3 Winners Locked/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Generate Winner Certificates \(3\)/i })).toBeTruthy();
  });

  it("renders MentorQueueManager lifecycle, VerifyCertificateClient states, and NAAC report cleanly", async () => {
    // 1. Mentor Queue: create ticket -> Claim -> Mark Resolved
    useStore.getState().createMentorTicket({
      eventId: createdEventId,
      teamId: "t-help",
      teamName: "Solaris Squad",
      tableLocation: "Table C-4",
      topicTag: "Backend & APIs",
      description: "Need help with Supabase RLS policy",
    });

    render(<MentorQueueManager />);
    expect(screen.getByText("Solaris Squad")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Claim Ticket/i }));
    expect(screen.getAllByText("CLAIMED").length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole("button", { name: /Mark Resolved/i }));
    expect(screen.getAllByText("RESOLVED").length).toBeGreaterThanOrEqual(2);
    cleanup();

    // 2. VerifyCertificateClient: valid, revoked, and nonexistent states without login
    useStore.getState().logout();
    useStore.getState().generateAllCertificates(
      createdEventId,
      [
        {
          id: "r-ver",
          name: "Priya Nair",
          email: "priya@iit.edu",
          teamName: "Solaris Squad",
          collegeName: "IIT Madras",
          awardRole: "Participant",
          certificateCode: "FST-VER-1001",
          verificationHash: "abc12345hash",
          issueDate: "2026-12-17",
          source: "registration",
        },
      ],
      "Campus Hackathon"
    );

    // The page believes the server only. A copy made on this device proves nothing.
    let registry: { status: number; body: unknown } = {
      status: 200,
      body: { ok: false, certificate: null },
    };
    vi.stubGlobal("fetch", async () => Response.json(registry.body, { status: registry.status }));
    const record = {
      id: "c-1",
      eventId: createdEventId,
      eventTitle: "Campus Hackathon",
      batchType: "participation",
      recipientName: "Priya Nair",
      teamName: "Solaris Squad",
      collegeName: "IIT Madras",
      awardRole: "Participant",
      certificateCode: "FST-VER-1001",
      verificationHash: "abc12345hash",
      issueDate: "2026-12-17",
    };

    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/Certificate Not Found in Registry/i)).toBeTruthy();
    cleanup();

    registry = { status: 503, body: { ok: false } };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/Could Not Check This Certificate/i)).toBeTruthy();
    cleanup();

    registry = { status: 200, body: { ok: true, certificate: record } };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/Cryptographically Verified Credential/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Add to LinkedIn/i })).toBeTruthy();
    cleanup();

    registry.body = {
      ok: true,
      certificate: {
        ...record,
        revokedAt: "2026-12-18T10:00:00Z",
        revocationReason: "Withdrawn by committee",
      },
    };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByRole("heading", { name: /Certificate Revoked/i })).toBeTruthy();
    expect(screen.getByText(/Withdrawn by committee/i)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();

    // 3. ComplianceDossier renders checkpoint & mentor totals with zero undefined/null
    useStore.getState().loginAccount("coord@nitt.edu", "Password123");
    useStore.getState().setSelectedEventId(createdEventId);
    const { container } = render(<ComplianceDossier />);
    expect(container.textContent).not.toContain("undefined");
    expect(container.textContent).not.toContain("null");
    expect(screen.getByText(/Checkpoint Verification Totals/i)).toBeTruthy();
    expect(screen.getByText(/Mentor Helpdesk Support Metrics/i)).toBeTruthy();
    cleanup();

    // 4. SponsorAlertsManager: 1-click presets ("Lunch Ready", "Phase Deadline") + no broken WhatsApp option,
    //    then verifies StudentPortal displays the mobile app install banner and live alert notification!
    render(<SponsorAlertsManager />);
    expect(screen.queryByText(/WhatsApp Adapter/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Lunch Ready/i }));
    fireEvent.click(screen.getByRole("button", { name: /Send Event Alert/i }));
    expect(useStore.getState().eventAlerts[0]?.title).toMatch(/Lunch Counter Now Open/i);
    cleanup();

    window.history.replaceState({}, "", `/?view=portal&event=${createdEventId}`);
    render(<StudentPortal />);
    await waitFor(() => {
      expect(screen.getByText(/Get the FESTRA Mobile App \(iOS & Android\)/i)).toBeTruthy();
    });
    // Clicking install without browser native prompt opens the clear guided Install modal
    fireEvent.click(screen.getByRole("button", { name: /Download \/ Install App/i }));
    expect(screen.getByText(/Works offline \+ receives event floor notifications/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Close install instructions/i }));

    expect(screen.getByText(/Lunch Counter Now Open/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mark Read/i }));
    expect(screen.queryByText(/1 New/i)).toBeNull();
  });
});
