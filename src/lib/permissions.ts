import type {
  OrganizerAccount,
  StationRole,
  VolunteerPermission,
  VolunteerRoleId,
} from "@/types";
import { STATION_MODES, type DashboardSectionId } from "./stationMode";

export interface PermissionMeta {
  id: VolunteerPermission;
  label: string;
  description: string;
}

export const ALL_VOLUNTEER_PERMISSIONS: PermissionMeta[] = [
  {
    id: "gate_scanner",
    label: "Gate QR Scanner",
    description: "Scan participant QR passes and check squads in at the venue.",
  },
  {
    id: "on_spot_register",
    label: "On-Spot Registration",
    description: "Register walk-in participants & issue instant gate passes.",
  },
  {
    id: "name_list",
    label: "Participant Name List",
    description: "View event attendee roster and mark member presence.",
  },
  {
    id: "manage_events",
    label: "Create / Edit Events & Phases",
    description: "Create, edit, delete events, QR posters, and submission phases.",
  },
  {
    id: "submissions",
    label: "Submissions & GitHub Verifier",
    description: "Review project links, phases, and live commit history.",
  },
  {
    id: "judging",
    label: "Rubrics & Judging",
    description: "Configure scoring criteria and submit team evaluations.",
  },
  {
    id: "leaderboard",
    label: "Leaderboard & Winners",
    description: "View live standings and lock finalized Top 3 winners.",
  },
  {
    id: "certificates",
    label: "Certificate Studio",
    description: "Design templates, inspect galleries, and issue certificates.",
  },
  {
    id: "naac_dossier",
    label: "NAAC Compliance Dossier",
    description: "View and export institutional IQAC / NAAC event reports.",
  },
];

export interface VolunteerRolePreset {
  id: VolunteerRoleId;
  label: string;
  shortLabel: string;
  description: string;
  permissions: VolunteerPermission[];
}

export const VOLUNTEER_ROLE_PRESETS: Record<VolunteerRoleId, VolunteerRolePreset> = {
  registration_desk: {
    id: "registration_desk",
    label: "Registration Desk",
    shortLabel: "Registration Desk",
    description: "Gate QR scanner, on-spot walk-in registration, and attendance name list.",
    permissions: ["gate_scanner", "on_spot_register", "name_list"],
  },
  gate_only: {
    id: "gate_only",
    label: "Gate Check-In Only",
    shortLabel: "Gate Only",
    description: "Strictly limited to scanning Admit Pass QR codes at venue entry.",
    permissions: ["gate_scanner"],
  },
  submissions_desk: {
    id: "submissions_desk",
    label: "Submissions & Roster",
    shortLabel: "Submissions Desk",
    description: "Verify GitHub project submissions and inspect attendee name lists.",
    permissions: ["submissions", "name_list"],
  },
  judging_panel: {
    id: "judging_panel",
    label: "Judge / Jury Panel",
    shortLabel: "Judge Panel",
    description: "Score competing teams with rubrics, inspect deliverables, and view standings.",
    permissions: ["judging", "submissions", "leaderboard"],
  },
  certificate_desk: {
    id: "certificate_desk",
    label: "Certificates & NAAC Desk",
    shortLabel: "Cert Desk",
    description: "Manage Certificate Studio, winner certificates, and NAAC compliance dossiers.",
    permissions: ["certificates", "leaderboard", "naac_dossier"],
  },
  custom: {
    id: "custom",
    label: "Custom Access",
    shortLabel: "Custom Role",
    description: "Hand-pick exact permissions for specialized volunteers.",
    permissions: ["gate_scanner"],
  },
};

export type AccountLike = Pick<
  OrganizerAccount,
  | "id"
  | "accountRole"
  | "parentOrganizerId"
  | "volunteerRole"
  | "assignedPermissions"
  | "assignedEventIds"
  | "active"
>;

export function isVolunteerAccount(user?: AccountLike | null): boolean {
  return Boolean(user && user.accountRole === "volunteer");
}

export function getWorkspaceOwnerId(user?: AccountLike | null): string | undefined {
  if (!user) return undefined;
  if (user.accountRole === "volunteer" && user.parentOrganizerId) {
    return user.parentOrganizerId;
  }
  return user.id;
}

