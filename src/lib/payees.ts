import type { FeeOrder, PayeeBank, PayeeDetails } from "@/types";
import { proveOrganizer, type OwnerProof } from "./accountSettings";
import { getGateway } from "./gateways";
import { realPaymentsAllowed } from "./gateways/cashfree";
import { DEFAULT_GATEWAY, type GatewayMode } from "./gateways/info";
import type { NewPayee } from "./gateways/types";
import { newId } from "./ids";
import { getServerWorkspace, saveState } from "./serverStore";
import { isUpiId, ONLINE_CHARGE_PERCENT, paysOnline } from "./teamFee";

/**
 * Where an organiser's entry fees go: UPI IDs that squads pay themselves, and the
 * bank account that gets their share of online payments. A changed payee would send
 * students' money to someone else, so every change needs the same proof as an
 * account edit and leaves a line in the account's history.
 */

export type PaymentRefusal = { ok: false; status: number; code?: string; error: string };
export const refuse = (status: number, error: string): PaymentRefusal => ({ ok: false, status, error });

const MAX_UPI_IDS = 10;

export const currentMode = (): GatewayMode => (realPaymentsAllowed() ? "live" : "test");
/** Whether Feriapass's own gateway account is set up on this server. */
export const onlineAvailable = () => getGateway(DEFAULT_GATEWAY).isReady();

type Owner = { id: string; email: string };

export const findPayee = (ownerId: string | undefined): PayeeDetails | undefined =>
  ownerId ? getServerWorkspace().payeeDetails.find((p) => p.ownerId === ownerId) : undefined;

/** The bank account for new payments. One that was added in test mode never gets real money. */
export const usableBank = (ownerId: string | undefined): PayeeBank | undefined => {
  const bank = findPayee(ownerId)?.bank;
  return bank?.mode === currentMode() ? bank : undefined;
};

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

/* ---------- The bank account for online payments ---------- */

export type BankInput = Pick<NewPayee, "name" | "phone" | "ownedBy" | "pan" | "holder" | "accountNumber" | "ifsc">;

function readBank(input: BankInput): BankInput | string {
  const bank: BankInput = {
    ownedBy: input.ownedBy === "person" ? "person" : "organisation",
    name: input.name.trim(),
    holder: input.holder.trim(),
    phone: input.phone.replace(/[\s-]/g, "").replace(/^\+91/, ""),
    pan: input.pan.trim().toUpperCase(),
    accountNumber: input.accountNumber.replace(/\s/g, ""),
    ifsc: input.ifsc.trim().toUpperCase(),
  };
  const plainName = /^[\p{L}\p{N} ./&-]{2,100}$/u;
  if (!plainName.test(bank.name) || !plainName.test(bank.holder)) {
    return "Names can have letters, numbers, spaces and . / - & only.";
  }
  if (!/^[6-9]\d{9}$/.test(bank.phone)) return "Enter a 10-digit Indian mobile number.";
  if (!/^\d{6,20}$/.test(bank.accountNumber)) return "Enter the whole account number.";
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc)) return "An IFSC has 11 characters, such as SBIN0001234.";
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(bank.pan)) return "A PAN has 10 characters, such as ABCDE1234F.";
  return bank;
}

export type WorkspaceTransaction = <T>(work: () => T) => Promise<T>;

/**
 * Hands the bank details to the gateway and keeps only its id for them and the last
 * four digits. A new account is a new payee, so money already on its way is not moved.
 */
