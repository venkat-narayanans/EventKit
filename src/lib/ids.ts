import type { CertificateBatchType } from "@/types";
import { sha256Hex } from "./security";

// No 0/O, 1/I/L or U, so a number read aloud at a gate is hard to get wrong.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function randomCode(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of Array.from(randomBytes(length * 2))) {
      // Skip the uneven tail, so every character is equally likely.
      if (byte < 240 && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** A record id that two devices can create at the same moment without a clash. */
export function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${randomCode(10).toLowerCase()}`;
}

/**
 * The pass number is the secret on an admit pass. Ten random characters cannot
 * be guessed, and gate devices can still check it offline against their roster.
 */
export function newTicketId(): string {
  return `CF-TKT-${randomCode(10)}`;
}

const LETTER: Record<CertificateBatchType, string> = { participation: "P", winner: "W", judge: "J", mentor: "M", volunteer: "V" };

/** Joins a squad, so it is as hard to guess as a pass number. */
export const newInviteCode = (): string => randomCode(10);

/**
 * The same person at the same event always gets the same certificate number,
 * so generating a batch again does not break certificates already handed out.
 * The event's secret `seed` comes from the server, so nobody else can work the number out.
 */
export function certificateCodeFor(
  batchType: CertificateBatchType,
  eventId: string,
  recipientKey: string,
  seed = ""
): string {
  const hash = sha256Hex(`${seed && `${seed}|`}${batchType}|${eventId}|${recipientKey}`);
  let code = "";
  for (let i = 0; i < 10; i++) {
    code += ALPHABET[parseInt(hash.slice(i * 6, i * 6 + 6), 16) % ALPHABET.length];
  }
  return `FST-${LETTER[batchType]}-${code}`;
}
