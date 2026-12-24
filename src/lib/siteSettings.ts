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
  let saved: Record<string, { v?: unknown }>;
  try {
    saved = await callAccounts("app_settings_read", {});
  } catch (error) {
    if (isFresh) throw error;
    // A problem with the settings must not close the site. Emails stay off.
    return cached?.value || DEFAULT_SETTINGS;
  }
  const get = <T>(name: keyof SiteSettings, fallback: T): T =>
    typeof saved[name]?.v === typeof fallback ? (saved[name].v as T) : fallback;
  const value: SiteSettings = {
    emails: get("emails", DEFAULT_SETTINGS.emails),
    registrations: get("registrations", DEFAULT_SETTINGS.registrations),
    uploads: get("uploads", DEFAULT_SETTINGS.uploads),
    supportEmail: get("supportEmail", DEFAULT_SETTINGS.supportEmail),
  };
  cached = { at: Date.now(), value };
  return value;
}

/** After a change, so this server uses it at once. Others follow within seconds. */
export const forgetSettings = (): void => {
  cached = null;
};
