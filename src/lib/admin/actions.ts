import type { CertificateVerificationRecord, Event } from "@/types";
import { callAccounts } from "../accountsDb";
import { cancelTeam, changeTeam, decideRegistration, emailTeam, findTeam, notePayment, performEventAction, recordRefund, undoRefundOverPaid } from "../eventActions";
import { runDailyJobs } from "../daily";
import { flushMail } from "../mail";
import { getClientIp, isValidEmail, stripControlChars } from "../security";
import { auditSecurityEvent, maskEmail } from "../serverSecurity";
import { getServerWorkspace, revokeServerCertificate, runWorkspaceTransaction, saveState } from "../serverStore";
import { DEFAULT_SETTINGS, forgetSettings, type SiteSettings } from "../siteSettings";
import { whereFrom, writeAudit, type StaffPermission, type StaffSession } from "../staff";
import { formatRupees } from "../teamFee";
import type { ActionResult } from "../workspaceActions";
import { NOTE_TYPES } from "./records";

export interface ActionInput {
  target: string;
  values: Record<string, string>;
}
interface Outcome {
  ok: boolean;
  status?: number;
  error?: string;
  /** For the audit log. */
  recordType?: string;
  recordId?: string;
  before?: object;
  after?: object;
  /** Told to the person who pressed the button. */
  message?: string;
  /** The database already wrote the audit log in the same step. */
  isLogged?: boolean;
}
interface AdminAction {
  permission: StaffPermission;
  /** The person proves again who they are. */
  confirm?: boolean;
  run: (input: ActionInput, staff: StaffSession, request: Request) => Promise<Outcome>;
}

const no = (status: number, error: string): Outcome => ({ ok: false, status, error });
const reasonOf = (input: ActionInput) => stripControlChars(input.values.reason || "", 300).trim();
const NEEDS_REASON = no(400, "Write down the reason.");

const changeEvent = (id: string, action: (event: Event) => Partial<Event> | Outcome): Promise<Outcome> =>
  runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const event = state.events.find((e) => e.id === id);
    if (!event) return no(404, "This event no longer exists.");
    const change = action(event);
    if ("ok" in change) return change as Outcome;
    saveState({ ...state, events: state.events.map((e) => (e.id === id ? { ...e, ...change, updatedAt: new Date().toISOString() } : e)) });
    const pick = (e: Event) => ({ title: e.title, stage: e.stage || "registration_open", pausedAt: e.pausedAt, pauseReason: e.pauseReason });
    return { ok: true, recordType: "event", recordId: id, before: pick(event), after: pick({ ...event, ...(change as Partial<Event>) }) };
  });

/** Runs one of the app's own actions, with the second look that some need after saving. */
async function runShared(work: () => ActionResult): Promise<Outcome> {
  let result = await runWorkspaceTransaction(work);
  if (result.status === 200 && result.recheck) result = (await runWorkspaceTransaction(result.recheck)) || result;
  return result.status === 200 ? { ok: true } : no(result.status, String(result.body.error || "That did not work."));
}

const decideOrganizer = (approval: "approved" | "declined"): AdminAction["run"] => (input) =>
  runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const organizer = state.organizers.find((o) => o.id === input.target && o.accountRole !== "volunteer");
    if (!organizer) return no(404, "This organiser no longer exists.");
    const reason = reasonOf(input);
    if (approval === "declined" && !reason) return NEEDS_REASON;
    saveState({
      ...state,
      organizers: state.organizers.map((o) => (o.id === organizer.id ? { ...o, approval, approvalReason: approval === "declined" ? reason : undefined } : o)),
    });
    return {
      ok: true,
      recordType: "organizer",
      recordId: organizer.id,
      before: { organisation: organizer.institution, approval: organizer.approval || "approved" },
      after: { organisation: organizer.institution, approval, reason },
    };
  });

const setDispute = (isOn: boolean): AdminAction["run"] => (input, staff) =>
  runWorkspaceTransaction(() => {
    const team = findTeam(input.target);
    const reason = reasonOf(input);
    if (!team) return no(404, "This squad no longer exists.");
    if (!reason) return NEEDS_REASON;
    if (isOn && team.paymentStatus !== "verified") return no(409, "Only a payment that arrived can be disputed.");
    changeTeam(team.id, { disputedAt: isOn ? new Date().toISOString() : undefined });
    notePayment({ teamId: team.id, eventId: team.eventId, what: `${isOn ? "Disputed" : "Dispute ended"}: ${reason}`, by: staff.email });
    return { ok: true, recordType: "payment", recordId: team.id, before: { disputed: Boolean(team.disputedAt) }, after: { disputed: isOn, reason } };
  });

