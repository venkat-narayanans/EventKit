"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CircleUser, Plus, QrCode, Search, Users, type LucideIcon } from "lucide-react";
import { useStation } from "@/components/StationControl";
import { getOrganizerEvents, useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import type { DashboardSectionId } from "@/lib/stationMode";
import { getAllowedSections, hasPermission } from "@/lib/permissions";
import { SECTION_GROUPS } from "./sections";

export const OPEN_QUICK_FIND = "festra-quick-find";
export const OPEN_SQUAD = "festra-open-squad";

/** The squad to open once the event page is on screen. */
let waitingSquad: string | null = null;
export const takeWaitingSquad = () => {
  const id = waitingSquad;
  waitingSquad = null;
  return id;
};

interface Entry {
  id: string;
  label: string;
  note?: string;
  icon: LucideIcon;
  run: () => void;
}

/** Ctrl K or Cmd K: type a page, an event or a squad and go there. */
export const QuickFind: React.FC<{ onOpenCreateEvent: () => void; onOpenQrModal: () => void }> = ({
  onOpenCreateEvent,
  onOpenQrModal,
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const { events, teams, currentUser, selectedEventId, setActiveSection, setSelectedEventId } = useStore();
  const station = useStation();

  useEffect(() => {
    const show = () => {
      if (dialog.current?.open) return;
      setQuery("");
      setAt(0);
      setOpen(true);
      dialog.current?.showModal();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_QUICK_FIND, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_QUICK_FIND, show);
    };
  }, []);

  const found = useMemo<Entry[]>(() => {
    if (!open) return [];
    const allowed = getAllowedSections(currentUser, station.role);
    const mine = getOrganizerEvents(events, currentUser);
    const goTo = (section: DashboardSectionId, eventId?: string) => {
      setActiveSection(section);
      pushAppUrl({ view: "dashboard", section, eventId });
      if (section === "events") {
        if (eventId) window.dispatchEvent(new PopStateEvent("popstate"));
        else window.dispatchEvent(new Event("festra-events-reset"));
      }
    };
    const canManage = hasPermission(currentUser, "manage_events", station.role);
    const all: Entry[] = [
      ...SECTION_GROUPS.flatMap((g) => g.items)
        .filter((s) => allowed.includes(s.id))
        .map((s) => ({
          id: s.id,
          label: s.label,
          icon: s.icon,
          run: () => goTo(s.id, s.id === "events" ? undefined : selectedEventId || undefined),
        })),
      ...(station.locked ? [] : [{ id: "account", label: "Your account", icon: CircleUser, run: () => goTo("account") }]),
      ...(canManage ? [{ id: "new", label: "New event", icon: Plus, run: onOpenCreateEvent }] : []),
      ...(canManage && mine.length > 0 ? [{ id: "qr", label: "Registration QR", icon: QrCode, run: onOpenQrModal }] : []),
      ...(allowed.includes("events")
        ? mine.map((e) => ({
            id: `event-${e.id}`,
            label: e.title,
            note: "Event",
            icon: CalendarDays,
            run: () => {
              setSelectedEventId(e.id);
              goTo("events", e.id);
            },
          }))
        : []),
    ];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 40);
    const squads: Entry[] =
      allowed.includes("events") && hasPermission(currentUser, "name_list", station.role)
        ? teams
            .filter(
              (t) =>
                mine.some((e) => e.id === t.eventId) &&
                `${t.teamName} ${t.leaderName} ${(t.members ?? []).map((m) => m.name).join(" ")}`.toLowerCase().includes(q)
            )
            .slice(0, 20)
            .map((t) => ({
              id: `squad-${t.id}`,
              label: t.teamName,
              note: `Squad led by ${t.leaderName}`,
              icon: Users,
              run: () => {
                waitingSquad = t.id;
                setSelectedEventId(t.eventId);
                goTo("events", t.eventId);
                window.dispatchEvent(new Event(OPEN_SQUAD));
              },
            }))
        : [];
    return [...all.filter((e) => e.label.toLowerCase().includes(q)), ...squads];
  }, [open, query, events, teams, currentUser, station, selectedEventId, setActiveSection, setSelectedEventId, onOpenCreateEvent, onOpenQrModal]);

  const choice = Math.min(at, found.length - 1);
  const pick = (entry?: Entry) => {
    if (!entry) return;
    dialog.current?.close();
    entry.run();
  };
  const move = (step: number) => {
    if (found.length === 0) return;
    const next = (choice + step + found.length) % found.length;
    setAt(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Find a page, event or squad"
      onClose={() => setOpen(false)}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      className="ws-find m-auto mt-[12dvh] w-[min(36rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50"
    >
      {open && (
        <>
          <div className="relative border-b border-slate-200">
            <Search className="pointer-events-none absolute left-4 top-4 h-5 w-5 text-slate-500" strokeWidth={1.75} />
            <input
              autoFocus
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="quick-find-list"
              aria-activedescendant={found[choice] ? `quick-find-${choice}` : undefined}
              aria-label="Find a page, event or squad"
              placeholder="Find a page, event or squad"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") move(1);
                else if (e.key === "ArrowUp") move(-1);
                else if (e.key === "Enter" && !e.nativeEvent.isComposing) pick(found[choice]);
                else return;
                e.preventDefault();
              }}
              className="h-[3.25rem] w-full bg-transparent pl-12 pr-4 text-base placeholder:text-slate-500 focus:!shadow-none"
            />
          </div>
          <ul ref={list} id="quick-find-list" role="listbox" aria-label="Matches" className="max-h-[22rem] overflow-y-auto overscroll-contain p-2">
            {found.map((entry, i) => (
              <li
                key={entry.id}
                id={`quick-find-${i}`}
                role="option"
                aria-selected={i === choice}
                onPointerMove={() => i !== choice && setAt(i)}
                onClick={() => pick(entry)}
                className={`flex h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm ${i === choice ? "bg-slate-100" : ""}`}
              >
                <entry.icon className={`h-[18px] w-[18px] shrink-0 ${i === choice ? "text-blue-600" : "text-slate-500"}`} strokeWidth={1.75} />
                <span className="truncate font-semibold">{entry.label}</span>
                {entry.note && <span className="ml-auto truncate pl-3 text-slate-600">{entry.note}</span>}
              </li>
            ))}
          </ul>
          {found.length === 0 && <p role="status" className="px-5 pb-6 pt-3 text-sm text-slate-600">Nothing matches. Try a squad name or a page.</p>}
        </>
      )}
    </dialog>
  );
};
