import type { FeeOrder, RegisteredTeam } from "@/types";
import { getGateway } from "./gateways";
import { isGatewayId, type GatewayId } from "./gateways/info";
import type { CapturedPayment } from "./gateways/types";
import { newId } from "./ids";
import { currentMode, findPayee, onlineAvailable, refreshBank, refuse, usableBank, type PaymentRefusal } from "./payees";
import {
  countPlacesTaken,
  getEventUpiId,
  getServerWorkspace,
  isReferenceTaken,
  participantOwnsTeam,
  readWorkspace,
  runWorkspaceTransaction,
  saveState,
  ticketProvesTeam,
} from "./serverStore";
import { squadCode } from "./statementMatch";
import { emailTeam, notePayment } from "./eventActions";
import { isAdmitted } from "./eventStage";
import { feeOf, formatRupees, paysOnline, readUpiReference } from "./teamFee";
import type { WorkspaceActor } from "./workspaceActions";

/**
 * A squad pays its entry fee in one of two ways.
 * To a UPI ID: the squad pays in its UPI app and sends the reference number. Nobody
 * confirms that payment to Festra, so an organiser checks it.
 * Online: through Festra's gateway account, which pays the college its share. What
 * counts as paid is always what the gateway's server says about an order we created,
 * never what a browser or a webhook claims.
 */

/* ---------- Settling an online order ---------- */

/** Safe to run any number of times for one order. */
function markPaid(orderId: string, payment: CapturedPayment): void {
  const state = getServerWorkspace();
  const order = state.feeOrders.find((o) => o.id === orderId);
  if (!order || order.status === "paid") return;
  const team = state.teams.find((t) => t.id === order.teamId);
  const extra = !team || Boolean(team.paidOnline);
  saveState({
    ...state,
    feeOrders: state.feeOrders.map((o) =>
      o.id === orderId
        ? {
            ...o,
            status: "paid" as const,
            paymentId: payment.id,
            ...(payment.method ? { method: payment.method } : {}),
            paidAt: new Date().toISOString(),
            ...(extra ? { extra: true } : {}),
          }
        : o
    ),
    teams: extra
      ? state.teams
      : state.teams.map((t) =>
          t.id === order.teamId ? { ...t, paymentStatus: "verified" as const, paidOnline: true } : t
        ),
  });
  notePayment({
    teamId: order.teamId,
    eventId: order.eventId,
    what: extra ? "Paid online again. This money should go back" : "Paid online",
    by: "the payment provider",
    amountPaise: order.amountPaise,
  });
  if (team && !extra) emailTeam(team, "paid", "payment received", `We received ${formatRupees(order.amountPaise)}. Your pass number is ${team.ticketId}.`);
}

/** Test orders are unknown to the live gateway, and the other way round. */
const canAsk = (order: FeeOrder) => isGatewayId(order.gateway) && order.mode === currentMode() && onlineAvailable();

/** Asks the gateway about one order and records the answer. True when it is paid. */
async function settle(order: FeeOrder): Promise<boolean> {
  if (order.status === "paid") return true;
  if (!canAsk(order)) return false;
  const payment = await getGateway(order.gateway).findPayment(order);
  if (!payment) return false;
  await runWorkspaceTransaction(() => markPaid(order.id, payment));
  return true;
}

/** Looks at every open order of a college. For payments whose phone went offline. */
export async function settleOpenOrders(ownerId: string, limit = 25): Promise<number> {
  const orders = await readWorkspace(() =>
    getServerWorkspace()
      .feeOrders.filter((o) => o.ownerId === ownerId && o.status === "created" && canAsk(o))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
  );
  let found = 0;
  for (let i = 0; i < orders.length; i += 5) {
    const results = await Promise.all(orders.slice(i, i + 5).map(settle));
    found += results.filter(Boolean).length;
  }
  return found;
}

/** A webhook is only a hint to look at one order. Its contents are never believed. */
export async function settleByOrderId(orderId: string): Promise<void> {
  const order = await readWorkspace(() => getServerWorkspace().feeOrders.find((o) => o.id === orderId));
  if (order) await settle(order);
}

