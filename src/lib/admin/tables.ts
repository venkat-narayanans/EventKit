import type { Event } from "@/types";
import { callAccounts } from "../accountsDb";
import { ADMISSION_LABELS, admissionOf, EVENT_STAGES, stageOf } from "../eventStage";
import { AUDIENCE_LABELS } from "../audiences";
import { deliveryCounts, recipients } from "../messages";
import { findMismatches, listPayments, PAYMENT_STATES, type PaymentState } from "../paymentRecords";
import { maskEmail } from "../serverSecurity";
import { countPlacesTaken, getServerWorkspace, readWorkspace } from "../serverStore";
import { mayStaff, type StaffPermission, type StaffSession } from "../staff";
import { certificateOffers, organizerOffers, registrationOffers } from "./offers";
import { listPeople } from "./people";
import {
  dayOf,
  filterRows,
  MAX_EXPORT,
  pageOf,
  startOf,
  WHEN,
  whenTags,
  type Column,
  type Figure,
  type Filter,
  type FilterOption,
  type Row,
  type TablePage,
  type TableQuery,
  type Tone,
} from "./table";

interface Loaded {
  rows: Row[];
  /** Set when the database already searched, sorted and cut the page. */
  total?: number;
  filters?: Filter[];
  /** Sums over everything that was found, not only this page. */
  figures?: (found: Row[]) => Figure[];
}
interface TableDef {
  permission: StaffPermission;
  title: string;
  text: string;
  columns: Column[];
  filters?: Filter[];
  sort?: string;
  /** Smallest first. */
  isUp?: boolean;
  load: (query: TableQuery, staff: StaffSession) => Promise<Loaded>;
}

const options = (labels: Record<string, string>): FilterOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
const when = (label: string): Filter => ({ key: "when", label, options: WHEN });
const eventFilter = (events: Event[]): Filter => ({
  key: "event",
  label: "Event",
  options: events.map((e) => ({ value: e.id, label: e.title })).sort((a, b) => a.label.localeCompare(b.label)),
});
const titleOf = (events: Event[]) => {
  const titles = new Map(events.map((e) => [e.id, e.title]));
  return (id?: string) => (id && titles.get(id)) || "Deleted event";
};
/** Support sees an address only on the person's own page. */
const emailFor = (staff: StaffSession, email: string) => (staff.role === "platform_admin" ? email : maskEmail(email));
const sum = (rows: Row[], key: string) => rows.reduce((total, r) => total + (Number(r.cells[key]) || 0), 0);
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

const APPROVAL = { waiting: "Waiting", approved: "Approved", declined: "Declined" };
const APPROVAL_TONE: Record<string, Tone> = { waiting: "warn", approved: "good", declined: "bad" };
const PAYMENT_TONE: Record<PaymentState, Tone> = {
  created: "plain", pending: "warn", paid: "good", failed: "bad", expired: "plain", partly_refunded: "warn", refunded: "plain", disputed: "bad",
};
export const BATCH_LABELS = { participation: "Participant", winner: "Winner", judge: "Judge", mentor: "Mentor", volunteer: "Volunteer" };
const DELIVERY = { waiting: "Waiting", sent: "Sent", failed: "Failed", held: "Held back" };

/** What each kind of security event means, grouped as on the security screen. */
export const SECURITY_GROUPS: Record<string, { label: string; types: string[] }> = {
  signin: {
    label: "Failed sign-ins",
    types: ["organizer_login_failed", "organizer_login_locked", "participant_login_failed", "participant_login_locked", "account_edit_wrong_password", "account_edit_locked", "staff_code_failed", "staff_code_locked", "staff_sign_in_refused"],
  },
  codes: { label: "Code abuse", types: ["code_limit", "code_too_many", "code_wrong", "code_expired"] },
  staff: { label: "Admin sign-ins", types: ["staff_new_device", "staff_google_sign_in"] },
  blocked: { label: "Blocked requests", types: ["staff_blocked", "upload_blocked", "organizer_auth_csrf_blocked", "participant_auth_csrf_blocked", "account_csrf_blocked", "payment_verify_csrf_blocked", "organizer_auth_rate_limited", "payment_verify_rate_limited", "google_confirm_other_account", "action_rate_limited"] },
  exports: { label: "Large exports", types: ["large_export"] },
  refunds: { label: "Unusual refunds", types: ["unusual_refund", "payment_mismatch"] },
  webhooks: { label: "Webhook failures", types: ["webhook_invalid_signature", "webhook_failed"] },
  errors: { label: "Server errors", types: ["server_error", "backup_failed"] },
};

/** Registrations, places, show-up and money for each event. Also the source of the report. */
export function eventNumbers() {
  const state = getServerWorkspace();
  const payments = listPayments();
  return state.events.map((event) => {
    const teams = state.teams.filter((t) => t.eventId === event.id);
    const placed = teams.filter((t) => admissionOf(t) === "approved");
    const people = placed.reduce((n, t) => n + Math.max(1, t.members.length), 0);
    const present = placed.reduce((n, t) => n + (t.members.length ? t.members.filter((m) => m.present).length : t.checkedIn ? 1 : 0), 0);
    const handedIn = new Set(state.submissions.filter((s) => s.eventId === event.id && !s.isDraft).map((s) => s.teamId));
    const money = payments.filter((p) => p.event.id === event.id);
    return {
      event,
      registered: teams.length,
      placed: placed.length,
      people,
      present,
      cameIn: placed.filter((t) => t.checkedIn || t.members.some((m) => m.present)).length,
      handedIn: placed.filter((t) => handedIn.has(t.id)).length,
      collected: money.reduce((n, p) => n + p.paidPaise, 0),
      refunded: money.reduce((n, p) => n + p.refundedPaise, 0),
      charge: money.reduce((n, p) => n + p.chargePaise, 0),
    };
  });
}

