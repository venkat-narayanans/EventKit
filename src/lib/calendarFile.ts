import type { Event } from "@/types";
import { parseEventTime } from "./eventTime";
import { saveOrShareGeneratedFile } from "./mobileNative";
import { SITE_NAME } from "./seo";

const stamp = (time: number) => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, "");
const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** Calendar programs refuse lines over 75 bytes, so longer ones are folded. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = "";
  for (const ch of line) {
    if (new TextEncoder().encode(part + ch).length > 73) {
      parts.push(part);
      part = "";
    }
    part += ch;
  }
  return [...parts, part].join("\r\n ");
}

/** The event as a calendar file. Null when it has no dates. */
export function buildCalendarFile(event: Event, now: number = Date.now()): string | null {
  const start = parseEventTime(event.startDate, event.timezoneOffsetMinutes);
  const end = parseEventTime(event.endDate, event.timezoneOffsetMinutes);
  if (start === null) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${SITE_NAME}//Events//EN`,
    "BEGIN:VEVENT",
    `UID:${event.id}@${SITE_NAME.toLowerCase()}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end !== null && end > start ? end : start + 3_600_000)}`,
    `SUMMARY:${escape(event.title)}`,
    `LOCATION:${escape(event.venue)}`,
    `DESCRIPTION:${escape([event.tagline, event.onlineLink].filter(Boolean).join("\n"))}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].map(fold).join("\r\n");
}

export async function saveCalendarFile(event: Event): Promise<void> {
  const textContent = buildCalendarFile(event);
  if (!textContent) return;
  await saveOrShareGeneratedFile({
    filename: `${event.title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60) || "event"}.ics`,
    textContent,
    mimeType: "text/calendar;charset=utf-8",
    shareTitle: event.title,
  });
}