export async function setBank(
  me: () => Owner | null,
  input: BankInput,
  proof: OwnerProof,
  transaction: WorkspaceTransaction
): Promise<{ ok: true } | PaymentRefusal> {
  const bank = readBank(input);
  if (typeof bank === "string") return refuse(400, bank);
  if (!onlineAvailable()) return refuse(503, "Card payments are not available on Feriapass yet.");
  // Proof first, so a stranger at the screen cannot add a payee at the gateway.
  const owner = await transaction(() => {
    const current = me();
    return current ? proveOrganizer(current, proof) || { ok: true as const, ...current } : refuse(401, "Please sign in again.");
  });
  if (!owner.ok) return owner;
  const payeeId = newId("fst").replace(/-/g, "_");
  const mode = currentMode();
  const status = await getGateway(DEFAULT_GATEWAY).addPayee({ ...bank, id: payeeId, email: owner.email });
  const lastDigits = bank.accountNumber.slice(-4);
  return transaction(() => {
    const current = me();
    if (!current) return refuse(401, "Please sign in again.");
    const before = findPayee(current.id)?.bank;
    const refused = proveOrganizer(current, proof, {
      what: "payments",
      ...(before ? { from: `bank account ending ${before.lastDigits}` } : {}),
      to: `bank account ending ${lastDigits}`,
    });
    if (refused) return refused;
    savePayee(current.id, {
      bank: {
        payeeId,
        gateway: DEFAULT_GATEWAY,
        mode,
        holder: bank.holder,
        lastDigits,
        status,
        addedAt: new Date().toISOString(),
      },
    });
    return { ok: true as const };
  });
}

export function removeBank(me: Owner, proof: OwnerProof): { ok: true } | PaymentRefusal {
  const bank = findPayee(me.id)?.bank;
  if (!bank) return refuse(404, "There is no bank account to remove.");
  const refused = proveOrganizer(me, proof, { what: "payments", from: `bank account ending ${bank.lastDigits}` });
  if (refused) return refused;
  savePayee(me.id, { bank: undefined });
  return { ok: true };
}

/** The gateway checks a new bank account for a while. Asks how far it is. */
export async function refreshBank(ownerId: string, bank: PayeeBank | undefined, transaction: WorkspaceTransaction) {
  if (!bank || bank.status === "active" || bank.mode !== currentMode() || !onlineAvailable()) return bank;
  const status = await getGateway(bank.gateway).payeeStatus(bank.payeeId);
  if (status === bank.status) return bank;
  const next = { ...bank, status };
  await transaction(() => {
    if (findPayee(ownerId)?.bank?.payeeId === bank.payeeId) savePayee(ownerId, { bank: next });
  });
  return next;
}

/* ---------- What the screens show ---------- */

export type PaymentRow = Pick<
  FeeOrder,
  "id" | "eventId" | "teamName" | "amountPaise" | "collegePaise" | "method" | "paymentId" | "paidAt" | "mode"
> & { extra: boolean };

export interface PayeeSummary {
  hasUpi: boolean;
  hasBank: boolean;
  /** False until Feriapass's own gateway account is set up. */
  onlineAvailable: boolean;
  mode: GatewayMode;
  chargePercent: number;
  /** The rest is only for the owner. */
  upiIds?: PayeeDetails["upiIds"];
  activeUpi?: string;
  bank?: Pick<PayeeBank, "holder" | "lastDigits" | "status">;
  payments?: PaymentRow[];
  waiting?: number;
}

export function getPayeeSummary(ownerId: string, isOwner: boolean): PayeeSummary {
  const payee = findPayee(ownerId);
  const bank = usableBank(ownerId);
  const summary: PayeeSummary = {
    hasUpi: Boolean(payee?.activeUpi),
    hasBank: Boolean(bank),
    onlineAvailable: onlineAvailable(),
    mode: currentMode(),
    chargePercent: ONLINE_CHARGE_PERCENT,
  };
  if (!isOwner) return summary;
  const orders = getServerWorkspace().feeOrders.filter((o) => o.ownerId === ownerId && o.payeeId);
  return {
    ...summary,
    upiIds: payee?.upiIds || [],
    activeUpi: payee?.activeUpi,
    ...(bank ? { bank: { holder: bank.holder, lastDigits: bank.lastDigits, status: bank.status } } : {}),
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
