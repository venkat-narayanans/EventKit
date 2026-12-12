"use client";

import React, { useEffect, useState } from "react";
import {
  Award,
  FileCheck2,
  GitBranch,
  GraduationCap,
  Layers,
  ScanLine,
  Trophy,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import {
  loadLocalStationState,
  STATION_MODES,
  type DashboardSectionId,
} from "@/lib/stationMode";
import {
  SideNav,
  SideNavItem,
  SideNavSection,
} from "@/components/ui/astryx-side-nav-section";

interface NavGroupItem {
  id: DashboardSectionId;
  label: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; items: NavGroupItem[] }> = [
  {
    title: "Operations",
    items: [
      { id: "events", label: "Events & Roster", icon: Layers },
      { id: "scanner", label: "Gate Scanner", icon: ScanLine },
      { id: "submissions", label: "Submissions", icon: GitBranch },
    ],
  },
  {
    title: "Judging & Credentials",
    items: [
      { id: "judging", label: "Rubrics & Judging", icon: FileCheck2 },
      { id: "leaderboard", label: "Leaderboard", icon: Trophy },
      { id: "certificates", label: "Cert Studio", icon: Award },
    ],
  },
  {
    title: "Institutional",
    items: [{ id: "compliance", label: "NAAC Dossier", icon: GraduationCap }],
  },
];

export const OrganizerSideNav: React.FC = () => {
  const { activeSection, setActiveSection, selectedEventId, currentUser } = useStore();
  const [station, setStation] = useState(() => loadLocalStationState());

  useEffect(() => {
    const syncStation = () => setStation(loadLocalStationState());
    syncStation();
    window.addEventListener("storage", syncStation);
    window.addEventListener("festra:station-changed", syncStation);
    return () => {
      window.removeEventListener("storage", syncStation);
      window.removeEventListener("festra:station-changed", syncStation);
    };
  }, []);

  const stationMeta = STATION_MODES[station.role];

  const handleSelectSection = (sectionId: DashboardSectionId) => {
    setActiveSection(sectionId);
    pushAppUrl({
      view: "dashboard",
      section: sectionId,
      eventId: selectedEventId || undefined,
    });
  };

  return (
    <aside
      aria-label="Organizer workspace navigation"
      className="hidden md:block w-60 lg:w-64 shrink-0 sticky top-20 self-start">
      <SideNav
        aria-label="Organizer sidebar"
        footer={
          <div className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-slate-500">
            <span className="truncate font-medium">Station Mode</span>
            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
              {stationMeta.shortLabel}
            </span>
          </div>
        }>
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) =>
            stationMeta.allowedSections.includes(item.id)
          );
          if (visibleItems.length === 0) return null;

          return (
            <SideNavSection key={group.title} title={group.title}>
              {visibleItems.map((item) => (
                <SideNavItem
                  key={item.id}
                  label={item.label}
                  icon={item.icon}
                  isSelected={activeSection === item.id}
                  onClick={() => handleSelectSection(item.id)}
                />
              ))}
            </SideNavSection>
          );
        })}
      </SideNav>
    </aside>
  );
};
