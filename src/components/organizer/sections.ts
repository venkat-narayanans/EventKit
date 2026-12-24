import {
  Award,
  CalendarDays,
  FileText,
  FolderGit2,
  IndianRupee,
  LifeBuoy,
  ListChecks,
  Mail,
  Megaphone,
  ScanLine,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { DashboardSectionId } from "@/lib/stationMode";

export interface WorkspaceSection {
  id: DashboardSectionId;
  label: string;
  icon: LucideIcon;
}

/** The one list of workspace pages. The sidebar and the phone menu both read it. */
export const SECTION_GROUPS: Array<{ label: string; items: WorkspaceSection[] }> = [
  {
    label: "On the day",
    items: [
      { id: "events", label: "Events", icon: CalendarDays },
      { id: "scanner", label: "Check-in", icon: ScanLine },
      { id: "submissions", label: "Submissions", icon: FolderGit2 },
      { id: "mentors", label: "Mentor help", icon: LifeBuoy },
    ],
  },
  {
    label: "Judging and after",
    items: [
      { id: "judging", label: "Judging", icon: ListChecks },
      { id: "leaderboard", label: "Results", icon: Trophy },
      { id: "certificates", label: "Certificates", icon: Award },
      { id: "compliance", label: "NAAC report", icon: FileText },
    ],
  },
  {
    label: "People and money",
    items: [
      { id: "volunteers", label: "Volunteers", icon: Users },
      { id: "payments", label: "Payments", icon: IndianRupee },
      { id: "messages", label: "Messages", icon: Mail },
      { id: "sponsors", label: "Sponsors and alerts", icon: Megaphone },
    ],
  },
];
