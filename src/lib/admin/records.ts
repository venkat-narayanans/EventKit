import type { Event, RegisteredTeam } from "@/types";
import { callAccounts } from "../accountsDb";
import { ADMISSION_LABELS, admissionOf, EVENT_STAGES, stageOf } from "../eventStage";
import { AUDIENCE_LABELS } from "../audiences";
import { deliveryCounts } from "../messages";
import { listPayments, PAYMENT_STATES } from "../paymentRecords";
import { buildCertificateVerifyUrl } from "../qr";
import { maskEmail } from "../serverSecurity";
import { getServerWorkspace, readWorkspace } from "../serverStore";
import { mayStaff, type StaffPermission, type StaffSession } from "../staff";
import { buildEventStandings, TIE_RULE } from "../standings";
import { formatRupees } from "../teamFee";
import { certificateOffers, eventOffers, organizerOffers, paymentOffers, registrationOffers } from "./offers";
import { findPerson } from "./people";
import { auditRow, BATCH_LABELS, eventNumbers, judgingProgress, placesLeft, type AuditRow } from "./tables";
import type { Column, Figure, OfferedAction, Row, Tone } from "./table";

export interface Fact {
  label: string;
  value: string;
  kind?: "text" | "date" | "link" | "long";
  href?: string;
}
export interface RecordList {
  title: string;
  text?: string;
  columns: Column[];
  rows: Row[];
  /** The table that shows all of them. */
  href?: string;
}
export interface RecordPage {
  title: string;
  state?: { label: string; tone: Tone };
  text?: string;
  back: { label: string; href: string };
  facts: Fact[];
  figures?: Figure[];
  lists: RecordList[];
  actions: OfferedAction[];
  /** Private notes, for records that can have them. */
  notes?: Array<{ id: number; body: string; by: string; at: string }>;
}
type Found = Omit<RecordPage, "notes"> & { noteType?: "user" | "organizer" | "event"; auditType?: string; auditId?: string };

const page = (area: string, id: string) => `/admin/${area}/${encodeURIComponent(id)}`;
const text = (label: string, value: string | number | null | undefined, extra: Partial<Fact> = {}): Fact[] =>
  value === null || value === undefined || value === "" ? [] : [{ label, value: String(value), ...extra }];

const TEAM_COLUMNS: Column[] = [
  { key: "team", label: "Squad" },
  { key: "event", label: "Event", isExtra: true },
  { key: "place", label: "Place", kind: "status" },
  { key: "at", label: "Registered", kind: "date", isExtra: true },
];
const EVENT_COLUMNS: Column[] = [
  { key: "title", label: "Event" },
  { key: "stage", label: "Stage", kind: "status" },
  { key: "squads", label: "Squads", kind: "number" },
];
const PAYMENT_COLUMNS: Column[] = [
  { key: "team", label: "Squad" },
  { key: "state", label: "State", kind: "status" },
  { key: "paid", label: "Paid", kind: "money" },
  { key: "refunded", label: "Refunded", kind: "money", isExtra: true },
];
const AUDIT_COLUMNS: Column[] = [
  { key: "at", label: "When", kind: "date" },
  { key: "actor", label: "Who" },
  { key: "action", label: "What" },
  { key: "after", label: "Details", isExtra: true },
];

const eventTitle = (id: string) => getServerWorkspace().events.find((e) => e.id === id)?.title || "Deleted event";
const teamRow = (t: RegisteredTeam): Row => ({
  id: t.id,
  href: page("registrations", t.id),
  cells: { team: t.teamName, event: eventTitle(t.eventId), place: ADMISSION_LABELS[admissionOf(t)], at: t.registeredAt },
  tones: { place: admissionOf(t) === "approved" ? "good" : "warn" },
});
const eventRow = (e: Event): Row => ({
  id: e.id,
  href: page("events", e.id),
  cells: {
    title: e.title,
    stage: e.pausedAt ? "Paused" : EVENT_STAGES[stageOf(e)].label,
    squads: getServerWorkspace().teams.filter((t) => t.eventId === e.id && !t.cancelledAt).length,
  },
  tones: { stage: e.pausedAt ? "bad" : "plain" },
});
const paymentRows = (keep: (p: ReturnType<typeof listPayments>[number]) => boolean, limit = 10): Row[] =>
  listPayments()
    .filter(keep)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map((p) => ({
      id: p.team.id,
      href: page("payments", p.team.id),
      cells: { team: p.team.teamName, state: PAYMENT_STATES[p.state], paid: p.paidPaise, refunded: p.refundedPaise },
    }));

