import crypto from "crypto";

/**
 * Keys made from the one server secret. Each use gets its own key, and so does each
 * environment: public previews hold the same secret as the live site.
 */

const holder = globalThis as typeof globalThis & { __festraServerSessionSecret?: string };

function serverSecret(): string {
  const configured = process.env.FESTRA_SIGNING_SECRET || process.env.TICKET_SIGNING_SECRET;
  if (configured && configured.length >= 16) return configured;
  if (process.env.VERCEL) {
    throw new Error("FESTRA_SIGNING_SECRET is missing or shorter than 16 characters.");
  }
  holder.__festraServerSessionSecret ??= crypto.randomBytes(32).toString("hex");
  return holder.__festraServerSessionSecret;
}

function keyFor(use: string): Buffer {
  const place = process.env.VERCEL_ENV || "local";
  return Buffer.from(crypto.hkdfSync("sha256", serverSecret(), "", `${place}:${use}`, 32));
}

/** A keyed hash. Without the server secret, a short value cannot be guessed from it. */
export function keyedHash(use: string, value: string): string {
  return crypto.createHmac("sha256", keyFor(use)).update(value).digest("hex");
}

export function encryptSecret(use: string, value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(use), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
}

export function decryptSecret(use: string, stored: string): string {
  const [iv, tag, body] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(use), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}
