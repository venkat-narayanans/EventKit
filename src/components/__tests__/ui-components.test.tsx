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
      startDate: "2099-12-10T09:00",
      endDate: "2099-12-11T09:00",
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

    const standeeBtn = screen.getByRole("button", { name: "A4 poster" });
    fireEvent.click(standeeBtn);

    expect(
      await screen.findByText(/Print it for notice boards/i)
    ).toBeTruthy();

    // The poster is printed in any year, so the brand line must not carry one.
    const poster = document.getElementById("festra-printable-poster");
    expect(poster?.textContent).toContain("FEZTRA");
    expect(poster?.textContent).not.toMatch(/FEZTRA\s*20\d\d/);
  });

  it("HomeClient renders Landing on / and respects ?view=portal and browser popstate back navigation", async () => {
    window.history.replaceState({}, "", "/");
    useStore.setState({ viewMode: "portal" }); // Simulate stale state from prior route

    const { container } = render(<HomeClient />);

    // Visiting bare / resets viewMode back to landing cleanly
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: /One pass runs the whole fest/i })).toBeTruthy();
    });
    expect(container.textContent).not.toMatch(/z-score/i);

    // The sample pass accepts a desk once and refuses the second scan, like the product
    fireEvent.click(screen.getByRole("button", { name: "Lunch" }));
    expect(screen.getByText(/Lunch given to the squad/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lunch" }));
    expect(screen.getByText(/Already used at lunch/i)).toBeTruthy();

    // The hero email fills in the organizer sign-up form
    const heroEmail = screen.getByLabelText(/Coordinator or institutional email/i);
    fireEvent.change(heroEmail, { target: { value: "dean@nit.edu" } });
    fireEvent.click(screen.getByRole("button", { name: /Set up an event/i }));
    const authEmailInput = document.getElementById("signup-email") as HTMLInputElement | null;
    expect(authEmailInput?.value).toBe("dean@nit.edu");

    // The volunteer table is built from the real role presets
    expect(screen.getAllByText("Judge").length).toBeGreaterThan(0);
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

    const input = screen.getByPlaceholderText(/CF-TKT-/i);
    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));

    expect(screen.getByRole("status").textContent).toMatch(/Vertex Labs.*Checked in at Main Entry/i);

    const updatedTeam = useStore.getState().teams.find((t) => t.id === team.id)!;
    expect(updatedTeam.checkedIn).toBe(true);
    const members = getNormalizedTeamMembers(updatedTeam);
    expect(members.every((m) => m.present === true)).toBe(true);

    // Independent checkpoint scan (Day 1 Lunch) + duplicate scan blocking
    fireEvent.click(screen.getByRole("button", { name: /Day 1 Lunch/i }));
    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(screen.getByRole("status").textContent).toMatch(/Vertex Labs.*Checked in at Day 1 Lunch/i);

    fireEvent.change(input, { target: { value: signedPayload } });
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(screen.getByRole("status").textContent).toMatch(/Vertex Labs, already scanned.*Day 1 Lunch/i);
  });

  it("StudentPortal registers a squad and immediately displays an accessible Admit Pass", async () => {
    window.history.replaceState({}, "", `/?view=portal&event=${createdEventId}`);
    window.scrollTo = vi.fn();

    render(<StudentPortal />);
    fireEvent.click(screen.getByRole("button", { name: "Register" }));

    fireEvent.change(screen.getByPlaceholderText(/Team Kaveri/i), {
      target: { value: "Nova Syndicate" },
    });
    fireEvent.change(screen.getByPlaceholderText("Your name"), {
      target: { value: "Karthik Raja" },
    });
    fireEvent.change(screen.getByPlaceholderText(/lead@college\.edu/i), {
      target: { value: "karthik@nitt.edu" },
    });

    // College input does not have placeholder; select required text inputs reliably
    const form = screen.getByRole("button", {
      name: /Register and get pass/i,
    }).closest("form")!;
    const requiredInputs = form.querySelectorAll("input[required]");
    fireEvent.change(requiredInputs[3], { target: { value: "NIT Trichy" } });
    fireEvent.change(screen.getByLabelText("Teammate 2 name"), { target: { value: "Meera S" } });

    fireEvent.click(
      screen.getByRole("button", { name: /Register and get pass/i })
    );

    expect(await screen.findByText(/Your squad is registered/i)).toBeTruthy();
    expect(screen.getAllByText(/Feztra admit pass/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Print or save/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Full screen/i })).toBeTruthy();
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

  it("renders OrganizerSideNav groups and switches the active section without leaving the page", () => {
    useStore.setState({ activeSection: "events" });
    render(<OrganizerSideNav onOpenCreateEvent={() => {}} onOpenQrModal={() => {}} />);

    expect(screen.getByText("On the day")).toBeTruthy();
    expect(screen.getByText("Judging and after")).toBeTruthy();
    expect(screen.getByText("People and money")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Events" }).getAttribute("aria-current")).toBe("page");

    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    fireEvent(screen.getByRole("link", { name: "Certificates" }), click);
    expect(click.defaultPrevented).toBe(true);
    expect(useStore.getState().activeSection).toBe("certificates");
    expect(screen.getByRole("link", { name: "Certificates" }).getAttribute("aria-current")).toBe("page");
  });

  it("keeps Events & Roster on the event cards list when returning from another section", async () => {
    useStore.setState({ viewMode: "dashboard", activeSection: "events", selectedEventId: createdEventId });
    window.history.replaceState({}, "", "/?view=dashboard&section=events");

    render(<HomeClient />);

    expect(await screen.findByRole("heading", { level: 1, name: "Events" })).toBeTruthy();

    // Navigate away to Gate Scanner via sidebar
    fireEvent.click(screen.getAllByRole("link", { name: "Check-in" })[0]);
    expect(useStore.getState().activeSection).toBe("scanner");
    expect(window.location.search).toContain("section=scanner");

    // Navigate back to Events & Roster via sidebar
    fireEvent.click(screen.getAllByRole("link", { name: "Events" })[0]);
    expect(useStore.getState().activeSection).toBe("events");
    expect(window.location.search).toBe("?view=dashboard&section=events");
    expect(await screen.findByRole("heading", { level: 1, name: "Events" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /All events/i })).toBeNull();
  });

  it("renders shadcn MenubarDemo cleanly", () => {
    render(<MenubarDemo />);
    expect(screen.getByRole("menubar")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "File" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "View" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Profiles" })).toBeTruthy();
  });

  it("allows owner to create a Registration Desk volunteer in VolunteersManager and enforces role-only access in UI", async () => {
    render(<VolunteersManager />);
    fireEvent.click(screen.getByRole("button", { name: "Add volunteer" }));

    fireEvent.change(screen.getByPlaceholderText(/Priya Nair/i), {
      target: { value: "Volunteer 1" },
    });
    fireEvent.change(screen.getByPlaceholderText(/volunteer1@college\.edu/i), {
      target: { value: "vol1@nitt.edu" },
    });
    fireEvent.change(screen.getByPlaceholderText(/At least 8 characters/i), {
      target: { value: "VolPass123" },
    });
    const addButtons = screen.getAllByRole("button", { name: "Add volunteer" });
    fireEvent.click(addButtons[addButtons.length - 1]);

    expect(await screen.findByText(/Volunteer 1 can sign in now/i)).toBeTruthy();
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
    expect(screen.getAllByRole("link", { name: "Check-in" })[0]).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Events" })[0]).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Certificates" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Volunteers" })).toBeNull();

    // Opening Events & Roster allows Name List & On-Spot Register, while hiding Create/Edit/Submission Phases
    fireEvent.click(screen.getAllByRole("link", { name: "Events" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "HackCampus AI Sprint" }));

    expect(await screen.findByRole("button", { name: /^People/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add a walk-in" })[0]).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Submission phases/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("renders redesigned Canva-style CertificateDesigner workspace with direct actions and a 5-tool rail", () => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }

    render(<CertificateDesigner />);

    expect(screen.getByText(/Design one certificate/i)).toBeTruthy();
    expect(screen.queryByText(/CANVA-STYLE CERTIFICATE STUDIO/i)).toBeNull();

    expect(screen.getByRole("button", { name: /Download PNG/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "People" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Make \d+ certificates/i })).toBeTruthy();

    expect(screen.getByRole("button", { name: /Templates/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Themes/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Logos/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Text/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Layers/i })).toBeTruthy();
  });

  it("renders complete print-ready ComplianceDossier without font-fortnite, raw TeX, or hardcoded college", () => {
    const { container } = render(<ComplianceDossier />);
    const dossier = container.querySelector("#festra-naac-dossier");
    expect(dossier).toBeTruthy();

    // Must use organizer's actual institution & name rather than hardcoded strings
    expect(dossier?.textContent).toContain("NIT Trichy");
    expect(dossier?.textContent).toContain("Dr. Sundar");
    expect(dossier?.textContent).toContain("HackCampus AI Sprint");
    expect(dossier?.textContent).toContain("Balanced scores adjust for judges");

    // Must NOT leak display gaming font, raw TeX $Z$-Score, or hardcoded college
    expect(container.innerHTML).not.toContain("font-fortnite");
    expect(dossier?.textContent).not.toContain("$Z$");
    expect(dossier?.textContent).not.toContain("National Institute of Technology");

    // Structured full-page institutional sections present
    expect(dossier?.textContent).toContain("1. Event details");
    expect(dossier?.textContent).toContain("2. NAAC criteria covered");
    expect(dossier?.textContent).toContain("3. Participation and attendance");
    expect(dossier?.textContent).toContain("4. Participation by college");
    expect(dossier?.textContent).toContain("IQAC Coordinator");
    expect(dossier?.textContent).toContain("Head of Department / Dean");
  });

  it("gives the organizer workspace the full width and its own sidebar", async () => {
    useStore.setState({ viewMode: "dashboard", activeSection: "events" });
    window.history.replaceState({}, "", "/?view=dashboard&section=events");

    const { container } = render(<HomeClient />);
    const main = container.querySelector("main");
    expect(main?.className).toContain("w-full");
    expect(main?.className).not.toContain("max-w-7xl");
    expect(screen.getAllByRole("navigation", { name: "Workspace pages" }).length).toBeGreaterThan(0);
    expect(container.innerHTML).not.toContain("font-fortnite");
  });

  it("renders redesigned LeaderboardManager with a ranked table and a final state", async () => {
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
    expect(screen.getByRole("heading", { level: 1, name: "Results" })).toBeTruthy();
    expect(container.querySelectorAll("tbody tr").length).toBe(2);
    expect(screen.getAllByText(/Nexus Protocol/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Make results final" }));
    expect(screen.queryByText(/students cannot see them yet/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Make final", hidden: true }));
    expect(await screen.findByText("Results are final, students cannot see them yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Make winner certificates" })).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "I can help" }));
    // The card moves from one column to the next.
    const column = (title: string) =>
      screen.getAllByRole("heading", { level: 2 }).find((h) => h.textContent?.startsWith(title))?.closest("section")?.textContent;
    await waitFor(() => expect(column("Waiting")).not.toContain("Solaris Squad"));
    expect(column("Being helped")).toContain("Solaris Squad");
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(column("Being helped")).not.toContain("Solaris Squad"));
    expect(column("Done")).toContain("Solaris Squad");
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
      certificateCode: "FST-VER-1001",
      name: "Priya Nair",
      event: "Campus Hackathon",
      role: "Participant",
      date: "2026-12-17",
      type: "participation",
      isRevoked: false,
    };

    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/No certificate with that number/i)).toBeTruthy();
    cleanup();

    registry = { status: 503, body: { ok: false } };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/could not be checked/i)).toBeTruthy();
    cleanup();

    registry = { status: 200, body: { ok: true, certificate: record } };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByText(/Genuine certificate/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Add to LinkedIn/i })).toBeTruthy();
    cleanup();

    registry.body = {
      ok: true,
      certificate: {
        ...record,
        isRevoked: true,
      },
    };
    render(<VerifyCertificateClient code="FST-VER-1001" />);
    expect(await screen.findByRole("heading", { name: /certificate was withdrawn/i })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();

    // 3. ComplianceDossier renders checkpoint & mentor totals with zero undefined/null
    useStore.getState().loginAccount("coord@nitt.edu", "Password123");
    useStore.getState().setSelectedEventId(createdEventId);
    const { container } = render(<ComplianceDossier />);
    expect(container.textContent).not.toContain("undefined");
    expect(container.textContent).not.toContain("null");
    expect(screen.getByText(/^Check-in points$/i)).toBeTruthy();
    expect(screen.getByText(/^Mentor help$/i)).toBeTruthy();
    cleanup();

    // 4. SponsorAlertsManager: 1-click presets ("Lunch Ready", "Phase Deadline") + no broken WhatsApp option,
    //    then verifies StudentPortal displays the mobile app install banner and live alert notification!
    render(<SponsorAlertsManager />);
    expect(screen.queryByText(/WhatsApp Adapter/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lunch is ready" }));
    fireEvent.click(screen.getByRole("button", { name: "Send alert" }));
    expect(useStore.getState().eventAlerts[0]?.title).toMatch(/Lunch is ready/i);
    cleanup();

    window.history.replaceState({}, "", `/?view=portal&event=${createdEventId}`);
    window.scrollTo = vi.fn();
    render(<StudentPortal />);
    // The unread count shows on the way to the list, then the alert itself
    fireEvent.click(screen.getByRole("button", { name: /Events|NIT Trichy/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^Account/ })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Keep your pass on your phone/i)).toBeTruthy();
    });
    // Clicking install without browser native prompt opens the clear guided Install modal
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(screen.getByText("Add to Home screen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close install feztra" }));

    window.history.replaceState({}, "", `/?view=portal&event=${createdEventId}`);
    useStore.setState((s) => ({
      portalOrg: { id: "org-1", name: "NIT Trichy" },
      events: s.events.map((e) => ({ ...e, orgId: "org-1" })),
    }));
    fireEvent.click(screen.getAllByRole("button", { name: /^Alerts/ })[0]);
    expect(screen.getByText(/Lunch is ready/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mark read/i }));
    expect(screen.queryByText(/1 New/i)).toBeNull();
  });
});
