import type { FeeOrder, PayeeAccount, PayeeDetails } from "@/types";
import { proveOrganizer, type OwnerProof } from "./accountSettings";
import { getGateway, onlineFeesAvailable, realPaymentsAllowed } from "./gateways";
import { DEFAULT_GATEWAY, GATEWAYS, type GatewayMode } from "./gateways/info";
import type { GatewayKeys } from "./gateways/types";
import { decryptSecret, encryptSecret, keyedHash } from "./serverKeys";
import { getServerWorkspace, saveState } from "./serverStore";
import { isUpiId, ONLINE_CHARGE_PERCENT, paysOnline } from "./teamFee";

/**
 * Where an organiser's entry fees go: UPI IDs that squads pay themselves, and the
 * college's own gateway account. Feztra never holds the money. A changed payee would send
 * students' money to someone else, so every change needs the same proof as an
 * account edit and leaves a line in the account's history.
 */

export type PaymentRefusal = { ok: false; status: number; code?: string; error: string };
export const refuse = (status: number, error: string): PaymentRefusal => ({ ok: false, status, error });

const MAX_UPI_IDS = 10;

export const currentMode = (): GatewayMode => (realPaymentsAllowed() ? "live" : "test");
type Owner = { id: string; email: string };

export const findPayee = (ownerId: string | undefined): PayeeDetails | undefined =>
  ownerId ? getServerWorkspace().payeeDetails.find((p) => p.ownerId === ownerId) : undefined;

/** The account for new payments. One with test keys never gets real money. */
export const usableAccount = (ownerId: string | undefined): PayeeAccount | undefined => {
  const account = findPayee(ownerId)?.account;
  return onlineFeesAvailable() && account?.mode === currentMode() ? account : undefined;
};

const sealedFor = (ownerId: string) => `gateway-keys:${ownerId}`;

/** Null when nothing is connected, or when the stored secret can no longer be read. */
export function openKeys(ownerId: string | undefined): GatewayKeys | null {
  const account = usableAccount(ownerId);
  if (!account) return null;
  try {
    return { keyId: account.keyId, keySecret: decryptSecret(sealedFor(ownerId as string), account.sealedSecret) };
  } catch {
    return null;
  }
}

/** What the college enters at the gateway, so that its messages can be told from forged ones. */
export const webhookSecret = (ownerId: string): string => keyedHash("gateway-webhook", ownerId).slice(0, 40);

export function savePayee(ownerId: string, change: Partial<Omit<PayeeDetails, "ownerId">>): void {
  const state = getServerWorkspace();
  const next: PayeeDetails = { ...(findPayee(ownerId) || { ownerId, upiIds: [] }), ...change };
  saveState({
    ...state,
    payeeDetails: [...state.payeeDetails.filter((p) => p.ownerId !== ownerId), next],
    // Every event of this organiser shows the active UPI ID at once.
    events:
      "activeUpi" in change
        ? state.events.map((e) =>
            e.ownerId === ownerId && e.isPaid && !paysOnline(e) ? { ...e, upiId: next.activeUpi } : e
          )
        : state.events,
  });
}

/* ---------- UPI IDs ---------- */

export function addUpiId(
  me: Owner,
  input: { upiId: string; name: string; makeActive: boolean },
  proof: OwnerProof
): { ok: true } | PaymentRefusal {
  const upiId = input.upiId.trim().toLowerCase();
  const name = input.name.trim().slice(0, 80);
  if (!isUpiId(upiId)) return refuse(400, "Enter the whole UPI ID, such as techfest@sbi.");
  if (name.length < 2) return refuse(400, "Enter the name that UPI apps show for this ID.");
  const known = findPayee(me.id)?.upiIds || [];
  if (known.some((u) => u.upiId === upiId)) return refuse(409, "This UPI ID is already on your list.");
  if (known.length >= MAX_UPI_IDS) return refuse(409, `You can keep ${MAX_UPI_IDS} UPI IDs. Remove one first.`);
  const refused = proveOrganizer(me, proof, { what: "payments", to: upiId });
  if (refused) return refused;
  savePayee(me.id, {
    upiIds: [...known, { upiId, name, addedAt: new Date().toISOString() }],
    ...(input.makeActive || known.length === 0 ? { activeUpi: upiId } : {}),
  });
  return { ok: true };
}

export function activateUpiId(me: Owner, upiId: string, proof: OwnerProof): { ok: true } | PaymentRefusal {
  const payee = findPayee(me.id);
  if (!payee?.upiIds.some((u) => u.upiId === upiId)) return refuse(404, "This UPI ID is no longer on your list.");
  const refused = proveOrganizer(me, proof, { what: "payments", from: payee.activeUpi, to: upiId });
  if (refused) return refused;
  savePayee(me.id, { activeUpi: upiId });
  return { ok: true };
}

