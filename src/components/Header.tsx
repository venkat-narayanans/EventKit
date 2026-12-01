"use client";

import React from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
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

  const myEvents = getOrganizerEvents(events, currentUser?.id);

  const sections = [
    { id: "events", label: "Events & Roster", icon: Layers },
    { id: "scanner", label: "Gate Scanner", icon: ScanLine },
    { id: "submissions", label: "Submissions", icon: GitBranch },
    { id: "judging", label: "Rubrics & Judging", icon: FileCheck2 },
    { id: "leaderboard", label: "Leaderboard", icon: Trophy },
    { id: "certificates", label: "Cert Studio", icon: Award },
    { id: "compliance", label: "NAAC Dossier", icon: GraduationCap },
  ] as const;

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
      <header className="sticky top-0 z-40 w-full apple-glass transition-all duration-200">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={navigatePortalCatalog}
            className="flex items-center gap-2 cursor-pointer group shrink-0"
            title="All Events Catalog"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 text-white font-fortnite text-lg shadow-sm transition-transform group-hover:scale-105">
              F
            </div>
            <span className="font-fortnite text-xl sm:text-2xl tracking-wide text-slate-900 uppercase">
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
    <header className="sticky top-0 z-40 w-full apple-glass transition-all duration-200">
      {/* Top Application Bar */}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
        {/* Left: Brand & Organizer Event Context */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveSection("events");
              pushAppUrl({ view: "dashboard", section: "events", eventId: selectedEventId || undefined });
            }}
            className="flex items-center gap-2 cursor-pointer group shrink-0"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 text-white font-fortnite text-lg shadow-[0_2px_8px_rgba(37,99,235,0.3),inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform duration-200 group-hover:scale-105">
              F
            </div>
            <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </button>

          <div className="hidden sm:block h-4 w-px bg-slate-300/60 shrink-0" />

          {/* Event Dropdown Picker + Create Track Button */}
          <div className="flex items-center gap-1.5 min-w-0">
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
                className="appearance-none rounded-full apple-glass-pill px-3 py-1.5 pr-7 text-xs font-semibold text-slate-800 hover:border-slate-300 focus:outline-none cursor-pointer max-w-[130px] sm:max-w-[190px] lg:max-w-[230px] truncate transition shadow-xs disabled:opacity-60 disabled:cursor-default"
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

            <button
              onClick={onOpenCreateEvent}
              title="Create New Event Track"
              className="flex h-8 w-8 items-center justify-center rounded-full apple-glass-pill text-slate-700 hover:text-blue-600 hover:bg-white/80 transition active:scale-95 shadow-xs shrink-0"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center: Authenticated Institution & Account Pill */}
        {currentUser && (
          <div className="hidden md:flex items-center gap-2 rounded-full apple-glass-pill px-3.5 py-1 text-xs text-slate-700 max-w-xs truncate">
            <Building2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span className="font-semibold truncate">{currentUser.institution}</span>
            <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-700 shrink-0">
              {currentUser.plan}
            </span>
          </div>
        )}

        {/* Right: QR Share & Log Out */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenQrModal && myEvents.length > 0 && (
            <button
              onClick={onOpenQrModal}
              title="Generate Student Registration QR Code"
              className="flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/70 backdrop-blur-md px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-blue-700 hover:bg-blue-100/80 transition active:scale-95 shadow-xs"
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Registration QR</span>
            </button>
          )}

          <button
            onClick={() => {
              logout();
              pushAppUrl({ view: "landing" });
            }}
            title={currentUser ? `Log out (${currentUser.email})` : "Log out"}
            className="flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/70 backdrop-blur-md px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-rose-700 hover:bg-rose-100/80 transition active:scale-95 shadow-xs whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* Subnav (for Organizer Studio) with clean horizontal touch scroll */}
      <div className="border-t border-black/[0.06] bg-white/50 backdrop-blur-xl px-3 sm:px-6">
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
                    eventId: selectedEventId || undefined,
                  });
                }}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition min-h-[32px] ${
                  isActive
                    ? "bg-gradient-to-b from-blue-600 to-blue-700 text-white shadow-[0_2px_8px_rgba(37,99,235,0.3),inset_0_1px_0_rgba(255,255,255,0.3)] font-semibold"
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
