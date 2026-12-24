import { SITE_URL } from "./seo";

// Compact pure-TypeScript SHA-256 so synchronous password hashing works identically
// across Browser, Node.js, Edge Runtime, and Vitest without external dependencies.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const msgLen = utf8.length;
  const bitLen = msgLen * 8;
  const totalBytes = Math.ceil((msgLen + 9) / 64) * 64;
  const bytes = new Uint8Array(totalBytes);

  for (let i = 0; i < msgLen; i++) {
    bytes[i] = utf8.charCodeAt(i);
  }
  bytes[msgLen] = 0x80;

  const view = new DataView(bytes.buffer);
  view.setUint32(totalBytes - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalBytes - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < totalBytes; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export function generateRandomHex(byteLength: number = 16): string {
  const arr = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLength; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const PASSWORD_PREFIX = "festra$sha256$";
const HASH_ROUNDS = 1000;

/**
 * Hashes a user password with a random per-account salt and iterated SHA-256 stretching
 * so raw plaintext credentials are never persisted in local storage or IndexedDB.
 */
export function hashPassword(password: string, explicitSalt?: string): string {
  const salt = explicitSalt || generateRandomHex(16);
  let digest = sha256Hex(`${salt}:${password}`);
  for (let i = 0; i < HASH_ROUNDS; i++) {
    digest = sha256Hex(`${digest}:${salt}:${i}`);
  }
  return `${PASSWORD_PREFIX}${salt}$${digest}`;
}

export function isHashedPassword(stored: string): boolean {
  return typeof stored === "string" && stored.startsWith(PASSWORD_PREFIX);
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!password || !stored) return false;
  if (!isHashedPassword(stored)) {
    return constantTimeEqual(password, stored);
  }

  const parts = stored.slice(PASSWORD_PREFIX.length).split("$");
  if (parts.length !== 2) return false;
  const [salt, expectedDigest] = parts;
  if (!salt || !expectedDigest) return false;

  const computed = hashPassword(password, salt);
  const actualDigest = computed.slice(`${PASSWORD_PREFIX}${salt}$`.length);
  return constantTimeEqual(actualDigest, expectedDigest);
}

/**
 * Escapes HTML special characters to prevent XSS / template injection in emails or markup.
 */
export function escapeHtml(value: string | undefined | null): string {
  if (!value) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\//g, "&#x2F;");
}

/**
 * Strips CR/LF/NUL characters to prevent SMTP/HTTP header injection attacks.
 */
export function stripControlChars(value: string | undefined | null, maxLen = 200): string {
  if (!value) return "";
  return String(value)
    .replace(/[\r\n\0\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function isValidEmail(email: string): boolean {
  const trimmed = (email || "").trim();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/**
 * Prevents phishing link injection by ensuring certificate verification URLs
 * only ever point to canonical SITE_URL or same-host local origins.
 */
export function validateSafeOrigin(candidate?: string, requestHost?: string | null): string {
  if (!candidate) return SITE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return SITE_URL;
    }

    const siteHost = new URL(SITE_URL).hostname.toLowerCase();
    const candidateHost = parsed.hostname.toLowerCase();

    if (candidateHost === siteHost) {
      return parsed.origin;
    }

    if (requestHost) {
      const normalizedReqHost = requestHost.split(":")[0].toLowerCase();
      if (candidateHost === normalizedReqHost) {
        return parsed.origin;
      }
    }

    if (
      process.env.NODE_ENV !== "production" &&
      (candidateHost === "localhost" || candidateHost === "127.0.0.1")
    ) {
      return parsed.origin;
    }

    return SITE_URL;
  } catch {
    return SITE_URL;
  }
}

export function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0].trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Enforces basic Same-Origin checks for state-changing browser API requests.
 */
export function verifySameOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    // Non-browser server/CLI calls have no Origin header
    return true;
  }

  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const requestHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      ""
    ).toLowerCase();

    if (requestHost && originHost === requestHost) {
      return true;
    }

    const canonicalHost = new URL(SITE_URL).host.toLowerCase();
    return originHost === canonicalHost;
  } catch {
    return false;
  }
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateLimitEntry>();
const MAX_BUCKETS = 2000;

/** Test hook: a server that has not counted anything yet. */
export const resetRateLimits = (): void => rateBuckets.clear();

/**
 * Sliding fixed-window per-IP rate limiter protecting public API routes from abuse.
 */
export function checkRateLimit(
  bucketKey: string,
  limit: number = 30,
  windowMs: number = 60_000
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();

  if (rateBuckets.size > MAX_BUCKETS) {
    for (const [key, entry] of rateBuckets.entries()) {
      if (entry.resetAt <= now) {
        rateBuckets.delete(key);
      }
    }
  }

  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: 0,
  };
}