async function person(id: string, staff: StaffSession): Promise<Found | null> {
  const found = await findPerson(id);
  if (!found) return null;
  const account = found.userId
    ? await callAccounts<{ status: string; staffRole: string | null; sessions: Array<{ id: string; kind: string; device: string; ip: string; lastUsedAt: string }> } | null>(
        "app_user_get",
        { p_user: found.userId }
      )
    : null;
  return readWorkspace(() => {
    const state = getServerWorkspace();
    const organizer = state.organizers.find((o) => o.id === found.organizerId);
    const student = state.participants.find((p) => p.id === found.participantId);
    const email = found.email;
    const teams = state.teams.filter(
      (t) => t.leaderEmail.trim().toLowerCase() === email || t.members.some((m) => m.email.trim().toLowerCase() === email) || (student && t.participantId === student.id)
    );
    const teamIds = new Set(teams.map((t) => t.id));
    const events = organizer ? state.events.filter((e) => e.ownerId === organizer.id) : [];
    const isSuspended = account?.status === "suspended";
    const actions: OfferedAction[] = [];
    if (found.userId && !account?.staffRole) {
      if (mayStaff(staff, "users.signOut")) {
        actions.push({
          name: "user.signOut", label: "Sign out everywhere", title: `Sign ${email} out everywhere?`, target: found.userId,
          text: "Every phone and computer is signed out of this account now. They can sign in again.",
          button: "Sign out everywhere", done: "They are signed out everywhere.",
        });
      }
      if (mayStaff(staff, "users.suspend")) {
        actions.push({
          name: isSuspended ? "user.restore" : "user.suspend",
          label: isSuspended ? "Let back in" : "Suspend",
          title: isSuspended ? `Let ${email} back in?` : `Suspend ${email}?`,
          text: isSuspended ? "They can sign in again as before." : "They are signed out on every device now and cannot sign in. Their events and squads stay as they are.",
          button: isSuspended ? "Let back in" : "Suspend",
          done: isSuspended ? "They can sign in again." : "The account is suspended.",
          target: email,
          fields: [{ name: "reason", label: "Reason, for the log", kind: "text" }],
        });
      }
    }
    return {
      title: found.name || email,
      state: { label: isSuspended ? "Suspended" : "Active", tone: isSuspended ? "bad" : "good" },
      back: { label: "People", href: "/admin/people" },
      noteType: "user",
      auditType: "user",
      auditId: found.userId || undefined,
      facts: [
        ...text("Email", email),
        ...text("College or organisation", student?.college || organizer?.institution),
        ...text("Uses the site as", [student && "Student", organizer && (organizer.accountRole === "volunteer" ? "Volunteer" : "Organiser"), account?.staffRole && (account.staffRole === "support" ? "Support" : "Admin")].filter(Boolean).join(", ")),
        ...text("Joined", found.createdAt, { kind: "date" }),
        ...text("Last sign-in", found.lastSignInAt, { kind: "date" }),
        ...(found.userId ? [] : text("Note", "Has not signed in since sign-ins were renewed, so there is nothing to sign out.")),
        ...(organizer && organizer.accountRole !== "volunteer" ? text("Organiser page", organizer.institution || organizer.name, { kind: "link", href: page("organisers", organizer.id) }) : []),
      ],
      actions,
      lists: [
        {
          title: "Signed in on",
          columns: [
            { key: "device", label: "Device" },
            { key: "kind", label: "As" },
            { key: "ip", label: "Address", isExtra: true },
            { key: "at", label: "Last used", kind: "date" },
          ],
          rows: (account?.sessions || []).map((s) => ({
            id: s.id,
            cells: { device: s.device || "Unknown", kind: { organizer: "Organiser", participant: "Student", staff: "Admin panel" }[s.kind] || s.kind, ip: s.ip, at: s.lastUsedAt },
          })),
        },
        { title: "Squads", columns: TEAM_COLUMNS, rows: teams.map(teamRow) },
        ...(organizer ? [{ title: "Events they run", columns: EVENT_COLUMNS, rows: events.map(eventRow) }] : []),
        ...(mayStaff(staff, "payments.read") ? [{ title: "Payments", columns: PAYMENT_COLUMNS, rows: paymentRows((p) => teamIds.has(p.team.id)) }] : []),
      ],
    };
  });
}