/* ---------- The squad's side ---------- */

export interface TeamAccess {
  actor: () => WorkspaceActor;
  teamId: string;
  ticketId?: string;
}

interface Context {
  ok: true;
  team: RegisteredTeam;
  ownerId?: string;
  orders: FeeOrder[];
}

/** The squad and its orders, for someone who is on it or holds its pass. */
function openContext(access: TeamAccess): Context | PaymentRefusal {
  const state = getServerWorkspace();
  const team = state.teams.find((t) => t.id === access.teamId);
  if (
    !team ||
    !(participantOwnsTeam(team, access.actor().participant) || ticketProvesTeam(team, access.ticketId))
  ) {
    return refuse(404, "This squad was not found. Log in with an email that is on it.");
  }
  return {
    ok: true,
    team,
    ownerId: state.events.find((e) => e.id === team.eventId)?.ownerId,
    orders: state.feeOrders
      .filter((o) => o.teamId === team.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export type TeamPaymentState = { ok: true; paid: boolean };

async function settleTeam(ctx: Context): Promise<boolean> {
  if (ctx.team.paymentStatus !== "pending") return true;
  let paid = false;
  // The newest few: an older one is only open because the price changed since.
  for (const order of ctx.orders.filter((o) => o.status === "created").slice(0, 3)) {
    if (await settle(order)) paid = true;
  }
  return paid;
}

/** Has this squad's online payment arrived? */
export async function checkTeamPayment(
  access: TeamAccess,
  justPaid: boolean
): Promise<TeamPaymentState | PaymentRefusal> {
  // Right after paying, the order may have been made by another server a moment ago.
  const ctx = await runWorkspaceTransaction(() => openContext(access), justPaid ? 0 : 2000);
  return ctx.ok ? { ok: true, paid: await settleTeam(ctx) } : ctx;
}

export interface UpiDetails {
  ok: true;
  paid: false;
  way: "upi";
  upiId: string;
  name: string;
  amountPaise: number;
  /** Goes with the payment as its note, so the statement shows whose it is. */
  code: string;
}

export interface CheckoutDetails {
  ok: true;
  paid: false;
  way: "online";
  gateway: GatewayId;
  session: string;
  mode: "test" | "live";
}

/** Shows a squad how to pay. An online payment that is already open is handed back, so nobody pays twice. */
export async function startTeamPayment(
  access: TeamAccess,
  extra: { phone: string; origin: string }
): Promise<UpiDetails | CheckoutDetails | (TeamPaymentState & { paid: true }) | PaymentRefusal> {
  const ctx = await runWorkspaceTransaction(() => openContext(access));
  if (!ctx.ok) return ctx;
  if (await settleTeam(ctx)) return { ok: true, paid: true };
  if (ctx.orders.some((o) => o.status === "paid")) {
    return refuse(409, "Your payment arrived, but the organiser put this squad on hold. Please ask them.");
  }
  const { team, ownerId } = ctx;

  // Takes the place for this squad before any money moves.
  const plan = await runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const event = state.events.find((e) => e.id === team.eventId);
    if (!event?.isPaid) return refuse(409, "This event has no entry fee to pay.");
    if (event.maxTeams > 0 && countPlacesTaken(event, team.id) >= event.maxTeams) {
      return refuse(409, "This event filled up before you paid.");
    }
    if (!isAdmitted(team)) return refuse(409, "This squad has no place yet, so there is nothing to pay.");
    if (event.stage === "archived") return refuse(409, "This event is over.");
    const online = paysOnline(event);
    const fee = feeOf(team, event);
    const upiId = getEventUpiId(event.id, ownerId);
    if (!online && !upiId) return refuse(409, "The organiser has no UPI ID set up yet. Please ask them.");
    const bank = usableBank(ownerId);
    if (online && (!bank || !onlineAvailable())) {
      return refuse(409, "The organiser has not finished setting up online payment.");
    }
    const now = new Date().toISOString();
    saveState({
      ...state,
      teams: state.teams.map((t) =>
        t.id === team.id ? { ...t, payingSince: now, ...(online ? {} : { paidTo: upiId, feeDue: fee }) } : t
      ),
    });
    return {
      ok: true as const,
      amountPaise: fee * 100,
      collegePaise: Math.round(((event.feeReceives || event.ticketPrice) - (team.discount || 0)) * 100),
      online,
      upiId,
      name: findPayee(ownerId)?.upiIds.find((u) => u.upiId === upiId)?.name || event.title,
      bank,
    };
  });
  if (!plan.ok) return plan;
  if (!plan.online || !plan.bank) {
    return { ok: true, paid: false, way: "upi", upiId: plan.upiId as string, name: plan.name, amountPaise: plan.amountPaise, code: squadCode(team.id) };
  }

  const bank = await refreshBank(ownerId as string, plan.bank, runWorkspaceTransaction);
  if (!bank || bank.status !== "active") {
    return refuse(409, "The organiser's bank account is still being checked. Please try again later.");
  }
  const mode = currentMode();
  const reusable = (o: FeeOrder) =>
    o.teamId === team.id &&
    o.status === "created" &&
    o.mode === mode &&
    o.payeeId === bank.payeeId &&
    o.amountPaise === plan.amountPaise &&
    o.collegePaise === plan.collegePaise;
  let order = ctx.orders.find(reusable);
  if (!order) {
    if (!/^[6-9]\d{9}$/.test(extra.phone)) return refuse(400, "Enter your 10-digit mobile number.");
    const id = newId("fee");
    const { session } = await getGateway(bank.gateway).createOrder({
      id,
      amountPaise: plan.amountPaise,
      collegePaise: plan.collegePaise,
      payeeId: bank.payeeId,
      teamId: team.id,
      customer: { name: team.leaderName, email: team.leaderEmail, phone: extra.phone },
      origin: extra.origin,
    });
    order = await runWorkspaceTransaction(() => {
      const state = getServerWorkspace();
      // Two phones of one squad may press Pay together. Both get the same order.
      const other = state.feeOrders.find(reusable);
      if (other) return other;
      const fresh: FeeOrder = {
        id,
        gateway: bank.gateway,
        session,
        ownerId: ownerId as string,
        eventId: team.eventId,
        teamId: team.id,
        teamName: team.teamName,
        payeeId: bank.payeeId,
        mode,
        amountPaise: plan.amountPaise,
        collegePaise: plan.collegePaise,
        status: "created",
        createdAt: new Date().toISOString(),
      };
      saveState({ ...state, feeOrders: [fresh, ...state.feeOrders] });
      return fresh;
    });
  }
  return { ok: true, paid: false, way: "online", gateway: order.gateway, session: order.session, mode: order.mode };
}

/**
 * The squad paid a UPI ID and sends the reference number from its UPI app. This is
 * accepted even when the place has gone, because the money may already have moved.
 */
export function sendUpiReference(access: TeamAccess, value: string): { ok: true; reference: string } | PaymentRefusal {
  const ctx = openContext(access);
  if (!ctx.ok) return ctx;
  const { team, ownerId } = ctx;
  const state = getServerWorkspace();
  const event = state.events.find((e) => e.id === team.eventId);
  if (team.paymentStatus !== "pending") return refuse(409, "This squad has nothing left to pay.");
  if (!event?.isPaid || (paysOnline(event) && !team.paidTo)) {
    return refuse(409, "This event does not take payments to a UPI ID.");
  }
  const reference = readUpiReference(value);
  if (!reference) return refuse(400, "The reference number has 12 digits. Find it in your UPI app, in the details of this payment.");
  if (isReferenceTaken(ownerId, reference, team.id)) {
    return refuse(409, "This number was already sent for another squad. If it is your payment, ask the organiser for help.");
  }
  saveState({
    ...state,
    teams: state.teams.map((t) =>
      t.id === team.id ? {
            ...t,
            utrNumber: reference,
            referenceSentAt: new Date().toISOString(),
            paymentRejectedAt: undefined,
            paymentCheck: undefined,
          } : t
    ),
  });
  notePayment({ teamId: team.id, eventId: team.eventId, what: `Sent payment number ${reference}`, by: team.leaderName });
  return { ok: true, reference };
}
