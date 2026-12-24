import type {
  Coupon,
  Event,
  EmailDelivery,
  PaymentEvent,
  Refund,
  RegisteredTeam,
  ResultChange,
  TeamMember,
} from "@/types";
import { isAdmitted, isEventStage, isTeamLocked, whyClosed } from "./eventStage";
import { parseEventTime } from "./eventTime";
import { newId, newInviteCode } from "./ids";
import { getWorkspaceOwnerId } from "./permissions";
import { isValidEmail, stripControlChars } from "./security";
import { countPlacesTaken, getServerWorkspace, isOwnerApproved, participantOwnsTeam, saveState } from "./serverStore";
import { feeOf, formatRupees, holdsPlace, readUpiReference } from "./teamFee";
import type { ActionResult, WorkspaceActionBody, WorkspaceActor } from "./workspaceActions";

/**
 * Stages, approvals, waitlists, squads, coupons and refunds. Like workspaceActions.ts,
 * nothing here believes the browser: who may do what is decided from the login.
 */

const ok = (extra: Record<string, unknown> = {}): ActionResult => ({ status: 200, body: { ok: true, ...extra } });
const refuse = (status: number, error: string): ActionResult => ({ status, body: { ok: false, error } });
const text = (value: unknown, max: number) => stripControlChars(typeof value === "string" ? value : "", max).trim();
const longText = (value: unknown, max: number) =>
  (typeof value === "string" ? value : "").replace(/\u0000/g, "").trim().slice(0, max);

export const findTeam = (teamId?: string): RegisteredTeam | undefined =>
  teamId ? getServerWorkspace().teams.find((t) => t.id === teamId) : undefined;

export function changeTeam(teamId: string, change: Partial<RegisteredTeam>): void {
  const state = getServerWorkspace();
  saveState({ ...state, teams: state.teams.map((t) => (t.id === teamId ? { ...t, ...change } : t)) });
}

export function whyNoRegistration(event: Event): string | null {
  return isOwnerApproved(event.ownerId) ? whyClosed(event) : "This event is not open to students yet.";
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function readAnswers(
  event: Event,
  given: unknown
): { ok: true; answers?: Record<string, string> } | { ok: false; error: string } {
  const answers: Record<string, string> = {};
  const raw = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  for (const question of event.questions || []) {
    const answer = Object.prototype.hasOwnProperty.call(raw, question.id) ? longText(raw[question.id], 500) : "";
    if (!answer) {
      if (question.required) return { ok: false, error: `Please answer: ${question.label}` };
      continue;
    }
    const allowed = question.kind === "choice" ? question.options : question.kind === "yes_no" ? ["Yes", "No"] : null;
    if (allowed && !allowed.includes(answer)) return { ok: false, error: `Choose one of the answers for: ${question.label}` };
    answers[question.id] = answer;
  }
  return { ok: true, ...(Object.keys(answers).length > 0 ? { answers } : {}) };
}

const byArrival = (a: RegisteredTeam, b: RegisteredTeam) =>
  (a.admissionAt || a.registeredAt).localeCompare(b.admissionAt || b.registeredAt) || a.id.localeCompare(b.id);

/**
 * True when this squad is past the last place. When two servers give away the last place at
 * the same moment, both look here after saving, and only the later squad gives way.
 */
export function isOverCapacity(event: Event, teamId: string): boolean {
  if (!(event.maxTeams > 0)) return false;
  const holding = getServerWorkspace()
    .teams.filter((t) => t.eventId === event.id && holdsPlace(t, event))
    .sort(byArrival);
  return holding.findIndex((t) => t.id === teamId) >= event.maxTeams;
}

const couponUses = (coupon: Coupon): RegisteredTeam[] => {
  const { teams, events } = getServerWorkspace();
  const event = events.find((e) => e.id === coupon.eventId);
  return teams
    .filter(
      (t) =>
        t.eventId === coupon.eventId &&
        t.couponCode === coupon.code &&
        !t.cancelledAt &&
        t.admission !== "declined" &&
        // Someone who never paid gives the coupon back.
        (!isAdmitted(t) || holdsPlace(t, event))
    )
    .sort(byArrival);
};

export function findCoupon(event: Event, code: unknown): { ok: true; coupon: Coupon; discount: number } | { ok: false; error: string } {
  const wanted = text(code, 40).toUpperCase();
  const coupon = getServerWorkspace().coupons.find((c) => c.eventId === event.id && c.code === wanted);
  const isOld = coupon?.expiresAt ? (parseEventTime(coupon.expiresAt, event.timezoneOffsetMinutes) || 0) < Date.now() : false;
  // One answer for all, so nobody can find out which codes exist.
  if (!coupon?.isActive || isOld || couponUses(coupon).length >= coupon.maxUses) {
    return { ok: false, error: "This coupon does not work. It may be used up or over." };
  }
  const base = event.feeMethod === "online" ? event.feeReceives || event.ticketPrice : event.ticketPrice;
  const discount = Math.min(base, coupon.kind === "percent" ? Math.round((base * coupon.value) / 100) : coupon.value);
  return { ok: true, coupon, discount };
}

export function isCouponOverUsed(team: RegisteredTeam): boolean {
  const coupon = getServerWorkspace().coupons.find((c) => c.eventId === team.eventId && c.code === team.couponCode);
  return Boolean(coupon && couponUses(coupon).findIndex((t) => t.id === team.id) >= coupon.maxUses);
}

// ---------------------------------------------------------------------------
// History of payments, and emails
// ---------------------------------------------------------------------------

/** Never put a full account number, card or code in `what`. */
export function notePayment(entry: Omit<PaymentEvent, "id" | "at">): void {
  const state = getServerWorkspace();
  saveState({
    ...state,
    paymentEvents: [{ ...entry, id: newId("pev"), at: new Date().toISOString() }, ...state.paymentEvents],
  });
}

export const isEmailConnected = (): boolean =>
  Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM_ADDRESS);