const organizer = (id: string, staff: StaffSession): Found | null => {
  const state = getServerWorkspace();
  const o = state.organizers.find((x) => x.id === id && x.accountRole !== "volunteer");
  if (!o) return null;
  const events = state.events.filter((e) => e.ownerId === o.id);
  const approval = o.approval || "approved";
  const money = listPayments().filter((p) => p.event.ownerId === o.id);
  return {
    title: o.institution || o.name,
    state: { label: { waiting: "Waiting for approval", approved: "Approved", declined: "Declined" }[approval], tone: approval === "approved" ? "good" : approval === "waiting" ? "warn" : "bad" },
    text: approval === "waiting" ? "Check who they are before you approve them. Their events are hidden from students until then." : undefined,
    back: { label: "Organisers", href: "/admin/organisers" },
    noteType: "organizer",
    auditType: "organizer",
    facts: [
      ...text("Person", o.name, { kind: "link", href: page("people", o.id) }),
      ...text("Email", o.email),
      ...text("Applied", o.createdAt, { kind: "date" }),
      ...text("Email proven", o.emailProven || o.authProvider === "google" ? "Yes" : "No"),
      ...text("Reason", o.approvalReason),
      ...text("Volunteers", state.organizers.filter((v) => v.parentOrganizerId === o.id).length || null),
    ],
    figures: mayStaff(staff, "payments.read")
      ? [
          { label: "Collected", value: money.reduce((n, p) => n + p.paidPaise, 0), kind: "money" },
          { label: "Refunded", value: money.reduce((n, p) => n + p.refundedPaise, 0), kind: "money" },
          { label: "Events", value: events.length },
        ]
      : undefined,
    actions: organizerOffers(o, staff),
    lists: [{ title: "Events", columns: EVENT_COLUMNS, rows: events.map(eventRow) }],
  };
};