const TABLES: Record<string, TableDef> = {
  events: {
    permission: "events.read",
    title: "Events",
    text: "Every event on the site. Open one to see everything about it.",
    columns: [
      { key: "title", label: "Event" },
      { key: "stage", label: "Stage", kind: "status" },
      { key: "organizer", label: "Organiser", isExtra: true },
      { key: "registered", label: "Squads", kind: "number" },
      { key: "limit", label: "Limit", kind: "number", isExtra: true },
      { key: "starts", label: "Starts", kind: "date", isExtra: true },
    ],
    filters: [
      { key: "stage", label: "Stage", options: options(Object.fromEntries(Object.entries(EVENT_STAGES).map(([k, v]) => [k, v.label]))) },
      { key: "is", label: "Show", options: options({ active: "Active", paused: "Paused", hidden: "Organiser not approved" }) },
      { key: "price", label: "Price", options: options({ free: "Free", paid: "Paid" }) },
    ],
    sort: "starts",
    load: () =>
      readWorkspace(() => {
        const state = getServerWorkspace();
        const owners = new Map(state.organizers.map((o) => [o.id, o]));
        return {
          rows: state.events.map((e) => {
            const owner = owners.get(e.ownerId || "");
            const stage = stageOf(e);
            const isHidden = Boolean(owner?.approval && owner.approval !== "approved");
            return {
              id: e.id,
              href: `/admin/events/${encodeURIComponent(e.id)}`,
              cells: {
                title: e.title,
                stage: e.pausedAt ? "Paused" : EVENT_STAGES[stage].label,
                organizer: owner?.institution || owner?.name || "",
                registered: state.teams.filter((t) => t.eventId === e.id && !t.cancelledAt).length,
                limit: e.maxTeams || null,
                starts: e.startDate,
              },
              tones: { stage: e.pausedAt ? "bad" : ["registration_open", "running", "judging"].includes(stage) ? "good" : "plain" },
              tags: {
                stage,
                is: [
                  ...(["published", "registration_open", "running", "judging"].includes(stage) && !isHidden ? ["active"] : []),
                  ...(e.pausedAt ? ["paused"] : []),
                  ...(isHidden ? ["hidden"] : []),
                ],
                price: e.isPaid ? "paid" : "free",
              },
            };
          }),
        };
      }),
  },

  users: {
    permission: "users.read",
    title: "People",
    text: "Everyone with an account: students, organisers and their volunteers.",
    columns: [
      { key: "name", label: "Name" },
      { key: "email", label: "Email", kind: "email" },
      { key: "roles", label: "Uses the site as", isExtra: true },
      { key: "status", label: "Account", kind: "status" },
      { key: "created", label: "Joined", kind: "date", isExtra: true },
      { key: "seen", label: "Last sign-in", kind: "date", isExtra: true },
    ],
    filters: [
      { key: "role", label: "Role", options: options({ student: "Student", organizer: "Organiser", volunteer: "Volunteer", staff: "Runs the site" }) },
      { key: "status", label: "Account", options: options({ active: "Active", suspended: "Suspended" }) },
    ],
    sort: "created",
    load: async () => ({
      rows: (await listPeople()).map((p) => ({
        id: p.id,
        href: `/admin/people/${encodeURIComponent(p.id)}`,
        cells: {
          name: p.name,
          email: p.email,
          roles: p.roles.map((r) => ({ student: "Student", organizer: "Organiser", volunteer: "Volunteer", staff: "Runs the site" })[r]).join(", "),
          status: p.status === "suspended" ? "Suspended" : "Active",
          created: p.createdAt,
          seen: p.lastSignInAt,
        },
        tones: { status: p.status === "suspended" ? "bad" : "good" },
        tags: { role: p.roles, status: p.status },
      })),
    }),
  },

  organizers: {
    permission: "users.read",
    title: "Organisers",
    text: "Students see an organiser's events only after you approve the organiser.",
    columns: [
      { key: "institution", label: "Organisation" },
      { key: "name", label: "Person" },
      { key: "email", label: "Email", kind: "email", isExtra: true },
      { key: "approval", label: "Approval", kind: "status" },
      { key: "events", label: "Events", kind: "number", isExtra: true },
      { key: "squads", label: "Squads", kind: "number", isExtra: true },
      { key: "created", label: "Applied", kind: "date", isExtra: true },
    ],
    filters: [{ key: "approval", label: "Approval", options: options(APPROVAL) }],
    sort: "created",
    load: (_query, staff) =>
      readWorkspace(() => {
        const state = getServerWorkspace();
        return {
          rows: state.organizers
            .filter((o) => o.accountRole !== "volunteer")
            .map((o) => {
              const own = new Set(state.events.filter((e) => e.ownerId === o.id).map((e) => e.id));
              const approval = o.approval || "approved";
              return {
                id: o.id,
                href: `/admin/organisers/${encodeURIComponent(o.id)}`,
                cells: {
                  institution: o.institution || o.name,
                  name: o.name,
                  email: emailFor(staff, o.email),
                  approval: APPROVAL[approval],
                  events: own.size,
                  squads: state.teams.filter((t) => own.has(t.eventId)).length,
                  created: o.createdAt,
                },
                tones: { approval: APPROVAL_TONE[approval] },
                tags: { approval },
                actions: approval === "waiting" ? organizerOffers(o, staff) : undefined,
              };
            }),
        };
      }),
  },

  registrations: {
    permission: "registrations.read",
    title: "Registrations",
    text: "Every squad that registered, with its place, payment and attendance.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "event", label: "Event" },
      { key: "place", label: "Place", kind: "status" },
      { key: "leader", label: "Leader", isExtra: true },
      { key: "email", label: "Email", kind: "email", isExtra: true },
      { key: "people", label: "People", kind: "number", isExtra: true },
      { key: "present", label: "Here", kind: "number", isExtra: true },
      { key: "at", label: "Registered", kind: "date", isExtra: true },
    ],
    filters: [
      { key: "place", label: "Place", options: options(ADMISSION_LABELS) },
      { key: "here", label: "Attendance", options: options({ yes: "Checked in", no: "Not checked in" }) },
      when("Registered"),
    ],
    sort: "at",
    load: (_query, staff) =>
      readWorkspace(() => {
        const { teams, events } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events)],
          rows: teams.map((t) => {
            const place = admissionOf(t);
            const present = t.members.filter((m) => m.present).length || (t.checkedIn ? 1 : 0);
            return {
              id: t.id,
              href: `/admin/registrations/${encodeURIComponent(t.id)}`,
              cells: {
                team: t.teamName,
                event: title(t.eventId),
                place: ADMISSION_LABELS[place],
                leader: t.leaderName,
                email: emailFor(staff, t.leaderEmail),
                people: Math.max(1, t.members.length),
                present,
                at: t.registeredAt,
              },
              tones: { place: place === "approved" ? "good" : place === "waiting" || place === "waitlisted" ? "warn" : "bad" },
              tags: { event: t.eventId, place, here: present > 0 ? "yes" : "no", when: whenTags(t.registeredAt), search: [t.collegeName, t.ticketId] },
              actions: place === "waiting" ? registrationOffers(t, staff).slice(0, 3) : undefined,
            };
          }),
        };
      }),
  },

  checkins: {
    permission: "registrations.read",
    title: "Check-ins",
    text: "Every scan at a gate or counter, newest first.",
    columns: [
      { key: "who", label: "Person" },
      { key: "team", label: "Squad", isExtra: true },
      { key: "point", label: "Where" },
      { key: "event", label: "Event", isExtra: true },
      { key: "at", label: "Time", kind: "date" },
    ],
    filters: [when("Time")],
    sort: "at",
    load: () =>
      readWorkspace(() => {
        const { checkpointScans, checkpoints, events } = getServerWorkspace();
        const title = titleOf(events);
        const points = new Map(checkpoints.map((c) => [c.id, c.name]));
        return {
          filters: [eventFilter(events)],
          rows: checkpointScans.map((s) => ({
            id: s.id,
            href: `/admin/registrations/${encodeURIComponent(s.teamId)}`,
            cells: { who: s.attendeeName || s.teamName, team: s.teamName, point: points.get(s.checkpointId) || "Main entry", event: title(s.eventId), at: s.scannedAt },
            tags: { event: s.eventId, when: whenTags(s.scannedAt) },
          })),
        };
      }),
  },

  teams: {
    permission: "registrations.read",
    title: "Squads",
    text: "Who is in which squad, and whether it has handed in.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "event", label: "Event" },
      { key: "leader", label: "Leader", isExtra: true },
      { key: "size", label: "People", kind: "number" },
      { key: "track", label: "Track", isExtra: true },
      { key: "work", label: "Work", kind: "status" },
    ],
    filters: [{ key: "work", label: "Work", options: options({ none: "Nothing yet", draft: "Draft", sent: "Handed in" }) }],
    sort: "team",
    isUp: true,
    load: () =>
      readWorkspace(() => {
        const { teams, events, submissions } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events)],
          rows: teams
            .filter((t) => admissionOf(t) === "approved")
            .map((t) => {
              const own = submissions.filter((s) => s.teamId === t.id);
              const work = own.some((s) => !s.isDraft) ? "sent" : own.length > 0 ? "draft" : "none";
              return {
                id: t.id,
                href: `/admin/registrations/${encodeURIComponent(t.id)}`,
                cells: {
                  team: t.teamName,
                  event: title(t.eventId),
                  leader: t.leaderName,
                  size: Math.max(1, t.members.length),
                  track: events.find((e) => e.id === t.eventId)?.tracks?.find((x) => x.id === t.trackId)?.name || "",
                  work: { none: "Nothing yet", draft: "Draft", sent: "Handed in" }[work],
                },
                tones: { work: work === "sent" ? "good" : work === "draft" ? "warn" : "plain" },
                tags: { event: t.eventId, work },
              };
            }),
        };
      }),
  },

  submissions: {
    permission: "registrations.read",
    title: "Submissions",
    text: "Work that squads handed in or saved as a draft.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "title", label: "Project" },
      { key: "event", label: "Event", isExtra: true },
      { key: "step", label: "Step", isExtra: true },
      { key: "state", label: "State", kind: "status" },
      { key: "at", label: "Last saved", kind: "date", isExtra: true },
    ],
    filters: [{ key: "state", label: "State", options: options({ sent: "Handed in", draft: "Draft" }) }, when("Last saved")],
    sort: "at",
    load: () =>
      readWorkspace(() => {
        const { submissions, events } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events)],
          rows: submissions.map((s) => ({
            id: s.id,
            href: `/admin/submissions/${encodeURIComponent(s.id)}`,
            cells: {
              team: s.teamName,
              title: s.problemStatement.slice(0, 120),
              event: title(s.eventId),
              step: s.phaseTitle || `Step ${s.phase}`,
              state: s.isDraft ? "Draft" : "Handed in",
              at: s.submittedAt,
            },
            tones: { state: s.isDraft ? "warn" : "good" },
            tags: { event: s.eventId, state: s.isDraft ? "draft" : "sent", when: whenTags(s.submittedAt) },
          })),
        };
      }),
  },

  judging: {
    permission: "judging.read",
    title: "Judging and results",
    text: "How far the judges are, and whether everyone can see the results.",
    columns: [
      { key: "event", label: "Event" },
      { key: "judges", label: "Judges", kind: "number", isExtra: true },
      { key: "work", label: "Projects", kind: "number", isExtra: true },
      { key: "progress", label: "Scored", kind: "percent" },
      { key: "results", label: "Results", kind: "status" },
    ],
    filters: [{ key: "results", label: "Results", options: options({ open: "Being judged", final: "Final, not published", published: "Published" }) }],
    sort: "event",
    isUp: true,
    load: () =>
      readWorkspace(() => {
        const state = getServerWorkspace();
        return {
          rows: state.events
            .filter((e) => state.judgeScores.some((s) => s.eventId === e.id) || state.judgeAssignments.some((a) => a.eventId === e.id) || state.submissions.some((s) => s.eventId === e.id && !s.isDraft))
            .map((e) => {
              const progress = judgingProgress(e.id);
              const results = e.resultsPublishedAt ? "published" : state.finalizedLeaderboards[e.id] ? "final" : "open";
              return {
                id: e.id,
                href: `/admin/events/${encodeURIComponent(e.id)}`,
                cells: {
                  event: e.title,
                  judges: progress.length,
                  work: new Set(state.submissions.filter((s) => s.eventId === e.id && !s.isDraft).map((s) => s.teamId)).size,
                  progress: share(progress.reduce((n, j) => n + j.done, 0), progress.reduce((n, j) => n + j.given, 0)),
                  results: { open: "Being judged", final: "Final, not published", published: "Published" }[results],
                },
                tones: { results: results === "published" ? "good" : results === "final" ? "warn" : "plain" },
                tags: { results },
              };
            }),
        };
      }),
  },

  certificates: {
    permission: "certificates.read",
    title: "Certificates",
    text: "Every certificate that was made. Open one to correct or revoke it.",
    columns: [
      { key: "name", label: "Name" },
      { key: "event", label: "Event" },
      { key: "role", label: "Role", isExtra: true },
      { key: "code", label: "Number", isExtra: true },
      { key: "state", label: "State", kind: "status" },
      { key: "at", label: "Date", isExtra: true, sortable: false },
    ],
    filters: [
      { key: "type", label: "For", options: options(BATCH_LABELS) },
      { key: "state", label: "State", options: options({ valid: "Valid", revoked: "Revoked" }) },
    ],
    sort: "name",
    isUp: true,
    load: (_query, staff) =>
      readWorkspace(() => {
        const { certificateIndex, events } = getServerWorkspace();
        return {
          filters: [eventFilter(events)],
          rows: certificateIndex.map((c) => ({
            id: c.certificateCode,
            href: `/admin/certificates/${encodeURIComponent(c.certificateCode)}`,
            cells: {
              name: c.recipientName,
              event: c.eventTitle,
              role: c.leaderboardPlace || c.awardRole,
              code: c.certificateCode,
              state: c.revokedAt ? "Revoked" : "Valid",
              at: c.issueDate,
            },
            tones: { state: c.revokedAt ? "bad" : "good" },
            tags: { event: c.eventId, type: c.batchType, state: c.revokedAt ? "revoked" : "valid" },
            actions: certificateOffers(c, staff).slice(1),
          })),
        };
      }),
  },

  payments: {
    permission: "payments.read",
    title: "Payments",
    text: "Entry fees, one line per squad. The money goes straight to the organiser, never through this site.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "event", label: "Event", isExtra: true },
      { key: "state", label: "State", kind: "status" },
      { key: "due", label: "Amount", kind: "money" },
      { key: "paid", label: "Paid", kind: "money", isExtra: true },
      { key: "refunded", label: "Refunded", kind: "money", isExtra: true },
      { key: "charge", label: "Provider's fee", kind: "money", isExtra: true },
      { key: "reference", label: "Payment number", isExtra: true },
      { key: "why", label: "Problem", isExtra: true },
      { key: "at", label: "Date", kind: "date", isExtra: true },
    ],
    filters: [{ key: "state", label: "State", options: options(PAYMENT_STATES) }, when("Date")],
    sort: "at",
    load: () =>
      readWorkspace(() => ({
        filters: [eventFilter(getServerWorkspace().events.filter((e) => e.isPaid))],
        rows: listPayments().map((p) => ({
          id: p.team.id,
          href: `/admin/payments/${encodeURIComponent(p.team.id)}`,
          cells: {
            team: p.team.teamName,
            event: p.event.title,
            state: PAYMENT_STATES[p.state],
            due: p.duePaise,
            paid: p.paidPaise,
            refunded: p.refundedPaise,
            charge: p.chargePaise,
            reference: p.reference,
            why: p.failReason,
            at: p.at,
          },
          tones: { state: PAYMENT_TONE[p.state] },
          tags: { event: p.event.id, state: p.state, when: whenTags(p.at), search: [p.team.leaderName, p.team.leaderEmail, p.team.ticketId] },
        })),
        figures: (rows) => {
          const waiting = rows.filter((r) => ["pending", "created"].includes(String(r.tags?.state)));
          return [
            { label: "Collected", value: sum(rows, "paid"), kind: "money" },
            { label: "Refunded", value: sum(rows, "refunded"), kind: "money" },
            { label: "Provider's fees", value: sum(rows, "charge"), kind: "money" },
            { label: "Organisers keep", value: sum(rows, "paid") - sum(rows, "refunded") - sum(rows, "charge"), kind: "money" },
            { label: "Not paid or checked yet", value: sum(waiting, "due"), kind: "money" },
            { label: "Failed", value: rows.filter((r) => r.tags?.state === "failed").length },
          ];
        },
      })),
  },

  refunds: {
    permission: "payments.read",
    title: "Refunds",
    text: "The organiser sends each refund from their own UPI app and writes down its number.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "event", label: "Event", isExtra: true },
      { key: "amount", label: "Amount", kind: "money" },
      { key: "state", label: "State", kind: "status" },
      { key: "reason", label: "Reason", isExtra: true },
      { key: "by", label: "Asked for by", isExtra: true },
      { key: "reference", label: "Payment number", isExtra: true },
      { key: "at", label: "Date", kind: "date", isExtra: true },
    ],
    filters: [{ key: "state", label: "State", options: options({ to_send: "To be sent", sent: "Sent" }) }, when("Date")],
    sort: "at",
    load: () =>
      readWorkspace(() => {
        const { refunds, events } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events.filter((e) => e.isPaid))],
          rows: refunds.map((r) => ({
            id: r.id,
            href: `/admin/payments/${encodeURIComponent(r.teamId)}`,
            cells: {
              team: r.teamName, event: title(r.eventId), amount: r.amountPaise, state: r.status === "sent" ? "Sent" : "To be sent",
              reason: r.reason, by: r.requestedBy, reference: r.reference || "", at: r.requestedAt,
            },
            tones: { state: r.status === "sent" ? "good" : "warn" },
            tags: { event: r.eventId, state: r.status, when: whenTags(r.requestedAt) },
          })),
        };
      }),
  },

  coupons: {
    permission: "payments.read",
    title: "Coupons",
    text: "Made by organisers. The server checks the limit and the end date each time.",
    columns: [
      { key: "code", label: "Code" },
      { key: "event", label: "Event" },
      { key: "off", label: "Takes off" },
      { key: "used", label: "Used", kind: "number" },
      { key: "limit", label: "Limit", kind: "number", isExtra: true },
      { key: "ends", label: "Ends", kind: "date", isExtra: true },
      { key: "state", label: "State", kind: "status" },
    ],
    filters: [{ key: "state", label: "State", options: options({ on: "On", off: "Off" }) }],
    sort: "code",
    isUp: true,
    load: () =>
      readWorkspace(() => {
        const { coupons, events, teams } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events.filter((e) => e.isPaid))],
          rows: coupons.map((c) => ({
            id: c.id,
            cells: {
              code: c.code,
              event: title(c.eventId),
              off: c.kind === "percent" ? `${c.value}%` : `₹${c.value}`,
              used: teams.filter((t) => t.eventId === c.eventId && t.couponCode === c.code && admissionOf(t) === "approved").length,
              limit: c.maxUses,
              ends: c.expiresAt,
              state: c.isActive ? "On" : "Off",
            },
            tones: { state: c.isActive ? "good" : "plain" },
            tags: { event: c.eventId, state: c.isActive ? "on" : "off" },
          })),
        };
      }),
  },

  mismatches: {
    permission: "payments.read",
    title: "Mismatches",
    text: "Records that do not fit together. They are checked again every day and each time you open this page.",
    columns: [
      { key: "team", label: "Squad" },
      { key: "event", label: "Event" },
      { key: "what", label: "What is wrong" },
    ],
    sort: "team",
    isUp: true,
    load: () =>
      readWorkspace(() => {
        const { teams, events } = getServerWorkspace();
        const title = titleOf(events);
        return {
          rows: findMismatches().map((m) => ({
            id: m.id,
            href: `/admin/payments/${encodeURIComponent(m.teamId)}`,
            cells: { team: teams.find((t) => t.id === m.teamId)?.teamName || "Deleted squad", event: title(m.eventId), what: m.what },
          })),
        };
      }),
  },

  webhooks: {
    permission: "payments.read",
    title: "Messages from the payment provider",
    text: "Each one counts once. The newest 200 are shown.",
    columns: [
      { key: "type", label: "Message" },
      { key: "provider", label: "Provider", isExtra: true },
      { key: "state", label: "State", kind: "status" },
      { key: "tries", label: "Arrived", kind: "number", isExtra: true },
      { key: "at", label: "First time", kind: "date" },
    ],
    filters: [{ key: "state", label: "State", options: options({ done: "Done", failed: "Failed", received: "Not finished" }) }],
    sort: "at",
    load: async () => {
      const list = await callAccounts<Array<{ provider: string; eventId: string; type: string; status: string; tries: number; receivedAt: string }>>(
        "app_webhooks_recent",
        { p_limit: 200 }
      );
      return {
        rows: list.map((w) => ({
          id: `${w.provider}-${w.eventId}`,
          cells: { type: w.type, provider: w.provider, state: { done: "Done", failed: "Failed", received: "Not finished" }[w.status] || w.status, tries: w.tries, at: w.receivedAt },
          tones: { state: w.status === "done" ? "good" : "bad" },
          tags: { state: w.status },
        })),
      };
    },
  },

  messages: {
    permission: "messages.read",
    title: "Messages",
    text: "What organisers write to the people of their events.",
    columns: [
      { key: "subject", label: "Subject" },
      { key: "event", label: "Event", isExtra: true },
      { key: "to", label: "To" },
      { key: "state", label: "State", kind: "status" },
      { key: "people", label: "People", kind: "number", isExtra: true },
      { key: "at", label: "When", kind: "date", isExtra: true },
    ],
    filters: [
      { key: "state", label: "State", options: options({ scheduled: "Planned", sent: "Sent", cancelled: "Cancelled" }) },
    ],
    sort: "at",
    load: (_query, staff) =>
      readWorkspace(() => {
        const { messages, events } = getServerWorkspace();
        const title = titleOf(events);
        return {
          filters: [eventFilter(events)],
          rows: messages.map((m) => {
            const counts = deliveryCounts(m.id);
            const people = m.status === "scheduled" ? recipients(m.eventId, m.audience).length : counts.waiting + counts.sent + counts.failed + counts.held;
            return {
              id: m.id,
              href: `/admin/messages/${encodeURIComponent(m.id)}`,
              cells: {
                subject: m.subject,
                event: title(m.eventId),
                to: AUDIENCE_LABELS[m.audience],
                state: { scheduled: "Planned", sent: "Sent", cancelled: "Cancelled" }[m.status],
                people,
                at: m.sendAt,
              },
              tones: { state: m.status === "scheduled" ? "warn" : m.status === "sent" ? "good" : "plain" },
              tags: { event: m.eventId, state: m.status },
              actions:
                m.status === "scheduled" && mayStaff(staff, "messages.send")
                  ? [
                      {
                        name: "message.cancel", label: "Stop", title: `Stop "${m.subject}"?`, target: m.id,
                        text: "It is not sent. The organiser can write a new one.", button: "Stop the message", done: "The message is stopped.",
                      },
                    ]
                  : undefined,
            };
          }),
        };
      }),
  },

  emails: {
    permission: "messages.read",
    title: "Emails",
    text: "Every email and what became of it. \"Held back\" means that emails are switched off or no service is connected.",
    columns: [
      { key: "to", label: "To", kind: "email" },
      { key: "subject", label: "Subject" },
      { key: "state", label: "State", kind: "status" },
      { key: "tries", label: "Tries", kind: "number", isExtra: true },
      { key: "at", label: "Created", kind: "date", isExtra: true },
    ],
    filters: [{ key: "state", label: "State", options: options(DELIVERY) }, when("Created")],
    sort: "at",
    load: (_query, staff) =>
      readWorkspace(() => {
        const { deliveries, events } = getServerWorkspace();
        return {
          filters: [eventFilter(events)],
          rows: deliveries.map((d) => ({
            id: d.id,
            cells: { to: emailFor(staff, d.to), subject: d.subject, state: DELIVERY[d.status], tries: d.tries, at: d.createdAt },
            tones: { state: d.status === "sent" ? "good" : d.status === "failed" ? "bad" : "warn" },
            tags: { event: d.eventId || "", state: d.status, when: whenTags(d.createdAt) },
            actions:
              (d.status === "failed" || d.status === "held") && mayStaff(staff, "messages.send")
                ? [
                    {
                      name: "email.retry", label: "Try again", title: "Send this email again?", target: d.id,
                      text: `One email goes to ${d.to}, if emails are switched on.`, button: "Send again", done: "The email is in line again.",
                    },
                  ]
                : undefined,
          })),
        };
      }),
  },

  "report-events": {
    permission: "reports.read",
    title: "Report by event",
    text: "Show-up is people who came out of people with a place. Handed in is squads out of squads with a place.",
    columns: [
      { key: "event", label: "Event" },
      { key: "registered", label: "Registered", kind: "number" },
      { key: "placed", label: "With a place", kind: "number", isExtra: true },
      { key: "showUp", label: "Showed up", kind: "percent" },
      { key: "handedIn", label: "Handed in", kind: "percent", isExtra: true },
      { key: "collected", label: "Collected", kind: "money", isExtra: true },
      { key: "refunded", label: "Refunded", kind: "money", isExtra: true },
      { key: "net", label: "Organiser keeps", kind: "money", isExtra: true },
      { key: "starts", label: "Starts", kind: "date", isExtra: true },
    ],
    sort: "registered",
    load: () =>
      readWorkspace(() => ({
        rows: eventNumbers().map((n) => ({
          id: n.event.id,
          href: `/admin/events/${encodeURIComponent(n.event.id)}`,
          cells: {
            event: n.event.title,
            registered: n.registered,
            placed: n.placed,
            showUp: share(n.present, n.people),
            handedIn: share(n.handedIn, n.placed),
            collected: n.collected,
            refunded: n.refunded,
            net: n.collected - n.refunded - n.charge,
            starts: n.event.startDate,
          },
        })),
        figures: (rows) => [
          { label: "Registered squads", value: sum(rows, "registered") },
          { label: "Collected", value: sum(rows, "collected"), kind: "money" },
          { label: "Refunded", value: sum(rows, "refunded"), kind: "money" },
          { label: "Organisers keep", value: sum(rows, "net"), kind: "money" },
        ],
      })),
  },

  "report-days": {
    permission: "reports.read",
    title: "Registrations by day",
    text: "New registrations and money for each day, in India's time.",
    columns: [
      { key: "day", label: "Day", kind: "date" },
      { key: "registered", label: "Registered", kind: "number" },
      { key: "cancelled", label: "Cancelled", kind: "number", isExtra: true },
      { key: "collected", label: "Collected", kind: "money" },
    ],
    filters: [when("Day")],
    sort: "day",
    load: (query) =>
      readWorkspace(() => {
        const { teams, events } = getServerWorkspace();
        const days = new Map<string, { registered: number; cancelled: number; collected: number }>();
        const at = (day: string) => days.get(day) || days.set(day, { registered: 0, cancelled: 0, collected: 0 }).get(day)!;
        const wanted = query.filters.event;
        for (const t of teams) {
          if (wanted && t.eventId !== wanted) continue;
          if (dayOf(t.registeredAt)) at(dayOf(t.registeredAt)).registered += 1;
          if (t.cancelledAt) at(dayOf(t.cancelledAt)).cancelled += 1;
        }
        for (const p of listPayments()) {
          if ((!wanted || p.event.id === wanted) && p.paidPaise > 0) at(dayOf(p.at)).collected += p.paidPaise;
        }
        return {
          filters: [eventFilter(events)],
          rows: Array.from(days, ([day, n]) => ({
            id: day,
            cells: { day, ...n },
            tags: { event: wanted || "", when: whenTags(`${day}T06:00:00.000Z`) },
          })),
          figures: (rows) => [
            { label: "Registered squads", value: sum(rows, "registered") },
            { label: "Cancelled", value: sum(rows, "cancelled") },
            { label: "Collected", value: sum(rows, "collected"), kind: "money" },
          ],
        };
      }),
  },

  audit: {
    permission: "audit.read",
    title: "Audit log",
    text: "Who did what, to which record, when and from where. Nobody can change or delete a line.",
    columns: [
      { key: "at", label: "When", kind: "date", isExtra: false },
      { key: "actor", label: "Who", sortable: false },
      { key: "action", label: "What", sortable: false },
      { key: "record", label: "Record", sortable: false, isExtra: true },
      { key: "before", label: "Before", sortable: false, isExtra: true },
      { key: "after", label: "After", sortable: false, isExtra: true },
      { key: "from", label: "From where", sortable: false, isExtra: true },
    ],
    filters: [
      {
        key: "about",
        label: "About",
        options: options({
          staff: "Roles and admin sign-ins", user: "People", organizer: "Organisers", event: "Events", registration: "Registrations", payment: "Payments",
          certificate: "Certificates", message: "Messages", settings: "Settings", alert: "Alerts", export: "Exports",
        }),
      },
      when("When"),
    ],
    sort: "at",
    load: async (query) => {
      const answer = await callAccounts<{ total: number; rows: AuditRow[] }>("app_audit_page", {
        p_search: query.search,
        p_action: query.filters.about || "",
        p_record_type: "",
        p_record_id: "",
        p_from: startOf(query.filters.when),
        p_to: null,
        p_down: query.down,
        p_offset: (query.page - 1) * query.size,
        p_limit: query.size,
      });
      return { total: answer.total, rows: answer.rows.map(auditRow) };
    },
  },

  security: {
    permission: "security.read",
    title: "Security events",
    text: "Kept for 180 days. Passwords and codes are never written down.",
    columns: [
      { key: "at", label: "When", kind: "date" },
      { key: "what", label: "What", sortable: false },
      { key: "email", label: "Account", sortable: false },
      { key: "ip", label: "Address", sortable: false, isExtra: true },
      { key: "details", label: "Details", sortable: false, isExtra: true },
    ],
    filters: [{ key: "group", label: "Kind", options: options(Object.fromEntries(Object.entries(SECURITY_GROUPS).map(([k, v]) => [k, v.label]))) }, when("When")],
    sort: "at",
    load: async (query) => {
      const answer = await callAccounts<{ total: number; rows: Array<{ id: number; at: string; type: string; email: string; ip: string; details: object }> }>(
        "app_security_page",
        {
          p_search: query.search,
          p_types: SECURITY_GROUPS[query.filters.group]?.types || null,
          p_from: startOf(query.filters.when),
          p_down: query.down,
          p_offset: (query.page - 1) * query.size,
          p_limit: query.size,
        }
      );
      return {
        total: answer.total,
        rows: answer.rows.map((e) => ({
          id: String(e.id),
          cells: { at: e.at, what: sentence(e.type), email: e.email, ip: e.ip, details: shortJson(e.details) },
        })),
      };
    },
  },

  alerts: {
    permission: "security.read",
    title: "Alerts",
    text: "The same problem again raises its count instead of adding a line.",
    columns: [
      { key: "title", label: "What" },
      { key: "severity", label: "How bad", kind: "status" },
      { key: "count", label: "Times", kind: "number" },
      { key: "state", label: "State", kind: "status" },
      { key: "at", label: "Last time", kind: "date", isExtra: true },
      { key: "by", label: "Handled by", isExtra: true },
    ],
    filters: [{ key: "state", label: "State", options: options({ open: "Open", checked: "Checked", fixed: "Fixed" }) }],
    sort: "at",
    load: async () => {
      const { rows } = await callAccounts<{
        rows: Array<{ id: number; severity: string; title: string; count: number; status: "open" | "checked" | "fixed"; lastAt: string; handledBy: string | null }>;
      }>("app_alerts_page", { p_status: "", p_offset: 0, p_limit: 500 });
      const names = { open: "Open", checked: "Checked", fixed: "Fixed" };
      return {
        rows: rows.map((a) => ({
          id: String(a.id),
          cells: {
            title: a.title,
            severity: { info: "Good to know", warning: "Look at it", serious: "Serious" }[a.severity] || a.severity,
            count: a.count,
            state: names[a.status],
            at: a.lastAt,
            by: a.handledBy || "",
          },
          tones: { severity: a.severity === "serious" ? "bad" : a.severity === "warning" ? "warn" : "plain", state: a.status === "open" ? "bad" : a.status === "checked" ? "warn" : "good" },
          tags: { state: a.status },
          actions: (["checked", "fixed", "open"] as const)
            .filter((s) => s !== a.status && !(s === "open" && a.status === "checked"))
            .map((s) => ({
              name: "alert.set",
              label: s === "open" ? "Open again" : names[s],
              title: `Mark "${a.title}" as ${names[s].toLowerCase()}?`,
              text: s === "fixed" ? "If it happens again, a new alert opens." : s === "checked" ? "It stays in the list. If it happens again after an hour, it opens again." : "It counts as open again.",
              button: `Mark as ${names[s].toLowerCase()}`,
              done: `Marked as ${names[s].toLowerCase()}.`,
              target: String(a.id),
              values: { status: s },
            })),
        })),
      };
    },
  },

  backups: {
    permission: "security.read",
    title: "Backups",
    text: "A copy of all records is made every day and the newest 14 are kept. Each is rebuilt on the side to prove that it works.",
    columns: [
      { key: "at", label: "Made", kind: "date" },
      { key: "reason", label: "Why" },
      { key: "rows", label: "Records", kind: "number" },
      { key: "state", label: "Test", kind: "status" },
    ],
    sort: "at",
    load: async () => ({
      rows: (
        await callAccounts<Array<{ id: number; reason: string; rows: number; at: string; checkOk: boolean | null }>>("app_backups", {})
      ).map((b) => ({
        id: String(b.id),
        cells: { at: b.at, reason: b.reason, rows: b.rows, state: b.checkOk === null ? "Not tested" : b.checkOk ? "Works" : "Damaged" },
        tones: { state: b.checkOk ? "good" : b.checkOk === null ? "warn" : "bad" },
      })),
    }),
  },
};

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  role: string;
  action: string;
  recordType: string;
  recordId: string;
  before: object | null;
  after: object | null;
  ip: string;
  device: string;
}
const sentence = (name: string) => {
  const text = name.replace(/[._]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const shortJson = (value: object | null) =>
  value
    ? Object.entries(value)
        .filter(([, v]) => v !== null && v !== undefined && v !== "")
        .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
        .join(", ")
    : "";
export const auditRow = (a: AuditRow): Row => ({
  id: String(a.id),
  cells: {
    at: a.at,
    actor: a.actor || "The site itself",
    action: sentence(a.action),
    record: `${a.recordType} ${a.recordId}`.trim(),
    before: shortJson(a.before),
    after: shortJson(a.after),
    from: [a.ip, a.device].filter(Boolean).join(", "),
  },
});

/** Per judge: how many projects they were given, and how many they scored. */
export function judgingProgress(eventId: string) {
  const state = getServerWorkspace();
  const handedIn = new Set(state.submissions.filter((s) => s.eventId === eventId && !s.isDraft).map((s) => s.teamId));
  const judges = new Map<string, { name: string; given: number; done: number; conflicts: number }>();
  const assigned = state.judgeAssignments.filter((a) => a.eventId === eventId);
  const scores = state.judgeScores.filter((s) => s.eventId === eventId);
  const isBy = (score: (typeof scores)[number], id: string, name: string) =>
    score.judgeId ? score.judgeId === id : score.judgeName.trim().toLowerCase() === name.trim().toLowerCase();
  for (const a of assigned) {
    const judge = judges.get(a.judgeId) || { name: a.judgeName, given: 0, done: 0, conflicts: 0 };
    if (a.isConflictBlocked) judge.conflicts += 1;
    else {
      judge.given += 1;
      if (scores.some((s) => s.teamId === a.teamId && isBy(s, a.judgeId, a.judgeName))) judge.done += 1;
    }
    judges.set(a.judgeId, judge);
  }
  for (const s of scores) {
    const id = s.judgeId || s.judgeName;
    if (Array.from(judges).some(([key, j]) => isBy(s, key, j.name))) continue;
    // Someone who scores without an assignment may score every project.
    const own = scores.filter((x) => (x.judgeId || x.judgeName) === id).length;
    judges.set(id, { name: s.judgeName, given: Math.max(own, handedIn.size), done: own, conflicts: 0 });
  }
  return Array.from(judges, ([id, j]) => ({ id, ...j }));
}

export const isTable = (name: string): boolean => Object.prototype.hasOwnProperty.call(TABLES, name);
export const tablePermission = (name: string): StaffPermission => TABLES[name].permission;

export async function loadTable(name: string, query: TableQuery, staff: StaffSession): Promise<{ page: TablePage; found: Row[] }> {
  const def = TABLES[name];
  const sort = def.columns.some((c) => c.key === query.sort) ? query.sort : def.sort || "";
  const down = query.sort ? query.down : !def.isUp;
  const asked = { ...query, sort, down };
  const loaded = await def.load(asked, staff);
  const filters = [...(loaded.filters || []), ...(def.filters || [])];
  const isPaged = loaded.total !== undefined;
  const found = isPaged ? loaded.rows : filterRows(loaded.rows, asked, def.columns, filters);
  // A page past the end, after rows went away, shows the last one.
  const total = loaded.total ?? found.length;
  const pageNumber = isPaged ? asked.page : Math.min(asked.page, Math.max(1, Math.ceil(total / asked.size)));
  return {
    found,
    page: {
      title: def.title,
      text: def.text,
      columns: def.columns,
      filters,
      sort,
      down,
      rows: (isPaged ? found : pageOf(found, { page: pageNumber, size: asked.size })).map(({ tags: _tags, ...row }) => row),
      total,
      page: pageNumber,
      size: asked.size,
      figures: loaded.figures?.(found),
      canExport: mayStaff(staff, "data.export"),
    },
  };
}

/** Everything that was found, for a CSV file. */
export async function loadForExport(name: string, query: TableQuery, staff: StaffSession) {
  const { page, found } = await loadTable(name, { ...query, page: 1, size: 5000 }, staff);
  return { columns: page.columns, rows: found.slice(0, MAX_EXPORT), title: page.title };
}

/** Used by the overview: free places of an event. */
export const placesLeft = (event: Event): number | null => (event.maxTeams > 0 ? Math.max(0, event.maxTeams - countPlacesTaken(event)) : null);
