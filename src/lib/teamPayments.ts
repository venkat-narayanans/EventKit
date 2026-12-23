import type { FeeOrder, PayoutAccount, RegisteredTeam } from "@/types";
import type { OwnerProof } from "./accountSettings";
import { proveOrganizer } from "./accountSettings";
import { getGateway } from "./gateways";
import { GATEWAYS, isGatewayId, type GatewayId } from "./gateways/info";
import type { CapturedPayment, CheckoutReturn, GatewayKeys } from "./gateways/types";
import { hasLastingServerSecret, openSealedValue, sealValue } from "./serverSecurity";
import {
  countPlacesTaken,
  getServerWorkspace,
  participantOwnsTeam,
  readWorkspace,
  runWorkspaceTransaction,
  saveState,
  ticketProvesTeam,
} from "./serverStore";
import { DEFAULT_CHARGE_PERCENT, isChargePercent, paysOnline, squadPrice } from "./teamFee";
import type { WorkspaceActor } from "./workspaceActions";

/**
 * Entry fees that squads pay straight into the college's own gateway account.
 * Festra never holds the money. What counts as paid is always what the gateway's
 * server says about an order we created, never what a browser or webhook claims.
 */

export type PaymentRefusal = { ok: false; status: number; code?: string; error: string };
const refuse = (status: number, error: string, code?: string): PaymentRefusal => ({
  ok: false,
  status,
  error,
  ...(code ? { code } : {}),
});

/** Real money stays off until the site owner turns it on. */
export const realPaymentsAllowed = () => process.env.FESTRA_ALLOW_LIVE_FEES === "true";

const sealContext = (ownerId: string) => `gateway-keys:${ownerId}`;

const findAccount = (ownerId: string | undefined) =>
  ownerId ? getServerWorkspace().payoutAccounts.find((a) => a.ownerId === ownerId) : undefined;

function openKeys(account: PayoutAccount | undefined): GatewayKeys | null {
  const keySecret = account && openSealedValue(account.sealedSecret, sealContext(account.ownerId));
  return account && keySecret ? { keyId: account.keyId, keySecret } : null;
}

/* ---------- The college's side ---------- */

export interface PaymentRow {
  id: string;
  eventId: string;
  teamName: string;
  amountPaise: number;
  chargePaise?: number;
  method?: string;
  paymentId?: string;
  paidAt?: string;
  mode: "test" | "live";
  extra: boolean;
}

export interface PayoutSummary {
  connected: boolean;
  /** True when the keys are stored but can no longer be read. */
  needsReconnect: boolean;
  gateway?: GatewayId;
  mode?: "test" | "live";
  chargePercent: number;
  realPaymentsAllowed: boolean;
  /** Only for the owner. */
  keyId?: string;
  payments?: PaymentRow[];
  waiting?: number;
}

export function getPayoutSummary(ownerId: string, isOwner: boolean): PayoutSummary {
  const account = findAccount(ownerId);
  const orders = isOwner ? getServerWorkspace().feeOrders.filter((o) => o.ownerId === ownerId) : [];
  return {
    connected: Boolean(account),
    needsReconnect: Boolean(account && !openKeys(account)),
    gateway: account?.gateway,
    mode: account?.mode,
    chargePercent: account?.chargePercent ?? DEFAULT_CHARGE_PERCENT,
    realPaymentsAllowed: realPaymentsAllowed(),
    ...(isOwner
      ? {
          keyId: account?.keyId,
          waiting: orders.filter((o) => o.status === "created").length,
          payments: orders
            .filter((o) => o.status === "paid")
            .sort((a, b) => (b.paidAt || "").localeCompare(a.paidAt || ""))
            .slice(0, 500)
            .map((o) => ({
              id: o.id,
              eventId: o.eventId,
              teamName: o.teamName,
              amountPaise: o.amountPaise,
              chargePaise: o.chargePaise,
              method: o.method,
              paymentId: o.paymentId,
              paidAt: o.paidAt,
              mode: o.mode,
              extra: Boolean(o.extra),
            })),
        }
      : {}),
  };
}

/** Prices follow the charge, so every online event of this college is worked out again. */
function saveAccount(ownerId: string, account: PayoutAccount | null): void {
  const state = getServerWorkspace();
  const others = state.payoutAccounts.filter((a) => a.ownerId !== ownerId);
  saveState({
    ...state,
    payoutAccounts: account ? [...others, account] : others,
    events: account
      ? state.events.map((e) =>
          e.ownerId === ownerId && paysOnline(e) && e.feeReceives
            ? { ...e, ticketPrice: squadPrice(e.feeReceives, account.chargePercent) }
            : e
        )
      : state.events,
  });
}