const event = (id: string, staff: StaffSession): Found | null => {
  const state = getServerWorkspace();
  const e = state.events.find((x) => x.id === id);
  if (!e) return null;
  const owner = state.organizers.find((o) => o.id === e.ownerId);
  const n = eventNumbers().find((x) => x.event.id === id)!;
  const seesMoney = mayStaff(staff, "payments.read");
  const seesResults = mayStaff(staff, "judging.read");
  const filter = `?f.event=${encodeURIComponent(id)}`;
  const teams = state.teams.filter((t) => t.eventId === id);
  const isFinal = Boolean(state.finalizedLeaderboards[id]);
  const standings = seesResults ? (isFinal && state.frozenLeaderboards[id]) || buildEventStandings(id, state) : [];
  const actions = eventOffers(e, staff);
  if (mayStaff(staff, "results.publish") && isFinal) {
    actions.push({
      name: "event.results",
      label: e.resultsPublishedAt ? "Hide the results" : "Publish the results",
      title: e.resultsPublishedAt ? `Hide the results of ${e.title}?` : `Publish the results of ${e.title}?`,
      text: e.resultsPublishedAt ? "Students no longer see them. That they were public stays in the history." : "Everyone who can see the event sees the places and scores below. Check them first.",
      button: e.resultsPublishedAt ? "Hide them" : "Publish",
      done: e.resultsPublishedAt ? "The results are hidden." : "Everyone can see the results.",
      target: id,
      values: { published: e.resultsPublishedAt ? "" : "yes" },
    });
  }
  return {
    title: e.title,
    state: { label: e.pausedAt ? "Paused" : EVENT_STAGES[stageOf(e)].label, tone: e.pausedAt ? "bad" : "good" },
    text: e.tagline,
    back: { label: "Events", href: "/admin/events" },
    noteType: "event",
    auditType: "event",
    facts: [
      ...(owner ? text("Organiser", owner.institution || owner.name, { kind: "link", href: page("organisers", owner.id) }) : []),
      ...(owner?.approval && owner.approval !== "approved" ? text("Hidden", "The organiser is not approved, so students cannot see it.") : []),
      ...text("Why it is paused", e.pauseReason),
      ...text("Place", e.venue),
      ...text("Online link", e.onlineLink),
      ...text("Starts", e.startDate, { kind: "date" }),
      ...text("Ends", e.endDate, { kind: "date" }),
      ...text("Registration closes", e.registrationDeadline, { kind: "date" }),
      ...text("Squad size", `${e.teamSizeMin} to ${e.teamSizeMax}`),
      ...text("Places left", placesLeft(e)),
      ...text("Entry fee", e.isPaid ? formatRupees(e.ticketPrice * 100) : "Free"),
      ...text("Tracks", e.tracks?.map((t) => t.name).join(", ")),
      ...text("Prizes", [e.prizes?.first, e.prizes?.second, e.prizes?.third].filter(Boolean).join(", ")),
      ...text("Sponsors", state.sponsorBounties.filter((s) => s.eventId === id).map((s) => s.sponsorName).join(", ")),
      ...text("About", e.description, { kind: "long" }),
    ],
    figures: [
      { label: "Registered squads", value: n.registered, href: `/admin/registrations${filter}` },
      { label: "Showed up", value: n.present, href: `/admin/registrations${filter}&f.here=yes` },
      { label: "Handed in", value: n.handedIn, href: `/admin/submissions${filter}` },
      ...(seesMoney ? [{ label: "Collected", value: n.collected, kind: "money" as const, href: `/admin/payments${filter}` }] : []),
    ],
    actions,
    lists: [
      {
        title: "Newest registrations",
        columns: TEAM_COLUMNS.filter((c) => c.key !== "event"),
        rows: [...teams].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt)).slice(0, 8).map(teamRow),
        href: `/admin/registrations${filter}`,
      },
      ...(seesMoney && e.isPaid ? [{ title: "Newest payments", columns: PAYMENT_COLUMNS, rows: paymentRows((p) => p.event.id === id, 8), href: `/admin/payments${filter}` }] : []),
      ...(seesResults
        ? [
            {
              title: "Judges",
              text: "Who has scored how much.",
              columns: [
                { key: "name", label: "Judge" },
                { key: "done", label: "Scored", kind: "number" as const },
                { key: "given", label: "Out of", kind: "number" as const },
                { key: "conflicts", label: "Conflicts", kind: "number" as const, isExtra: true },
              ],
              rows: judgingProgress(id).map((j) => ({ id: j.id, cells: { name: j.name, done: j.done, given: j.given, conflicts: j.conflicts } })),
            },
            {
              title: isFinal ? "Final results" : "Results so far",
              text: `Each judge's marks are evened out, so a strict judge and a generous judge count the same. The score is the average of those. ${TIE_RULE}`,
              columns: [
                { key: "rank", label: "Place", kind: "number" as const },
                { key: "team", label: "Squad" },
                { key: "score", label: "Score", kind: "number" as const },
                { key: "how", label: "How it was worked out", isExtra: true },
              ],
              rows: standings.map((r) => ({
                id: r.teamId,
                href: page("registrations", r.teamId),
                cells: {
                  rank: r.rank,
                  team: r.teamName,
                  score: r.normalized,
                  how: [...(r.parts || []).map((p) => `${p.judgeName}: ${p.raw.toFixed(1)}, evened out ${p.normalized.toFixed(1)}`), r.tieNote].filter(Boolean).join(". "),
                },
              })),
            },
            {
              title: "Changes to published results",
              columns: [
                { key: "at", label: "When", kind: "date" as const },
                { key: "by", label: "Who" },
                { key: "what", label: "What" },
              ],
              rows: state.resultChanges
                .filter((c) => c.eventId === id)
                .map((c) => ({ id: c.id, cells: { at: c.at, by: c.by, what: { published: "Published", hidden: "Hidden again", changed: "Changed and published again" }[c.what] } })),
            },
          ]
        : []),
    ],
  };
};