export function removeUpiId(me: Owner, upiId: string, proof: OwnerProof): { ok: true } | PaymentRefusal {
  const payee = findPayee(me.id);
  const left = payee?.upiIds.filter((u) => u.upiId !== upiId) || [];
  if (!payee || left.length === payee.upiIds.length) return refuse(404, "This UPI ID is no longer on your list.");
  if (payee.activeUpi === upiId && left.length > 0) return refuse(409, "Switch to another UPI ID first.");
  const refused = proveOrganizer(me, proof, { what: "payments", from: upiId });
  if (refused) return refused;
  savePayee(me.id, { upiIds: left, ...(left.length === 0 ? { activeUpi: undefined } : {}) });
  return { ok: true };
}

/* ---------- The college's own gateway account ---------- */

export type WorkspaceTransaction = <T>(work: () => T) => Promise<T>;

/** Checks the keys with the gateway and keeps the secret encrypted. */
export async function connectAccount(
  me: () => Owner | null,
  input: GatewayKeys,
  proof: OwnerProof,
  transaction: WorkspaceTransaction
): Promise<{ ok: true } | PaymentRefusal> {
  if (!onlineFeesAvailable()) return refuse(409, "Online payment is not switched on yet. Use a UPI ID for now.");
  const keys: GatewayKeys = { keyId: input.keyId.trim(), keySecret: input.keySecret.trim() };
  const gateway = getGateway(DEFAULT_GATEWAY);
  const read = gateway.readKeys(keys);
  if ("error" in read) return refuse(400, read.error);
  const mode = currentMode();
  if (read.mode !== mode) {
    return refuse(
      409,
      mode === "test"
        ? `Feztra takes only test payments for now. Use the test keys, which start with ${GATEWAYS[DEFAULT_GATEWAY].keyPrefix.test}.`
        : `These are test keys. Use the live keys, which start with ${GATEWAYS[DEFAULT_GATEWAY].keyPrefix.live}.`
    );
  }
  // Proof first, so a stranger at the screen cannot test stolen keys here.
  const refused = await transaction(() => {
    const current = me();
    return current ? proveOrganizer(current, proof) : refuse(401, "Please sign in again.");
  });
  if (refused) return refused;
  await gateway.checkKeys(keys);
  return transaction(() => {
    const current = me();
    if (!current) return refuse(401, "Please sign in again.");
    const before = findPayee(current.id)?.account;
    const stale = proveOrganizer(current, proof, {
      what: "payments",
      ...(before ? { from: before.keyId } : {}),
      to: keys.keyId,
    });
    if (stale) return stale;
    savePayee(current.id, {
      account: {
        gateway: DEFAULT_GATEWAY,
        keyId: keys.keyId,
        sealedSecret: encryptSecret(sealedFor(current.id), keys.keySecret),
        mode,
        connectedAt: new Date().toISOString(),
      },
    });
    return { ok: true as const };
  });
}

export function disconnectAccount(me: Owner, proof: OwnerProof): { ok: true } | PaymentRefusal {
  const account = findPayee(me.id)?.account;
  if (!account) return refuse(404, "There is no account to disconnect.");
  const refused = proveOrganizer(me, proof, { what: "payments", from: account.keyId });
  if (refused) return refused;
  savePayee(me.id, { account: undefined });
  return { ok: true };
}

/* ---------- What the screens show ---------- */

export type PaymentRow = Pick<
  FeeOrder,
  "id" | "eventId" | "teamName" | "amountPaise" | "collegePaise" | "method" | "paymentId" | "paidAt" | "mode"
> & { extra: boolean };

export interface PayeeSummary {
  hasUpi: boolean;
  hasAccount: boolean;
  /** False on the live site until the site owner switches real payments on. */
  onlineAvailable: boolean;
  mode: GatewayMode;
  chargePercent: number;
  /** The rest is only for the owner. */
  upiIds?: PayeeDetails["upiIds"];
  activeUpi?: string;
  account?: {
    keyId: string;
    /** The stored secret can no longer be read, so the keys have to be entered again. */
    needsReconnect: boolean;
    webhookPath: string;
    webhookSecret: string;
  };
  payments?: PaymentRow[];
  waiting?: number;
}

export function getPayeeSummary(ownerId: string, isOwner: boolean): PayeeSummary {
  const payee = findPayee(ownerId);
  const account = usableAccount(ownerId);
  const summary: PayeeSummary = {
    hasUpi: Boolean(payee?.activeUpi),
    hasAccount: Boolean(account),
    onlineAvailable: onlineFeesAvailable(),
    mode: currentMode(),
    chargePercent: ONLINE_CHARGE_PERCENT,
  };
  if (!isOwner) return summary;
  const orders = getServerWorkspace().feeOrders.filter((o) => o.ownerId === ownerId && o.mode === currentMode());
  return {
    ...summary,
    upiIds: payee?.upiIds || [],
    activeUpi: payee?.activeUpi,
    ...(account
      ? {
          account: {
            keyId: account.keyId,
            needsReconnect: !openKeys(ownerId),
            webhookPath: `/api/payments/team/webhook/${encodeURIComponent(ownerId)}`,
            webhookSecret: webhookSecret(ownerId),
          },
        }
      : {}),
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
        collegePaise: o.collegePaise,
        method: o.method,
        paymentId: o.paymentId,
        paidAt: o.paidAt,
        mode: o.mode,
        extra: Boolean(o.extra),
      })),
  };
}
