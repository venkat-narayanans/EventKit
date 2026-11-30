import { describe, it, expect } from "vitest";
import { parseAppLocation, buildAppUrl } from "../navigation";

describe("App URL Routing & Navigation", () => {
  it("resolves bare root / strictly to landing so stale portal sessions never lock localhost:3000", () => {
    expect(parseAppLocation("/", "")).toEqual({
      viewMode: "landing",
      activeSection: "events",
      eventId: undefined,
    });
  });

  it("parses student portal catalog, event details, and pass URLs", () => {
    expect(parseAppLocation("/", "?view=portal")).toEqual({
      viewMode: "portal",
      activeSection: "events",
      eventId: undefined,
      passTicketId: undefined,
    });

    expect(
      parseAppLocation("/", "?view=portal&event=evt-1&pass=CF-TKT-6751")
    ).toEqual({
      viewMode: "portal",
      activeSection: "events",
      eventId: "evt-1",
      passTicketId: "CF-TKT-6751",
    });

    expect(parseAppLocation("/portal", "")).toEqual({
      viewMode: "portal",
      activeSection: "events",
      eventId: undefined,
      passTicketId: undefined,
    });
  });

  it("parses organizer dashboard sections and mobile gate scanner URLs", () => {
    expect(parseAppLocation("/scanner", "")).toEqual({
      viewMode: "dashboard",
      activeSection: "scanner",
      eventId: undefined,
    });

    expect(parseAppLocation("/", "?view=dashboard&section=scanner&event=evt-9")).toEqual({
      viewMode: "dashboard",
      activeSection: "scanner",
      eventId: "evt-9",
    });

    expect(parseAppLocation("/", "?view=dashboard&section=certificates")).toEqual({
      viewMode: "dashboard",
      activeSection: "certificates",
      eventId: undefined,
    });
  });

  it("builds canonical URLs for landing, portal, admit pass, and organizer sections", () => {
    expect(buildAppUrl({ view: "landing" })).toBe("/");
    expect(buildAppUrl({ view: "portal" })).toBe("/?view=portal");
    expect(
      buildAppUrl({ view: "portal", eventId: "evt-1", passTicketId: "CF-TKT-1234" })
    ).toBe("/?view=portal&event=evt-1&pass=CF-TKT-1234");
    expect(
      buildAppUrl({ view: "dashboard", section: "scanner", eventId: "evt-1" })
    ).toBe("/?view=dashboard&section=scanner&event=evt-1");
  });
});
