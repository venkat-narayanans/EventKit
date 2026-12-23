import type { PortalOrg } from "@/types";

/**
 * The student portal shows one organisation at a time: the one whose poster was
 * scanned last on this device. It is kept in localStorage, so the installed app
 * still opens the right college.
 */
const ORG_KEY = "festra-portal-org";

/** Marks the address that the home screen icon opens. See manifest.webmanifest. */
export const FROM_HOME = "home";

export interface PortalRequest {
  event?: string;
  org?: string;
}

export function loadPortalOrg(): PortalOrg | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(window.localStorage.getItem(ORG_KEY) || "null") as PortalOrg | null;
    return saved && typeof saved.id === "string" && saved.id
      ? { id: saved.id, name: String(saved.name || "") }
      : null;
  } catch {
    return null;
  }
}

export function savePortalOrg(org: PortalOrg): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ORG_KEY, JSON.stringify(org));
  } catch {
    // Private windows can refuse storage. The address still names the organisation.
  }
}

/**
 * Which organisation the portal should show. The address wins, because that is
 * what the student just scanned. The home screen icon is the exception: its
 * address was fixed on the day of the install, so a later scan is newer.
 */
export function getPortalRequest(
  search: string,
  saved: PortalOrg | null,
  ownOrgId?: string
): PortalRequest | null {
  const params = new URLSearchParams(search);
  if (params.get("from") === FROM_HOME && saved) return { org: saved.id };
  const event = params.get("event");
  if (event) return { event };
  const org = params.get("org");
  if (org) return { org };
  if (saved) return { org: saved.id };
  return ownOrgId ? { org: ownOrgId } : null;
}

/**
 * Reads a scanned poster code. Only the event and organisation are taken from it,
 * so a code can never send a student to another website.
 */
export function parsePosterCode(raw: string): PortalRequest | null {
  try {
    const params = new URL(raw.trim()).searchParams;
    if (params.get("view") !== "portal") return null;
    const event = params.get("event");
    const org = params.get("org");
    if (event) return { event };
    return org ? { org } : null;
  } catch {
    return null;
  }
}

/** Points the page's manifest at this organisation, so installing now keeps it. */
export function setManifestOrg(orgId: string): void {
  if (typeof document === "undefined") return;
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  const href = `/manifest.webmanifest?org=${encodeURIComponent(orgId)}`;
  if (link && link.getAttribute("href") !== href) link.setAttribute("href", href);
}
