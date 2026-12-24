import { callAccounts } from "./accountsDb";

/** Choices that the site's admins make in the panel. Secrets never go here. */
export interface SiteSettings {
  /** Emails to real people. Off until an admin turns it on, also when an email service is connected. */
  emails: boolean;
  /** Off stops every registration on the site, for an emergency. */
  registrations: boolean;
  uploads: boolean;
  /** Messages from the contact form go here. */
  supportEmail: string;
}

export const DEFAULT_SETTINGS: SiteSettings = { emails: false, registrations: true, uploads: true, supportEmail: "" };

let cached: { at: number; value: SiteSettings } | null = null;
const CACHE_MS = 15_000;

export async function readSettings(isFresh = false): Promise<SiteSettings> {
  if (!isFresh && cached && Date.now() - cached.at < CACHE_MS && !process.env.VITEST) return cached.value;
  const saved = await callAccounts<Record<string, unknown>>("app_settings_read", {});
  const value: SiteSettings = {
    emails: typeof saved.emails === "boolean" ? saved.emails : DEFAULT_SETTINGS.emails,
    registrations: typeof saved.registrations === "boolean" ? saved.registrations : DEFAULT_SETTINGS.registrations,
    uploads: typeof saved.uploads === "boolean" ? saved.uploads : DEFAULT_SETTINGS.uploads,
    supportEmail: typeof saved.supportEmail === "string" ? saved.supportEmail : "",
  };
  cached = { at: Date.now(), value };
  return value;
}
