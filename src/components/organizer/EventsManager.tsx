"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Notice } from "@/components/portal/ui";
import { admissionOf, EVENT_STAGES, isAdmitted } from "@/lib/eventStage";
import { askServer, useStore, getOrganizerEvents, getNormalizedTeamMembers } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { feeOf, mayEnter } from "@/lib/teamFee";
import { Event, type PaymentCheck } from "@/types";
import { OnSpotRegistrationModal } from "./OnSpotRegistrationModal";
import { EventPhasesEditor } from "./EventPhasesEditor";
import { CheckpointManagerPanel } from "./CheckpointManagerPanel";
import { ArrivalMap } from "./ArrivalMap";
import { Ask } from "./Ask";
import { CouponsPanel } from "./CouponsPanel";
import { SquadDecision, SquadFacts, StageBar } from "./SquadDecision";
import { carryOver, eventCountdown, EventStub } from "./eventLook";
import { OPEN_SQUAD, takeWaitingSquad } from "./QuickFind";
import { Avatar, Bar, btn, Count, Empty, field, PageHeader, PresentButton, Ring, Tabs, Tick } from "./ui";
import { ChevronLeft, ChevronDown, Pencil, Plus, QrCode, ScanLine, Search, Trash2 } from "lucide-react";

type EventTab = "people" | "squads" | "coupons" | "checkpoints" | "phases";

interface EventsManagerProps {
  onOpenCreate: () => void;
  onEditEvent: (event: Event) => void;
  onOpenQrModal?: (eventId?: string) => void;
}

/** What the last statement said about a squad's payment. */
const CHECK_NOTES: Record<PaymentCheck["result"], string> = {
  not_found: "Not in your statement",
  amount: "The amount in your statement is different",
  taken: "This is another squad's payment",
  too_old: "Paid before the squad registered",
  returned: "The money was sent back",
};

