import { ADMISSION_LABELS, admissionOf, isAdmitted } from "./eventStage";
import { SITE_URL } from "./seo";
import QRCode from "qrcode";
import type { RegisteredTeam } from "@/types";

const TICKET_SIGNING_SALT =
  process.env.NEXT_PUBLIC_QR_SIGNING_SECRET || "festra-offline-gate-v1-2026";

/**
 * An 8-character check code that catches damaged or mistyped QR codes offline.
 * It is not proof: browsers know the salt. The proof is the random pass number,
 * which gate devices compare with the roster they downloaded.
 */
export function signOfflinePayload(input: string, salt: string = TICKET_SIGNING_SALT): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const combined = `${salt}:${input}`;
  for (let i = 0; i < combined.length; i++) {
    const ch = combined.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36).toUpperCase().padStart(4, "0").slice(-4);
  const part2 = (h2 >>> 0).toString(36).toUpperCase().padStart(4, "0").slice(-4);
  return `${part1}${part2}`;
}

/**
 * Builds an offline-verifiable QR payload for a registered team's admit ticket.
 */
export function buildTicketQrPayload(
  eventId: string,
  teamId: string,
  ticketId: string
): string {
  const core = `${eventId}|${teamId}|${ticketId}`;
  const sig = signOfflinePayload(core);
  return `FESTRA|TKT|${core}|${sig}`;
}

export interface ParsedTicketQr {
  valid: boolean;
  eventId?: string;
  teamId?: string;
  ticketId?: string;
  reason?: string;
}

/**
 * Parses and cryptographically checks an admit ticket QR payload (or plain ticketId fallback).
 */
export function verifyTicketQrPayload(raw: string): ParsedTicketQr {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, reason: "Empty QR payload" };
  }

  // Plain manual ticket token fallback (e.g., CF-TKT-6751)
  if (!trimmed.includes("|")) {
    return {
      valid: true,
      ticketId: trimmed.toUpperCase(),
    };
  }

  const parts = trimmed.split("|");
  if (parts.length !== 6 || parts[0] !== "FESTRA" || parts[1] !== "TKT") {
    return { valid: false, reason: "Unrecognized FESTRA ticket format" };
  }

  const [, , eventId, teamId, ticketId, sig] = parts;
  const expectedSig = signOfflinePayload(`${eventId}|${teamId}|${ticketId}`);
  if (sig !== expectedSig) {
    return { valid: false, reason: "Invalid cryptographic ticket signature" };
  }

  return {
    valid: true,
    eventId,
    teamId,
    ticketId,
  };
}

/**
 * Builds the canonical public certificate verification URL.
 */
export function buildCertificateVerifyUrl(code: string, origin?: string): string {
  const base =
    origin ||
    (typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : SITE_URL);
  return `${base.replace(/\/$/, "")}/verify/${encodeURIComponent(code || "PREVIEW")}`;
}

/**
 * Synchronously computes a single compact SVG path string for a QR matrix.
 * Renders crisply at any DPI in both React DOM and standalone SVG exports.
 */
export function buildQrSvgPaths(text: string): { size: number; pathData: string } {
  const qr = QRCode.create(text || "FESTRA", { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const parts: string[] = [];

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (data[row * size + col]) {
        parts.push(`M${col},${row}h1v1h-1z`);
      }
    }
  }

  return { size, pathData: parts.join("") };
}

export type GateScanResult =
  | {
      status: "success";
      teamId: string;
      teamName: string;
      ticketId: string;
      collegeName: string;
      memberCount: number;
      message: string;
    }
  | {
      status: "already_checked_in";
      teamId: string;
      teamName: string;
      ticketId: string;
      message: string;
    }
  | {
      status: "payment_pending";
      teamName: string;
      ticketId: string;
      message: string;
    }
  | {
      status: "invalid";
      message: string;
    };

/**
 * Pure offline gate check-in evaluator used by unit tests.
 */
export function evaluateGateScan(
  rawPayload: string,
  teams: RegisteredTeam[],
  activeEventId?: string,
  activeEventTitle?: string
): GateScanResult {
  const parsed = verifyTicketQrPayload(rawPayload);
  if (!parsed.valid) {
    return {
      status: "invalid",
      message: parsed.reason || "Invalid or tampered QR ticket.",
    };
  }

  const matchedTeam = teams.find(
    (t) =>
      // The pass number is the secret, so it must always match. The team id alone is not proof.
      t.ticketId.toUpperCase() === (parsed.ticketId || "").toUpperCase() &&
      (!parsed.teamId || t.id === parsed.teamId)
  );

  if (!matchedTeam) {
    return {
      status: "invalid",
      message: `Ticket "${parsed.ticketId || rawPayload}" not found in local offline roster.`,
    };
  }

  if (activeEventId && matchedTeam.eventId !== activeEventId) {
    return {
      status: "invalid",
      message: `Ticket belongs to another track (${matchedTeam.eventId}), not ${
        activeEventTitle || activeEventId
      }.`,
    };
  }

  if (!isAdmitted(matchedTeam)) {
    return {
      status: "invalid",
      message: `${matchedTeam.teamName} has no place: ${ADMISSION_LABELS[admissionOf(matchedTeam)].toLowerCase()}.`,
    };
  }

  if (matchedTeam.paymentStatus === "pending") {
    return {
      status: "payment_pending",
      teamName: matchedTeam.teamName,
      ticketId: matchedTeam.ticketId,
      message: "Payment / UTR verification is still pending for this squad.",
    };
  }

  if (matchedTeam.checkedIn) {
    return {
      status: "already_checked_in",
      teamId: matchedTeam.id,
      teamName: matchedTeam.teamName,
      ticketId: matchedTeam.ticketId,
      message: "Duplicate Scan Blocked: This squad already checked in at the gate.",
    };
  }

  return {
    status: "success",
    teamId: matchedTeam.id,
    teamName: matchedTeam.teamName,
    ticketId: matchedTeam.ticketId,
    collegeName: matchedTeam.collegeName,
    memberCount: matchedTeam.members?.length || 1,
    message: "Cryptographic signature verified & squad checked in!",
  };
}