/** Puts an email in line. It leaves after the save, and only when email is connected and switched on. */
export function queueEmail(email: Pick<EmailDelivery, "kind" | "to" | "subject" | "body" | "eventId" | "ownerId">): void {
  if (!isEmailConnected() || !isValidEmail(email.to)) return;
  const state = getServerWorkspace();
  const delivery: EmailDelivery = {
    ...email,
    id: newId("mail"),
    status: "waiting",
    tries: 0,
    createdAt: new Date().toISOString(),
  };
  saveState({ ...state, deliveries: [delivery, ...state.deliveries] });
}

export function emailTeam(team: RegisteredTeam, kind: EmailDelivery["kind"], subject: string, body: string): void {
  const event = getServerWorkspace().events.find((e) => e.id === team.eventId);
  queueEmail({
    kind,
    to: team.leaderEmail,
    subject: `${event?.title || "Your event"}: ${subject}`,
    body: `Hello ${team.leaderName},\n\n${body}`,
    eventId: team.eventId,
    ownerId: event?.ownerId,
  });
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

/** What the squad has paid so far, in paise. Only confirmed money counts. */
export function paidPaise(team: RegisteredTeam): number {
  const state = getServerWorkspace();
  const online = state.feeOrders
    .filter((o) => o.teamId === team.id && o.status === "paid")
    .reduce((sum, o) => sum + o.amountPaise, 0);
  if (online > 0) return online;
  if (team.paymentStatus !== "verified") return 0;
  const event = state.events.find((e) => e.id === team.eventId);
  return Math.round((team.feeDue ?? (event ? feeOf(team, event) : 0)) * 100);
}

/** Writes down that money goes back. The organiser sends it from their own UPI app. */
export function recordRefund(input: {
  teamId: string;
  amountPaise: number;
  reason: string;
  by: string;
}): { ok: true; refund: Refund } | { ok: false; status: number; error: string } {
  const state = getServerWorkspace();
  const team = findTeam(input.teamId);
  const event = state.events.find((e) => e.id === team?.eventId);
  if (!team || !event?.ownerId) return { ok: false, status: 404, error: "This squad no longer exists." };
  const reason = text(input.reason, 300);
  if (!reason) return { ok: false, status: 400, error: "Write down the reason." };
  const amount = input.amountPaise;
  if (!Number.isSafeInteger(amount) || amount < 100) return { ok: false, status: 400, error: "Enter an amount of at least ₹1." };
  const already = state.refunds.filter((r) => r.teamId === team.id).reduce((sum, r) => sum + r.amountPaise, 0);
  const paid = paidPaise(team);
  if (already + amount > paid) {
    return {
      ok: false,
      status: 409,
      error: `This squad paid ${formatRupees(paid)}, and ${formatRupees(already)} of it is already in refunds.`,
    };
  }
  const refund: Refund = {
    id: newId("ref"),
    ownerId: event.ownerId,
    eventId: event.id,
    teamId: team.id,
    teamName: team.teamName,
    amountPaise: amount,
    reason,
    requestedBy: text(input.by, 160),
    requestedAt: new Date().toISOString(),
    status: "to_send",
  };
  saveState({
    ...state,
    refunds: [refund, ...state.refunds],
    teams: state.teams.map((t) => (t.id === team.id ? { ...t, refundedPaise: already + amount } : t)),
  });
  notePayment({ teamId: team.id, eventId: event.id, what: `Refund asked for: ${reason}`, by: refund.requestedBy, amountPaise: amount });
  return { ok: true, refund };
}

/** After two people recorded a refund at once: takes this one back when the sum is too high. */
export function undoRefundOverPaid(refundId: string): boolean {
  const state = getServerWorkspace();
  const refund = state.refunds.find((r) => r.id === refundId);
  const team = findTeam(refund?.teamId);
  if (!refund || !team) return false;
  const all = state.refunds
    .filter((r) => r.teamId === team.id)
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id.localeCompare(b.id));
  let sum = 0;
  for (const r of all) {
    sum += r.amountPaise;
    if (r.id === refundId) break;
  }
  const isOver = sum > paidPaise(team);
  const refunds = isOver ? state.refunds.filter((r) => r.id !== refundId) : state.refunds;
  const refundedPaise = refunds.filter((r) => r.teamId === team.id).reduce((s, r) => s + r.amountPaise, 0);
  if (isOver || team.refundedPaise !== refundedPaise) {
    saveState({ ...state, refunds, teams: state.teams.map((t) => (t.id === team.id ? { ...t, refundedPaise } : t)) });
  }
  return isOver;
}

