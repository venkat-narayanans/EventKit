"use client";

import React from "react";
import { useStore } from "@/lib/store";
import {
  Layers,
  GitBranch,
  FileCheck2,
  Trophy,
  Award,
  GraduationCap,
  Plus,
  RefreshCw,
  ChevronDown,
  QrCode,
  LogOut,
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
    resetAll,
    currentUser,
    logout,
  } = useStore();

  const sections = [
    { id: "events", label: "Events & Roster", icon: Layers },
    { id: "submissions", label: "Submissions", icon: GitBranch },
    { id: "judging", label: "Rubrics & Judging", icon: FileCheck2 },
    { id: "leaderboard", label: "Leaderboard", icon: Trophy },
    { id: "certificates", label: "Cert Studio", icon: Award },
    { id: "compliance", label: "NAAC Dossier", icon: GraduationCap },
  ] as const;

  return (
    <header className="sticky top-0 z-40 w-full apple-glass transition-all duration-200">
      {/* Top Application Bar */}
      <div className="mx-auto flex max-w-7xl items-center justify-between px-3 py-2.5 sm:px-6">
        {/* Left: Brand & Event Context */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div
            onClick={() => setViewMode("landing")}
            className="flex items-center gap-2 cursor-pointer group"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 text-white font-fortnite text-lg shadow-[0_2px_8px_rgba(37,99,235,0.3),inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform duration-200 group-hover:scale-105">
              F
            </div>
            <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </div>

          <div className="hidden sm:block h-4 w-px bg-slate-300/60" />

          {/* Event Dropdown Picker */}
          <div className="relative flex items-center gap-1.5">
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="appearance-none rounded-full apple-glass-pill px-3 py-1.5 pr-7 text-xs font-semibold text-slate-800 hover:border-slate-300 focus:outline-none cursor-pointer max-w-[110px] sm:max-w-[140px] lg:max-w-[200px] truncate transition shadow-xs"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-500" />

            <button
              onClick={onOpenCreateEvent}
              title="Create New Event Track"
              className="flex h-8 w-8 items-center justify-center rounded-full apple-glass-pill text-slate-700 hover:text-blue-600 hover:bg-white/80 transition active:scale-95 shadow-xs"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center: Mode Switcher (Apple Segmented Glass Control) */}
        <div className="flex items-center rounded-full border border-black/[0.06] bg-slate-900/[0.04] p-1 text-xs backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
          <button
            onClick={() => setViewMode("landing")}
            className={`rounded-full px-3 py-1 font-medium transition-all duration-150 ${
              viewMode === "landing"
                ? "bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.1),inset_0_1px_0_rgba(255,255,255,0.9)]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Landing
          </button>
          <button
            onClick={() => setViewMode("dashboard")}
            className={`rounded-full px-3 py-1 font-medium transition-all duration-150 ${
              viewMode === "dashboard"
                ? "bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.1),inset_0_1px_0_rgba(255,255,255,0.9)]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Organizer
          </button>
          <button
            onClick={() => setViewMode("portal")}
            className={`rounded-full px-3 py-1 font-medium transition-all duration-150 ${
              viewMode === "portal"
                ? "bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.1),inset_0_1px_0_rgba(255,255,255,0.9)]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Student View
          </button>
        </div>

        {/* Right: QR Code Pass, Reset & Log Out */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenQrModal && (
            <button
              onClick={onOpenQrModal}
              title="Generate Student Registration QR Code"
              className="flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/70 backdrop-blur-md px-2.5 lg:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-blue-700 hover:bg-blue-100/80 transition active:scale-95 shadow-xs"
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Registration QR</span>
            </button>
          )}

          <button
            onClick={() => {
              if (confirm("Reset demo data to default clean state?")) {
                resetAll();
              }
            }}
            title="Reset to clean defaults"
            className="flex items-center gap-1 rounded-full apple-glass-pill px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-white/80 transition active:scale-95 shadow-xs"
          >
            <RefreshCw className="h-3 w-3" />
            <span className="hidden md:inline">Reset</span>
          </button>

          <button
            onClick={logout}
            title={currentUser ? `Log out (${currentUser.email})` : "Log out"}
            className="flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/70 backdrop-blur-md px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-rose-700 hover:bg-rose-100/80 transition active:scale-95 shadow-xs whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* Subnav (for Organizer Studio) with clean horizontal touch scroll */}
      {viewMode === "dashboard" && (
        <div className="border-t border-black/[0.06] bg-white/50 backdrop-blur-xl px-3 sm:px-6">
          <nav className="mx-auto flex max-w-7xl gap-1.5 overflow-x-auto py-2 no-scrollbar">
            {sections.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  onClick={() => setActiveSection(sec.id)}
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
      )}
    </header>
  );
};
