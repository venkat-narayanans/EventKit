"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bell, CalendarDays, CircleUser, QrCode, ScanLine, Search, Ticket } from "lucide-react";
import { FestraMark, FestraWordmark } from "@/components/FestraMark";
import {
  fetchPortalEventsFromServer,
  fetchStudentWorkspaceFromServer,
  getMyTeams,
  useStore,
} from "@/lib/store";
import { ADMISSION_LABELS, admissionOf, isAdmitted } from "@/lib/eventStage";
import { pushAppUrl, type EventTab, type PortalTab } from "@/lib/navigation";
import { FROM_HOME } from "@/lib/portalScope";
import type { RegisteredTeam } from "@/types";
import { EventPage } from "./EventPage";
import { EventTicket, eventState } from "./EventTicket";
import { JoinSheet } from "./JoinSheet";
import { InstallCard, InstallSheet, useInstallApp } from "./InstallApp";
import { ParticipantAuthModal } from "./ParticipantAuthModal";
import { PayPanel } from "./PayPanel";
import { PassActions, PassCard, PassSheet } from "./PassCard";
import { AlertsPage, AlertToast, usePortalAlerts } from "./PortalAlerts";
import { StudentAccount } from "./StudentAccount";
import { ScanSheet } from "./ScanSheet";
import { Blank, formatDay, Notice, pbtn, pfield } from "./ui";

const PORTAL_TABS = ["events", "passes", "alerts", "account"] as const;
const EVENT_TABS = ["about", "register", "submit", "help"] as const;

const NAV: Array<{ id: PortalTab; label: string; icon: typeof Ticket }> = [
  { id: "events", label: "Events", icon: CalendarDays },
  { id: "passes", label: "Passes", icon: Ticket },
  { id: "alerts", label: "Alerts", icon: Bell },
  { id: "account", label: "Account", icon: CircleUser },
];

const isTest = () => typeof process !== "undefined" && Boolean(process.env?.VITEST);

function readLocation() {
  const p = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const tab = p.get("tab");
  return {
    // The home screen icon opens the list, for the college scanned last.
    eventId: p.get("from") === FROM_HOME ? null : p.get("event"),
    portalTab: PORTAL_TABS.find((t) => t === tab) || "events",
    // A link to a pass opens the squad's part of the event.
    eventTab: EVENT_TABS.find((t) => t === tab) || (p.get("pass") ? "register" : "about"),
  } as { eventId: string | null; portalTab: PortalTab; eventTab: EventTab };
}