function markRefundSent(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const state = getServerWorkspace();
  const refund = state.refunds.find((r) => r.id === body.refundId);
  if (!refund || refund.ownerId !== actor.organizer?.id) return refuse(404, "This refund was not found.");
  if (refund.status === "sent") return ok();
  const reference = readUpiReference(String(body.reference || ""));
  if (!reference) return refuse(400, "Enter the 12-digit reference number of the payment you sent back.");
  if (state.refunds.some((r) => r.ownerId === refund.ownerId && r.reference === reference)) {
    return refuse(409, "This number is already used for another refund.");
  }
  saveState({
    ...state,
    refunds: state.refunds.map((r) =>
      r.id === refund.id ? { ...r, status: "sent" as const, reference, sentAt: new Date().toISOString() } : r
    ),
  });
  notePayment({ teamId: refund.teamId, eventId: refund.eventId, what: "Refund sent", by: actor.organizer?.name || "", amountPaise: refund.amountPaise });
  const team = findTeam(refund.teamId);
  if (team) emailTeam(team, "refunded", "your refund was sent", `${formatRupees(refund.amountPaise)} was sent back to you. The payment number is ${reference}.`);
  return ok();
}

// ---------------------------------------------------------------------------
// Squads
// ---------------------------------------------------------------------------

const sameEmail = (a: string | undefined, b: string | undefined) =>
  Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

/** Leading a squad needs a login. The pass number is known to every member. */
const isLeader = (team: RegisteredTeam, actor: WorkspaceActor) => sameEmail(team.leaderEmail, actor.participant?.email);

export function cancelTeam(teamId: string, reason: string): void {
  changeTeam(teamId, {
    cancelledAt: new Date().toISOString(),
    cancelReason: text(reason, 300) || undefined,
    checkedIn: false,
    checkedInAt: undefined,
  });
  const team = findTeam(teamId);
  if (team) emailTeam(team, "cancelled", "registration cancelled", `The registration of ${team.teamName} was cancelled.${reason ? ` Reason: ${reason}` : ""}`);
}

