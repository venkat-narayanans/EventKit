"use client";

import "@fontsource-variable/manrope";
import React, { useEffect, useMemo, useState, type MouseEvent } from "react";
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
import LiquidGlassExpandableSidebar, {
  type GlassNavGroup,
  type GlassNavItem,
} from "@/components/ui/liquid-glass-expandable-sidebar";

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

  const groups = useMemo<GlassNavGroup[]>(() => {
    return NAV_GROUPS.map((group) => {
      const visibleItems = group.items
        .filter((item) => allowedSections.includes(item.id))
        .map((item) => ({
          id: item.id,
          label: item.label,
          icon: item.icon,
          href: `#${item.id}`,
        }));

      return {
        label: group.label,
        items: visibleItems,
      };
    }).filter((group) => group.items.length > 0);
  }, [allowedSections]);

  const handleNavigate = (item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const sectionId = item.id as DashboardSectionId;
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

  const roleBadgeText = isVol
    ? getRoleDisplayLabel(currentUser)
    : stationMeta.shortLabel;
  const accountDetail = isVol
    ? `Volunteer • ${getRoleDisplayLabel(currentUser)}`
    : stationMeta.label;
  const defaultSection = getDefaultSectionForUser(currentUser, station.role);

  return (
    <aside
      aria-label="Organizer workspace navigation"
      className="hidden md:block shrink-0 sticky top-20 z-30 self-start [--gn-sidebar-inset:90px]">
      <LiquidGlassExpandableSidebar
        className="[&_.gn-sidebar-surface]:[--gn-scrim:42%]"
        style={{ fontFamily: '"Manrope Variable", Manrope, system-ui, sans-serif' }}
        groups={groups}
        activeId={activeSection}
        brand="Festra Studio"
        brandDetail={roleBadgeText}
        brandIcon={
          <span className="flex h-full w-full items-center justify-center rounded-[11px] bg-blue-600 text-white font-extrabold tracking-tight text-base leading-none">
            F
          </span>
        }
        account={{
          name: currentUser?.name || "Organizer",
          detail: accountDetail,
          initials: getInitials(currentUser?.name),
          href: `#${defaultSection}`,
        }}
        defaultExpanded={true}
        theme="light"
        accent="#2563eb"
        glass={{
          blur: 2,
          opacity: 0.08,
          saturation: 1.35,
          edge: 0.88,
          distortion: 24,
        }}
        selectionLight={0.95}
        onNavigate={handleNavigate}
      />
    </aside>
  );
};
