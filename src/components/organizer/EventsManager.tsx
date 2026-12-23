"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useStore, getOrganizerEvents, getNormalizedTeamMembers } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { Event } from "@/types";
import { GateScannerModal } from "./GateScannerModal";
import { OnSpotRegistrationModal } from "./OnSpotRegistrationModal";
import { EventPhasesEditor } from "./EventPhasesEditor";
import { CheckpointManagerPanel } from "./CheckpointManagerPanel";
import { LiquidStatOrb } from "./LiquidStatOrb";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Crown,
  Mail,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  ScanLine,
  Search,
  Ticket,
  Trash2,
  Trophy,
  User,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";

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
  const [rosterView, setRosterView] = useState<"teams" | "namelist">("namelist");
  const [attendanceFilter, setAttendanceFilter] = useState<"all" | "present" | "absent">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [isGateScannerOpen, setIsGateScannerOpen] = useState(false);
  const [isOnSpotModalOpen, setIsOnSpotModalOpen] = useState(false);

  const gateScannerModal = (
    <GateScannerModal
      isOpen={isGateScannerOpen}
      onClose={() => setIsGateScannerOpen(false)}
      eventId={openedEventId || undefined}
    />
  );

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
    pushAppUrl({ view: "dashboard", section: "events", eventId });
  };

  const handleBackToEvents = () => {
    setOpenedEventId(null);
    setSelectedTeamId(null);
    setSearchTerm("");
    pushAppUrl({ view: "dashboard", section: "events" });
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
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
      <div className="space-y-6 py-4 sm:py-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
          <div>
            <h2 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
              YOUR CREATED EVENTS ({myEvents.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {canManageEvents
                ? "Click any event below to open its registration analytics, registered teams, and live attendance name list."
                : "Click any assigned event below to open its participant name list and registration desk."}
            </p>
          </div>

          {canManageEvents && (
            <Menubar>
              <MenubarMenu>
                <MenubarTrigger>
                  <Plus className="h-3.5 w-3.5 text-blue-600" />
                  <span>Event</span>
                </MenubarTrigger>
                <MenubarContent align="end">
                  <MenubarItem onSelect={onOpenCreate}>
                    <Plus className="h-4 w-4 text-blue-600" />
                    <span>Create Event</span>
                    <MenubarShortcut>New</MenubarShortcut>
                  </MenubarItem>
                  {onOpenQrModal && (
                    <>
                      <MenubarSeparator />
                      <MenubarItem onSelect={() => onOpenQrModal()}>
                        <QrCode className="h-4 w-4 text-blue-600" />
                        <span>Registration QR &amp; Standee</span>
                      </MenubarItem>
                    </>
                  )}
                </MenubarContent>
              </MenubarMenu>
            </Menubar>
          )}
        </div>

        {/* Empty State */}
        {myEvents.length === 0 ? (
          <div className="rounded-3xl border border-blue-100 bg-white p-12 text-center space-y-3 shadow-sm">
            <h3 className="font-extrabold tracking-tight text-2xl text-blue-950 uppercase">
              NO EVENTS CREATED YET
            </h3>
            <p className="text-xs text-slate-500">
              Create your first campus event to start accepting team registrations.
            </p>
            <button
              onClick={onOpenCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Create First Event</span>
            </button>
          </div>
        ) : (
          /* Clean Organizer Events Grid */
          <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            {myEvents.map((ev) => (
              <div
                key={ev.id}
                onClick={() => handleOpenEvent(ev.id)}
                className="group relative overflow-hidden rounded-2xl border border-blue-100 bg-white p-5 transition cursor-pointer flex flex-col justify-between hover:border-blue-500 hover:shadow-md hover:shadow-blue-500/10"
              >
                {/* Top Accent Bar */}
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-blue-600/80 group-hover:bg-blue-600 transition" />

                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                      {ev.category.replace("_", " ")}
                    </span>
                    <span className="text-xs font-semibold text-emerald-600 tabular-nums">
                      {ev.isPaid ? `₹${ev.ticketPrice} / Squad` : "Free"}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide group-hover:text-blue-600 transition leading-snug">
                      {ev.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600 leading-relaxed">
                      {ev.tagline}
                    </p>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-500 border-t border-slate-100 pt-3">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-blue-500 flex-shrink-0" />
                      <span className="text-slate-700 truncate">{ev.venue}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-blue-500 flex-shrink-0" />
                      <span className="text-slate-700">{formatDate(ev.startDate)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Trophy className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
                      <span className="text-slate-700">
                        Prize Pool: <strong className="text-blue-950">{ev.prizes.pool}</strong> •{" "}
                        {ev.teamSizeMin}–{ev.teamSizeMax} / squad
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 group-hover:translate-x-0.5 transition">
                    <span>
                      {canManageEvents
                        ? "View Analytics & Teams"
                        : "Open Name List & Desk"}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>

                  {canManageEvents && (
                    <div className="flex items-center gap-1">
                      {onOpenQrModal && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenQrModal(ev.id);
                          }}
                          title="Generate Registration QR Code for this track"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:text-blue-600 hover:border-blue-300 transition"
                        >
                          <QrCode className="h-3 w-3" />
                          <span>QR</span>
                        </button>
                      )}

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditEvent(ev);
                        }}
                        title="Edit event track"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 text-[11px] font-bold text-blue-700 hover:bg-blue-100 transition"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>

                      {events.length > 1 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Delete "${ev.title}"?`)) {
                              deleteEvent(ev.id);
                            }
                          }}
                          title="Delete event"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {gateScannerModal}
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

  return (
    <div className="space-y-6 py-4 sm:py-6">
      {/* Back Breadcrumb + Selected Event Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
        <div className="space-y-1.5">
          <button
            onClick={handleBackToEvents}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to All Events</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
              {openedEvent.title}
            </h2>
            <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
              {openedEvent.category.replace("_", " ")}
            </span>
          </div>

          <p className="text-xs text-slate-500 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-blue-500" />
              {openedEvent.venue}
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-blue-500" />
              {formatDate(openedEvent.startDate)}
            </span>
          </p>
        </div>

        <Menubar className="self-start sm:self-auto">
          <MenubarMenu>
            <MenubarTrigger>
              <Pencil className="h-3.5 w-3.5 text-blue-600" />
              <span>Event</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              {canManageEvents && (
                <>
                  <MenubarItem onSelect={() => onEditEvent(openedEvent)}>
                    <Pencil className="h-4 w-4 text-blue-600" />
                    <span>Edit Event Details</span>
                  </MenubarItem>
                  <MenubarItem onSelect={onOpenCreate}>
                    <Plus className="h-4 w-4 text-slate-600" />
                    <span>Create New Event</span>
                  </MenubarItem>
                  <MenubarSeparator />
                </>
              )}
              <MenubarItem onSelect={handleBackToEvents}>
                <ArrowLeft className="h-4 w-4 text-slate-500" />
                <span>Back to Events List</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          {(canOnSpotRegister || (canManageEvents && onOpenQrModal)) && (
            <MenubarMenu>
              <MenubarTrigger>
                <UserPlus className="h-3.5 w-3.5 text-indigo-600" />
                <span>Roster &amp; QR</span>
              </MenubarTrigger>
              <MenubarContent align="end">
                {canOnSpotRegister && (
                  <MenubarItem onSelect={() => setIsOnSpotModalOpen(true)}>
                    <UserPlus className="h-4 w-4 text-indigo-600" />
                    <span>On-Spot Register</span>
                  </MenubarItem>
                )}
                {canManageEvents && onOpenQrModal && (
                  <MenubarItem onSelect={() => onOpenQrModal(openedEvent.id)}>
                    <QrCode className="h-4 w-4 text-blue-600" />
                    <span>Event QR Pass</span>
                  </MenubarItem>
                )}
              </MenubarContent>
            </MenubarMenu>
          )}
        </Menubar>
      </div>

      {/* EVENT-SPECIFIC ANALYTICS LIQUID ORBS */}
      <div className="relative rounded-3xl border border-white/80 bg-gradient-to-br from-blue-50/60 via-white/70 to-sky-50/50 backdrop-blur-xl px-4 py-6 sm:px-6 sm:py-7 shadow-sm overflow-hidden">
        <div className="pointer-events-none absolute -top-16 -left-16 h-48 w-48 rounded-full bg-blue-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full bg-emerald-400/10 blur-3xl" />

        <div className="relative grid gap-6 grid-cols-2 lg:grid-cols-4 place-items-center">
          <LiquidStatOrb
            label="Teams Registered"
            value={eventTeams.length}
            subtitle={`of ${openedEvent.maxTeams} max capacity`}
            progress={
              openedEvent.maxTeams > 0
                ? Math.min(100, Math.round((eventTeams.length / openedEvent.maxTeams) * 100))
                : 0
            }
            tone="blue"
          />

          <LiquidStatOrb
            label="Members Present"
            value={`${presentParticipantsCount} / ${totalParticipants}`}
            subtitle={`${turnoutPercent}% member attendance`}
            progress={turnoutPercent}
            tone="sky"
          />

          <LiquidStatOrb
            label="Checked-In Teams"
            value={`${checkedInCount} / ${eventTeams.length}`}
            subtitle="Gate QR verified squads"
            progress={
              eventTeams.length > 0
                ? Math.round((checkedInCount / eventTeams.length) * 100)
                : 0
            }
            tone="emerald"
          />

          <LiquidStatOrb
            label="Prize Pool"
            value={openedEvent.prizes.pool}
            subtitle={openedEvent.isPaid ? `₹${openedEvent.ticketPrice} / Squad` : "Free Entry"}
            progress={100}
            tone="amber"
          />
        </div>
      </div>

      {/* ORGANIZER-MANAGED EVENT SUBMISSION PHASES */}
      {canManageEvents && <EventPhasesEditor event={openedEvent} />}

      {/* MULTI-CHECKPOINT QR STATIONS */}
      {(canManageEvents || canGateScan) && (
        <CheckpointManagerPanel eventId={openedEvent.id} canEdit={canManageEvents} />
      )}

      {/* REGISTERED TEAMS & NAME LIST (WITH LIVE GATE ATTENDANCE STATUS) */}
      {canViewNameList ? (
        <div className="rounded-2xl border border-blue-100 bg-white p-4 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-600" />
                PARTICIPANT ROSTER &amp; NAME LIST
              </h3>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                {presentParticipantsCount} / {totalParticipants} Present
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Scanning a pass on mobile automatically updates every member of that squad to <strong>Present</strong> here.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {/* Roster Mode Toggle */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setRosterView("namelist")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  rosterView === "namelist"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Name List ({totalParticipants})
              </button>
              <button
                type="button"
                onClick={() => setRosterView("teams")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  rosterView === "teams"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Squads ({eventTeams.length})
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search name, squad, or token..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {rosterView === "namelist" && totalParticipants > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <div className="flex items-center gap-1.5 text-xs font-bold">
              {(["all", "present", "absent"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAttendanceFilter(f)}
                  className={`rounded-lg px-3 py-1.5 capitalize transition ${
                    attendanceFilter === f
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {f === "all"
                    ? `All (${totalParticipants})`
                    : f === "present"
                    ? `Present (${presentParticipantsCount})`
                    : `Absent (${totalParticipants - presentParticipantsCount})`}
                </button>
              ))}
            </div>

            {canGateScan && (
              <button
                type="button"
                onClick={() => {
                  setSelectedEventId(openedEvent.id);
                  setActiveSection("scanner");
                  pushAppUrl({
                    view: "dashboard",
                    section: "scanner",
                    eventId: openedEvent.id,
                  });
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>Open Mobile Gate Scanner →</span>
              </button>
            )}
          </div>
        )}

        {rosterView === "namelist" ? (
          filteredParticipantRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-2">
              <Users className="h-8 w-8 text-slate-300 mx-auto" />
              <p>
                {totalParticipants === 0
                  ? `No participants have registered for "${openedEvent.title}" yet.`
                  : "No participants match the selected attendance filter or search query."}
              </p>
              {totalParticipants === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  {canOnSpotRegister && (
                    <button
                      type="button"
                      onClick={() => setIsOnSpotModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Add On-Spot Participant</span>
                    </button>
                  )}
                  {canManageEvents && onOpenQrModal && (
                    <button
                      onClick={() => onOpenQrModal(openedEvent.id)}
                      className="text-blue-600 font-semibold hover:underline"
                    >
                      Or Share Registration QR
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Cards View (< 768px) */}
              <div className="space-y-2.5 md:hidden">
                {filteredParticipantRows.map(({ team, member }, index) => {
                  const isPresent = Boolean(member.present);
                  const isLead = member.role === "lead";
                  return (
                    <div
                      key={`mob-${team.id}-${member.id}`}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        isPresent
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-slate-400 tabular-nums">#{index + 1}</span>
                            <span className="font-bold text-sm text-slate-900 truncate">
                              {member.name}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {member.email}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            isLead
                              ? "bg-blue-50 text-blue-700 border border-blue-200"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {isLead ? "Lead" : "Member"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-blue-950 truncate">{team.teamName}</div>
                          <div className="text-xs font-medium text-slate-500 tabular-nums">{team.ticketId}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleMemberPresence(team.id, member.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold min-h-[40px] transition ${
                            isPresent
                              ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                              : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <UserCheck className="h-4 w-4" />
                          <span>{isPresent ? "✓ Present" : "Mark Present"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 768px) */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">#</th>
                      <th className="px-4 py-3">Participant Name</th>
                      <th className="px-4 py-3">Squad / Role</th>
                      <th className="px-4 py-3">Institution</th>
                      <th className="px-4 py-3">Admit Token</th>
                      <th className="px-4 py-3 text-right">Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredParticipantRows.map(({ team, member }, index) => {
                      const isPresent = Boolean(member.present);
                      const isLead = member.role === "lead";
                      return (
                        <tr
                          key={`${team.id}-${member.id}`}
                          className={isPresent ? "bg-emerald-50/30" : "hover:bg-slate-50/70"}
                        >
                          <td className="px-4 py-3 text-slate-500 tabular-nums">{index + 1}</td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900 text-sm">{member.name}</div>
                            <div className="text-[11px] text-slate-500">{member.email}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-blue-950">{team.teamName}</div>
                            <span
                              className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                isLead
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {isLead ? "Team Lead" : "Member"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {member.college || team.collegeName}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-700 tabular-nums">
                            {team.ticketId}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => toggleMemberPresence(team.id, member.id)}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                                isPresent
                                  ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                                  : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>{isPresent ? "✓ Present" : "Awaiting"}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : filteredTeams.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 space-y-2">
            <Users className="h-8 w-8 text-slate-300 mx-auto" />
            <p>
              {eventTeams.length === 0
                ? `No teams have registered for "${openedEvent.title}" yet.`
                : "No teams match your search query."}
            </p>
            {eventTeams.length === 0 && canManageEvents && onOpenQrModal && (
              <button
                onClick={() => onOpenQrModal(openedEvent.id)}
                className="text-blue-600 font-semibold hover:underline"
              >
                Share Event Registration QR &amp; Link to enroll squads
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTeams.map((team) => {
              const members = getTeamMembers(team);
              const presentInSquad = members.filter((m) => Boolean(m.present)).length;
              const isExpanded = selectedTeamId === team.id;

              return (
                <div
                  key={team.id}
                  className={`rounded-2xl border transition overflow-hidden ${
                    isExpanded
                      ? "border-blue-500 bg-blue-50/20 shadow-md shadow-blue-500/5"
                      : "border-slate-200 bg-white hover:border-blue-300"
                  }`}
                >
                  {/* Clickable Team Row */}
                  <div
                    onClick={() =>
                      setSelectedTeamId(isExpanded ? null : team.id)
                    }
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl font-bold text-base ${
                          isExpanded
                            ? "bg-blue-600 text-white"
                            : "bg-blue-50 text-blue-700 border border-blue-200"
                        }`}
                      >
                        {team.teamName.charAt(0).toUpperCase()}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold tracking-tight text-lg text-blue-950 uppercase tracking-wide truncate">
                            {team.teamName}
                          </h4>
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                            {presentInSquad} / {members.length} Present
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              team.paymentStatus === "verified"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : team.paymentStatus === "pending"
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {team.paymentStatus.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium text-slate-700">
                            Lead: {team.leaderName}
                          </span>
                          <span>•</span>
                          <span>{team.collegeName}</span>
                          <span>•</span>
                          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                            {team.ticketId}
                          </span>
                          {team.utrNumber && (
                            <span className="tabular-nums">UTR: {team.utrNumber}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                      {team.paymentStatus !== "free" && (canManageEvents || canOnSpotRegister) && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setPaymentStatus(
                              team.id,
                              team.paymentStatus === "pending" ? "verified" : "pending"
                            );
                          }}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition min-h-[32px] ${
                            team.paymentStatus === "pending"
                              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {team.paymentStatus === "pending" ? "Confirm Payment" : "Undo Payment"}
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckIn(team.id);
                        }}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold transition min-h-[32px] ${
                          team.checkedIn
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100"
                            : "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                        }`}
                      >
                        {team.checkedIn ? "✓ Checked In" : "Scan Entry"}
                      </button>

                      <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                        <span>{isExpanded ? "Hide Teammates" : "View Teammates"}</span>
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-blue-600" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                        )}
                      </span>
                    </div>
                  </div>

                  {/* LEVEL 3: EXPANDED TEAMMATES DETAILS PANEL */}
                  {isExpanded && (
                    <div className="border-t border-blue-100 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                      {/* Team Metadata Summary Strip */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-600 bg-white rounded-xl border border-slate-200 px-3.5 py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Ticket className="h-3.5 w-3.5 text-blue-600" />
                          Ticket ID: <strong className="font-semibold text-slate-900 tabular-nums">{team.ticketId}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-blue-600" />
                          Institution: <strong className="text-slate-900">{team.collegeName}</strong>
                        </span>
                        {team.utrNumber && (
                          <span className="inline-flex items-center gap-1.5">
                            <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                            UTR Ref: <strong className="font-semibold text-slate-900 tabular-nums">{team.utrNumber}</strong>
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${
                              team.checkedIn ? "text-emerald-600" : "text-slate-400"
                            }`}
                          />
                          Status:{" "}
                          <strong className={team.checkedIn ? "text-emerald-700" : "text-slate-700"}>
                            {team.checkedIn ? "Checked In at Venue" : "Awaiting Check-In"}
                          </strong>
                        </span>
                      </div>

                      {/* Teammates Detail Cards */}
                      <div className="space-y-2">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Teammates Roster ({members.length})
                        </div>

                        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                          {members.map((member, idx) => {
                            const isLead = member.role === "lead";
                            const isPresent = Boolean(member.present);
                            return (
                              <div
                                key={member.id || idx}
                                className={`rounded-xl border p-3.5 space-y-2 shadow-sm ${
                                  isPresent
                                    ? "border-emerald-200 bg-emerald-50/40"
                                    : "border-blue-100 bg-white"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                      className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                                        isPresent
                                          ? "bg-emerald-600 text-white"
                                          : isLead
                                          ? "bg-blue-600 text-white"
                                          : "bg-slate-100 text-slate-700 border border-slate-200"
                                      }`}
                                    >
                                      {isLead ? (
                                        <Crown className="h-4 w-4" />
                                      ) : (
                                        <User className="h-4 w-4" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 text-sm truncate">
                                        {member.name}
                                      </div>
                                      <span
                                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                          isLead
                                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                                            : "bg-slate-100 text-slate-600"
                                        }`}
                                      >
                                        {isLead ? "Team Lead" : "Member"}
                                      </span>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => toggleMemberPresence(team.id, member.id)}
                                    className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                                      isPresent
                                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                    }`}
                                  >
                                    {isPresent ? "✓ Present" : "Mark Present"}
                                  </button>
                                </div>

                                <div className="space-y-1 pt-2 border-t border-slate-100 text-[11px]">
                                  <a
                                    href={`mailto:${member.email}`}
                                    className="flex items-center gap-1.5 text-blue-600 hover:underline truncate font-medium"
                                  >
                                    <Mail className="h-3 w-3 flex-shrink-0" />
                                    <span className="truncate">{member.email}</span>
                                  </a>
                                  <div className="flex items-center gap-1.5 text-slate-600 truncate">
                                    <Building2 className="h-3 w-3 flex-shrink-0 text-slate-400" />
                                    <span className="truncate">
                                      {member.college || team.collegeName}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      ) : (
        <div className="rounded-2xl border border-blue-100 bg-white p-6 text-center space-y-3 shadow-sm">
          <UserPlus className="h-8 w-8 text-blue-600 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide">
              On-Spot Registration Desk
            </h3>
            <p className="text-xs text-slate-500">
              Use the button below to register walk-in squads and issue instant QR entry passes for {openedEvent.title}.
            </p>
          </div>
          {canOnSpotRegister && (
            <button
              type="button"
              onClick={() => setIsOnSpotModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Open On-Spot Registration</span>
            </button>
          )}
        </div>
      )}
      {gateScannerModal}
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