/** Approve, decline or put on the waitlist. Shared by organisers and the site's admins. */
export function decideRegistration(teamId: string, decision: unknown): ActionResult {
  const team = findTeam(teamId);
  const event = getServerWorkspace().events.find((e) => e.id === team?.eventId);
  if (!team || !event) return refuse(404, "This squad no longer exists.");
  if (decision !== "approved" && decision !== "declined" && decision !== "waitlisted") return refuse(400, "Unknown decision.");
  if (team.cancelledAt) return refuse(409, "This registration was cancelled.");
  const before = { admission: team.admission, admissionAt: team.admissionAt };
  if ((team.admission || "approved") === decision) return ok();
  if (decision !== "approved" && team.paymentStatus === "verified") {
    return refuse(409, "This squad has paid. Cancel the registration and refund it instead.");
  }
  if (decision === "approved" && event.maxTeams > 0 && countPlacesTaken(event, team.id) >= event.maxTeams) {
    return refuse(409, "This event is full. Free a place or raise the limit first.");
  }
  changeTeam(team.id, { admission: decision, admissionAt: new Date().toISOString() });
  emailTeam(
    team,
    "admission",
    decision === "approved" ? "you are in" : decision === "declined" ? "registration declined" : "you are on the waitlist",
    decision === "approved"
      ? `${team.teamName} has a place.${event.isPaid && team.paymentStatus === "pending" ? " Pay the entry fee within two days to keep it." : ""}`
      : decision === "declined"
      ? `The organiser could not give ${team.teamName} a place.`
      : `${team.teamName} is next in line when a place becomes free.`
  );
  return {
    ...ok(),
    recheck: () => {
      if (decision !== "approved" || !isOverCapacity(event, team.id)) return null;
      changeTeam(team.id, before);
      return refuse(409, "The last place was just taken.");
    },
  };
}

type Handler = (body: WorkspaceActionBody, actor: WorkspaceActor, staff: (eventId?: string) => ActionResult | null) => ActionResult;

/** Finds the squad and checks that the caller may change it now. */
function openSquad(body: WorkspaceActionBody, actor: WorkspaceActor) {
  const team = findTeam(body.teamId);
  const event = getServerWorkspace().events.find((e) => e.id === team?.eventId);
  if (!actor.participant) return { error: refuse(401, "Log in to change your squad.") };
  if (!team || !event || !participantOwnsTeam(team, actor.participant)) return { error: refuse(404, "This squad was not found.") };
  if (team.cancelledAt || team.admission === "declined") return { error: refuse(409, "This registration is no longer active.") };
  if (isTeamLocked(event)) return { error: refuse(403, "Squads are fixed now that registration has closed. Ask the organiser.") };
  return { team, event, me: actor.participant };
}