const registration = (id: string, staff: StaffSession): Found | null => {
  const state = getServerWorkspace();
  const t = state.teams.find((x) => x.id === id);
  if (!t) return null;
  const e = state.events.find((x) => x.id === t.eventId);
  const isAdmin = staff.role === "platform_admin";
  const place = admissionOf(t);
  return {
    title: t.teamName,
    state: { label: ADMISSION_LABELS[place], tone: place === "approved" ? "good" : place === "declined" || place === "cancelled" ? "bad" : "warn" },
    back: { label: "Registrations", href: "/admin/registrations" },
    auditType: "registration",
    facts: [
      ...text("Event", e?.title || "Deleted event", e ? { kind: "link", href: page("events", e.id) } : {}),
      ...text("Leader", t.leaderName),
      ...text("Email", isAdmin ? t.leaderEmail : maskEmail(t.leaderEmail)),
      ...text("College", t.collegeName),
      ...text("Registered", t.registeredAt, { kind: "date" }),
      ...text("How", t.registrationSource === "on_spot" ? "At the desk" : "On the website"),
      ...text("Track", e?.tracks?.find((x) => x.id === t.trackId)?.name),
      ...text("Why it was cancelled", t.cancelReason),
      ...(e?.questions || []).flatMap((q) => text(q.label, t.answers?.[q.id])),
      ...(mayStaff(staff, "payments.read") && t.paymentStatus !== "free" ? text("Payment", "Open the payment", { kind: "link", href: page("payments", t.id) }) : []),
    ],
    actions: registrationOffers(t, staff),
    lists: [
      {
        title: "People",
        columns: [
          { key: "name", label: "Name" },
          { key: "role", label: "Role" },
          { key: "email", label: "Email", kind: "email", isExtra: true },
          { key: "here", label: "Here", kind: "status" },
        ],
        rows: t.members.map((m) => ({
          id: m.id,
          cells: { name: m.name, role: m.role === "lead" ? "Leader" : "Member", email: isAdmin ? m.email : m.email ? maskEmail(m.email) : "", here: m.present ? "Checked in" : "Not yet" },
          tones: { here: m.present ? "good" : "plain" },
        })),
      },
      {
        title: "Work",
        columns: [
          { key: "title", label: "Project" },
          { key: "step", label: "Step", isExtra: true },
          { key: "state", label: "State", kind: "status" },
          { key: "at", label: "Last saved", kind: "date" },
        ],
        rows: state.submissions
          .filter((s) => s.teamId === t.id)
          .map((s) => ({ id: s.id, href: page("submissions", s.id), cells: { title: s.problemStatement.slice(0, 120), step: s.phaseTitle, state: s.isDraft ? "Draft" : "Handed in", at: s.submittedAt } })),
      },
    ],
  };
};

const payment = (id: string, staff: StaffSession): Found | null => {
  const state = getServerWorkspace();
  const p = listPayments().find((x) => x.team.id === id);
  if (!p) return null;
  const orders = state.feeOrders.filter((o) => o.teamId === id);
  const lines: Row[] = [
    { id: "registered", cells: { at: p.team.registeredAt, what: "Registered", by: p.team.leaderName, amount: null } },
    ...orders.map((o) => ({ id: o.id, cells: { at: o.createdAt, what: "Opened the online payment", by: p.team.leaderName, amount: o.amountPaise } })),
    ...state.paymentEvents.filter((e) => e.teamId === id).map((e) => ({ id: e.id, cells: { at: e.at, what: e.what, by: e.by, amount: e.amountPaise ?? null } })),
  ].sort((a, b) => String(a.cells.at).localeCompare(String(b.cells.at)));
  return {
    title: `Payment of ${p.team.teamName}`,
    state: { label: PAYMENT_STATES[p.state], tone: p.state === "paid" ? "good" : p.state === "failed" || p.state === "disputed" ? "bad" : "warn" },
    text: p.failReason || undefined,
    back: { label: "Payments", href: "/admin/payments" },
    auditType: "payment",
    facts: [
      ...text("Squad", p.team.teamName, { kind: "link", href: page("registrations", id) }),
      ...text("Person", `${p.team.leaderName}, ${p.team.leaderEmail}`),
      ...text("Event", p.event.title, { kind: "link", href: page("events", p.event.id) }),
      ...text("Way of paying", p.method),
      ...text("Payment number", p.reference),
      ...text("Paid to", p.team.paidTo),
      ...text("Confirmed by", p.team.paymentConfirmed ? `${p.team.paymentConfirmed.name}${p.team.paymentConfirmed.by === "statement" ? ", with a bank statement" : ""}` : orders.some((o) => o.status === "paid") ? "The payment provider" : ""),
      ...text("Coupon", p.team.couponCode),
      ...text("Receipt", p.paidPaise > 0 ? "Open the receipt" : "", { kind: "link", href: `/admin/receipt/${encodeURIComponent(id)}` }),
    ],
    figures: [
      { label: "Amount", value: p.duePaise, kind: "money" },
      { label: "Paid", value: p.paidPaise, kind: "money" },
      { label: "Refunded", value: p.refundedPaise, kind: "money" },
      { label: "Provider's fee", value: p.chargePaise, kind: "money" },
    ],
    actions: paymentOffers(p.team, p.paidPaise - p.refundedPaise, staff),
    lists: [
      {
        title: "What happened",
        columns: [
          { key: "at", label: "When", kind: "date" },
          { key: "what", label: "What" },
          { key: "by", label: "By", isExtra: true },
          { key: "amount", label: "Amount", kind: "money", isExtra: true },
        ],
        rows: lines,
      },
      {
        title: "Refunds",
        columns: [
          { key: "at", label: "Asked for", kind: "date" },
          { key: "amount", label: "Amount", kind: "money" },
          { key: "state", label: "State", kind: "status" },
          { key: "reason", label: "Reason", isExtra: true },
          { key: "reference", label: "Payment number", isExtra: true },
        ],
        rows: state.refunds
          .filter((r) => r.teamId === id)
          .map((r) => ({ id: r.id, cells: { at: r.requestedAt, amount: r.amountPaise, state: r.status === "sent" ? "Sent" : "To be sent", reason: r.reason, reference: r.reference || "" }, tones: { state: r.status === "sent" ? "good" : "warn" } })),
      },
    ],
  };
};

