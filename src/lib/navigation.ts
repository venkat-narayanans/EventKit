export type AppViewMode = "landing" | "portal" | "dashboard";
export type OrganizerSection =
  | "events"
  | "scanner"
  | "submissions"
  | "mentors"
  | "judging"
  | "leaderboard"
  | "certificates"
  | "compliance"
  | "sponsors"
  | "volunteers";

const VALID_SECTIONS = new Set<OrganizerSection>([
  "events",
  "scanner",
  "submissions",
  "mentors",
  "judging",
  "leaderboard",
  "certificates",
  "compliance",
  "sponsors",
  "volunteers",
]);

export interface AppLocationState {
  viewMode: AppViewMode;
  activeSection: OrganizerSection;
  eventId?: string;
  passTicketId?: string;
}

export function parseAppLocation(
  pathname: string,
  search: string,
  initialView?: string,
  initialEventId?: string
): AppLocationState {
  const params = new URLSearchParams(search);
  const viewParam = params.get("view") || initialView || undefined;
  const sectionParam = params.get("section") || undefined;
  const eventId = params.get("event") || initialEventId || undefined;
  const passTicketId = params.get("pass") || undefined;
  const path = pathname.toLowerCase();

  if (viewParam === "portal" || path === "/portal") {
    return {
      viewMode: "portal",
      activeSection: "events",
      eventId,
      passTicketId,
    };
  }

  if (viewParam === "scanner" || path === "/scanner") {
    return {
      viewMode: "dashboard",
      activeSection: "scanner",
      eventId,
    };
  }

  if (
    viewParam === "dashboard" ||
    path === "/dashboard" ||
    path === "/workspace" ||
    path === "/organizer"
  ) {
    const resolvedSection: OrganizerSection =
      sectionParam && VALID_SECTIONS.has(sectionParam as OrganizerSection)
        ? (sectionParam as OrganizerSection)
        : "events";
    return {
      viewMode: "dashboard",
      activeSection: resolvedSection,
      eventId,
    };
  }

  return {
    viewMode: "landing",
    activeSection: "events",
    eventId,
  };
}

export function buildAppUrl(target: {
  view: AppViewMode;
  section?: OrganizerSection;
  eventId?: string | null;
  passTicketId?: string | null;
}): string {
  if (target.view === "landing") {
    return "/";
  }

  const params = new URLSearchParams();
  params.set("view", target.view);

  if (target.view === "dashboard" && target.section) {
    params.set("section", target.section);
  }
  if (target.eventId) {
    params.set("event", target.eventId);
  }
  if (target.view === "portal" && target.passTicketId) {
    params.set("pass", target.passTicketId);
  }

  return `/?${params.toString()}`;
}

export function pushAppUrl(
  target: {
    view: AppViewMode;
    section?: OrganizerSection;
    eventId?: string | null;
    passTicketId?: string | null;
  },
  replace: boolean = false
): void {
  if (typeof window === "undefined") return;
  const nextUrl = buildAppUrl(target);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (currentUrl === nextUrl) return;

  if (replace) {
    window.history.replaceState({}, "", nextUrl);
  } else {
    window.history.pushState({}, "", nextUrl);
  }
}