export function getEffectivePermissions(
  user?: AccountLike | null,
  deviceStationRole: StationRole = "all"
): Set<VolunteerPermission> {
  if (!user) return new Set();

  if (user.accountRole === "volunteer") {
    if (user.active === false) return new Set();
    return new Set(user.assignedPermissions || []);
  }

  // Primary organizer owners get full permissions unless narrowed on this device by Station Mode
  if (deviceStationRole === "scanner") {
    return new Set(["gate_scanner", "on_spot_register", "name_list"]);
  }
  if (deviceStationRole === "events") {
    return new Set(["manage_events", "on_spot_register", "name_list", "submissions"]);
  }
  if (deviceStationRole === "judging") {
    return new Set(["judging", "submissions", "leaderboard"]);
  }
  if (deviceStationRole === "certificates") {
    return new Set(["certificates", "leaderboard", "naac_dossier"]);
  }

  return new Set(ALL_VOLUNTEER_PERMISSIONS.map((p) => p.id));
}

export function hasPermission(
  user: AccountLike | null | undefined,
  permission: VolunteerPermission,
  deviceStationRole: StationRole = "all"
): boolean {
  return getEffectivePermissions(user, deviceStationRole).has(permission);
}

export function getAllowedSections(
  user?: AccountLike | null,
  deviceStationRole: StationRole = "all"
): DashboardSectionId[] {
  if (!user) return [];

  if (user.accountRole !== "volunteer") {
    return STATION_MODES[deviceStationRole]?.allowedSections || STATION_MODES.all.allowedSections;
  }

  if (user.active === false) return [];
  const perms = new Set(user.assignedPermissions || []);
  const sections: DashboardSectionId[] = [];

  if (
    perms.has("name_list") ||
    perms.has("on_spot_register") ||
    perms.has("manage_events")
  ) {
    sections.push("events");
  }
  if (perms.has("gate_scanner")) {
    sections.push("scanner");
  }
  if (perms.has("submissions")) {
    sections.push("submissions");
  }
  if (perms.has("judging")) {
    sections.push("judging");
  }
  if (perms.has("leaderboard")) {
    sections.push("leaderboard");
  }
  if (perms.has("certificates")) {
    sections.push("certificates");
  }
  if (perms.has("naac_dossier")) {
    sections.push("compliance");
  }

  return sections;
}

export function getDefaultSectionForUser(
  user?: AccountLike | null,
  deviceStationRole: StationRole = "all"
): DashboardSectionId {
  if (!user) return "events";
  if (user.accountRole !== "volunteer") {
    return STATION_MODES[deviceStationRole]?.defaultSection || "events";
  }

  const allowed = getAllowedSections(user, deviceStationRole);
  const priorityOrder: DashboardSectionId[] = [
    "scanner",
    "events",
    "judging",
    "submissions",
    "leaderboard",
    "certificates",
    "compliance",
  ];
  for (const sec of priorityOrder) {
    if (allowed.includes(sec)) return sec;
  }
  return allowed[0] || "events";
}

export function getRoleDisplayLabel(user?: AccountLike | null): string {
  if (!user || user.accountRole !== "volunteer") return "Owner";
  if (user.volunteerRole && user.volunteerRole in VOLUNTEER_ROLE_PRESETS) {
    return VOLUNTEER_ROLE_PRESETS[user.volunteerRole].shortLabel;
  }
  return "Volunteer Staff";
}

export function canVolunteerPerformWorkspaceAction(
  user: AccountLike,
  action?: string
): { allowed: boolean; error?: string } {
  if (user.accountRole !== "volunteer") {
    return { allowed: true };
  }
  if (user.active === false) {
    return {
      allowed: false,
      error: "This volunteer account has been deactivated by the organizer.",
    };
  }

  const perms = new Set(user.assignedPermissions || []);
  switch (action) {
    case "upsertEvent":
    case "deleteEvent":
      return perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Only organizers or event managers can create or modify events." };
    case "registerTeam":
      return perms.has("on_spot_register") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit on-spot registration." };
    case "checkInTeam":
    case "toggleCheckIn":
    case "toggleMemberPresence":
      return perms.has("gate_scanner") || perms.has("name_list") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit gate check-in or attendance updates." };
    case "submitMilestone":
      return perms.has("submissions") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit managing submissions." };
    case "upsertRubric":
    case "deleteRubric":
    case "submitJudgeScore":
      return perms.has("judging") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit judging or rubric changes." };
    case "finalizeLeaderboard":
      return perms.has("leaderboard") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit finalizing the leaderboard." };
    case "syncCertificateIndex":
      return perms.has("certificates") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit generating certificates." };
    case "syncWorkspace":
      return { allowed: true };
    default:
      return { allowed: true };
  }
}
