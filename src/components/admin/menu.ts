import {
  Award, Banknote, Building2, CalendarDays, ClipboardList, FileText, Gavel, LayoutDashboard, Mail,
  ScrollText, Settings, ShieldAlert, TrendingUp, Users, type LucideIcon,
} from "lucide-react";

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  /** Pages under this item: address after /admin/, name of the table, and the tab's label. */
  tabs: Array<{ path: string; table?: string; label: string }>;
  isAdminOnly?: boolean;
}

export const MENU: MenuItem[] = [
  { label: "Overview", icon: LayoutDashboard, tabs: [{ path: "", label: "Overview" }] },
  { label: "Events", icon: CalendarDays, tabs: [{ path: "events", table: "events", label: "Events" }] },
  { label: "People", icon: Users, tabs: [{ path: "people", table: "users", label: "People" }] },
  { label: "Organisers", icon: Building2, tabs: [{ path: "organisers", table: "organizers", label: "Organisers" }] },
  {
    label: "Registrations",
    icon: ClipboardList,
    tabs: [
      { path: "registrations", table: "registrations", label: "Registrations" },
      { path: "checkins", table: "checkins", label: "Check-ins" },
    ],
  },
  {
    label: "Squads and work",
    icon: FileText,
    tabs: [
      { path: "submissions", table: "submissions", label: "Submissions" },
      { path: "squads", table: "teams", label: "Squads" },
    ],
  },
  { label: "Judging", icon: Gavel, tabs: [{ path: "judging", table: "judging", label: "Judging" }], isAdminOnly: true },
  { label: "Certificates", icon: Award, tabs: [{ path: "certificates", table: "certificates", label: "Certificates" }] },
  {
    label: "Payments",
    icon: Banknote,
    isAdminOnly: true,
    tabs: [
      { path: "payments", table: "payments", label: "Payments" },
      { path: "refunds", table: "refunds", label: "Refunds" },
      { path: "coupons", table: "coupons", label: "Coupons" },
      { path: "mismatches", table: "mismatches", label: "Mismatches" },
      { path: "webhooks", table: "webhooks", label: "From the provider" },
    ],
  },
  {
    label: "Messages",
    icon: Mail,
    tabs: [
      { path: "messages", table: "messages", label: "Messages" },
      { path: "emails", table: "emails", label: "Emails" },
    ],
  },
  {
    label: "Reports",
    icon: TrendingUp,
    isAdminOnly: true,
    tabs: [
      { path: "reports", table: "report-events", label: "By event" },
      { path: "report-days", table: "report-days", label: "By day" },
    ],
  },
  {
    label: "Security",
    icon: ShieldAlert,
    isAdminOnly: true,
    tabs: [
      { path: "alerts", table: "alerts", label: "Alerts" },
      { path: "security", table: "security", label: "Events" },
      { path: "backups", table: "backups", label: "Backups" },
    ],
  },
  { label: "Audit log", icon: ScrollText, tabs: [{ path: "audit", table: "audit", label: "Audit log" }], isAdminOnly: true },
  { label: "Settings", icon: Settings, tabs: [{ path: "settings", label: "Settings" }], isAdminOnly: true },
];

export const findMenu = (path: string) => {
  for (const item of MENU) {
    const tab = item.tabs.find((t) => t.path === path);
    if (tab) return { item, tab };
  }
  return null;
};
export const adminHref = (path: string) => (path ? `/admin/${path}` : "/admin");