const changeCertificate = (code: string, work: (cert: CertificateVerificationRecord) => Partial<CertificateVerificationRecord> | Outcome): Promise<Outcome> =>
  runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const cert = state.certificateIndex.find((c) => c.certificateCode === code);
    if (!cert) return no(404, "This certificate no longer exists.");
    const change = work(cert);
    if ("ok" in change) return change as Outcome;
    if ("revokedAt" in change) revokeServerCertificate(code, change.revokedAt ? change.revocationReason : "__REINSTATE__");
    else saveState({ ...state, certificateIndex: state.certificateIndex.map((c) => (c.certificateCode === code ? { ...c, ...change } : c)) });
    const pick = (c: Partial<CertificateVerificationRecord>) => ({ name: c.recipientName, role: c.leaderboardPlace || c.awardRole, revoked: Boolean(c.revokedAt), reason: c.revocationReason });
    return { ok: true, recordType: "certificate", recordId: code, before: pick(cert), after: pick({ ...cert, ...(change as object) }) };
  });

const setStatus = (status: "suspended" | "active"): AdminAction["run"] => async (input, staff, request) => {
  const reason = reasonOf(input);
  if (!reason) return NEEDS_REASON;
  const res = await callAccounts<{ ok: boolean; reason?: string }>("app_user_status_set", {
    p_actor: staff.personId, p_email: input.target.trim().toLowerCase(), p_status: status, p_reason: reason, ...whereFrom(request),
  });
  if (res.ok) return { ok: true, isLogged: true };
  return res.reason === "is_staff" ? no(409, "Remove this person's staff role first.") : res.reason === "forbidden" ? no(403, "Your role does not allow this.") : no(404, "Nobody with that email has an account.");
};

/** From this much, or from this many a day by one admin, a refund gets a second look. */
const LARGE_REFUND_PAISE = 500_000;
const MANY_REFUNDS = 10;

const SETTING_CHECKS: { [K in keyof SiteSettings]: (value: string) => SiteSettings[K] | null } = {
  emails: (v) => v === "on",
  registrations: (v) => v === "on",
  uploads: (v) => v === "on",
  supportEmail: (v) => (v === "" || isValidEmail(v) ? v : null),
};

