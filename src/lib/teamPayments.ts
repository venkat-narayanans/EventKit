import type { FeeOrder, RegisteredTeam } from "@/types";
import { getGateway } from "./gateways";
import { isGatewayId, type GatewayId } from "./gateways/info";
import type { CapturedPayment } from "./gateways/types";
import { currentMode, findPayee, openKeys, refuse, usableAccount, type PaymentRefusal } from "./payees";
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
import { checkSharedRateLimit } from "./sharedRateLimit";
import { squadCode } from "./statementMatch";
import { emailTeam, notePayment } from "./eventActions";
import { isAdmitted } from "./eventStage";
import { feeOf, formatRupees, paysOnline, readUpiReference } from "./teamFee";
import type { WorkspaceActor } from "./workspaceActions";

/**
 * A squad pays its entry fee in one of two ways.
 * To a UPI ID: the squad pays in its UPI app and sends the reference number. Nobody
 * confirms that payment to Feztra, so an organiser checks it.
 * Online: into the college's own gateway account. What counts as paid is always what
 * the gateway's server says about an order we created, never what a browser or a
 * webhook claims.
 */

/* ---------- Settling an online order ---------- */

/** Safe to run any number of times for one order. */
function markPaid(orderId: string, payment: CapturedPayment): void {
  const state = getServerWorkspace();
  const order = state.feeOrders.find((o) => o.id === orderId);
  if (!order || order.status === "paid") return;
  const team = state.teams.find((t) => t.id === order.teamId);
  const hasEvent = state.events.some((e) => e.id === order.eventId);
  const isGone = !team || !hasEvent || Boolean(team.cancelledAt) || team.admission === "declined";
  const paidBefore = Boolean(team?.paidOnline || (team?.paymentStatus === "verified" && team.utrNumber));
  const extra = isGone || paidBefore;
  saveState({
    ...state,
    feeOrders: state.feeOrders.map((o) =>
      o.id === orderId
        ? {
            ...o,
            status: "paid" as const,
            paymentId: payment.id,
            ...(payment.method ? { method: payment.method } : {}),
            ...(payment.chargePaise !== undefined ? { collegePaise: o.amountPaise - payment.chargePaise } : {}),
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
    what: extra ? isGone ? "Paid online without a place. This money should go back" : "Paid online again. This money should go back" : "Paid online",
    by: "the payment provider",
    amountPaise: order.amountPaise,
  });
  if (team && !extra) emailTeam(team, "paid", "payment received", `We received ${formatRupees(order.amountPaise)}. Your pass number is ${team.ticketId}.`);
}

/** Test orders are unknown to the live gateway, and the other way round. */
const canAsk = (order: FeeOrder) => isGatewayId(order.gateway) && order.mode === currentMode();

/** Asks the gateway about one order and records the answer. True when it is paid. */
async function settle(order: FeeOrder): Promise<boolean> {
  if (order.status === "paid") return true;
  if (!canAsk(order)) return false;
  const keys = await readWorkspace(() => openKeys(order.ownerId));
  if (!keys) return false;
  const payment = await getGateway(order.gateway).findPayment(keys, order);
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
export async function settleByOrderId(ownerId: string, orderId: string): Promise<void> {
  const order = await readWorkspace(() =>
    getServerWorkspace().feeOrders.find((o) => o.id === orderId && o.ownerId === ownerId)
  );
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
  /** The public half of the college's keys. The payment window needs it. */
  keyId: string;
  orderId: string;
  amountPaise: number;
  mode: "test" | "live";
}

/** Shows a squad how to pay. An online payment that is already open is handed back, so nobody pays twice. */
export async function startTeamPayment(
  access: TeamAccess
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
    const account = usableAccount(ownerId);
    const keys = openKeys(ownerId);
    if (online && (!account || !keys)) {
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
      account,
      keys,
    };
  });
  if (!plan.ok) return plan;
  if (!plan.online || !plan.account || !plan.keys) {
    return { ok: true, paid: false, way: "upi", upiId: plan.upiId as string, name: plan.name, amountPaise: plan.amountPaise, code: squadCode(team.id) };
  }

  const { account, keys } = plan;
  const reusable = (o: FeeOrder) =>
    o.teamId === team.id &&
    o.status === "created" &&
    o.keyId === keys.keyId &&
    o.amountPaise === plan.amountPaise &&
    o.collegePaise === plan.collegePaise;
  let order = ctx.orders.find(reusable);
  // Two phones of one squad may press Pay together, on two servers. Only one of them makes
  // the order, and the other waits for it. Two orders could be paid twice.
  if (!order && !(await checkSharedRateLimit(`fee-order:${ownerId}:${team.id}:${plan.amountPaise}:${keys.keyId}`, 1, 10_000)).allowed) {
    for (let i = 0; !order && i < 10; i++) {
      await new Promise((r) => setTimeout(r, 300));
      order = await runWorkspaceTransaction(() => getServerWorkspace().feeOrders.find(reusable));
    }
  }
  if (!order) {
    const { id } = await getGateway(account.gateway).createOrder(keys, {
      amountPaise: plan.amountPaise,
      eventId: team.eventId,
      teamId: team.id,
    });
    order = await runWorkspaceTransaction(() => {
      const state = getServerWorkspace();
      const other = state.feeOrders.find(reusable);
      if (other) return other;
      const fresh: FeeOrder = {
        id,
        gateway: account.gateway,
        ownerId: ownerId as string,
        eventId: team.eventId,
        teamId: team.id,
        teamName: team.teamName,
        keyId: keys.keyId,
        mode: account.mode,
        amountPaise: plan.amountPaise,
        collegePaise: plan.collegePaise,
        status: "created",
        createdAt: new Date().toISOString(),
      };
      saveState({ ...state, feeOrders: [fresh, ...state.feeOrders] });
      return fresh;
    });
  }
  return {
    ok: true,
    paid: false,
    way: "online",
    gateway: order.gateway,
    keyId: order.keyId,
    orderId: order.id,
    amountPaise: order.amountPaise,
    mode: order.mode,
  };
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
