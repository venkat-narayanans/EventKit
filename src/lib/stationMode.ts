import type { StationRole } from "@/types";
import { sha256Hex } from "./security";

export type DashboardSectionId =
  | "events"
  | "scanner"
  | "submissions"
  | "mentors"
  | "judging"
  | "leaderboard"
  | "certificates"
  | "compliance"
  | "sponsors"
  | "volunteers"
  | "messages"
  /** Only for the organizer who owns the workspace. */
  | "payments"
  /** Open to everyone who is signed in, unless a PIN holds this device on its pages. */
  | "account";

export interface StationMeta {
  id: StationRole;
  label: string;
  shortLabel: string;
  allowedSections: DashboardSectionId[];
  defaultSection: DashboardSectionId;
  allowEventMutate: boolean;
}

export const STATION_MODES: Record<StationRole, StationMeta> = {
  all: {
    id: "all",
    label: "Everything",
    shortLabel: "Everything",
    allowedSections: [
      "events",
      "scanner",
      "submissions",
      "mentors",
      "judging",
      "leaderboard",
      "certificates",
      "compliance",
      "sponsors",
      "volunteers",
      "payments",
      "messages",
    ],
    defaultSection: "events",
    allowEventMutate: true,
  },
  scanner: {
    id: "scanner",
    label: "Check-in only",
    shortLabel: "Check-in only",
    allowedSections: ["scanner", "events"],
    defaultSection: "scanner",
    allowEventMutate: false,
  },
  events: {
    id: "events",
    label: "Events only",
    shortLabel: "Events only",
    allowedSections: ["events", "submissions"],
    defaultSection: "events",
    allowEventMutate: true,
  },
  judging: {
    id: "judging",
    label: "Judging only",
    shortLabel: "Judging only",
    allowedSections: ["judging", "submissions", "leaderboard"],
    defaultSection: "judging",
    allowEventMutate: false,
  },
  certificates: {
    id: "certificates",
    label: "Certificates only",
    shortLabel: "Certificates only",
    allowedSections: ["certificates", "leaderboard", "compliance"],
    defaultSection: "certificates",
    allowEventMutate: false,
  },
};

const STATION_STORAGE_KEY = "festra-device-station-v1";

export interface LocalDeviceStationState {
  role: StationRole;
  locked: boolean;
  pinHash?: string;
}

const DEFAULT_STATION_STATE: LocalDeviceStationState = {
  role: "all",
  locked: false,
};

export function loadLocalStationState(): LocalDeviceStationState {
  if (typeof window === "undefined") return DEFAULT_STATION_STATE;
  try {
    const raw = window.localStorage.getItem(STATION_STORAGE_KEY);
    if (!raw) return DEFAULT_STATION_STATE;
    const parsed = JSON.parse(raw) as Partial<LocalDeviceStationState>;
    const role: StationRole =
      parsed.role && parsed.role in STATION_MODES ? parsed.role : "all";
    return {
      role,
      locked: Boolean(parsed.locked && parsed.pinHash),
      pinHash: parsed.pinHash,
    };
  } catch {
    return DEFAULT_STATION_STATE;
  }
}

export function saveLocalStationState(next: LocalDeviceStationState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STATION_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("festra-station-change", { detail: next }));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function hashStationPin(pin: string): string {
  return sha256Hex(`festra-station:${pin.trim()}`);
}

export function verifyStationPin(pin: string, pinHash?: string): boolean {
  if (!pin || !pinHash) return false;
  return hashStationPin(pin) === pinHash;
}
