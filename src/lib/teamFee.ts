import type { Event, RegisteredTeam } from "@/types";
import { DEFAULT_GATEWAY, GATEWAYS } from "./gateways/info";

/** Taken from every online payment, before GST: the gateway's fee and its fee for splitting. */
export const ONLINE_CHARGE_PERCENT = GATEWAYS[DEFAULT_GATEWAY].chargePercent;
export const MAX_FEE_RUPEES = 100_000;
const GST = 0.18;

/** An unpaid squad keeps its place this long, so nobody can fill an event for free. */
export const PLACE_HELD_MS = 30 * 60_000;
/** Longer after the organiser could not find a payment, because the squad may have paid. */
export const REJECTED_HELD_MS = 24 * 60 * 60_000;

/** What the gateway keeps from a payment, GST included. Both amounts are in paise. */
export function gatewayChargePaise(amountPaise: number, chargePercent: number): number {
  const charge = Math.round((amountPaise * chargePercent) / 100);
  return charge + Math.round(charge * GST);
}

/**
 * The one price a squad pays online, in whole rupees, so that the college still gets
 * `receives` after the charge. The charge is taken from the total, so adding the
 * same percentage to the fee would fall short. Every way to pay has the same price.
 */
export function squadPrice(receives: number, chargePercent: number): number {
  const wanted = Math.round(receives * 100);
  let rupees = Math.ceil(receives);
  while (rupees * 100 - gatewayChargePaise(rupees * 100, chargePercent) < wanted) rupees += 1;
  return rupees;
}

type FeeEvent = Pick<Event, "isPaid" | "feeMethod"> | undefined;

export const paysOnline = (event: FeeEvent): boolean =>
  Boolean(event?.isPaid && event.feeMethod === "online");

/** True while this squad still has to pay, or has to send its payment reference. */
export const owesFee = (team: RegisteredTeam, event: FeeEvent): boolean =>
  Boolean(event?.isPaid && team.paymentStatus === "pending" && !team.utrNumber);

/** False once a squad has registered for a paid event but left without paying. */
export function holdsPlace(team: RegisteredTeam, event: FeeEvent, now: number = Date.now()): boolean {
  if (!owesFee(team, event) || team.registrationSource === "on_spot") return true;
  if (team.paymentRejectedAt && now - Date.parse(team.paymentRejectedAt) < REJECTED_HELD_MS) return true;
  const since = Math.max(Date.parse(team.registeredAt) || 0, Date.parse(team.payingSince || "") || 0);
  return now - since < PLACE_HELD_MS;
}

/** What an organiser can say about a squad's payment. */
export type PaymentDecision = "verified" | "pending" | "not_received";

export const isPaymentDecision = (value: unknown): value is PaymentDecision =>
  value === "verified" || value === "pending" || value === "not_received";

/** Used on the server and on the organiser's screen, so both always agree. */
export function paymentChange(decision: PaymentDecision, now: Date = new Date()): Partial<RegisteredTeam> {
  return decision === "not_received"
    ? { paymentStatus: "pending", utrNumber: undefined, paymentRejectedAt: now.toISOString() }
    : { paymentStatus: decision, paymentRejectedAt: undefined };
}

export const formatRupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

/* ---------- Paying a UPI ID from a UPI app ---------- */

export const isUpiId = (value: string): boolean => /^[a-z0-9._-]{2,100}@[a-z][a-z0-9.]{1,63}$/i.test(value);

/** Every UPI payment has a 12-digit number that the payer and the receiver both see. */
export function readUpiReference(value: string): string | null {
  const digits = value.replace(/\s/g, "");
  return /^\d{12}$/.test(digits) ? digits : null;
}

/** Opens a UPI app with the payee and the exact amount filled in. Also the content of the QR code. */
export function upiPaymentLink(payment: { upiId: string; name: string; amountPaise: number; note: string }): string {
  const plain = (text: string) => encodeURIComponent(text.replace(/[^\p{L}\p{N} .-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 50));
  return `upi://pay?pa=${payment.upiId}&pn=${plain(payment.name)}&am=${(payment.amountPaise / 100).toFixed(2)}&cu=INR&tn=${plain(payment.note)}`;
}