const submission = (id: string): Found | null => {
  const state = getServerWorkspace();
  const s = state.submissions.find((x) => x.id === id);
  if (!s) return null;
  const e = state.events.find((x) => x.id === s.eventId);
  return {
    title: `${s.teamName}: ${s.phaseTitle || "project"}`,
    state: { label: s.isDraft ? "Draft" : "Handed in", tone: s.isDraft ? "warn" : "good" },
    back: { label: "Submissions", href: "/admin/submissions" },
    auditType: "submission",
    facts: [
      ...text("Squad", s.teamName, { kind: "link", href: page("registrations", s.teamId) }),
      ...text("Event", e?.title, { kind: "link", href: page("events", s.eventId) }),
      ...text("Track", e?.tracks?.find((x) => x.id === s.trackId)?.name),
      ...text("Last saved", s.submittedAt, { kind: "date" }),
      ...text("Project", s.problemStatement, { kind: "long" }),
      ...text("Notes", s.submissionNotes, { kind: "long" }),
      ...text("Code", s.githubRepoUrl, { kind: "link", href: s.githubRepoUrl }),
      ...text("Demo", s.liveDemoUrl, { kind: "link", href: s.liveDemoUrl }),
      ...text("Slides", s.presentationDeckUrl, { kind: "link", href: s.presentationDeckUrl }),
      ...text("Video", s.videoUrl, { kind: "link", href: s.videoUrl }),
      ...state.storedFiles
        .filter((f) => s.fileIds?.includes(f.id))
        .flatMap((f) => text("File", f.name, { kind: "link", href: `/api/admin/file?id=${encodeURIComponent(f.id)}` })),
    ],
    actions: [],
    lists: [
      {
        title: "Earlier versions",
        columns: [
          { key: "at", label: "Saved", kind: "date" },
          { key: "title", label: "Project" },
          { key: "code", label: "Code", isExtra: true },
        ],
        rows: (s.versions || []).map((v, i) => ({ id: String(i), cells: { at: v.savedAt, title: v.problemStatement.slice(0, 160), code: v.githubRepoUrl } })),
      },
    ],
  };
};

const certificate = (id: string, staff: StaffSession): Found | null => {
  const c = getServerWorkspace().certificateIndex.find((x) => x.certificateCode === id);
  if (!c) return null;
  return {
    title: c.recipientName,
    state: { label: c.revokedAt ? "Revoked" : "Valid", tone: c.revokedAt ? "bad" : "good" },
    back: { label: "Certificates", href: "/admin/certificates" },
    auditType: "certificate",
    facts: [
      ...text("Event", c.eventTitle, { kind: "link", href: page("events", c.eventId) }),
      ...text("For", BATCH_LABELS[c.batchType]),
      ...text("Role", c.leaderboardPlace || c.awardRole),
      ...text("Date", c.issueDate),
      ...text("Number", c.certificateCode),
      ...text("Revoked", c.revokedAt, { kind: "date" }),
      ...text("Reason", c.revocationReason),
      ...text("Public check page", "Open it", { kind: "link", href: new URL(buildCertificateVerifyUrl(c.certificateCode, "https://x.invalid")).pathname + new URL(buildCertificateVerifyUrl(c.certificateCode, "https://x.invalid")).search }),
    ],
    actions: certificateOffers(c, staff),
    lists: [],
  };
};

