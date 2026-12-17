"use client";

import React, { useEffect, useState } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { StationRole } from "@/types";
import {
  hashStationPin,
  loadLocalStationState,
  LocalDeviceStationState,
  saveLocalStationState,
  STATION_MODES,
  verifyStationPin,
} from "@/lib/stationMode";
import {
  getAllowedSections,
  getDefaultSectionForUser,
  getRoleDisplayLabel,
  hasPermission,
  isVolunteerAccount,
} from "@/lib/permissions";
import {
  Layers,
  GitBranch,
  FileCheck2,
  Trophy,
  Award,
  GraduationCap,
  Plus,
  ChevronDown,
  QrCode,
  LogOut,
  Building2,
  ScanLine,
  ArrowLeft,
  LayoutDashboard,
  Lock,
  Unlock,
  MonitorSmartphone,
  ShieldCheck,
  MessageSquare,
} from "lucide-react";

interface HeaderProps {
  onOpenCreateEvent: () => void;
  onOpenQrModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenCreateEvent, onOpenQrModal }) => {
  const {
    viewMode,
    setViewMode,
    activeSection,
    setActiveSection,
    events,
    selectedEventId,
    setSelectedEventId,
    currentUser,
    logout,
  } = useStore();

  const myEvents = getOrganizerEvents(events, currentUser);
  const [station, setStation] = useState<LocalDeviceStationState>({
    role: "all",
    locked: false,
  });
  const [pinPromptMode, setPinPromptMode] = useState<"lock" | "unlock" | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    setStation(loadLocalStationState());
    const onStationUpdate = () => setStation(loadLocalStationState());
    window.addEventListener("festra-station-change", onStationUpdate);
    return () => window.removeEventListener("festra-station-change", onStationUpdate);
  }, []);

  const stationMeta = STATION_MODES[station.role];
  const isVol = isVolunteerAccount(currentUser);
  const canManageEvents = hasPermission(currentUser, "manage_events", station.role);
  const allowedSections = getAllowedSections(currentUser, station.role);
  const defaultSection = getDefaultSectionForUser(currentUser, station.role);

  const allSections = [
    { id: "events", label: "Events & Roster", icon: Layers },
    { id: "scanner", label: "Gate Scanner", icon: ScanLine },
    { id: "submissions", label: "Submissions", icon: GitBranch },
    { id: "mentors", label: "Mentor Queue", icon: MessageSquare },
    { id: "judging", label: "Rubrics & Judging", icon: FileCheck2 },
    { id: "leaderboard", label: "Leaderboard", icon: Trophy },
    { id: "certificates", label: "Cert Studio", icon: Award },
    { id: "compliance", label: "NAAC Dossier", icon: GraduationCap },
    { id: "sponsors", label: "Sponsors & Alerts", icon: Building2 },
    { id: "volunteers", label: "Team & Roles", icon: ShieldCheck },
  ] as const;

  const sections = allSections.filter((s) => allowedSections.includes(s.id));

  const handleStationChange = (nextRole: StationRole) => {
    if (station.locked) {
      setPinPromptMode("unlock");
      setPinError(null);
      return;
    }
    const nextState: LocalDeviceStationState = { role: nextRole, locked: false };
    setStation(nextState);
    saveLocalStationState(nextState);

    const targetMeta = STATION_MODES[nextRole];
    const targetSec = targetMeta.allowedSections.includes(activeSection)
      ? activeSection
      : targetMeta.defaultSection;
    setActiveSection(targetSec);
    pushAppUrl({
      view: "dashboard",
      section: targetSec,
      eventId: targetSec === "events" ? undefined : selectedEventId || undefined,
    });
  };

  const handleConfirmPin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (pinPromptMode === "lock") {
      if (pinInput.trim().length < 4) {
        setPinError("PIN must be at least 4 characters.");
        return;
      }
      const nextState: LocalDeviceStationState = {
        role: station.role,
        locked: true,
        pinHash: hashStationPin(pinInput),
      };
      setStation(nextState);
      saveLocalStationState(nextState);
      setPinInput("");
      setPinPromptMode(null);
      return;
    }

    if (pinPromptMode === "unlock") {
      if (!verifyStationPin(pinInput, station.pinHash)) {
        setPinError("Incorrect Station PIN.");
        return;
      }
      const nextState: LocalDeviceStationState = {
        role: station.role,
        locked: false,
      };
      setStation(nextState);
      saveLocalStationState(nextState);
      setPinInput("");
      setPinPromptMode(null);
    }
  };

  const navigateHome = () => {
    setViewMode("landing");
    pushAppUrl({ view: "landing" });
  };

  const navigatePortalCatalog = () => {
    setViewMode("portal");
    pushAppUrl({ view: "portal" });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  };

  const navigateOrganizer = () => {
    setViewMode("dashboard");
    setActiveSection("events");
    pushAppUrl({ view: "dashboard", section: "events" });
  };

  if (viewMode === "portal") {
    return (
      <header className="sticky top-0 z-40 w-full apple-glass transition-colors duration-200 print:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={navigatePortalCatalog}
            className="flex items-center gap-2 cursor-pointer group shrink-0 rounded-lg"
            title="All Events Catalog"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-blue-600 text-white font-extrabold tracking-tight text-lg shadow-sm">
              F
            </div>
            <span className="font-extrabold tracking-tight text-xl sm:text-2xl tracking-wide text-slate-900">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="hidden md:inline-flex rounded-full apple-glass-pill px-4 py-1.5 text-xs font-semibold text-blue-700">
              Official Event Registration Portal
            </span>

            {currentUser && (
              <button
                type="button"
                onClick={navigateOrganizer}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50/90 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition active:scale-95 min-h-[36px]"
              >
                <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Dashboard</span>
                <span className="hidden sm:inline">Organizer Dashboard</span>
              </button>
            )}

            <button
              type="button"
              onClick={navigateHome}
              className="inline-flex items-center gap-1 rounded-full apple-glass-pill px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 hover:bg-white/90 transition active:scale-95 min-h-[36px]"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Home</span>
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-40 w-full apple-glass transition-colors duration-200 print:hidden">
      {/* Top Application Bar */}
      <div className="flex flex-wrap sm:flex-nowrap w-full items-center justify-between gap-2 sm:gap-3 px-3 py-2.5 sm:px-5">
        {/* Left: Brand & Organizer Event Context */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          <button
            type="button"
            onClick={() => {
              setActiveSection(defaultSection);
              pushAppUrl({ view: "dashboard", section: defaultSection });
              if (defaultSection === "events" && typeof window !== "undefined") {
                window.dispatchEvent(new Event("festra-events-reset"));
              }
            }}
            className="flex items-center gap-2 cursor-pointer group shrink-0 rounded-lg"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-blue-600 text-white font-extrabold tracking-tight text-lg shadow-sm">
              F
            </div>
            <span className="font-extrabold tracking-tight text-xl sm:text-2xl tracking-wide text-slate-900">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </button>

          <div className="hidden sm:block h-4 w-px bg-slate-300/60 shrink-0" />

          {/* Desktop Event Dropdown Picker */}
          <div className="hidden sm:flex items-center gap-1.5 min-w-0">
            <div className="relative flex items-center">
              <select
                value={selectedEventId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedEventId(nextId);
                  pushAppUrl({
                    view: "dashboard",
                    section: activeSection,
                    eventId: nextId || undefined,
                  });
                }}
                disabled={myEvents.length === 0}
                aria-label="Select Event Track"
                className="appearance-none rounded-full apple-glass-pill px-3 py-1.5 pr-7 text-xs font-semibold text-slate-800 hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer max-w-[190px] lg:max-w-[230px] truncate transition-colors shadow-xs disabled:opacity-60 disabled:cursor-default"
              >
                {myEvents.length === 0 ? (
                  <option value="">No events yet</option>
                ) : (
                  myEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-500" />
            </div>

            {canManageEvents && (
              <button
                onClick={onOpenCreateEvent}
                title="Create New Event Track"
                className="flex h-8 w-8 items-center justify-center rounded-full apple-glass-pill text-slate-700 hover:text-blue-600 hover:bg-white/80 transition active:scale-95 shadow-xs shrink-0"
              >
                <Plus className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Center: Authenticated Institution & Account Pill */}
        {currentUser && (
          <div className="hidden lg:flex items-center gap-2 rounded-full apple-glass-pill px-3.5 py-1 text-xs text-slate-700 max-w-xs truncate">
            <Building2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span className="font-semibold truncate">{currentUser.institution}</span>
          </div>
        )}

        {/* Right: Assigned Volunteer Badge OR Per-Device Station Switcher, QR Share & Log Out */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isVol ? (
            <div
              title={`Signed in as Volunteer (${getRoleDisplayLabel(currentUser)})`}
              className="flex items-center gap-1.5 rounded-full apple-glass-pill px-3 py-1 text-[11px] font-semibold text-blue-700"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span className="truncate max-w-[140px]">
                {getRoleDisplayLabel(currentUser)}
              </span>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-1 rounded-full apple-glass-pill pl-2.5 pr-1 py-0.5 text-xs">
              <MonitorSmartphone className="h-3.5 w-3.5 text-blue-600 shrink-0 hidden sm:block" />
              <select
                aria-label="Device Station Mode"
                value={station.role}
                disabled={station.locked}
                onChange={(e) => handleStationChange(e.target.value as StationRole)}
                title="Restrict this device to a single task station without affecting other organizers"
                className="bg-transparent text-[11px] font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded cursor-pointer max-w-[100px] sm:max-w-[140px] truncate disabled:opacity-70"
              >
                {(Object.keys(STATION_MODES) as StationRole[]).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {STATION_MODES[roleKey].shortLabel}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setPinError(null);
                  setPinInput("");
                  setPinPromptMode(station.locked ? "unlock" : "lock");
                }}
                title={
                  station.locked
                    ? "Station Locked — click to unlock with PIN"
                    : "Lock this device to the selected station with a PIN"
                }
                className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                  station.locked
                    ? "bg-amber-100 text-amber-700 hover:bg-amber-200"
                    : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                }`}
              >
                {station.locked ? (
                  <Lock className="h-3 w-3" />
                ) : (
                  <Unlock className="h-3 w-3" />
                )}
              </button>
            </div>
          )}

          {canManageEvents && onOpenQrModal && myEvents.length > 0 && (
            <button
              onClick={onOpenQrModal}
              title="Generate Student Registration QR Code"
              className="flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/70 backdrop-blur-md px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-blue-700 hover:bg-blue-100/80 transition active:scale-95 shadow-xs"
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Registration QR</span>
            </button>
          )}

          {!station.locked && (
            <button
              onClick={() => {
                logout();
                pushAppUrl({ view: "landing" });
              }}
              title={currentUser ? `Log out (${currentUser.email})` : "Log out"}
              className="flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/70 backdrop-blur-md px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-rose-700 hover:bg-rose-100/80 transition active:scale-95 shadow-xs whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          )}
        </div>
      </div>

      {pinPromptMode && (
        <div className="border-t border-amber-200/80 bg-amber-50/90 px-3 sm:px-6 py-2">
          <form
            onSubmit={handleConfirmPin}
            className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 text-amber-900 font-medium">
              <Lock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span>
                {pinPromptMode === "lock"
                  ? `Lock this device to "${stationMeta.label}" with a local PIN (other devices are unaffected):`
                  : "Enter Station PIN to unlock full access on this device:"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="station-pin-input" className="sr-only">
                Station PIN
              </label>
              <input
                id="station-pin-input"
                type="password"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="4+ digit PIN"
                className="w-28 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus-visible:outline-2 focus-visible:outline-blue-600"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3 py-1 font-bold text-white hover:bg-blue-700"
              >
                {pinPromptMode === "lock" ? "Lock Device" : "Unlock"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinPromptMode(null);
                  setPinError(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              {pinError && (
                <span className="font-semibold text-rose-700">{pinError}</span>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Mobile Event Context Selector (< sm) so Top Bar never collides at 375px */}
      <div className="flex sm:hidden items-center justify-between gap-2 border-t border-slate-200/70 px-3 py-1.5">
        <div className="relative flex items-center flex-1 min-w-0">
          <select
            value={selectedEventId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedEventId(nextId);
              pushAppUrl({
                view: "dashboard",
                section: activeSection,
                eventId: nextId || undefined,
              });
            }}
            disabled={myEvents.length === 0}
            aria-label="Select Event Track Mobile"
            className="w-full appearance-none rounded-full apple-glass-pill px-3 py-1 pr-7 text-xs font-semibold text-slate-800 truncate"
          >
            {myEvents.length === 0 ? (
              <option value="">No events yet</option>
            ) : (
              myEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-500" />
        </div>
        {canManageEvents && (
          <button
            type="button"
            onClick={onOpenCreateEvent}
            className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Event</span>
          </button>
        )}
      </div>

      {/* Mobile Subnav (for Organizer Studio) — desktop uses OrganizerSideNav */}
      <div className="md:hidden border-t border-black/[0.06] bg-white/50 backdrop-blur-xl px-3 sm:px-6">
        <nav className="mx-auto flex max-w-7xl gap-1.5 overflow-x-auto py-2 no-scrollbar">
          {sections.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                onClick={() => {
                  setActiveSection(sec.id);
                  pushAppUrl({
                    view: "dashboard",
                    section: sec.id,
                    eventId: sec.id === "events" ? undefined : selectedEventId || undefined,
                  });
                  if (sec.id === "events" && typeof window !== "undefined") {
                    window.dispatchEvent(new Event("festra-events-reset"));
                  }
                }}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors min-h-[32px] ${
                  isActive
                    ? "bg-blue-600 text-white shadow-sm font-semibold"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-900/[0.04]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
