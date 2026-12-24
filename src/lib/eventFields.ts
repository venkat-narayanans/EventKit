import type { Event, RegistrationQuestion } from "@/types";
import { isEventStage } from "./eventStage";
import { parseEventTime } from "./eventTime";
import { stripControlChars } from "./security";
import { isSafeHttpUrl } from "./serverSecurity";

const text = (value: unknown, max: number) => stripControlChars(typeof value === "string" ? value : "", max).trim();
const longText = (value: unknown, max: number) =>
  (typeof value === "string" ? value : "").replace(/\u0000/g, "").trim().slice(0, max);
const list = <T>(value: unknown, max: number): Array<Partial<T>> =>
  (Array.isArray(value) ? value : []).filter((v) => v && typeof v === "object").slice(0, max);
const cleanId = (value: unknown, fallback: string) =>
  typeof value === "string" && /^[\w-]{1,60}$/.test(value) ? value : fallback;

const COVER_URL = "/api/files?cover=";
/** Pictures are loaded once and kept by the browser. Lists carry only this address. */
export const withCoverUrl = (event: Event): Event =>
  event.bannerUrl
    ? { ...event, bannerUrl: `${COVER_URL}${encodeURIComponent(event.id)}&v=${event.bannerUrl.length}-${(event.updatedAt || "").replace(/\D/g, "")}` }
    : event;

/**
 * What an organiser may save about an event. Fields that belong to the site's admins, or that
 * the server works out, always come from the stored copy.
 */
export function cleanEvent(event: Event, existing?: Event): Event {
  const kept: Partial<Event> = {
    pausedAt: existing?.pausedAt,
    pauseReason: existing?.pauseReason,
    resultsPublishedAt: existing?.resultsPublishedAt,
    isHidden: undefined,
    certificateSeed: undefined,
    orgId: undefined,
    prizes: { first: "", second: "", third: "", pool: "", ...(existing?.prizes || {}), ...(event.prizes || {}) },
    rules: Array.isArray(event.rules) ? event.rules : existing?.rules || [],
  };
  const extra: Partial<Event> = {};
  if ("stage" in event) extra.stage = isEventStage(event.stage) ? event.stage : existing?.stage;
  if ("onlineLink" in event) {
    const link = text(event.onlineLink, 500);
    extra.onlineLink = link && isSafeHttpUrl(link) ? link : undefined;
  }
  if ("bannerUrl" in event) {
    const cover = typeof event.bannerUrl === "string" ? event.bannerUrl.trim() : "";
    const isPicture = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(cover) && cover.length < 300_000;
    // The screens get an address instead of the picture. It means: keep what is stored.
    extra.bannerUrl = isPicture ? cover : cover.startsWith(COVER_URL) ? existing?.bannerUrl : undefined;
  }
  if ("tracks" in event) {
    extra.tracks = list<{ id: string; name: string }>(event.tracks, 20)
      .map((t, i) => ({ id: cleanId(t.id, `track-${i + 1}`), name: text(t.name, 80) }))
      .filter((t) => t.name);
  }
  if ("faq" in event) {
    extra.faq = list<{ question: string; answer: string }>(event.faq, 30)
      .map((f) => ({ question: text(f.question, 200), answer: longText(f.answer, 1000) }))
      .filter((f) => f.question && f.answer);
  }
  if ("schedule" in event) {
    extra.schedule = list<{ at: string; title: string; place?: string }>(event.schedule, 60)
      .map((s) => ({ at: text(s.at, 30), title: text(s.title, 120), place: text(s.place, 120) || undefined }))
      .filter((s) => s.title && parseEventTime(s.at) !== null)
      .sort((a, b) => a.at.localeCompare(b.at));
  }
  if ("questions" in event) {
    extra.questions = list<RegistrationQuestion>(event.questions, 12)
      .map((q, i): RegistrationQuestion => {
        const options = (Array.isArray(q.options) ? q.options : []).map((o) => text(o, 80)).filter(Boolean).slice(0, 20);
        const kind = q.kind === "yes_no" || (q.kind === "choice" && options.length > 1) ? q.kind : "text";
        return {
          id: cleanId(q.id, `q-${i + 1}`),
          label: text(q.label, 200),
          kind,
          ...(kind === "choice" ? { options } : {}),
          required: Boolean(q.required),
        };
      })
      .filter((q) => q.label);
  }
  if ("needsApproval" in event) extra.needsApproval = Boolean(event.needsApproval);
  if ("hasWaitlist" in event) extra.hasWaitlist = Boolean(event.hasWaitlist);
  return { ...event, ...extra, ...kept };
}