const message = (id: string, staff: StaffSession): Found | null => {
  const state = getServerWorkspace();
  const m = state.messages.find((x) => x.id === id);
  if (!m) return null;
  const counts = deliveryCounts(id);
  const isAdmin = staff.role === "platform_admin";
  return {
    title: m.subject,
    state: { label: { scheduled: "Planned", sent: "Sent", cancelled: "Cancelled" }[m.status], tone: m.status === "sent" ? "good" : "warn" },
    back: { label: "Messages", href: "/admin/messages" },
    auditType: "message",
    facts: [
      ...text("Event", eventTitle(m.eventId), { kind: "link", href: page("events", m.eventId) }),
      ...text("To", AUDIENCE_LABELS[m.audience]),
      ...text("Written by", m.createdBy),
      ...text("Send at", m.sendAt, { kind: "date" }),
      ...text("Text", m.body, { kind: "long" }),
    ],
    figures: [
      { label: "Sent", value: counts.sent },
      { label: "Waiting", value: counts.waiting },
      { label: "Held back", value: counts.held },
      { label: "Failed", value: counts.failed },
    ],
    actions: [],
    lists: [
      {
        title: "Emails",
        columns: [
          { key: "to", label: "To", kind: "email" },
          { key: "state", label: "State", kind: "status" },
          { key: "at", label: "Sent", kind: "date", isExtra: true },
        ],
        rows: state.deliveries
          .filter((d) => d.messageId === id)
          .slice(0, 100)
          .map((d) => ({ id: d.id, cells: { to: isAdmin ? d.to : maskEmail(d.to), state: { waiting: "Waiting", sent: "Sent", failed: "Failed", held: "Held back" }[d.status], at: d.sentAt }, tones: { state: d.status === "sent" ? "good" : d.status === "failed" ? "bad" : "warn" } })),
        href: "/admin/emails",
      },
    ],
  };
};

const RECORDS: Record<string, { permission: StaffPermission; load: (id: string, staff: StaffSession) => Found | null | Promise<Found | null> }> = {
  people: { permission: "users.read", load: person },
  organisers: { permission: "users.read", load: (id, staff) => readWorkspace(() => organizer(id, staff)) },
  events: { permission: "events.read", load: (id, staff) => readWorkspace(() => event(id, staff)) },
  registrations: { permission: "registrations.read", load: (id, staff) => readWorkspace(() => registration(id, staff)) },
  payments: { permission: "payments.read", load: (id, staff) => readWorkspace(() => payment(id, staff)) },
  submissions: { permission: "registrations.read", load: (id) => readWorkspace(() => submission(id)) },
  certificates: { permission: "certificates.read", load: (id, staff) => readWorkspace(() => certificate(id, staff)) },
  messages: { permission: "messages.read", load: (id, staff) => readWorkspace(() => message(id, staff)) },
};
export const isRecord = (area: string): boolean => Object.prototype.hasOwnProperty.call(RECORDS, area);
export const recordPermission = (area: string): StaffPermission => RECORDS[area].permission;

export async function loadRecord(area: string, id: string, staff: StaffSession): Promise<RecordPage | null> {
  const found = await RECORDS[area].load(id, staff);
  if (!found) return null;
  const { noteType, auditType, auditId, ...record } = found;
  if (mayStaff(staff, "audit.read") && auditType) {
    const { rows } = await callAccounts<{ rows: AuditRow[] }>("app_audit_page", {
      p_search: "", p_action: "", p_record_type: auditType, p_record_id: auditId || id, p_from: null, p_to: null, p_down: true, p_offset: 0, p_limit: 20,
    });
    record.lists.push({ title: "What staff did here", columns: AUDIT_COLUMNS, rows: rows.map(auditRow) });
  }
  if (!noteType) return record;
  const notes = await callAccounts<RecordPage["notes"]>("app_notes", { p_record_type: noteType, p_record_id: id });
  return { ...record, notes };
}
export const NOTE_TYPES: Record<string, string> = { people: "user", organisers: "organizer", events: "event" };
