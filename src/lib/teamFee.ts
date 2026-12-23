import type { Event, RegisteredTeam } from "@/types";

import { DEFAULT_GATEWAY, GATEWAYS } from "./gateways/info";

/** Used until a college connects an account and can set its own rate. */
export const DEFAULT_CHARGE_PERCENT = GATEWAYS[DEFAULT_GATEWAY].chargePercent;
export const MAX_CHARGE_PERCENT = 10;
export const MAX_FEE_RUPEES = 100_000;
const GST = 0.18;

/** An unpaid online squad keeps its place this long, so nobody can fill an event for free. */
export const PLACE_HELD_MS = 30 * 60_000;

export const isChargePercent = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_CHARGE_PERCENT;

/** What the gateway keeps from a payment, GST included. Both amounts are in paise. */
export function gatewayChargePaise(amountPaise: number, chargePercent: number): number {
  const charge = Math.round((amountPaise * chargePercent) / 100);
  return charge + Math.round(charge * GST);
}

/**
 * The one price a squad pays, in whole rupees, so that the college still gets
 * `receives` after the charge. The charge is taken from the total, so adding
 * 2.36% to the fee would fall short. Every way to pay has the same price.
 */
export function squadPrice(receives: number, chargePercent: number): number {
  const wanted = Math.round(receives * 100);
  let rupees = Math.ceil(receives);
  while (rupees * 100 - gatewayChargePaise(rupees * 100, chargePercent) < wanted) rupees += 1;
  return rupees;
}

export const paysOnline = (event: Pick<Event, "isPaid" | "feeMethod"> | undefined): boolean =>
  Boolean(event?.isPaid && event.feeMethod === "online");

/** False once a squad has registered online but left without paying. */
export function holdsPlace(
  team: RegisteredTeam,
  event: Pick<Event, "isPaid" | "feeMethod"> | undefined,
  now: number = Date.now()
): boolean {
  if (!paysOnline(event) || team.paymentStatus !== "pending") return true;
  if (team.registrationSource === "on_spot") return true;
  const since = Math.max(Date.parse(team.registeredAt) || 0, Date.parse(team.payingSince || "") || 0);
  return now - since < PLACE_HELD_MS;
}

export const formatRupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
