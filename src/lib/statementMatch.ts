import { createHash } from "node:crypto";
import type { Event, PaymentCheck, RegisteredTeam } from "@/types";
import { getServerWorkspace, saveState } from "./serverStore";
import type { StatementEntry } from "./statement/parse";
import { emailTeam, notePayment } from "./eventActions";
import { isAdmitted } from "./eventStage";
import { feeOf, formatRupees, paymentChange } from "./teamFee";

/**
 * Confirms squads from the payments that an organiser's statement shows. The statement
 * comes from the organiser and no bank stands behind it, so this protects the
 * organiser from students, and not anyone from the organiser.
 */

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * A code that travels with the payment as its note. A bank that prints the note ties the
 * payment to one squad, even if that squad forgets its number or another one sends it.
 */
export function squadCode(teamId: string): string {
  const hash = createHash("sha256").update(`festra-squad-code:${teamId}`).digest();
  return `FS${Array.from(hash.subarray(0, 6), (b) => ALPHABET[b % 32]).join("")}`;
}

export interface StatementUpload {
  entries: StatementEntry[];
  /** The reference numbers the browser searched for. Only these can be called missing. */
  searched: string[];
  from?: string;
  to?: string;
  /** The UPI ID whose bank account the statement is from. */
  upiId?: string;
}

export interface StatementLine {
  teamId: string;
  teamName: string;
  eventId: string;
  reference?: string;
  paidPaise?: number;
  duePaise: number;
}

