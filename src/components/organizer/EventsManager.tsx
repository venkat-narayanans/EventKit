"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useStore, getOrganizerEvents, getNormalizedTeamMembers } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { Event } from "@/types";
import { OnSpotRegistrationModal } from "./OnSpotRegistrationModal";
import { EventPhasesEditor } from "./EventPhasesEditor";
import { CheckpointManagerPanel } from "./CheckpointManagerPanel";
import { btn, Empty, field, Figures, PageHeader, PresentButton, Tabs } from "./ui";
import { ChevronLeft, ChevronDown, Pencil, Plus, QrCode, Search, Trash2 } from "lucide-react";

type EventTab = "people" | "squads" | "checkpoints" | "phases";

interface EventsManagerProps {
  onOpenCreate: () => void;
  onEditEvent: (event: Event) => void;
  onOpenQrModal?: (eventId?: string) => void;
}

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
            <button type="button" onClick={onOpenCreate} className={btn.primary}>
              <Plus className="h-4 w-4" />
              Create event
            </button>
          )}
        </PageHeader>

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
              <button type="button" onClick={onOpenCreate} className={btn.primary}>
                Create event
              </button>
            )}
          </Empty>
        ) : (
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {myEvents.map((ev) => {
              const squads = teams.filter((t) => t.eventId === ev.id).length;
              const start = new Date(ev.startDate);
              const dated = !Number.isNaN(start.getTime());
              return (
                <li key={ev.id} className="group relative flex items-center gap-4 py-5 sm:gap-6">
                  <div className="w-12 shrink-0 text-center" aria-hidden="true">
                    <div className="text-xs text-slate-600">
                      {dated ? start.toLocaleDateString("en-IN", { month: "short" }) : "Date"}
                    </div>
                    <div className="text-2xl font-semibold leading-tight tabular-nums tracking-[-0.03em]">
                      {dated ? start.getDate() : "?"}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-semibold leading-snug">
                      {/* The link covers the whole row. The buttons sit above it. */}
                      <button
                        type="button"
                        onClick={() => handleOpenEvent(ev.id)}
                        className="text-left after:absolute after:inset-0 group-hover:text-blue-600"
                      >
                        {ev.title}
                      </button>
                    </h2>
                    <p className="mt-0.5 truncate text-sm text-slate-600">
                      {ev.venue}, {formatDate(ev.startDate)}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 md:hidden">
                      {squads} of {ev.maxTeams} squads
                    </p>
                  </div>
                  <div className="hidden w-40 shrink-0 md:block">
                    <p className="text-sm tabular-nums text-slate-900">
                      {squads} <span className="text-slate-600">of {ev.maxTeams} squads</span>
                    </p>
                    <div className="mt-2 h-1 rounded-full bg-slate-200" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${ev.maxTeams > 0 ? Math.min(100, (squads / ev.maxTeams) * 100) : 0}%` }}
                      />
                    </div>
                  </div>
                  {canManageEvents && (
                    <div className="relative z-10 flex shrink-0 flex-col sm:flex-row">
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
                      {events.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete "${ev.title}"?`)) deleteEvent(ev.id);
                          }}
                          aria-label={`Delete ${ev.title}`}
                          title="Delete"
                          className={`${btn.icon} hover:bg-rose-50 hover:text-rose-700`}
                        >
                          <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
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
    );
  }

  // =========================================================================
  // LEVEL 2 & LEVEL 3: SELECTED EVENT ANALYTICS + REGISTERED TEAMS + TEAMMATES
  // =========================================================================
  const eventTeams = teams.filter((t) => t.eventId === openedEvent.id);
  const checkedInCount = eventTeams.filter((t) => t.checkedIn).length;
  const allParticipantRows = eventTeams.flatMap((team) =>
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
      : eventTeams.length > 0
      ? Math.round((checkedInCount / eventTeams.length) * 100)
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
    ...(canSeeCheckpoints ? [{ id: "checkpoints" as const, label: "Check-in points" }] : []),
    ...(canManageEvents
      ? [{ id: "phases" as const, label: "Submission phases", count: openedEvent.phases?.length ?? 0 }]
      : []),
  ];
  const shownTab = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;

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
          onClick={handleBackToEvents}
          className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
        >
          <ChevronLeft className="h-4 w-4" />
          All events
        </button>
        <PageHeader
          title={openedEvent.title}
          text={`${openedEvent.venue}, ${formatDate(openedEvent.startDate)}`}
        >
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
            <button type="button" onClick={() => openScanner(openedEvent.id)} className={btn.primary}>
              Open scanner
            </button>
          )}
        </PageHeader>
      </div>

      <Figures
        items={[
          { label: "Squads registered", value: eventTeams.length, note: `of ${openedEvent.maxTeams}` },
          { label: "Squads checked in", value: checkedInCount, note: `of ${eventTeams.length}` },
          { label: "People present", value: presentParticipantsCount, note: `of ${totalParticipants}` },
          { label: "Turnout", value: `${turnoutPercent}%` },
        ]}
      />

      {tabs.length > 1 && shownTab && <Tabs label="Event details" value={shownTab} onChange={setTab} items={tabs} />}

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
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Show
                <select
                  value={attendanceFilter}
                  onChange={(e) => setAttendanceFilter(e.target.value as typeof attendanceFilter)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                >
                  <option value="all">Everyone ({totalParticipants})</option>
                  <option value="present">Present ({presentParticipantsCount})</option>
                  <option value="absent">Not arrived ({absentCount})</option>
                </select>
              </label>
            </div>

            {filteredParticipantRows.length === 0 ? (
              <Empty title="No one matches" text="Try another name, or show everyone." />
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="hidden text-slate-600 md:table-header-group">
                  <tr className="border-b border-slate-200">
                    <th scope="col" className="py-2.5 pr-4 font-normal">Name</th>
                    <th scope="col" className="px-4 py-2.5 font-normal">Squad</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal lg:table-cell">College</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-normal xl:table-cell">Pass number</th>
                    <th scope="col" className="py-2.5 pl-4 text-right font-normal">Attendance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredParticipantRows.map(({ team, member }) => (
                    <tr key={`${team.id}-${member.id}`}>
                      <td className="max-w-0 py-3.5 pr-4 md:max-w-[16rem]">
                        <div className="truncate font-semibold text-slate-900">{member.name}</div>
                        <div className="truncate text-slate-600">{member.email}</div>
                        <div className="truncate text-slate-600 md:hidden">
                          {team.teamName}
                          {member.role === "lead" && ", team lead"}
                        </div>
                      </td>
                      <td className="hidden px-4 py-3.5 md:table-cell">
                        <div className="text-slate-900">{team.teamName}</div>
                        {member.role === "lead" && <div className="text-slate-600">Team lead</div>}
                      </td>
                      <td className="hidden px-4 py-3.5 text-slate-700 lg:table-cell">
                        {member.college || team.collegeName}
                      </td>
                      <td className="hidden px-4 py-3.5 tabular-nums text-slate-700 xl:table-cell">{team.ticketId}</td>
                      <td className="w-px py-3.5 text-right md:pl-4">
                        <PresentButton
                          present={Boolean(member.present)}
                          name={member.name}
                          onToggle={() => toggleMemberPresence(team.id, member.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {filteredTeams.map((team) => {
                  const members = getTeamMembers(team);
                  const presentInSquad = members.filter((m) => Boolean(m.present)).length;
                  const isExpanded = selectedTeamId === team.id;
                  return (
                    <li key={team.id}>
                      <div className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => setSelectedTeamId(isExpanded ? null : team.id)}
                          className="flex min-w-0 flex-1 items-start gap-3 text-left"
                        >
                          <ChevronDown
                            aria-hidden="true"
                            className={`mt-1 h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 ${
                              isExpanded ? "" : "-rotate-90"
                            }`}
                          />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-900">{team.teamName}</span>
                            <span className="block truncate text-sm text-slate-600">
                              {team.leaderName}, {team.collegeName}
                            </span>
                          </span>
                        </button>
                        <div className="flex flex-wrap items-center gap-2 pl-7 md:pl-0">
                          <span className="mr-2 text-sm tabular-nums text-slate-700">
                            {presentInSquad} of {members.length} present
                          </span>
                          {team.paymentStatus !== "free" && (canManageEvents || canOnSpotRegister) && (
                            <button
                              type="button"
                              onClick={() =>
                                setPaymentStatus(team.id, team.paymentStatus === "pending" ? "verified" : "pending")
                              }
                              className={team.paymentStatus === "pending" ? btn.secondary : btn.quiet}
                            >
                              {team.paymentStatus === "pending" ? "Confirm payment" : "Undo payment"}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-pressed={team.checkedIn}
                            onClick={() => toggleCheckIn(team.id)}
                            className={
                              team.checkedIn
                                ? "inline-flex min-h-10 items-center rounded-lg bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
                                : btn.secondary
                            }
                          >
                            {team.checkedIn ? "Checked in" : "Check in"}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pb-5 pl-7">
                          <p className="text-sm text-slate-600">
                            Pass number <span className="tabular-nums text-slate-900">{team.ticketId}</span>
                            {team.utrNumber && (
                              <>
                                . UPI reference <span className="tabular-nums text-slate-900">{team.utrNumber}</span>
                              </>
                            )}
                          </p>
                          <ul className="mt-3 divide-y divide-slate-200 rounded-2xl border border-slate-200 px-4">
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
                                  name={member.name}
                                  onToggle={() => toggleMemberPresence(team.id, member.id)}
                                />
                              </li>
                            ))}
                          </ul>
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
