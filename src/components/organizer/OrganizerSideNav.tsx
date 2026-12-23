"use client";

import React, { type MouseEvent } from "react";
import { ChevronsUpDown, LogOut, Plus, QrCode } from "lucide-react";
import { FestraWordmark } from "@/components/FestraMark";
import { StationControl, useStation } from "@/components/StationControl";
import { getOrganizerEvents, useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import type { DashboardSectionId } from "@/lib/stationMode";
import {
  getAllowedSections,
  getDefaultSectionForUser,
  getRoleDisplayLabel,
  hasPermission,
  isVolunteerAccount,
} from "@/lib/permissions";
import { SECTION_GROUPS } from "./sections";

interface OrganizerSideNavProps {
  onOpenCreateEvent?: () => void;
  onOpenQrModal?: () => void;
}

export const OrganizerSideNav: React.FC<OrganizerSideNavProps> = ({ onOpenCreateEvent, onOpenQrModal }) => {
  const { activeSection, setActiveSection, events, selectedEventId, setSelectedEventId, currentUser, logout } =
    useStore();
  const station = useStation();

  const myEvents = getOrganizerEvents(events, currentUser);
  const isVol = isVolunteerAccount(currentUser);
  const canManageEvents = hasPermission(currentUser, "manage_events", station.role);
  const allowed = getAllowedSections(currentUser, station.role);
  const groups = SECTION_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => allowed.includes(item.id)),
  })).filter((group) => group.items.length > 0);

  const go = (section: DashboardSectionId, event: MouseEvent) => {
    event.preventDefault();
    if (!allowed.includes(section)) return;
    setActiveSection(section);
    pushAppUrl({
      view: "dashboard",
      section,
      eventId: section === "events" ? undefined : selectedEventId || undefined,
    });
    if (section === "events") window.dispatchEvent(new Event("festra-events-reset"));
  };

  const pickEvent = (id: string) => {
    setSelectedEventId(id);
    pushAppUrl({ view: "dashboard", section: activeSection, eventId: id || undefined });
  };

  return (
    <aside
      aria-label="Organizer workspace navigation"
      className="sticky top-0 hidden h-dvh w-[15.5rem] shrink-0 flex-col self-start border-r border-slate-200 bg-[#fafbfb] md:flex print:hidden"
    >
      <div className="px-4 pb-4 pt-5">
        <a href="#" aria-label="Festra, first page" onClick={(e) => go(getDefaultSectionForUser(currentUser, station.role), e)} className="inline-block rounded-md">
          <FestraWordmark />
        </a>

        <div className="mt-5 flex gap-1.5">
          <div className="relative min-w-0 flex-1">
            <select
              aria-label="Event"
              value={selectedEventId}
              onChange={(e) => pickEvent(e.target.value)}
              disabled={myEvents.length === 0}
              className="h-10 w-full appearance-none truncate rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-sm font-semibold text-slate-900 hover:border-slate-300 disabled:text-slate-600"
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
            <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-3 h-4 w-4 text-slate-500" />
          </div>
          {canManageEvents && onOpenCreateEvent && (
            <button
              type="button"
              onClick={onOpenCreateEvent}
              aria-label="New event"
              title="New event"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
            >
              <Plus className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Workspace pages" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 pb-4">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 pb-1.5 text-xs text-slate-600">{group.label}</div>
            <ul className="space-y-0.5">
              {group.items.map(({ id, label, icon: Icon }) => {
                const active = activeSection === id;
                return (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      aria-current={active ? "page" : undefined}
                      onClick={(e) => go(id, e)}
                      className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors duration-100 ${
                        active
                          ? "bg-slate-200/70 font-semibold text-slate-900"
                          : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Icon
                        className={`h-[17px] w-[17px] shrink-0 ${active ? "text-blue-600" : "text-slate-500"}`}
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{label}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {canManageEvents && onOpenQrModal && myEvents.length > 0 && (
          <button
            type="button"
            onClick={onOpenQrModal}
            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-slate-700 hover:bg-slate-100 hover:text-slate-900"
          >
            <QrCode className="h-[17px] w-[17px] shrink-0 text-slate-500" strokeWidth={1.75} />
            Registration QR
          </button>
        )}
      </nav>

      <div className="space-y-4 border-t border-slate-200 p-4">
        {!isVol && <StationControl />}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={station.locked}
            aria-label="Your account"
            title={station.locked ? undefined : "Your account"}
            aria-current={activeSection === "account" ? "page" : undefined}
            onClick={() => {
              setActiveSection("account");
              pushAppUrl({ view: "dashboard", section: "account" });
            }}
            className={`-ml-2 min-w-0 flex-1 rounded-lg px-2 py-1 text-left enabled:hover:bg-slate-200/70 ${
              activeSection === "account" ? "bg-slate-200/70" : ""
            }`}
          >
            <span className="block truncate text-sm font-semibold text-slate-900">{currentUser?.name || "Organiser"}</span>
            <span className="block truncate text-xs text-slate-600">
              {isVol ? getRoleDisplayLabel(currentUser) : currentUser?.institution}
            </span>
          </button>
          {!station.locked && (
            <button
              type="button"
              onClick={() => {
                logout();
                pushAppUrl({ view: "landing" });
              }}
              aria-label="Log out"
              title="Log out"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            >
              <LogOut className="h-[17px] w-[17px]" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