export interface StatementReport {
  confirmed: StatementLine[];
  problems: Array<StatementLine & { kind: PaymentCheck["result"] | "unclear" | "paid_twice" | "no_place" }>;
  /** Sent after the statement ends, or paid to another UPI ID. */
  notCovered: number;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
/** The day in India, where every UPI payment is dated. */
const indianDay = (iso: string | undefined, shiftDays = 0) =>
  new Date((Date.parse(iso || "") || 0) + 5.5 * 3_600_000 + shiftDays * DAY_MS).toISOString().slice(0, 10);

const strings = (value: unknown, pattern: RegExp, max: number): string[] =>
  Array.from(new Set((Array.isArray(value) ? value : []).slice(0, max).filter((v): v is string => typeof v === "string" && pattern.test(v))));

/** Never trusts the shape of what a browser sends. */
export function cleanUpload(body: Record<string, unknown>): StatementUpload {
  const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
  const list = (Array.isArray(body.entries) ? body.entries : []).slice(0, 5000) as Array<Record<string, unknown> | null>;
  return {
    entries: list.map((e) => ({
      references: strings(e?.references, /^\d{12}$/, 5),
      codes: strings(e?.codes, /^FS[2-9A-HJ-NP-Z]{6}$/, 5),
      paise: Number.isSafeInteger(e?.paise) ? (e?.paise as number) : null,
      date: day(e?.date) ?? null,
    })),
    searched: strings(body.searched, /^\d{12}$/, 20_000),
    from: day(body.from),
    to: day(body.to),
    upiId: typeof body.upiId === "string" ? body.upiId.slice(0, 200) : undefined,
  };
}

/** Squads of one organiser that sent a number and wait for an answer. */
export function waitingReferences(ownerId: string): string[] {
  const { events, teams } = getServerWorkspace();
  const mine = new Set(events.filter((e) => e.ownerId === ownerId).map((e) => e.id));
  return Array.from(
    new Set(
      teams.flatMap((t) =>
        mine.has(t.eventId) && t.paymentStatus === "pending" && /^\d{12}$/.test(t.utrNumber || "") ? [t.utrNumber!] : []
      )
    )
  );
}

export const duePaise = (team: RegisteredTeam, event: Event) => Math.round((team.feeDue ?? feeOf(team, event)) * 100);

/** Running this again with the same statement changes nothing. */
export function applyStatement(ownerId: string, confirmedBy: string, upload: StatementUpload, now = new Date()): StatementReport {
  const state = getServerWorkspace();
  const at = now.toISOString();
  const events = new Map(state.events.filter((e) => e.ownerId === ownerId).map((e) => [e.id, e]));
  const teams = state.teams.filter((t) => events.has(t.eventId));
  const byReference = new Map(teams.filter((t) => t.utrNumber).map((t) => [t.utrNumber!, t]));
  const byCode = new Map(teams.map((t) => [squadCode(t.id), t]));
  const used = new Map(state.usedReferences.filter((u) => u.ownerId === ownerId).map((u) => [u.reference, u.teamId]));
  const onlyUpi = (state.payeeDetails.find((p) => p.ownerId === ownerId)?.upiIds.length || 0) <= 1;

  const changes = new Map<string, Partial<RegisteredTeam>>();
  const newlyUsed: typeof state.usedReferences = [];
  const report: StatementReport = { confirmed: [], problems: [], notCovered: 0 };
  const handled = new Set<string>();

  const line = (team: RegisteredTeam, reference?: string, paidPaise?: number): StatementLine => ({
    teamId: team.id,
    teamName: team.teamName,
    eventId: team.eventId,
    reference,
    paidPaise,
    duePaise: duePaise(team, events.get(team.eventId)!),
  });
  const problem = (team: RegisteredTeam, kind: PaymentCheck["result"], reference?: string, paidPaise?: number) => {
    if (changes.has(team.id)) return;
    handled.add(team.id);
    report.problems.push({ ...line(team, reference, paidPaise), kind });
    changes.set(team.id, {
      // Returned money is no payment. The squad has to pay again.
      ...(kind === "returned" ? paymentChange("not_received", now) : {}),
      // The same answer again must not keep the place for longer.
      paymentCheck: { result: kind, at: team.paymentCheck?.result === kind ? team.paymentCheck.at : at, ...(paidPaise ? { receivedPaise: paidPaise } : {}) },
    });
  };
  const unclear = (team: RegisteredTeam, reference?: string) => {
    if (handled.has(team.id) || changes.has(team.id)) return;
    handled.add(team.id);
    report.problems.push({ ...line(team, reference), kind: "unclear" });
  };

  // Money that came in and went back again has the same number twice.
  const returned = new Set(upload.entries.flatMap((e) => (e.paise !== null && e.paise < 0 ? e.references : [])));
  // Payments that carry a code go first, because a code says whose payment it is.
  const entries = [...upload.entries].sort((a, b) => b.codes.length - a.codes.length);

  for (const entry of entries) {
    if (entry.paise !== null && entry.paise <= 0) {
      const sender = entry.references.map((r) => byReference.get(r)).find((t) => t?.paymentStatus === "pending");
      if (sender) problem(sender, "returned", entry.references[0]);
      continue;
    }
    const owners = entry.codes.map((c) => byCode.get(c)).filter((t): t is RegisteredTeam => Boolean(t));
    const claimants = entry.references.map((r) => byReference.get(r)).filter((t): t is RegisteredTeam => Boolean(t));
    const team = owners.length === 1 ? owners[0] : owners.length === 0 && claimants.length === 1 ? claimants[0] : undefined;
    if (!team) {
      [...owners, ...claimants].forEach((t) => t.paymentStatus === "pending" && unclear(t));
      continue;
    }
    const reference =
      team.utrNumber && entry.references.includes(team.utrNumber)
        ? team.utrNumber
        : entry.references.length === 1
        ? entry.references[0]
        : undefined;
    // Someone else sent the number of a payment that belongs to this squad.
    for (const other of claimants) {
      if (other.id !== team.id && other.paymentStatus === "pending") problem(other, "taken", other.utrNumber);
    }
    if (team.paymentStatus !== "pending") {
      const known = reference && (used.get(reference) === team.id || team.utrNumber === reference);
      if (reference && !known && owners.length === 1 && team.paymentStatus === "verified") {
        report.problems.push({ ...line(team, reference, entry.paise ?? undefined), kind: "paid_twice" });
      }
      continue;
    }
    if (changes.get(team.id)?.paymentStatus === "verified") {
      if (reference && changes.get(team.id)?.utrNumber !== reference && owners.length === 1) {
        report.problems.push({ ...line(team, reference, entry.paise ?? undefined), kind: "paid_twice" });
      }
      continue;
    }
    if (!reference || entry.paise === null || !entry.date) {
      unclear(team, reference);
      continue;
    }
    if (returned.has(reference)) {
      problem(team, "returned", reference);
      continue;
    }
    if (used.has(reference) && used.get(reference) !== team.id) {
      problem(team, "taken", reference);
      continue;
    }
    // An old payment to the same person is not this fee. One day of room for clocks and desks.
    if (entry.date < indianDay(team.registeredAt, -1)) {
      problem(team, "too_old", reference);
      continue;
    }
    if (entry.paise !== duePaise(team, events.get(team.eventId)!)) {
      problem(team, "amount", reference, entry.paise);
      continue;
    }
    handled.add(team.id);
    used.set(reference, team.id);
    newlyUsed.push({ ownerId, reference, teamId: team.id, at });
    // The money arrived, so it is written down, but this squad cancelled or was never let in.
    if (isAdmitted(team)) report.confirmed.push(line(team, reference, entry.paise));
    else report.problems.push({ ...line(team, reference, entry.paise), kind: "no_place" });
    changes.set(team.id, {
      ...paymentChange("verified", now),
      utrNumber: reference,
      paymentConfirmed: { by: "statement", name: confirmedBy, at },
    });
  }

  // A squad whose number should have been in this statement, and is not.
  const searched = new Set(upload.searched);
  for (const team of teams) {
    if (team.paymentStatus !== "pending" || !team.utrNumber || !isAdmitted(team) || handled.has(team.id)) continue;
    // An earlier statement did show this payment.
    if (team.paymentCheck && team.paymentCheck.result !== "not_found") continue;
    const sentAt = team.referenceSentAt || team.payingSince || team.registeredAt;
    const rightAccount = onlyUpi || !team.paidTo || !upload.upiId || team.paidTo === upload.upiId;
    const covered =
      upload.from && upload.to && upload.from <= indianDay(sentAt) && upload.to > indianDay(sentAt);
    if (searched.has(team.utrNumber) && rightAccount && covered) problem(team, "not_found", team.utrNumber);
    else report.notCovered += 1;
  }

  const isConfirmed = new Set(report.confirmed.map((c) => c.teamId));
  report.problems = report.problems.filter((p) => p.kind === "paid_twice" || !isConfirmed.has(p.teamId));

  if (changes.size > 0) {
    const usedNow = new Set(newlyUsed.map((u) => u.reference));
    saveState({
      ...state,
      teams: state.teams.map((t) => (changes.has(t.id) ? { ...t, ...changes.get(t.id) } : t)),
      usedReferences: [
        ...newlyUsed,
        ...state.usedReferences.filter((u) => u.ownerId !== ownerId || !usedNow.has(u.reference)),
      ],
    });
    for (const paid of report.confirmed) {
      notePayment({ teamId: paid.teamId, eventId: paid.eventId, what: "Confirmed from the statement", by: confirmedBy, amountPaise: paid.paidPaise });
      const team = teams.find((t) => t.id === paid.teamId);
      if (team) emailTeam(team, "paid", "payment received", `We received ${formatRupees(paid.paidPaise || paid.duePaise)}. Your pass number is ${team.ticketId}.`);
    }
    for (const found of report.problems) {
      const team = teams.find((t) => t.id === found.teamId);
      if (team && found.kind === "no_place") {
        notePayment({ teamId: found.teamId, eventId: found.eventId, what: "Paid without a place. This money should go back", by: confirmedBy, amountPaise: found.paidPaise });
        continue;
      }
      // The same statement again must not send the same bad news again.
      if (!team || found.kind === "paid_twice" || found.kind === "unclear" || team.paymentCheck?.result === found.kind) continue;
      notePayment({ teamId: found.teamId, eventId: found.eventId, what: `Statement check failed: ${found.kind.replace(/_/g, " ")}`, by: confirmedBy, amountPaise: found.paidPaise });
      emailTeam(team, "payment_problem", "a problem with your payment", `We could not confirm the payment of ${team.teamName}. Open your pass to see what to do.`);
    }
  }
  return report;
}
