"use client";

import React, { useState } from "react";
import { ChevronDown, CircleUser, LogOut, Menu, Plus, QrCode, X } from "lucide-react";
import { FestraMark } from "@/components/FestraMark";
import { StationControl, useStation } from "@/components/StationControl";
import { SECTION_GROUPS } from "@/components/organizer/sections";
import { btn } from "@/components/organizer/ui";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import {
  getAllowedSections,
  getDefaultSectionForUser,
  getRoleDisplayLabel,
  hasPermission,
  isVolunteerAccount,
} from "@/lib/permissions";

interface HeaderProps {
  onOpenCreateEvent: () => void;
  onOpenQrModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenCreateEvent, onOpenQrModal }) => {
  const {
    activeSection,
    setActiveSection,
    events,
    selectedEventId,
    setSelectedEventId,
    currentUser,
    logout,
  } = useStore();

  const myEvents = getOrganizerEvents(events, currentUser);
  const station = useStation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isVol = isVolunteerAccount(currentUser);
  const canManageEvents = hasPermission(currentUser, "manage_events", station.role);
  const allowedSections = getAllowedSections(currentUser, station.role);
  const defaultSection = getDefaultSectionForUser(currentUser, station.role);

  const sections = SECTION_GROUPS.flatMap((g) => g.items).filter((s) => allowedSections.includes(s.id));

  // Phones only. From the md width up, OrganizerSideNav carries all of this.
  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white md:hidden print:hidden">
      <div className="flex items-center gap-2 px-4 pb-1.5 pt-2.5">
        <button
          type="button"
          aria-label="Festra, first page"
          onClick={() => {
            setActiveSection(defaultSection);
            pushAppUrl({ view: "dashboard", section: defaultSection });
            if (defaultSection === "events") window.dispatchEvent(new Event("festra-events-reset"));
          }}
          className="shrink-0 rounded-md"
        >
          <FestraMark className="h-8 w-8" />
        </button>
        <div className="relative min-w-0 flex-1">
          <select
            value={selectedEventId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedEventId(nextId);
              pushAppUrl({ view: "dashboard", section: activeSection, eventId: nextId || undefined });
            }}
            disabled={myEvents.length === 0}
            aria-label="Event"
            className="h-10 w-full appearance-none truncate rounded-lg border border-slate-200 bg-white pl-3 pr-8 font-semibold text-slate-900"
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
          <ChevronDown className="pointer-events-none absolute right-2.5 top-3 h-4 w-4 text-slate-500" />
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="Account and device"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="space-y-4 border-t border-slate-200 px-4 py-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">{currentUser?.name}</p>
            <p className="text-sm text-slate-600">
              {isVol ? getRoleDisplayLabel(currentUser) : currentUser?.institution}
            </p>
          </div>
          {!isVol && <StationControl />}
          <div className="flex flex-wrap gap-2">
            {canManageEvents && (
              <button type="button" onClick={() => { setMenuOpen(false); onOpenCreateEvent(); }} className={btn.secondary}>
                <Plus className="h-4 w-4" /> New event
              </button>
            )}
            {canManageEvents && onOpenQrModal && myEvents.length > 0 && (
              <button type="button" onClick={() => { setMenuOpen(false); onOpenQrModal(); }} className={btn.secondary}>
                <QrCode className="h-4 w-4" /> Registration QR
              </button>
            )}
            {!station.locked && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setActiveSection("account");
                  pushAppUrl({ view: "dashboard", section: "account" });
                }}
                className={btn.secondary}
              >
                <CircleUser className="h-4 w-4" /> Your account
              </button>
            )}
            {!station.locked && (
              <button
                type="button"
                onClick={() => {
                  logout();
                  pushAppUrl({ view: "landing" });
                }}
                className={btn.secondary}
              >
                <LogOut className="h-4 w-4" /> Log out
              </button>
            )}
          </div>
        </div>
      )}

      <div className="px-2">
        <nav aria-label="Workspace pages" className="no-scrollbar relative flex overflow-x-auto">
          {sections.map((sec) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                ref={(el) => {
                  if (!isActive || !el?.parentElement) return;
                  const row = el.parentElement;
                  row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
                }}
                aria-current={isActive ? "page" : undefined}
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
                className={`whitespace-nowrap border-b-2 px-2.5 pb-2 pt-1.5 text-sm ${
                  isActive
                    ? "border-slate-900 font-semibold text-slate-900"
                    : "border-transparent text-slate-600"
                }`}
              >
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
