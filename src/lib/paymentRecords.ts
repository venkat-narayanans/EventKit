import type { Event, FeeOrder, Refund, RegisteredTeam } from "@/types";
import { paidPaise } from "./eventActions";
import { getServerWorkspace } from "./serverStore";
import { feeOf, holdsPlace } from "./teamFee";

export type PaymentState =
  | "created"
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "partly_refunded"
  | "refunded"
  | "disputed";

export const PAYMENT_STATES: Record<PaymentState, string> = {
  created: "Not paid yet",
  pending: "Waiting for a check",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  partly_refunded: "Partly refunded",
  refunded: "Refunded",
  disputed: "Disputed",
};

const WHY_FAILED: Record<string, string> = {
  not_found: "Not in the organiser's bank statement",
  amount: "A different amount arrived",
  taken: "The number was already used by another squad",
  too_old: "The payment is older than the registration",
  returned: "The bank sent the money back",
};

export interface PaymentRecord {
  team: RegisteredTeam;
  event: Event;
  state: PaymentState;
  /** All in paise. */
  duePaise: number;
  paidPaise: number;
  refundedPaise: number;
  /** What the provider kept. Nothing for a direct UPI payment. */
  chargePaise: number;
  method: string;
  reference: string;
  at: string;
  failReason: string;
}

export function paymentStateOf(
  team: RegisteredTeam,
  event: Event,
  paid: number,
  refunds: Refund[]
): { state: PaymentState; failReason: string } {
  const refunded = refunds.reduce((sum, r) => sum + r.amountPaise, 0);
  if (team.disputedAt) return { state: "disputed", failReason: "" };
  if (paid > 0 && refunded >= paid) return { state: "refunded", failReason: "" };
  if (refunded > 0) return { state: "partly_refunded", failReason: "" };
  if (paid > 0 || team.paymentStatus !== "pending") return { state: "paid", failReason: "" };
  if (team.paymentCheck) return { state: "failed", failReason: WHY_FAILED[team.paymentCheck.result] || "" };
  if (team.paymentRejectedAt && !team.utrNumber) return { state: "failed", failReason: "The organiser did not find the payment" };
  if (team.utrNumber) return { state: "pending", failReason: "" };
  return { state: holdsPlace(team, event) ? "created" : "expired", failReason: "" };
}

/** One record per squad that owes or paid an entry fee. */
export function listPayments(): PaymentRecord[] {
  const state = getServerWorkspace();
  const events = new Map(state.events.map((e) => [e.id, e]));
  const orders = new Map<string, FeeOrder>();
  for (const order of state.feeOrders) if (order.status === "paid" && !order.extra) orders.set(order.teamId, order);
  const refunds = new Map<string, Refund[]>();
  for (const refund of state.refunds) refunds.set(refund.teamId, [...(refunds.get(refund.teamId) || []), refund]);
  return state.teams.flatMap((team) => {
    const event = events.get(team.eventId);
    if (!event || team.paymentStatus === "free" || (!event.isPaid && !orders.has(team.id))) return [];
    const order = orders.get(team.id);
    const back = refunds.get(team.id) || [];
    const paid = paidPaise(team);
    return [
      {
        team,
        event,
        ...paymentStateOf(team, event, paid, back),
        duePaise: order?.amountPaise ?? Math.round((team.feeDue ?? feeOf(team, event)) * 100),
        paidPaise: paid,
        refundedPaise: back.reduce((sum, r) => sum + r.amountPaise, 0),
        chargePaise: order ? order.amountPaise - order.collegePaise : 0,
        method: order ? `Online${order.method ? `, ${order.method}` : ""}` : team.utrNumber || team.paidTo ? "UPI, straight to the organiser" : "",
        reference: order?.paymentId || team.utrNumber || "",
        at: order?.paidAt || team.paymentConfirmed?.at || team.referenceSentAt || team.registeredAt,
      },
    ];
  });
}

export interface Mismatch {
  id: string;
  teamId: string;
  eventId: string;
  what: string;
}

/** Looks for records that contradict each other. It needs nothing from outside. */
export function findMismatches(): Mismatch[] {
  const state = getServerWorkspace();
  const teams = new Map(state.teams.map((t) => [t.id, t]));
  const found: Mismatch[] = [];
  const add = (key: string, teamId: string, eventId: string, what: string) => found.push({ id: `${key}-${teamId}`, teamId, eventId, what });
  for (const order of state.feeOrders) {
    if (order.status !== "paid") continue;
    const team = teams.get(order.teamId);
    if (order.extra) {
      const back = state.refunds.some((r) => r.teamId === order.teamId && r.amountPaise >= order.amountPaise);
      if (!back) add(`extra-${order.id}`, order.teamId, order.eventId, "Paid twice, or paid for a squad that no longer exists. The money should go back.");
    } else if (team && team.paymentStatus !== "verified") {
      add(`open-${order.id}`, team.id, team.eventId, "The provider has the money, but the squad is not marked as paid.");
    }
  }
  const byReference = new Map<string, RegisteredTeam[]>();
  for (const team of state.teams) {
    const event = state.events.find((e) => e.id === team.eventId);
    if (!event) continue;
    if (team.utrNumber) {
      const key = `${event.ownerId}|${team.utrNumber}`;
      byReference.set(key, [...(byReference.get(key) || []), team]);
    }
    if (team.paidOnline && !state.feeOrders.some((o) => o.teamId === team.id && o.status === "paid")) {
      add("no-order", team.id, team.eventId, "Marked as paid online, but there is no paid order.");
    }
    const refunded = state.refunds.filter((r) => r.teamId === team.id).reduce((sum, r) => sum + r.amountPaise, 0);
    if (refunded > paidPaise(team)) add("refund", team.id, team.eventId, "More was refunded than was paid.");
    if (team.cancelledAt && paidPaise(team) > refunded) add("cancelled", team.id, team.eventId, "Cancelled, but paid money was not refunded.");
  }
  byReference.forEach((same) => {
    if (same.length > 1) for (const t of same) add("same", t.id, t.eventId, "Two squads sent the same payment number.");
  });
  return found;
}