export const StudentPortal: React.FC = () => {
  const {
    events,
    teams: allTeams,
    studentTeamIds,
    eventAlerts,
    currentParticipant,
    currentUser,
    logoutParticipant,
    portalOrg,
    portalStatus,
    setViewMode,
  } = useStore();
  const [place, setPlace] = useState(readLocation);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<"scan" | "login" | "signup" | null>(null);
  const [passTeam, setPassTeam] = useState<RegisteredTeam | null>(null);
  const [lostCode, setLostCode] = useState(false);
  const app = useInstallApp();
  // The code of an invite link, or "" to type one. Null while nobody is joining.
  const [join, setJoin] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("join")?.slice(0, 40) || null
  );

  // Never the whole roster: an organizer's data may be on this device too.
  const teams = useMemo(
    () => getMyTeams({ teams: allTeams, studentTeamIds, currentParticipant }),
    [allTeams, studentTeamIds, currentParticipant]
  );
  const orgEvents = useMemo(
    () => (portalOrg ? events.filter((e) => e.orgId === portalOrg.id) : []),
    [events, portalOrg]
  );
  const squadEventIds = useMemo(() => new Set(teams.map((t) => t.eventId)), [teams]);
  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const currentEvent = (place.eventId && eventById.get(place.eventId)) || null;

  const alerts = useMemo(() => {
    const visible = new Set([...orgEvents.map((e) => e.id), ...Array.from(squadEventIds)]);
    if (currentEvent) visible.add(currentEvent.id);
    return eventAlerts
      .filter((a) => visible.has(a.eventId))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [eventAlerts, orgEvents, squadEventIds, currentEvent]);
  const hasSquadHere = orgEvents.some((e) => squadEventIds.has(e.id));
  const alertState = usePortalAlerts(alerts, {
    orgId: hasSquadHere ? undefined : portalOrg?.id,
    eventIds: Array.from(squadEventIds),
  });

  const refresh = useCallback(async () => {
    await Promise.all([fetchPortalEventsFromServer(), fetchStudentWorkspaceFromServer()]);
  }, []);

  useEffect(() => {
    if (isTest()) return;
    void refresh();
    const refreshIfVisible = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(refreshIfVisible, 12_000);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (currentParticipant) void fetchStudentWorkspaceFromServer();
  }, [currentParticipant]);

  useEffect(() => {
    const onBack = () => {
      setPlace(readLocation());
      setPassTeam(null);
      if (!isTest()) void fetchPortalEventsFromServer();
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  // The address the home screen icon opens is only a starting point.
  useEffect(() => {
    if (portalStatus !== "ready" || !portalOrg) return;
    if (new URLSearchParams(window.location.search).get("from") === FROM_HOME) {
      pushAppUrl({ view: "portal", orgId: portalOrg.id, tab: place.portalTab }, true);
    }
  }, [portalStatus, portalOrg, place.portalTab]);

  // A code for a deleted event: say so, and go back to the college shown before.
  useEffect(() => {
    if (portalStatus !== "missing" || currentEvent) return;
    setLostCode(true);
    if (!portalOrg) return;
    pushAppUrl({ view: "portal" }, true);
    setPlace(readLocation());
    void fetchPortalEventsFromServer();
  }, [portalStatus, portalOrg, currentEvent]);

  const go = (target: { eventId?: string; tab?: PortalTab | EventTab; pass?: string }) => {
    pushAppUrl({
      view: "portal",
      eventId: target.eventId,
      orgId: portalOrg?.id,
      tab: target.tab,
      // The squad id, not the pass number: that is a secret, and addresses get shared.
      passTicketId: target.pass,
    });
    setPlace(readLocation());
    window.scrollTo?.({ top: 0 });
  };
  const goEventTab = (tab: EventTab) => {
    if (!currentEvent) return;
    pushAppUrl({ view: "portal", eventId: currentEvent.id, tab }, true);
    setPlace(readLocation());
    window.scrollTo?.({ top: 0 });
  };

  const sheets = (
    <>
      {(currentEvent || place.portalTab !== "alerts") && <AlertToast state={alertState} />}
      {passTeam && (
        <PassSheet
          // Read again from the list, so a confirmed payment shows at once.
          team={teams.find((t) => t.id === passTeam.id) || passTeam}
          event={eventById.get(passTeam.eventId)}
          onClose={() => setPassTeam(null)}
        />
      )}
      {join !== null && sheet === null && (
        <JoinSheet
          code={join}
          onClose={() => {
            setJoin(null);
            if (currentEvent) goEventTab(place.eventTab);
          }}
          onSignIn={() => setSheet("login")}
          onJoined={(eventId) => {
            setJoin(null);
            go({ eventId, tab: "register" });
          }}
        />
      )}
      {sheet === "scan" && <ScanSheet onClose={() => setSheet(null)} />}
      {(sheet === "login" || sheet === "signup") && (
        <ParticipantAuthModal isOpen onClose={() => setSheet(null)} defaultTab={sheet} />
      )}
      <InstallSheet app={app} isSignedIn={Boolean(currentParticipant)} />
    </>
  );

  if (currentEvent) {
    const squads = teams
      .filter((t) => t.eventId === currentEvent.id)
      .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt));
    return (
      <main className="min-h-dvh bg-white">
        {sheets}
        <EventPage
          key={currentEvent.id}
          event={currentEvent}
          orgName={currentEvent.orgId === portalOrg?.id ? portalOrg?.name || "" : ""}
          squads={squads}
          participant={currentParticipant}
          tab={place.eventTab}
          onTab={goEventTab}
          onBack={() => go({})}
          onSignIn={() => setSheet("login")}
          onJoin={() => setJoin("")}
          onRegistered={(id) => {
            pushAppUrl({ view: "portal", eventId: currentEvent.id, tab: "register", passTicketId: id }, true);
            setPlace(readLocation());
            window.scrollTo?.({ top: 0 });
          }}
          onShowPass={setPassTeam}
        />
      </main>
    );
  }

  const tab = place.portalTab;
  const isLoading = portalStatus === "loading" && orgEvents.length === 0;
  const q = query.trim().toLowerCase();
  const found = orgEvents
    .filter((e) => !q || [e.title, e.tagline, e.venue, e.category].some((v) => (v || "").toLowerCase().includes(q)))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const upcoming = found.filter((e) => !eventState(e).isOver);
  const finished = found.filter((e) => eventState(e).isOver);

  const heading = {
    events: portalOrg?.name || (portalOrg || isLoading ? "Events" : "Scan the event poster"),
    passes: "Passes",
    alerts: "Alerts",
    account: "Account",
  }[tab];
  const subheading =
    tab === "events" && portalOrg && !isLoading
      ? orgEvents.length === 1
        ? "1 event"
        : `${orgEvents.length} events`
      : null;

  const tickets = (list: typeof found) => (
    <div className="grid gap-3 md:grid-cols-2 md:gap-4">
      {list.map((ev) => (
        <EventTicket key={ev.id} event={ev} isRegistered={squadEventIds.has(ev.id)} onOpen={() => go({ eventId: ev.id })} />
      ))}
    </div>
  );

  const myPasses = [...teams].sort((a, b) => {
    const over = (t: RegisteredTeam) => {
      const ev = eventById.get(t.eventId);
      return ev && eventState(ev).isOver ? 1 : 0;
    };
    return (
      over(a) - over(b) ||
      (eventById.get(a.eventId)?.startDate || "").localeCompare(eventById.get(b.eventId)?.startDate || "")
    );
  });

  return (
    <main className="min-h-dvh bg-slate-50">
      {sheets}
      <header className="bg-amber-400 pt-[env(safe-area-inset-top)] print:hidden">
        <div className="mx-auto max-w-5xl px-4 pb-6 pt-3 sm:px-6">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <FestraWordmark />
            <nav aria-label="Student portal" className="hidden items-center gap-1 md:flex">
              {NAV.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={tab === id ? "page" : undefined}
                  onClick={() => go({ tab: id })}
                  className={`min-h-11 rounded-2xl px-4 text-base ${tab === id ? "bg-slate-900 font-semibold text-white" : "hover:bg-amber-300"}`}
                >
                  {label}
                  {id === "alerts" && alertState.unread > 0 && ` (${alertState.unread})`}
                </button>
              ))}
            </nav>
            {portalOrg && (
              <button
                type="button"
                onClick={() => setSheet("scan")}
                aria-label="Scan another poster"
                className="-mr-2 flex h-11 w-11 items-center justify-center rounded-2xl hover:bg-amber-300"
              >
                <ScanLine className="h-6 w-6" />
              </button>
            )}
          </div>
          <h1 className="type-display mt-5 text-[2.25rem] [overflow-wrap:anywhere] sm:text-5xl">{heading}</h1>
          {subheading && <p className="mt-2 text-base">{subheading}</p>}
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-5 px-4 pb-32 pt-5 sm:px-6 md:pb-16">
        {tab === "events" && (
          <>
            {lostCode && (
              <Notice>That code belongs to an event that is no longer listed. Ask the organiser for a new one.</Notice>
            )}
            {isLoading ? (
              <div role="status" aria-label="Loading events" className="grid gap-3 md:grid-cols-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-[8.5rem] animate-pulse rounded-3xl bg-slate-200" />
                ))}
              </div>
            ) : !portalOrg ? (
              <div className="mx-auto max-w-md space-y-6 pt-2 text-center">
                <div className="relative mx-auto flex h-52 w-52 items-center justify-center" aria-hidden="true">
                  {["left-0 top-0 border-l-4 border-t-4", "right-0 top-0 border-r-4 border-t-4", "bottom-0 left-0 border-b-4 border-l-4", "bottom-0 right-0 border-b-4 border-r-4"].map((c) => (
                    <span key={c} className={`absolute h-12 w-12 border-slate-900 ${c}`} />
                  ))}
                  <QrCode className="h-32 w-32 text-slate-900" strokeWidth={1.25} />
                </div>
                {portalStatus === "failed" ? (
                  <Notice>Feztra cannot be reached. Check your internet and try again.</Notice>
                ) : (
                  <p className="text-base text-slate-700">
                    The code on a poster opens that college&apos;s events. You can also open the link the organiser sent you.
                  </p>
                )}
                <button type="button" onClick={() => setSheet("scan")} className={`${pbtn.primary} w-full`}>
                  <ScanLine className="h-5 w-5" />
                  Scan a poster
                </button>
              </div>
            ) : (
              <>
                {orgEvents.length > 5 && (
                  <label className="relative block">
                    <span className="sr-only">Search events</span>
                    <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-500" />
                    <input type="search" placeholder="Search events" value={query} onChange={(e) => setQuery(e.target.value)} className={`${pfield} !mt-0 !pl-11`} />
                  </label>
                )}
                {upcoming.length > 0 && tickets(upcoming)}
                {finished.length > 0 && (
                  <section className="space-y-3 pt-3">
                    <h2 className="text-lg font-semibold">Finished</h2>
                    {tickets(finished)}
                  </section>
                )}
                {found.length === 0 && (
                  <Blank
                    title={q ? "No event matches" : "No events right now"}
                    text={q ? "Try a shorter word." : "New events by this organiser appear here."}
                  />
                )}
                <InstallCard app={app} />
              </>
            )}
          </>
        )}

        {tab === "passes" && (
          <div className="mx-auto max-w-md space-y-4">
            {myPasses.length === 0 ? (
              <Blank title="No passes yet" text="Register for an event and its QR pass is kept here.">
                <button type="button" onClick={() => go({})} className={pbtn.primary}>
                  See events
                </button>
                {!currentParticipant && (
                  <button type="button" onClick={() => setSheet("login")} className={pbtn.secondary}>
                    Log in to find my passes
                  </button>
                )}
              </Blank>
            ) : (
              <>
                {myPasses.length === 1 ? (
                  <>
                    <PayPanel team={myPasses[0]} event={eventById.get(myPasses[0].eventId)} />
                    <PassCard team={myPasses[0]} event={eventById.get(myPasses[0].eventId)} />
                    <PassActions team={myPasses[0]} />
                  </>
                ) : (
                  myPasses.map((t) => {
                    const ev = eventById.get(t.eventId);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setPassTeam(t)}
                        className="flex w-full items-center gap-4 rounded-3xl border border-slate-300 bg-white p-4 text-left transition-transform duration-100 active:scale-[0.985]"
                      >
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-400">
                          <QrCode className="h-8 w-8" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-lg font-semibold">{ev?.title || t.teamName}</span>
                          <span className="block truncate text-sm text-slate-600">
                            {ev ? `${t.teamName}, ${formatDay(ev.startDate)}` : t.ticketId}
                          </span>
                          {!isAdmitted(t) && <span className="text-sm font-semibold text-amber-700">{ADMISSION_LABELS[admissionOf(t)]}</span>}
                          {isAdmitted(t) && t.paymentStatus === "pending" && <span className="text-sm font-semibold text-amber-700">Payment pending</span>}
                        </span>
                      </button>
                    );
                  })
                )}
                <InstallCard app={app} />
              </>
            )}
          </div>
        )}

        {tab === "alerts" && (
          <AlertsPage
            state={alertState}
            events={events}
            needsInstall={Boolean(app.env?.isIos && !app.env.isStandalone)}
            onInstall={() => void app.install()}
          />
        )}

        {tab === "account" && (
          <div className="mx-auto max-w-md space-y-5">
            {currentParticipant ? (
              <StudentAccount account={currentParticipant} onLogOut={logoutParticipant} />
            ) : (
              <section className="rounded-3xl border border-slate-200 bg-white p-5">
                <h2 className="text-xl font-semibold">Student account</h2>
                <p className="mt-1 text-base text-slate-600">Log in on any phone and your passes are there.</p>
                <div className="mt-4 grid gap-3">
                  <button type="button" onClick={() => setSheet("signup")} className={pbtn.primary}>
                    Create account
                  </button>
                  <button type="button" onClick={() => setSheet("login")} className={pbtn.secondary}>
                    Log in
                  </button>
                </div>
              </section>
            )}
            <section className="rounded-3xl border border-slate-200 bg-white p-5">
              <h2 className="text-xl font-semibold">{portalOrg ? portalOrg.name || "Your events" : "No college yet"}</h2>
              <p className="mt-1 text-base text-slate-600">
                {portalOrg ? "To see another college's events, scan its poster." : "Scan an event poster to see that college's events."}
              </p>
              <button type="button" onClick={() => setSheet("scan")} className={`${pbtn.secondary} mt-4 w-full`}>
                <ScanLine className="h-5 w-5" />
                Scan a poster
              </button>
            </section>
            <InstallCard app={app} always />
            <div className="flex flex-wrap justify-center gap-x-6 text-base text-slate-700">
              {currentUser && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("dashboard");
                    pushAppUrl({ view: "dashboard", section: "events" });
                  }}
                  className="min-h-11 font-semibold text-blue-700"
                >
                  Organiser dashboard
                </button>
              )}
              {[
                ["/contact", "Contact"],
                ["/privacy", "Privacy"],
                ["/terms", "Terms"],
              ].map(([href, label]) => (
                <Link key={href} href={href} className="inline-flex min-h-11 items-center">
                  {label}
                </Link>
              ))}
            </div>
            <FestraMark className="mx-auto h-8 w-8" />
          </div>
        )}
      </div>

      <nav
        aria-label="Student portal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4">
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => go({ tab: id })}
                className={`flex h-[4.25rem] flex-col items-center justify-center gap-1 text-[0.8125rem] ${active ? "font-semibold text-slate-900" : "text-slate-600"}`}
              >
                <span className={`relative flex h-8 w-14 items-center justify-center rounded-full ${active ? "bg-amber-400" : ""}`}>
                  <Icon className="h-[1.375rem] w-[1.375rem]" />
                  {id === "alerts" && alertState.unread > 0 && (
                    <span className="absolute left-8 top-0 min-w-[1.125rem] rounded-full bg-rose-600 px-1 text-center text-[0.6875rem] font-semibold leading-[1.125rem] text-white">
                      {alertState.unread > 9 ? "9+" : alertState.unread}
                    </span>
                  )}
                </span>
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </main>
  );
};