export async function connectPayoutAccount(
  me: () => { id: string; email: string } | null,
  input: { gateway: string; keyId: string; keySecret: string; chargePercent: number },
  proof: OwnerProof
): Promise<{ ok: true } | PaymentRefusal> {
  const keyId = input.keyId.trim();
  const keySecret = input.keySecret.trim();
  const { gateway } = input;
  if (!isGatewayId(gateway)) return refuse(400, "Choose a payment gateway.");
  const read = getGateway(gateway).readKeys({ keyId, keySecret });
  if ("error" in read) return refuse(400, read.error);
  const { mode } = read;
  if (!isChargePercent(input.chargePercent)) return refuse(400, "Enter a charge between 0 and 10 percent.");
  if (mode === "live" && !realPaymentsAllowed()) {
    return refuse(409, `Festra takes only test payments for now. Use the test keys of ${GATEWAYS[gateway].name}.`);
  }
  if (!hasLastingServerSecret() && process.env.NODE_ENV === "production") {
    return refuse(503, "This server cannot store keys safely yet, so nothing was saved.");
  }
  // Proof first: a stranger at the screen must not be able to test stolen keys here.
  const refused = await runWorkspaceTransaction(() => {
    const owner = me();
    return owner ? proveOrganizer(owner, proof) : refuse(401, "Please sign in again.");
  });
  if (refused) return refused;
  await getGateway(gateway).checkKeys({ keyId, keySecret });
  return runWorkspaceTransaction(() => {
    const owner = me();
    const stale = owner
      ? proveOrganizer(owner, proof, { what: "payments", to: keyId })
      : refuse(401, "Please sign in again.");
    if (!owner || stale) return stale as PaymentRefusal;
    saveAccount(owner.id, {
      ownerId: owner.id,
      gateway,
      keyId,
      sealedSecret: sealValue(keySecret, sealContext(owner.id)),
      mode,
      chargePercent: input.chargePercent,
      connectedAt: new Date().toISOString(),
    });
    return { ok: true as const };
  });
}

export function setPayoutCharge(ownerId: string, chargePercent: number): { ok: true } | PaymentRefusal {
  if (!isChargePercent(chargePercent)) return refuse(400, "Enter a charge between 0 and 10 percent.");
  const account = findAccount(ownerId);
  if (!account) return refuse(404, "Connect a payment account first.");
  saveAccount(ownerId, { ...account, chargePercent });
  return { ok: true };
}

export function disconnectPayoutAccount(
  me: { id: string; email: string },
  proof: OwnerProof
): { ok: true } | PaymentRefusal {
  const refused = proveOrganizer(me, proof, { what: "payments", from: findAccount(me.id)?.keyId });
  if (refused) return refused;
  saveAccount(me.id, null);
  return { ok: true };
}

/* ---------- Settling an order ---------- */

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
            ...(payment.chargePaise !== undefined ? { chargePaise: payment.chargePaise } : {}),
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
}

/** Asks the gateway about one order and records the answer. True when it is paid. */
async function settle(order: FeeOrder, keys: GatewayKeys): Promise<boolean> {
  if (order.status === "paid") return true;
  // An order belongs to the account that made it. Other keys cannot see it.
  if (order.keyId !== keys.keyId) return false;
  const payment = await getGateway(order.gateway).findPayment(keys, order);
  if (!payment) return false;
  await runWorkspaceTransaction(() => markPaid(order.id, payment));
  return true;
}

/** Looks at every open order of a college. For payments whose phone went offline. */
export async function settleOpenOrders(ownerId: string, limit = 25): Promise<number> {
  const { orders, keys } = await readWorkspace(() => ({
    keys: openKeys(findAccount(ownerId)),
    orders: getServerWorkspace()
      .feeOrders.filter((o) => o.ownerId === ownerId && o.status === "created")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }));
  if (!keys) return 0;
  let found = 0;
  const mine = orders.filter((o) => o.keyId === keys.keyId).slice(0, limit);
  for (let i = 0; i < mine.length; i += 5) {
    const results = await Promise.all(mine.slice(i, i + 5).map((o) => settle(o, keys)));
    found += results.filter(Boolean).length;
  }
  return found;
}

/** A webhook is only a hint to look at one order. Its contents are never believed. */
export async function settleByOrderId(orderId: string): Promise<"unknown" | "open" | "paid"> {
  const { order, keys } = await readWorkspace(() => {
    const found = getServerWorkspace().feeOrders.find((o) => o.id === orderId);
    return { order: found, keys: openKeys(findAccount(found?.ownerId)) };
  });
  if (!order || !keys) return "unknown";
  return (await settle(order, keys)) ? "paid" : "open";
}

/* ---------- The squad's side ---------- */

export interface TeamAccess {
  actor: () => WorkspaceActor;
  teamId: string;
  ticketId?: string;
}

