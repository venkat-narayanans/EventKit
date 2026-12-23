/** Used for events saved before the time zone was stored: India, UTC+5:30. */
const DEFAULT_OFFSET_MINUTES = -330;

/**
 * Event times are typed as local campus time without a zone. Servers run in
 * UTC, so the organizer's zone has to be applied before comparing with now.
 */
export function parseEventTime(
  value: string | undefined,
  offsetMinutes: number = DEFAULT_OFFSET_MINUTES
): number | null {
  if (!value) return null;
  if (/(z|[+-]\d{2}:?\d{2})$/i.test(value) && value.includes("T")) {
    const exact = Date.parse(value);
    return Number.isNaN(exact) ? null : exact;
  }
  const asUtc = Date.parse(value.includes("T") ? `${value}Z` : `${value}T23:59:59Z`);
  return Number.isNaN(asUtc) ? null : asUtc + offsetMinutes * 60_000;
}

export function hasPassed(
  value: string | undefined,
  offsetMinutes?: number,
  now: number = Date.now()
): boolean {
  const at = parseEventTime(value, offsetMinutes);
  // "Closes at 23:59" includes the whole of that minute.
  return at !== null && now >= at + 60_000;
}
