"use client";

import React, { useEffect, useMemo, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import {
  Award,
  FileCheck2,
  GitBranch,
  GraduationCap,
  Layers,
  MessageSquare,
  ScanLine,
  ShieldCheck,
  Trophy,
  Building2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import {
  loadLocalStationState,
  STATION_MODES,
  type DashboardSectionId,
} from "@/lib/stationMode";
import {
  getAllowedSections,
  getDefaultSectionForUser,
  getRoleDisplayLabel,
  isVolunteerAccount,
} from "@/lib/permissions";

interface NavGroupConfig {
  label: string;
  items: Array<{
    id: DashboardSectionId;
    label: string;
    icon: React.ReactNode;
  }>;
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    label: "Operations",
    items: [
      { id: "events", label: "Events & Roster", icon: <Layers /> },
      { id: "scanner", label: "Gate Scanner", icon: <ScanLine /> },
      { id: "submissions", label: "Submissions", icon: <GitBranch /> },
      { id: "mentors", label: "Mentor Queue", icon: <MessageSquare /> },
    ],
  },
  {
    label: "Judging & Credentials",
    items: [
      { id: "judging", label: "Rubrics & Judging", icon: <FileCheck2 /> },
      { id: "leaderboard", label: "Leaderboard", icon: <Trophy /> },
      { id: "certificates", label: "Cert Studio", icon: <Award /> },
    ],
  },
  {
    label: "Institutional",
    items: [
      { id: "compliance", label: "NAAC Dossier", icon: <GraduationCap /> },
      { id: "sponsors", label: "Sponsors & Alerts", icon: <Building2 /> },
      { id: "volunteers", label: "Team & Roles", icon: <ShieldCheck /> },
    ],
  },
];

function getInitials(name?: string): string {
  if (!name) return "OR";
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "OR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const OrganizerSideNav: React.FC = () => {
  const { activeSection, setActiveSection, selectedEventId, currentUser } = useStore();
  const [station, setStation] = useState(() => loadLocalStationState());
  const [expanded, setExpanded] = useState(true);
  const [query, setQuery] = useState("");
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);

  useEffect(() => {
    const syncStation = () => setStation(loadLocalStationState());
    syncStation();
    window.addEventListener("storage", syncStation);
    window.addEventListener("festra-station-change", syncStation);
    return () => {
      window.removeEventListener("storage", syncStation);
      window.removeEventListener("festra-station-change", syncStation);
    };
  }, []);

  const stationMeta = STATION_MODES[station.role];
  const isVol = isVolunteerAccount(currentUser);
  const allowedSections = useMemo(
    () => getAllowedSections(currentUser, station.role),
    [currentUser, station.role]
  );

  const groups = useMemo<NavGroupConfig[]>(() => {
    return NAV_GROUPS.map((group) => {
      const visibleItems = group.items
        .filter((item) => allowedSections.includes(item.id))
        .filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase()));

      return {
        label: group.label,
        items: visibleItems,
      };
    }).filter((group) => group.items.length > 0);
  }, [allowedSections, query]);

  const handleNavigate = (sectionId: DashboardSectionId, event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setTip(null);
    if (!allowedSections.includes(sectionId)) return;
    setActiveSection(sectionId);
    pushAppUrl({
      view: "dashboard",
      section: sectionId,
      eventId: sectionId === "events" ? undefined : selectedEventId || undefined,
    });
    if (sectionId === "events" && typeof window !== "undefined") {
      window.dispatchEvent(new Event("festra-events-reset"));
    }
  };

  const accountDetail = isVol
    ? `Volunteer, ${getRoleDisplayLabel(currentUser)}`
    : stationMeta.label;
  const defaultSection = getDefaultSectionForUser(currentUser, station.role);
  const accountName = currentUser?.name || "Organizer";

  const showTip = (label: string, target: HTMLElement) => {
    if (expanded) return;
    const box = target.getBoundingClientRect();
    setTip({ label, top: box.top + box.height / 2, left: box.right + 10 });
  };
  const tipHandlers = (label: string) => ({
    onMouseEnter: (e: MouseEvent<HTMLAnchorElement>) => showTip(label, e.currentTarget),
    onMouseLeave: () => setTip(null),
    onFocus: (e: React.FocusEvent<HTMLAnchorElement>) => showTip(label, e.currentTarget),
    onBlur: () => setTip(null),
  });

  return (
    <aside
      aria-label="Organizer workspace navigation"
      className={`hidden md:flex shrink-0 sticky top-[57px] h-[calc(100dvh-57px)] self-start flex-col bg-blue-900 text-blue-100 print:hidden ${
        expanded ? "w-60" : "w-[68px]"
      }`}
    >
      <div className={`flex items-center gap-2 p-3 ${expanded ? "" : "justify-center"}`}>
        {expanded && (
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Find a page</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-300" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a page"
              className="h-9 w-full rounded-md border border-blue-700 bg-blue-950 pl-8 pr-2 text-sm text-white placeholder:text-blue-300 focus-visible:outline-amber-400"
            />
          </label>
        )}
        <button
          type="button"
          onClick={() => {
            setExpanded((v) => !v);
            setQuery("");
            setTip(null);
          }}
          aria-label={expanded ? "Collapse navigation" : "Expand navigation"}
          aria-expanded={expanded}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-blue-200 hover:bg-blue-800 hover:text-white focus-visible:outline-amber-400"
        >
          {expanded ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
        </button>
      </div>

      <nav aria-label="Workspace pages" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-3">
        {groups.map((group) => (
          <div key={group.label}>
            {expanded && <div className="px-2.5 pb-1 text-xs text-blue-300">{group.label}</div>}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = activeSection === item.id;
                return (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      onClick={(e) => handleNavigate(item.id, e)}
                      {...tipHandlers(item.label)}
                      className={`flex h-9 items-center gap-3 rounded-md px-2.5 text-sm focus-visible:outline-amber-400 [&_svg]:h-[18px] [&_svg]:w-[18px] [&_svg]:shrink-0 ${
                        expanded ? "" : "justify-center"
                      } ${
                        active
                          ? "bg-amber-400 font-semibold text-slate-900"
                          : "text-blue-100 hover:bg-blue-800 hover:text-white"
                      }`}
                    >
                      {item.icon}
                      {expanded && <span className="truncate">{item.label}</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {groups.length === 0 && (
          <p className="px-2.5 text-sm text-blue-200">No page matches &quot;{query}&quot;.</p>
        )}
      </nav>

      <a
        href={`#${defaultSection}`}
        aria-label={`${accountName}, ${accountDetail}`}
        onClick={(e) => handleNavigate(defaultSection, e)}
        {...tipHandlers(accountName)}
        className={`flex items-center gap-3 border-t border-blue-800 p-3 hover:bg-blue-800 focus-visible:outline-amber-400 ${
          expanded ? "" : "justify-center"
        }`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-900">
          {getInitials(currentUser?.name)}
        </span>
        {expanded && (
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white">{accountName}</span>
            <span className="block truncate text-xs text-blue-200">{accountDetail}</span>
          </span>
        )}
      </a>

      {tip &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: tip.top, left: tip.left }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-sm text-white shadow-lg"
          >
            {tip.label}
          </div>,
          document.body
        )}
    </aside>
  );
};