const HANDLERS: Record<string, Handler> = {
  setEventStage(body, _actor, staff) {
    const denied = staff(body.eventId);
    if (denied) return denied;
    if (!isEventStage(body.stage)) return refuse(400, "Unknown stage.");
    const state = getServerWorkspace();
    const stage = body.stage;
    saveState({
      ...state,
      events: state.events.map((e) => (e.id === body.eventId ? { ...e, stage, updatedAt: new Date().toISOString() } : e)),
    });
    return ok();
  },

  decideRegistration(body, _actor, staff) {
    const denied = staff(findTeam(body.teamId)?.eventId);
    return denied || decideRegistration(body.teamId as string, body.decision);
  },

  cancelRegistration(body, actor, staff) {
    const team = findTeam(body.teamId);
    if (!team) return refuse(404, "This squad no longer exists.");
    if (team.cancelledAt) return ok();
    if (actor.participant && isLeader(team, actor) && body.asStudent) {
      const squad = openSquad(body, actor);
      if (squad.error) return squad.error;
      if (paidPaise(team) > 0 || team.utrNumber) return refuse(409, "You have already paid. Ask the organiser to cancel and refund.");
    } else {
      const denied = staff(team.eventId);
      if (denied) return denied;
    }
    cancelTeam(team.id, String(body.reason || ""));
    return ok();
  },

  createInvite(body, actor) {
    const squad = openSquad(body, actor);
    if (squad.error) return squad.error;
    if (!isLeader(squad.team, actor)) return refuse(403, "Only the squad's leader can make an invite link.");
    const inviteCode = !body.renew && squad.team.inviteCode ? squad.team.inviteCode : newInviteCode();
    changeTeam(squad.team.id, { inviteCode });
    return ok({ inviteCode });
  },

  /** Shows whose squad a link belongs to, before joining. */
  readInvite(body) {
    const team = getServerWorkspace().teams.find((t) => t.inviteCode && t.inviteCode === text(body.inviteCode, 40).toUpperCase());
    const event = getServerWorkspace().events.find((e) => e.id === team?.eventId);
    if (!team || !event || team.cancelledAt) return refuse(404, "This invite does not work any more. Ask for a new one.");
    return ok({ teamName: team.teamName, eventId: event.id, eventTitle: event.title, isFull: team.members.length >= event.teamSizeMax });
  },

  joinWithInvite(body, actor) {
    if (!actor.participant) return refuse(401, "Log in to join a squad.");
    const me = actor.participant;
    const code = text(body.inviteCode, 40).toUpperCase();
    const state = getServerWorkspace();
    const team = code ? state.teams.find((t) => t.inviteCode === code) : undefined;
    const event = state.events.find((e) => e.id === team?.eventId);
    if (!team || !event || team.cancelledAt || team.admission === "declined") {
      return refuse(404, "This invite does not work any more. Ask for a new one.");
    }
    if (participantOwnsTeam(team, me)) return ok({ eventId: event.id, teamId: team.id });
    if (isTeamLocked(event)) return refuse(403, "Squads are fixed now that registration has closed.");
    const max = Math.max(1, event.teamSizeMax || 1);
    if (team.members.length >= max) return refuse(409, "This squad is full.");
    if (state.teams.some((t) => t.eventId === event.id && !t.cancelledAt && t.members.some((m) => sameEmail(m.email, me.email)))) {
      return refuse(409, "You are already in another squad for this event. Leave it first.");
    }
    const memberId = newId("m");
    const member: TeamMember = { id: memberId, name: me.name, email: me.email, college: me.college || "", role: "member", present: false };
    changeTeam(team.id, { members: [...team.members, member] });
    return {
      ...ok({ eventId: event.id, teamId: team.id }),
      recheck: () => {
        // Two friends may take the last place in the squad at the same moment.
        const saved = findTeam(team.id);
        if (!saved || saved.members.findIndex((m) => m.id === memberId) < max) return null;
        changeTeam(team.id, { members: saved.members.filter((m) => m.id !== memberId) });
        return refuse(409, "This squad just filled up.");
      },
    };
  },

  /** A member leaves, or the leader takes someone out. */
  removeMember(body, actor) {
    const squad = openSquad(body, actor);
    if (squad.error) return squad.error;
    const { team, me } = squad;
    const member = team.members.find((m) => m.id === body.memberId);
    if (!member) return refuse(404, "This person is not in the squad.");
    if (!isLeader(team, actor) && !sameEmail(member.email, me.email)) return refuse(403, "Only the squad's leader can take someone out.");
    if (sameEmail(member.email, team.leaderEmail) || member.role === "lead") {
      return refuse(409, team.members.length > 1 ? "Choose a new leader first." : "Cancel the registration instead.");
    }
    changeTeam(team.id, { members: team.members.filter((m) => m.id !== member.id) });
    return ok();
  },

  changeLeader(body, actor) {
    const squad = openSquad(body, actor);
    if (squad.error) return squad.error;
    const { team } = squad;
    if (!isLeader(team, actor)) return refuse(403, "Only the squad's leader can choose a new one.");
    const next = team.members.find((m) => m.id === body.memberId);
    if (!next || !isValidEmail(next.email)) return refuse(409, "The new leader needs an email address on the squad.");
    changeTeam(team.id, {
      leaderName: next.name,
      leaderEmail: next.email,
      members: team.members.map((m) => ({ ...m, role: m.id === next.id ? ("lead" as const) : ("member" as const) })),
    });
    return ok();
  },

  /** Shows the final results to everyone, or takes them back. Both are written down. */
  publishResults(body, actor, staff) {
    const denied = staff(body.eventId);
    if (denied) return denied;
    const state = getServerWorkspace();
    const event = state.events.find((e) => e.id === body.eventId)!;
    const rows = state.frozenLeaderboards[event.id];
    if (body.published && (!state.finalizedLeaderboards[event.id] || !rows?.length)) {
      return refuse(409, "Make the results final first.");
    }
    if (Boolean(event.resultsPublishedAt) === Boolean(body.published)) return ok();
    const now = new Date().toISOString();
    const last = state.resultChanges.find((c) => c.eventId === event.id && (c.what === "published" || c.what === "changed"));
    const change: ResultChange = {
      id: newId("res"),
      eventId: event.id,
      at: now,
      by: actor.organizer?.name || "",
      what: !body.published ? "hidden" : last ? "changed" : "published",
      ...(body.published ? { ...(last?.after ? { before: last.after } : {}), after: rows } : { before: rows }),
    };
    saveState({
      ...state,
      events: state.events.map((e) =>
        e.id === event.id ? { ...e, resultsPublishedAt: body.published ? now : undefined, ...(body.published ? { stage: "results" as const } : {}) } : e
      ),
      resultChanges: [change, ...state.resultChanges],
    });
    return ok({ change: change.what });
  },

  checkCoupon(body) {
    const event = getServerWorkspace().events.find((e) => e.id === body.eventId);
    if (!event?.isPaid) return refuse(404, "This event has no entry fee.");
    const found = findCoupon(event, body.couponCode);
    if (!found.ok) return refuse(409, found.error);
    return ok({ discount: found.discount, price: feeOf({ discount: found.discount }, event) });
  },

  saveCoupon(body, actor, staff) {
    const input = body.coupon;
    const denied = staff(input?.eventId);
    if (denied) return denied;
    const state = getServerWorkspace();
    const code = text(input?.code, 24).toUpperCase();
    if (!/^[A-Z0-9-]{4,24}$/.test(code)) return refuse(400, "Use 4 to 24 letters, digits or dashes for the code.");
    const value = Math.round(Number(input?.value));
    const kind = input?.kind === "percent" ? "percent" : "amount";
    if (!(value >= 1 && value <= (kind === "percent" ? 100 : 100_000))) return refuse(400, "Enter how much the coupon takes off.");
    const maxUses = Math.round(Number(input?.maxUses));
    if (!(maxUses >= 1 && maxUses <= 10_000)) return refuse(400, "Enter how many squads can use it.");
    const existing = state.coupons.find((c) => c.eventId === input?.eventId && c.code === code);
    const coupon: Coupon = {
      id: existing?.id || newId("cpn"),
      ownerId: getWorkspaceOwnerId(actor.organizer) as string,
      eventId: input!.eventId,
      code,
      kind,
      value,
      maxUses,
      expiresAt: input?.expiresAt && parseEventTime(input.expiresAt) !== null ? text(input.expiresAt, 30) : undefined,
      isActive: input?.isActive !== false,
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
    saveState({ ...state, coupons: [coupon, ...state.coupons.filter((c) => c.id !== coupon.id)] });
    return ok({ coupon });
  },

  markRefundSent(body, actor) {
    if (!actor.organizer) return refuse(401, "Please sign in as an organizer to do this.");
    return markRefundSent(body, actor);
  },
};

/** Null when this action is not one of these. */
export function performEventAction(
  body: WorkspaceActionBody,
  actor: WorkspaceActor,
  staff: (eventId?: string) => ActionResult | null
): ActionResult | null {
  const action = body.action || "";
  return Object.prototype.hasOwnProperty.call(HANDLERS, action) ? HANDLERS[action](body, actor, staff) : null;
}

export const isEventAction = (action: string): boolean => Object.prototype.hasOwnProperty.call(HANDLERS, action);
