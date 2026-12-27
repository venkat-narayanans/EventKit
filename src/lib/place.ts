/**
 * Where this copy of the app runs: "production" for the live site, "preview" for a test copy,
 * or "local". Vercel says so in VERCEL_ENV. Our own server says so in FEZTRA_PLACE, which its
 * service file sets. The live site's data, keys and payment rules all depend on this answer.
 */
export function place(): string {
  return process.env.FEZTRA_PLACE || process.env.VERCEL_ENV || "local";
}

/** True on any host that visitors can reach. There, missing settings are an error. */
export function isHosted(): boolean {
  return Boolean(process.env.FEZTRA_PLACE || process.env.VERCEL);
}

/**
 * The address the visitor used, such as "https://feztra.online". On our own server Next.js
 * reports "localhost" in request.url, so sign-in would send people there. nginx passes the real
 * address on, and only answers to addresses it knows.
 */
export function originOf(request: Request): string {
  const host = request.headers.get("host");
  return process.env.FEZTRA_PLACE && host ? `https://${host}` : new URL(request.url).origin;
}