const ACTIONS: Record<string, AdminAction> = {
  "event.publish": { permission: "events.manage", run: (i) => changeEvent(i.target, () => ({ stage: "registration_open" })) },
  "event.archive": {
    permission: "events.manage",
    run: (i) => (reasonOf(i) ? changeEvent(i.target, () => ({ stage: "archived" })).then((o) => ({ ...o, after: { ...o.after, reason: reasonOf(i) } })) : Promise.resolve(NEEDS_REASON)),
  },
  "event.pause": {
    permission: "events.manage",
    run: (i) => (reasonOf(i) ? changeEvent(i.target, () => ({ pausedAt: new Date().toISOString(), pauseReason: reasonOf(i) })) : Promise.resolve(NEEDS_REASON)),
  },
  "event.resume": { permission: "events.manage", run: (i) => changeEvent(i.target, () => ({ pausedAt: undefined, pauseReason: undefined })) },
  "event.results": {
    permission: "results.publish",
    async run(input, staff) {
      const published = input.values.published === "yes";
      const done = await runShared(
        () =>
          performEventAction(
            { action: "publishResults", eventId: input.target, published },
            { organizer: { name: staff.email } as never, participant: null } as never,
            () => (getServerWorkspace().events.some((e) => e.id === input.target) ? null : { status: 404, body: { ok: false, error: "This event no longer exists." } })
          )!
      );
      return { ...done, recordType: "event", recordId: input.target, after: { resultsPublished: published } };
    },
  },
  "organizer.approve": { permission: "organizers.decide", run: decideOrganizer("approved") },
  "organizer.decline": { permission: "organizers.decide", run: decideOrganizer("declined") },
  "registration.decide": {
    permission: "registrations.manage",
    async run(input) {
      const before = findTeam(input.target)?.admission || "approved";
      const done = await runShared(() => decideRegistration(input.target, input.values.decision));
      return { ...done, recordType: "registration", recordId: input.target, before: { place: before }, after: { place: input.values.decision } };
    },
  },
  "registration.cancel": {
    permission: "registrations.manage",
    confirm: true,
    run: (input) =>
      runWorkspaceTransaction(() => {
        const team = findTeam(input.target);
        const reason = reasonOf(input);
        if (!team) return no(404, "This squad no longer exists.");
        if (!reason) return NEEDS_REASON;
        if (team.cancelledAt) return no(409, "This registration is already cancelled.");
        cancelTeam(team.id, reason);
        return { ok: true, recordType: "registration", recordId: team.id, before: { squad: team.teamName, place: team.admission || "approved" }, after: { place: "cancelled", reason } };
      }),
  },
  "payment.refund": {
    permission: "payments.refund",
    confirm: true,
    async run(input, staff, request) {
      const rupees = Number((input.values.amount || "").replace(/[₹,\s]/g, ""));
      const amountPaise = Math.round(rupees * 100);
      if (!Number.isFinite(rupees)) return no(400, "Enter the amount in rupees.");
      const made = await runWorkspaceTransaction(() => recordRefund({ teamId: input.target, amountPaise, reason: reasonOf(input), by: staff.email }));
      if (!made.ok) return no(made.status, made.error);
      const { refund } = made;
      // Two admins may refund at the same moment. The later one gives way.
      if (await runWorkspaceTransaction(() => undoRefundOverPaid(refund.id))) return no(409, "Someone else just refunded this payment.");
      const recent = await runWorkspaceTransaction(() => {
        const team = findTeam(refund.teamId);
        if (team) emailTeam(team, "refunded", "a refund is on its way", `The organiser will send ${formatRupees(refund.amountPaise)} back to you. Reason: ${refund.reason}.`);
        const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
        return getServerWorkspace().refunds.filter((r) => r.requestedBy === staff.email && r.requestedAt > dayAgo).length;
      });
      if (refund.amountPaise >= LARGE_REFUND_PAISE || recent >= MANY_REFUNDS) {
        auditSecurityEvent("unusual_refund", { email: maskEmail(staff.email), ip: getClientIp(request), refund: refund.id, today: recent });
      }
      return { ok: true, recordType: "payment", recordId: refund.teamId, after: { refund: formatRupees(refund.amountPaise), reason: refund.reason } };
    },
  },
  "payment.dispute": { permission: "payments.refund", run: setDispute(true) },
  "payment.disputeEnd": { permission: "payments.refund", run: setDispute(false) },
  "certificate.correct": {
    permission: "certificates.manage",
    run: (input) =>
      changeCertificate(input.target, (cert) => {
        const name = stripControlChars(input.values.name || "", 160).trim();
        const role = stripControlChars(input.values.role || "", 160).trim();
        if (!name || !role) return no(400, "Enter the name and the role.");
        return { recipientName: name, ...(cert.leaderboardPlace ? { leaderboardPlace: role } : { awardRole: role }) };
      }),
  },
  "certificate.revoke": {
    permission: "certificates.manage",
    run: (input) => changeCertificate(input.target, () => (reasonOf(input) ? { revokedAt: new Date().toISOString(), revocationReason: reasonOf(input) } : NEEDS_REASON)),
  },
  "certificate.reinstate": {
    permission: "certificates.manage",
    run: (input) => changeCertificate(input.target, () => ({ revokedAt: undefined, revocationReason: undefined })),
  },
  "message.cancel": {
    permission: "messages.send",
    run: (input) =>
      runWorkspaceTransaction(() => {
        const state = getServerWorkspace();
        const message = state.messages.find((m) => m.id === input.target);
        if (message?.status !== "scheduled") return no(409, "This message is no longer waiting.");
        saveState({ ...state, messages: state.messages.map((m) => (m.id === message.id ? { ...m, status: "cancelled" as const, finishedAt: new Date().toISOString() } : m)) });
        return { ok: true, recordType: "message", recordId: message.id, before: { status: "scheduled" }, after: { status: "cancelled", subject: message.subject } };
      }),
  },
  "email.retry": {
    permission: "messages.send",
    async run(input) {
      const done = await runWorkspaceTransaction(() => {
        const state = getServerWorkspace();
        const mail = state.deliveries.find((d) => d.id === input.target);
        if (!mail || mail.status === "sent") return no(409, "This email was already sent.");
        saveState({ ...state, deliveries: state.deliveries.map((d) => (d.id === mail.id ? { ...d, status: "waiting" as const, tries: 0, claimedAt: undefined } : d)) });
        return { ok: true, recordType: "message", recordId: mail.messageId || mail.id, before: { status: mail.status }, after: { status: "waiting" } } as Outcome;
      });
      if (!done.ok) return done;
      const { held } = await flushMail();
      return { ...done, message: held > 0 ? "Emails are switched off or not connected, so it is still held back." : undefined };
    },
  },
  "user.signOut": {
    permission: "users.signOut",
    async run(input, staff, request) {
      if (!/^[0-9a-f-]{36}$/i.test(input.target)) return no(404, "This account was not found.");
      const res = await callAccounts<{ ok: boolean; ended?: number }>("app_user_sign_out", { p_actor: staff.personId, p_user: input.target, ...whereFrom(request) });
      return res.ok ? { ok: true, isLogged: true, message: res.ended ? undefined : "They were not signed in anywhere." } : no(404, "This account was not found.");
    },
  },
  "user.suspend": { permission: "users.suspend", confirm: true, run: setStatus("suspended") },
  "user.restore": { permission: "users.suspend", confirm: true, run: setStatus("active") },
  "note.add": {
    permission: "notes.write",
    async run(input, staff) {
      const type = NOTE_TYPES[input.values.area];
      const body = (input.values.body || "").replace(/\u0000/g, "").trim().slice(0, 2000);
      if (!type || !input.target || input.target.length > 200) return no(400, "This record cannot have notes.");
      if (!body) return no(400, "Write something first.");
      const res = await callAccounts<{ ok: boolean }>("app_note_add", { p_actor: staff.personId, p_record_type: type, p_record_id: input.target, p_body: body });
      return res.ok ? { ok: true, recordType: type, recordId: input.target, after: { note: "added" } } : no(403, "Your role does not allow this.");
    },
  },
  "alert.set": {
    permission: "security.read",
    async run(input, staff, request) {
      if (!["open", "checked", "fixed"].includes(input.values.status) || !/^\d{1,15}$/.test(input.target)) return no(400, "Unknown alert.");
      const res = await callAccounts<{ ok: boolean; reason?: string }>("app_alert_set", { p_actor: staff.personId, p_alert: Number(input.target), p_status: input.values.status, ...whereFrom(request) });
      if (res.ok) return { ok: true, isLogged: true };
      return res.reason === "newer" ? no(409, "The same problem already has a newer alert.") : no(404, "This alert no longer exists.");
    },
  },
  "settings.set": {
    permission: "settings.manage",
    confirm: true,
    async run(input, staff, request) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, input.target)) return no(400, "Unknown setting.");
      const value = SETTING_CHECKS[input.target as keyof SiteSettings]((input.values.value || "").trim().toLowerCase());
      if (value === null) return no(400, "Enter a valid email address.");
      const res = await callAccounts<{ ok: boolean }>("app_setting_set", { p_actor: staff.personId, p_name: input.target, p_value: { v: value }, ...whereFrom(request) });
      forgetSettings();
      return res.ok ? { ok: true, isLogged: true } : no(403, "Your role does not allow this.");
    },
  },
  "daily.run": {
    permission: "settings.manage",
    async run() {
      const report = await runDailyJobs("by hand");
      return { ok: true, recordType: "setting", recordId: "daily", after: report, message: `${report.records} records copied and the copy ${report.backupOk ? "works" : "is damaged"}. ${report.mismatches} payment mismatches found.` };
    },
  },
};

export const isAction = (name: string): boolean => Object.prototype.hasOwnProperty.call(ACTIONS, name);
export const actionRule = (name: string) => ({ permission: ACTIONS[name].permission, confirm: ACTIONS[name].confirm });

export async function runAction(name: string, input: ActionInput, staff: StaffSession, request: Request): Promise<Outcome> {
  const outcome = await ACTIONS[name].run(input, staff, request);
  if (outcome.ok && !outcome.isLogged) {
    await writeAudit(request, staff, { action: name, recordType: outcome.recordType, recordId: outcome.recordId, before: outcome.before, after: outcome.after });
  }
  return outcome;
}
