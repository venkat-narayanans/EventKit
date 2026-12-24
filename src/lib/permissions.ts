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
    label: "Check-in",
    description: "Scan passes at the venue.",
  },
  {
    id: "on_spot_register",
    label: "Walk-ins",
    description: "Register people who arrive without a pass.",
  },
  {
    id: "name_list",
    label: "Name list",
    description: "See who registered and mark them present.",
  },
  {
    id: "manage_events",
    label: "Events",
    description: "Create, edit and delete events and phases.",
  },
  {
    id: "submissions",
    label: "Submissions",
    description: "See project links and commits.",
  },
  {
    id: "judging",
    label: "Judging",
    description: "Set criteria and score squads.",
  },
  {
    id: "leaderboard",
    label: "Results",
    description: "See the ranking and make it final.",
  },
  {
    id: "certificates",
    label: "Certificates",
    description: "Design and send certificates.",
  },
  {
    id: "naac_dossier",
    label: "NAAC report",
    description: "View and print the report.",
  },
  {
    id: "mentor_queue",
    label: "Mentor help",
    description: "Answer squads who ask for a mentor.",
  },
  {
    id: "sponsor_portal",
    label: "Sponsors and alerts",
    description: "Add sponsor prizes and send alerts.",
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
    label: "Registration desk",
    shortLabel: "Registration desk",
    description: "Scan passes, add walk-ins and see the name list.",
    permissions: ["gate_scanner", "on_spot_register", "name_list"],
  },
  gate_only: {
    id: "gate_only",
    label: "Gate",
    shortLabel: "Gate",
    description: "Scan passes only.",
    permissions: ["gate_scanner"],
  },
  submissions_desk: {
    id: "submissions_desk",
    label: "Submissions desk",
    shortLabel: "Submissions desk",
    description: "See projects and the name list.",
    permissions: ["submissions", "name_list"],
  },
  judging_panel: {
    id: "judging_panel",
    label: "Judge",
    shortLabel: "Judge",
    description: "Score squads, open their projects and see results.",
    permissions: ["judging", "submissions", "leaderboard"],
  },
  certificate_desk: {
    id: "certificate_desk",
    label: "Certificates desk",
    shortLabel: "Certificates",
    description: "Make certificates and the NAAC report.",
    permissions: ["certificates", "leaderboard", "naac_dossier"],
  },
  mentor_desk: {
    id: "mentor_desk",
    label: "Mentor",
    shortLabel: "Mentor",
    description: "Answer requests for help.",
    permissions: ["mentor_queue"],
  },
  sponsor_desk: {
    id: "sponsor_desk",
    label: "Sponsor",
    shortLabel: "Sponsor",
    description: "Add sponsor prizes and see who entered.",
    permissions: ["sponsor_portal", "submissions"],
  },
  custom: {
    id: "custom",
    label: "Custom",
    shortLabel: "Custom",
    description: "Choose the pages yourself.",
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

/**
 * A judge sees only their own squads and marks until the results are final. Volunteers who
 * also run the event, make certificates or write the report need the whole picture.
 */
export function isJudgeOnly(user: AccountLike | null | undefined): boolean {
  if (user?.accountRole !== "volunteer") return false;
  const perms = getEffectivePermissions(user);
  return (
    perms.has("judging") &&
    !perms.has("manage_events") &&
    !perms.has("certificates") &&
    !perms.has("naac_dossier")
  );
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
  if (perms.has("mentor_queue")) {
    sections.push("mentors");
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
  if (perms.has("sponsor_portal")) {
    sections.push("sponsors");
  }
  if (perms.has("manage_events")) {
    sections.push("messages");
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
    "mentors",
    "judging",
    "submissions",
    "sponsors",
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
  return "Volunteer";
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
    case "setEventStage":
    case "saveCoupon":
    case "sendMessage":
    case "testMessage":
    case "cancelMessage":
    case "deleteEvent":
      return perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Only organizers or event managers can create or modify events." };
    case "registerTeam":
      return perms.has("on_spot_register") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit on-spot registration." };
    case "decideRegistration":
    case "cancelRegistration":
    case "setPaymentStatus":
      return perms.has("on_spot_register") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit confirming payments." };
    case "checkInTeam":
    case "setCheckIn":
    case "setMemberPresence":
    case "toggleCheckIn":
    case "toggleMemberPresence":
    case "recordCheckpointScan":
    case "syncOfflineCheckpointScans":
      return perms.has("gate_scanner") || perms.has("name_list") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit gate check-in or attendance updates." };
    case "upsertCheckpoint":
    case "deleteCheckpoint":
      return perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Only organizers can manage event checkpoints." };
    case "readSubmissions":
      return perms.has("submissions") || perms.has("judging") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit reading submissions." };
    case "submitMilestone":
      return perms.has("submissions") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit managing submissions." };
    case "upsertJudgeAssignment":
      return perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Only organizers can choose who judges which squad." };
    case "upsertRubric":
    case "deleteRubric":
      return perms.has("manage_events") || (perms.has("judging") && !isJudgeOnly(user))
        ? { allowed: true }
        : { allowed: false, error: "Only the organizer can change how squads are scored." };
    case "submitJudgeScore":
    case "declareConflict":
      return perms.has("judging") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit judging or rubric changes." };
    case "publishResults":
    case "finalizeLeaderboard":
      return (perms.has("leaderboard") && !isJudgeOnly(user)) || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit finalizing the leaderboard." };
    case "syncCertificateIndex":
    case "revokeCertificate":
      return perms.has("certificates") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your volunteer role does not permit generating or revoking certificates." };
    case "createMentorTicket":
    case "claimMentorTicket":
    case "resolveMentorTicket":
      return perms.has("mentor_queue") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your role does not permit claiming or resolving mentor tickets." };
    case "upsertSponsorBounty":
    case "deleteSponsorBounty":
      return perms.has("sponsor_portal") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your role does not permit managing sponsor bounties." };
    case "broadcastEventAlert":
      return perms.has("sponsor_portal") || perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your role does not permit broadcasting event alerts." };
    case "respondJoinRequest":
      return perms.has("manage_events")
        ? { allowed: true }
        : { allowed: false, error: "Your role does not permit answering squad requests." };
    case "syncWorkspace":
      return { allowed: true };
    default:
      return { allowed: false, error: "Your volunteer role does not permit this action." };
  }
}