export const EventsManager: React.FC<EventsManagerProps> = ({
  onOpenCreate,
  onEditEvent,
  onOpenQrModal,
}) => {
  const {
    events,
    setSelectedEventId,
    setActiveSection,
    deleteEvent,
    teams,
    coupons,
    toggleCheckIn,
    setPaymentStatus,
    toggleMemberPresence,
    currentUser,
  } = useStore();

  const myEvents = useMemo(
    () => getOrganizerEvents(events, currentUser),
    [events, currentUser]
  );
  const stationRole = loadLocalStationState().role;
  const canManageEvents = hasPermission(currentUser, "manage_events", stationRole);
  const canOnSpotRegister = hasPermission(currentUser, "on_spot_register", stationRole);
  const canViewNameList = hasPermission(currentUser, "name_list", stationRole);
  const canGateScan = hasPermission(currentUser, "gate_scanner", stationRole);

  // Level 1 (null) = list of organizer's events; Level 2 (eventId) = analytics & teams for clicked event
  const [openedEventId, setOpenedEventId] = useState<string | null>(null);
  // Level 3 (teamId) = expanded teammate details for clicked team
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [tab, setTab] = useState<EventTab>("people");
  const [attendanceFilter, setAttendanceFilter] = useState<"all" | "present" | "absent">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [isOnSpotModalOpen, setIsOnSpotModalOpen] = useState(false);
  const [asking, setAsking] = useState<Omit<React.ComponentProps<typeof Ask>, "onClose"> | null>(null);

  const openedEvent = openedEventId
    ? myEvents.find((e) => e.id === openedEventId) || null
    : null;

  const syncOpenedEventFromUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const eventParam = p.get("event");
    if (eventParam) {
      const storeState = useStore.getState();
      const owned = getOrganizerEvents(storeState.events, storeState.currentUser);
      if (owned.some((e) => e.id === eventParam)) {
        setOpenedEventId((prev) => (prev === eventParam ? prev : eventParam));
        if (storeState.selectedEventId !== eventParam) {
          setSelectedEventId(eventParam);
        }
      }
    } else {
      setOpenedEventId((prev) => (prev === null ? prev : null));
    }
  }, [setSelectedEventId]);

  useEffect(() => {
    syncOpenedEventFromUrl();
    const handleReset = () => {
      setOpenedEventId(null);
      setSelectedTeamId(null);
      setSearchTerm("");
    };
    window.addEventListener("popstate", syncOpenedEventFromUrl);
    window.addEventListener("festra-events-reset", handleReset);
    return () => {
      window.removeEventListener("popstate", syncOpenedEventFromUrl);
      window.removeEventListener("festra-events-reset", handleReset);
    };
  }, [syncOpenedEventFromUrl]);

  const showSquad = useCallback((teamId: string) => {
    setTab("squads");
    setSearchTerm("");
    setSelectedTeamId(teamId);
    window.setTimeout(() => document.getElementById(`squad-${teamId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
  }, []);

  // A squad chosen in the finder opens here, whether or not this page was already on screen.
  useEffect(() => {
    const openWaiting = () => {
      const teamId = takeWaitingSquad();
      if (teamId) showSquad(teamId);
    };
    openWaiting();
    window.addEventListener(OPEN_SQUAD, openWaiting);
    return () => window.removeEventListener(OPEN_SQUAD, openWaiting);
  }, [showSquad]);

  const handleOpenEvent = (eventId: string) => {
    setOpenedEventId(eventId);
    setSelectedEventId(eventId);
    setSelectedTeamId(null);
    setSearchTerm("");
    setTab("people");
    pushAppUrl({ view: "dashboard", section: "events", eventId });
  };

  const openScanner = (eventId: string) => {
    setSelectedEventId(eventId);
    setActiveSection("scanner");
    pushAppUrl({ view: "dashboard", section: "scanner", eventId });
  };

  const handleBackToEvents = () => {
    setOpenedEventId(null);
    setSelectedTeamId(null);
    setSearchTerm("");
    pushAppUrl({ view: "dashboard", section: "events" });
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString("en-IN", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return iso;
    }
  };

  const getTeamMembers = getNormalizedTeamMembers;

  // =========================================================================
  // LEVEL 1: ORGANIZER'S CREATED EVENTS LIST (NO ANALYTICS UNTIL CLICKED)
  // =========================================================================
  if (!openedEvent) {
    return (
      <div className="space-y-8">
        <PageHeader
          title="Events"
          text={myEvents.length > 0 ? "Open an event to see who registered and who has arrived." : undefined}
        >
          {canManageEvents && myEvents.length > 0 && (
            <button type="button" onClick={onOpenCreate} className={btn.brand}>
              <Plus className="h-4 w-4" />
              Create event
            </button>
          )}
        </PageHeader>

        {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
        {myEvents.some((e) => e.isHidden) && (
          <Notice>Your account is waiting for approval. You can prepare everything now. Students see your events once a Feztra admin has approved you.</Notice>
        )}

        {myEvents.length === 0 ? (
          <Empty
            title="No events yet"
            text={
              canManageEvents
                ? "Create one, then share its QR code so squads can register."
                : "Your organiser has not given you an event yet."
            }
          >
            {canManageEvents && (
              <button type="button" onClick={onOpenCreate} className={btn.brand}>
                Create event
              </button>
            )}
          </Empty>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {myEvents.map((ev) => {
              // Cancelled and declined squads take no place, but they keep the event from being deleted.
              const own = teams.filter((t) => t.eventId === ev.id);
              const squads = own.length;
              const placed = own.filter(isAdmitted).length;
              return (
                <li key={ev.id} className="ws-panel ws-ticket group relative flex min-h-40">
                  <EventStub event={ev} all={myEvents} className="w-[5.5rem] sm:w-28" />
                  <div className="flex min-w-0 flex-1 flex-col p-4 pl-5 sm:p-5 sm:pl-6">
                    <p className="text-sm font-semibold text-blue-600">
                      {eventCountdown(ev)}
                      {ev.stage && ev.stage !== "registration_open" && <span className="font-normal text-slate-600">, {EVENT_STAGES[ev.stage].label.toLowerCase()}</span>}
                    </p>
                    <h2 className="mt-0.5 text-xl font-semibold leading-snug">
                      {/* The link covers the whole ticket. The buttons sit above it. */}
                      <button
                        type="button"
                        onClick={() => carryOver(() => handleOpenEvent(ev.id))}
                        className="text-left after:absolute after:inset-0 after:rounded-2xl"
                      >
                        {ev.title}
                      </button>
                    </h2>
                    <p className="truncate text-sm text-slate-600">{ev.venue}</p>
                    <div className="mt-auto flex items-end gap-3 pt-4">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm tabular-nums text-slate-900">
                          <span className="font-semibold">{placed}</span>{" "}
                          <span className="text-slate-600">of {ev.maxTeams} squads</span>
                        </p>
                        <Bar part={placed} whole={ev.maxTeams} className="mt-2 h-2" />
                      </div>
                      {canManageEvents && (
                        <div className="relative z-10 -mb-1.5 -mr-1.5 flex shrink-0">
                          {onOpenQrModal && (
                            <button
                              type="button"
                              onClick={() => onOpenQrModal(ev.id)}
                              aria-label={`Registration QR for ${ev.title}`}
                              title="Registration QR"
                              className={btn.icon}
                            >
                              <QrCode className="h-[18px] w-[18px]" strokeWidth={1.75} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditEvent(ev)}
                            aria-label={`Edit ${ev.title}`}
                            title="Edit"
                            className={btn.icon}
                          >
                            <Pencil className="h-[18px] w-[18px]" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setAsking({
                              title: squads > 0 ? "Archive this event?" : "Delete this event?",
                              text: squads > 0
                                ? `${ev.title} disappears from the student portal. Its ${squads} squads, payments and certificates stay, and you can bring it back by changing its stage.`
                                : `${ev.title} has no squads. Deleting it cannot be undone.`,
                              button: squads > 0 ? "Archive event" : "Delete event",
                              run: async () => {
                                if (squads > 0) return askServer({ action: "setEventStage", eventId: ev.id, stage: "archived" });
                                deleteEvent(ev.id);
                                return { ok: true };
                              },
                            })}
                            aria-label={`${squads > 0 ? "Archive" : "Delete"} ${ev.title}`}
                            title={squads > 0 ? "Archive" : "Delete"}
                            className={`${btn.icon} hover:bg-rose-50 hover:text-rose-700`}
                          >
                            <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  // =========================================================================
  // LEVEL 2 & LEVEL 3: SELECTED EVENT ANALYTICS + REGISTERED TEAMS + TEAMMATES
  // =========================================================================
  const eventTeams = teams.filter((t) => t.eventId === openedEvent.id);
  /** Squads that paid a UPI ID and wait for someone to find the money. */
  const toCheck = eventTeams.filter((t) => t.paymentStatus === "pending" && t.utrNumber);
  const inLine = eventTeams.filter((t) => !t.cancelledAt && (t.admission === "waiting" || t.admission === "waitlisted"));
  /** Squads with a place. The others are listed under Squads only, and nobody expects them at the gate. */
  const placedTeams = eventTeams.filter(isAdmitted);
  const checkedInCount = placedTeams.filter((t) => t.checkedIn).length;
  const allParticipantRows = placedTeams.flatMap((team) =>
    getTeamMembers(team).map((member) => ({
      team,
      member,
    }))
  );
  const totalParticipants = allParticipantRows.length;
  const presentParticipantsCount = allParticipantRows.filter(
    (row) => Boolean(row.member.present)
  ).length;
  const turnoutPercent =
    totalParticipants > 0
      ? Math.round((presentParticipantsCount / totalParticipants) * 100)
      : placedTeams.length > 0
      ? Math.round((checkedInCount / placedTeams.length) * 100)
      : 0;

  const filteredTeams = eventTeams.filter((t) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const memberMatch = getTeamMembers(t).some(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.college.toLowerCase().includes(q)
    );
    return (
      t.teamName.toLowerCase().includes(q) ||
      t.leaderName.toLowerCase().includes(q) ||
      t.collegeName.toLowerCase().includes(q) ||
      t.ticketId.toLowerCase().includes(q) ||
      Boolean(t.utrNumber?.toLowerCase().includes(q)) ||
      memberMatch
    );
  });

  const filteredParticipantRows = allParticipantRows.filter(({ team, member }) => {
    if (attendanceFilter === "present" && !member.present) return false;
    if (attendanceFilter === "absent" && member.present) return false;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      member.name.toLowerCase().includes(q) ||
      member.email.toLowerCase().includes(q) ||
      (member.college || team.collegeName).toLowerCase().includes(q) ||
      team.teamName.toLowerCase().includes(q) ||
      team.ticketId.toLowerCase().includes(q)
    );
  });

  const absentCount = totalParticipants - presentParticipantsCount;
  const canSeeCheckpoints = canManageEvents || canGateScan;
  const tabs: Array<{ id: EventTab; label: string; count?: number }> = [
    ...(canViewNameList
      ? [
          { id: "people" as const, label: "People", count: totalParticipants },
          { id: "squads" as const, label: "Squads", count: eventTeams.length },
        ]
      : []),
    ...(canManageEvents && openedEvent.isPaid
      ? [{ id: "coupons" as const, label: "Coupons", count: coupons.filter((c) => c.eventId === openedEvent.id).length }]
      : []),
    ...(canSeeCheckpoints ? [{ id: "checkpoints" as const, label: "Check-in points" }] : []),
    ...(canManageEvents
      ? [{ id: "phases" as const, label: "Submission phases", count: openedEvent.phases?.length ?? 0 }]
      : []),
  ];
  const shownTab = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;

  const urgency = (t: (typeof eventTeams)[number]) => (inLine.includes(t) ? 2 : toCheck.includes(t) ? 1 : t.cancelledAt || t.admission === "declined" ? -1 : 0);

  const nothingRegistered = (
    <Empty title="Nobody has registered yet" text="Share the registration QR code, or add people who walk in.">
      {canManageEvents && onOpenQrModal && (
        <button type="button" onClick={() => onOpenQrModal(openedEvent.id)} className={btn.primary}>
          Share the registration QR
        </button>
      )}
      {canOnSpotRegister && (
        <button type="button" onClick={() => setIsOnSpotModalOpen(true)} className={btn.secondary}>
          Add a walk-in
        </button>
      )}
    </Empty>
  );

  const search = (
    <label className="relative block w-full sm:w-72">
      <span className="sr-only">Search people or squads</span>
      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
      <input
        type="search"
        placeholder="Search people or squads"
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        className={`${field} pl-9`}
      />
    </label>
  );

  return (
    <div className="space-y-8">
      <div>
        <button
          type="button"
          onClick={() => carryOver(handleBackToEvents)}
          className="group mb-3 inline-flex min-h-9 items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
        >
          <ChevronLeft className="h-4 w-4 transition-transform duration-150 ease-out group-hover:-translate-x-0.5" />
          All events
        </button>
        <div className="ws-panel flex">
          <EventStub event={openedEvent} all={myEvents} className="w-[5.5rem] sm:w-28" />
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-5 p-4 pl-5 sm:p-6 sm:pl-7 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-blue-600">{eventCountdown(openedEvent)}</p>
              <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.03em]">{openedEvent.title}</h1>
              <p className="mt-1 text-sm text-slate-600">
                {openedEvent.venue}, {formatDate(openedEvent.startDate)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-[27rem] lg:justify-end">
              {canManageEvents && (
                <button type="button" onClick={() => onEditEvent(openedEvent)} className={btn.quiet}>
                  Edit
                </button>
              )}
              {canManageEvents && onOpenQrModal && (
                <button type="button" onClick={() => onOpenQrModal(openedEvent.id)} className={btn.quiet}>
                  Registration QR
                </button>
              )}
              {canOnSpotRegister && (
                <button type="button" onClick={() => setIsOnSpotModalOpen(true)} className={btn.secondary}>
                  Add a walk-in
                </button>
              )}
              {canGateScan && (
                <button type="button" onClick={() => openScanner(openedEvent.id)} className={btn.brand}>
                  <ScanLine className="h-4 w-4" strokeWidth={2} />
                  Open scanner
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {totalParticipants > 0 && (
        <section aria-label="Arrivals" className="ws-panel flex flex-col gap-7 p-5 sm:flex-row sm:p-7 lg:gap-10">
          <div className="flex shrink-0 items-center gap-6 sm:flex-col sm:items-start xl:flex-row xl:items-center xl:gap-8">
            <Ring part={presentParticipantsCount} whole={totalParticipants} size="h-32 w-32 sm:h-40 sm:w-40">
              <span className="text-4xl font-semibold leading-none tracking-[-0.04em]">
                <Count id={`${openedEvent.id}/turnout`} value={turnoutPercent} />%
              </span>
              <span className="mt-1 text-sm text-slate-600">arrived</span>
            </Ring>
            <dl className="space-y-3 text-sm text-slate-600">
              {[
                { label: "people here", value: presentParticipantsCount, of: totalParticipants },
                { label: "squads checked in", value: checkedInCount, of: placedTeams.length },
                { label: "squads registered", value: placedTeams.length, of: openedEvent.maxTeams },
              ].map((row) => (
                <div key={row.label} className="flex flex-col-reverse">
                  <dt>{row.label}</dt>
                  <dd>
                    <span className="text-xl font-semibold tracking-[-0.02em] text-slate-900">
                      <Count id={`${openedEvent.id}/${row.label}`} value={row.value} />
                    </span>{" "}
                    of {row.of}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <ArrivalMap
            squads={placedTeams.map((t) => ({
              id: t.id,
              name: canViewNameList ? t.teamName : "Squad",
              members: getTeamMembers(t).map((m) => ({ id: m.id, present: Boolean(m.present) })),
            }))}
            onOpen={(id) => canViewNameList && showSquad(id)}
          />
        </section>
      )}

      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
      {openedEvent.pausedAt && (
        <Notice tone="bad">A Feztra admin paused registration for this event.{openedEvent.pauseReason && ` Reason: ${openedEvent.pauseReason}`}</Notice>
      )}
      {canManageEvents && <StageBar event={openedEvent} />}
      {inLine.length > 0 && (canManageEvents || canOnSpotRegister) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-amber-900">
          <p className="font-semibold">
            {inLine.length === 1 ? "1 squad waits" : `${inLine.length} squads wait`} for your answer.
          </p>
          <button type="button" onClick={() => showSquad(inLine[0].id)} className={btn.secondary}>See squads</button>
        </div>
      )}

      {toCheck.length > 0 && (canManageEvents || canOnSpotRegister) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-5 py-4 text-amber-900">
          <p className="font-semibold">
            {toCheck.length === 1 ? "1 squad says it has paid." : `${toCheck.length} squads say they have paid.`} They cannot check in until the payment is confirmed.
          </p>
          <div className="flex flex-wrap gap-2">
            {currentUser?.accountRole !== "volunteer" && (
              <button
                type="button"
                onClick={() => {
                  setActiveSection("payments");
                  pushAppUrl({ view: "dashboard", section: "payments" });
                }}
                className={btn.secondary}
              >
                Confirm with a statement
              </button>
            )}
            <button type="button" onClick={() => showSquad(toCheck[0].id)} className={btn.quiet}>
              Check one by one
            </button>
          </div>
        </div>
      )}

      {tabs.length > 1 && shownTab && <Tabs label="Event details" value={shownTab} onChange={setTab} items={tabs} />}

      {shownTab === "coupons" && <CouponsPanel event={openedEvent} />}
      {shownTab === "phases" && <EventPhasesEditor event={openedEvent} />}
      {shownTab === "checkpoints" && (
        <CheckpointManagerPanel eventId={openedEvent.id} canEdit={canManageEvents} />
      )}

      {shownTab === "people" &&
        (totalParticipants === 0 ? (
          nothingRegistered
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {search}
              <Tabs
                label="Show"
                value={attendanceFilter}
                onChange={setAttendanceFilter}
                items={[
                  { id: "all", label: "Everyone" },
                  { id: "present", label: "Here", count: presentParticipantsCount },
                  { id: "absent", label: "Not here", count: absentCount },
                ]}
              />
            </div>

            {filteredParticipantRows.length === 0 ? (
              <Empty title="No one matches" text="Try another name, or show everyone." />
            ) : (
              <div className="ws-panel overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="hidden text-slate-600 md:table-header-group">
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th scope="col" className="py-2.5 pl-5 pr-4 font-normal">Name</th>
                    <th scope="col" className="px-4 py-2.5 font-normal">Squad</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal lg:table-cell">College</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal xl:table-cell">Pass number</th>
                    <th scope="col" className="py-2.5 pl-4 pr-5 text-right font-normal">Attendance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredParticipantRows.map(({ team, member }) => (
                    <tr key={`${team.id}-${member.id}`} className="transition-colors duration-100 hover:bg-slate-50">
                      <td className="max-w-0 py-3 pl-4 pr-3 sm:pl-5 md:max-w-[17rem]">
                        <div className="flex items-center gap-3">
                          <Avatar name={member.name} className="hidden h-9 w-9 text-xs sm:inline-flex" />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">{member.name}</div>
                            <div className="truncate text-slate-600">{member.email}</div>
                            <div className="truncate text-slate-600 md:hidden">
                              {team.teamName}
                              {member.role === "lead" && ", team lead"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3.5 md:table-cell">
                        <div className="text-slate-900">{team.teamName}</div>
                        {member.role === "lead" && <div className="text-slate-600">Team lead</div>}
                      </td>
                      <td className="hidden px-4 py-3.5 text-slate-700 lg:table-cell">
                        {member.college || team.collegeName}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3.5 tabular-nums text-slate-700 xl:table-cell">{team.ticketId}</td>
                      <td className="w-px py-3 pr-4 text-right sm:pr-5 md:pl-4">
                        <PresentButton
                          present={Boolean(member.present)}
                          isUnpaid={!mayEnter(team)}
                          name={member.name}
                          onToggle={() => toggleMemberPresence(team.id, member.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        ))}

      {shownTab === "squads" &&
        (eventTeams.length === 0 ? (
          nothingRegistered
        ) : (
          <div className="space-y-4">
            {search}
            {filteredTeams.length === 0 ? (
              <Empty title="No squads match" text="Try another name." />
            ) : (
              <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
                {[...filteredTeams].sort((a, b) => urgency(b) - urgency(a)).map((team) => {
                  const members = getTeamMembers(team);
                  const presentInSquad = members.filter((m) => Boolean(m.present)).length;
                  const isExpanded = selectedTeamId === team.id;
                  return (
                    <li key={team.id} id={`squad-${team.id}`} className={isExpanded ? "bg-slate-50" : ""}>
                      <div className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-100 hover:bg-slate-50 sm:px-5 md:flex-row md:items-center md:justify-between">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setSelectedTeamId(isExpanded ? null : team.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${
                              isExpanded ? "" : "-rotate-90"
                            }`}
                          />
                          <Avatar name={team.teamName} className="h-10 w-10 text-sm" />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-900">{team.teamName}</span>
                            <span className="block truncate text-sm text-slate-600">
                              {team.leaderName}, {team.collegeName}
                            </span>
                          </span>
                        </button>
                        <div className="flex flex-wrap items-center gap-2 pl-7 md:pl-0">
                          <span className="mr-2 w-24 text-sm tabular-nums text-slate-700">
                            {presentInSquad} of {members.length} here
                            <Bar part={presentInSquad} whole={members.length} tone="bg-emerald-500" className="mt-1.5 h-1.5" />
                          </span>
                          {team.paymentStatus === "verified" && isAdmitted(team) && (canManageEvents || canOnSpotRegister) && (
                            <button type="button" onClick={() => setPaymentStatus(team.id, "pending")} className={btn.quiet}>
                              Undo payment
                            </button>
                          )}
                          {(mayEnter(team) || team.checkedIn) && <button
                            type="button"
                            aria-pressed={team.checkedIn}
                            onClick={() => toggleCheckIn(team.id)}
                            className={
                              team.checkedIn
                                ? "ws-press inline-flex min-h-10 min-w-[7.75rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-100 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-200"
                                : `${btn.secondary} min-w-[7.75rem]`
                            }
                          >
                            {team.checkedIn && <Tick />}
                            {team.checkedIn ? "Checked in" : "Check in"}
                          </button>}
                        </div>
                      </div>

                      {admissionOf(team) !== "approved" && (
                        <SquadDecision team={team} canDecide={canManageEvents || canOnSpotRegister} />
                      )}
                      {team.paymentStatus === "pending" && isAdmitted(team) && (
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-3.5 pl-11 sm:px-5 sm:pl-12">
                          <p className="text-sm text-amber-800 [overflow-wrap:anywhere]">
                            {team.utrNumber ? (
                              <>
                                Says it paid ₹{team.feeDue ?? feeOf(team, openedEvent)}
                                {team.paidTo && ` to ${team.paidTo}`}, UPI reference{" "}
                                <span className="font-semibold tabular-nums">{team.utrNumber}</span>
                                {team.paymentCheck && `. ${CHECK_NOTES[team.paymentCheck.result]}`}
                              </>
                            ) : (
                              "Has not paid yet"
                            )}
                          </p>
                          {(canManageEvents || canOnSpotRegister) && (
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => setPaymentStatus(team.id, "verified")} className={btn.secondary}>
                                Confirm payment
                              </button>
                              {team.utrNumber && (
                                <button type="button" onClick={() => setPaymentStatus(team.id, "not_received")} className={btn.quiet}>
                                  Not received
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {isExpanded && (
                        <div className="ws-open px-4 pb-5 sm:px-5 sm:pl-12">
                          <p className="text-sm text-slate-600">
                            Pass number <span className="tabular-nums text-slate-900">{team.ticketId}</span>
                            {team.paidOnline && ". Paid online"}
                            {team.paymentConfirmed &&
                              `. Payment confirmed ${team.paymentConfirmed.by === "statement" ? "from the statement" : `by ${team.paymentConfirmed.name || "the desk"}`}`}
                            {team.paymentStatus !== "pending" && team.utrNumber && (
                              <>
                                . UPI reference <span className="tabular-nums text-slate-900">{team.utrNumber}</span>
                                {team.paidTo && ` to ${team.paidTo}`}
                              </>
                            )}
                          </p>
                          <SquadFacts team={team} event={openedEvent} />
                          <ul className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white px-4">
                            {members.map((member, idx) => (
                              <li key={member.id || idx} className="flex items-center justify-between gap-3 py-3 text-sm">
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">
                                    {member.name}
                                    {member.role === "lead" && (
                                      <span className="font-normal text-slate-600"> (team lead)</span>
                                    )}
                                  </p>
                                  <a href={`mailto:${member.email}`} className="block truncate text-slate-600 hover:underline">
                                    {member.email}
                                  </a>
                                </div>
                                <PresentButton
                                  present={Boolean(member.present)}
                                  isUnpaid={!mayEnter(team)}
                                  name={member.name}
                                  onToggle={() => toggleMemberPresence(team.id, member.id)}
                                />
                              </li>
                            ))}
                          </ul>
                          {isAdmitted(team) && (canManageEvents || canOnSpotRegister) && (
                            <button
                              type="button"
                              className={`${btn.quiet} mt-3 text-rose-700`}
                              onClick={() => setAsking({
                                title: "Cancel this registration?",
                                text: `${team.teamName} loses its place and its pass stops working.${team.paymentStatus === "verified" ? " It has paid, so write down a refund under Payments afterwards." : ""}`,
                                button: "Cancel registration",
                                reason: "Reason, sent to the squad",
                                run: (reason) => askServer({ action: "cancelRegistration", teamId: team.id, reason }),
                              })}
                            >
                              Cancel registration
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}

      {tabs.length === 0 && canOnSpotRegister && (
        <Empty title="Walk-ins" text={`Register squads who arrive without a pass for ${openedEvent.title}.`}>
          <button type="button" onClick={() => setIsOnSpotModalOpen(true)} className={btn.primary}>
            Add a walk-in
          </button>
        </Empty>
      )}
      {canOnSpotRegister && (
        <OnSpotRegistrationModal
          isOpen={isOnSpotModalOpen}
          onClose={() => setIsOnSpotModalOpen(false)}
          event={openedEvent}
        />
      )}
    </div>
  );
};