interface Context {
  team: RegisteredTeam;
  orders: FeeOrder[];
  account?: PayoutAccount;
  keys: GatewayKeys | null;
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
  const event = state.events.find((e) => e.id === team.eventId);
  const account = findAccount(event?.ownerId);
  return {
    team,
    account,
    keys: openKeys(account),
    orders: state.feeOrders
      .filter((o) => o.teamId === team.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

const isRefusal = (value: object): value is PaymentRefusal => "ok" in value && value.ok === false;

export type TeamPaymentState = { ok: true; paid: boolean };

async function settleTeam(ctx: Context): Promise<boolean> {
  if (ctx.team.paymentStatus !== "pending") return true;
  if (!ctx.keys) return false;
  let paid = false;
  // The newest few: an older one is only open because the price changed since.
  for (const order of ctx.orders.filter((o) => o.status === "created").slice(0, 3)) {
    if (await settle(order, ctx.keys)) paid = true;
  }
  return paid;
}

/** Has this squad's payment arrived? With a signature, checks that first. */
export async function checkTeamPayment(
  access: TeamAccess,
  checkout?: CheckoutReturn
): Promise<TeamPaymentState | PaymentRefusal> {
  // Right after paying, the order may have been made by another server a moment ago.
  const ctx = await runWorkspaceTransaction(() => openContext(access), checkout ? 0 : 2000);
  if (isRefusal(ctx)) return ctx;
  if (checkout && ctx.keys) {
    const order = ctx.orders.find((o) => o.id === checkout.orderId);
    if (!order || !getGateway(order.gateway).verifyReturn(ctx.keys, checkout)) {
      return refuse(401, "This payment could not be confirmed.");
    }
  }
  return { ok: true, paid: await settleTeam(ctx) };
}

export interface CheckoutDetails {
  ok: true;
  paid: false;
  gateway: GatewayId;
  session?: string;
  keyId: string;
  orderId: string;
  amountPaise: number;
  mode: "test" | "live";
}

/** Opens a payment, or hands back the one already open, so nobody pays twice. */
export async function startTeamPayment(
  access: TeamAccess
): Promise<CheckoutDetails | (TeamPaymentState & { paid: true }) | PaymentRefusal> {
  const ctx = await runWorkspaceTransaction(() => openContext(access));
  if (isRefusal(ctx)) return ctx;
  if (await settleTeam(ctx)) return { ok: true, paid: true };
  if (ctx.orders.some((o) => o.status === "paid")) {
    return refuse(409, "Your payment arrived, but the organiser put this squad on hold. Please ask them.");
  }

  const { team, account, keys } = ctx;
  if (!account || !keys) return refuse(409, "The organiser has not finished setting up online payment.");
  if (account.mode === "live" && !realPaymentsAllowed()) {
    return refuse(409, "Online payment is switched off right now. Please ask the organiser.");
  }

  // Takes the place for this squad before any money moves.
  const price = await runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const event = state.events.find((e) => e.id === team.eventId);
    if (!event || !paysOnline(event)) {
      return refuse(409, "This event does not take online payment. Please ask the organiser.");
    }
    if (event.maxTeams > 0 && countPlacesTaken(event, team.id) >= event.maxTeams) {
      return refuse(409, "This event filled up before you paid.");
    }
    const now = new Date().toISOString();
    saveState({
      ...state,
      teams: state.teams.map((t) => (t.id === team.id ? { ...t, payingSince: now } : t)),
    });
    return { ok: true as const, amountPaise: event.ticketPrice * 100, ownerId: event.ownerId as string };
  });
  if (!price.ok) return price;

  const reusable = (o: FeeOrder) =>
    o.teamId === team.id &&
    o.status === "created" &&
    o.keyId === keys.keyId &&
    o.amountPaise === price.amountPaise;
  let order = ctx.orders.find(reusable);
  if (!order) {
    const created = await getGateway(account.gateway).createOrder(keys, {
      amountPaise: price.amountPaise,
      eventId: team.eventId,
      teamId: team.id,
      customer: { name: team.leaderName, email: team.leaderEmail },
    });
    order = await runWorkspaceTransaction(() => {
      const state = getServerWorkspace();
      // Two phones of one squad may press Pay together. Both get the same order.
      const other = state.feeOrders.find(reusable);
      if (other) return other;
      const fresh: FeeOrder = {
        id: created.id,
        gateway: account.gateway,
        ...(created.session ? { session: created.session } : {}),
        ownerId: price.ownerId,
        eventId: team.eventId,
        teamId: team.id,
        teamName: team.teamName,
        keyId: keys.keyId,
        mode: account.mode,
        amountPaise: price.amountPaise,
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
    gateway: order.gateway,
    ...(order.session ? { session: order.session } : {}),
    keyId: keys.keyId,
    orderId: order.id,
    amountPaise: order.amountPaise,
    mode: order.mode,
  };
}
