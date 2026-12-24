import type { AccountChange, OrganizerAccount, ParticipantAccount } from "@/types";
import { stripControlChars } from "./security";
import { hashServerPassword, validatePasswordStrength, verifyServerPassword } from "./serverSecurity";
import { getServerWorkspace, sanitizeOrganizer, sanitizeParticipant, saveState } from "./serverStore";

export type AccountRole = "organizer" | "participant";
type Account = OrganizerAccount | ParticipantAccount;

const MAX_CHANGES = 10;

function findAccount(role: AccountRole, email: string, id?: string): Account | undefined {
  const state = getServerWorkspace();
  const wanted = email.trim().toLowerCase();
  const list: Account[] = role === "organizer" ? state.organizers : state.participants;
  const matches = list.filter((a) => a.email.toLowerCase() === wanted);
  // Old data can hold two accounts with one address. The login names the right one.
  return matches.find((a) => a.id === id) || matches[0];
}

/** True for a sign-in made before the last password change or "sign out other devices". */
export function isSignInRevoked(
  role: AccountRole,
  signIn: { email: string; id?: string; at: number }
): boolean {
  const from = findAccount(role, signIn.email, signIn.id)?.sessionsValidFrom;
  return Boolean(from && signIn.at < from);
}

const isVolunteer = (account: Account) =>
  "accountRole" in account && account.accountRole === "volunteer";

const organisationOf = (account: Account) =>
  "institution" in account ? account.institution : account.college;

export interface AccountSettings {
  name: string;
  organisation: string;
  email: string;
  hasPassword: boolean;
  /** A volunteer's name and college are set by the organizer who made the account. */
  canEditDetails: boolean;
  changes: AccountChange[];
}

export function getAccountSettings(
  role: AccountRole,
  me: { id: string; email: string }
): AccountSettings | null {
  const account = findAccount(role, me.email, me.id);
  if (!account) return null;
  return {
    name: account.name,
    organisation: organisationOf(account),
    email: account.email,
    hasPassword: Boolean(account.password),
    canEditDetails: !isVolunteer(account),
    changes: account.changes || [],
  };
}

export type AccountEdit =
  | { action: "updateDetails"; name: string; organisation: string }
  | { action: "changePassword"; newPassword: string }
  | { action: "signOutOthers" };

export interface OwnerProof {
  password?: string;
  google: boolean;
}
type Refusal = { ok: false; status: number; code?: "wrong_password" | "confirm"; error: string };

export type AccountEditResult =
  | {
      ok: true;
      id: string;
      email: string;
      account: ReturnType<typeof sanitizeOrganizer> | ReturnType<typeof sanitizeParticipant>;
      signedOutOthers: boolean;
    }
  | Refusal;

/** Null when the person at the screen has shown that the account is theirs. */
function checkProof(account: Account, proof: OwnerProof): Refusal | null {
  if (proof.google) return null;
  if (!account.password || !proof.password) {
    return {
      ok: false,
      status: 403,
      code: "confirm",
      error: account.password
        ? "Enter your current password."
        : "Confirm with Google first. A confirmation lasts 10 minutes.",
    };
  }
  return verifyServerPassword(proof.password, account.password)
    ? null
    : { ok: false, status: 403, code: "wrong_password", error: "That is not your current password." };
}

/** The same proof as every other change to an account, for actions that live elsewhere. */
export function proveOwner(role: AccountRole, me: { id: string; email: string }, proof: OwnerProof): Refusal | null {
  const account = findAccount(role, me.email, me.id);
  return account ? checkProof(account, proof) : { ok: false, status: 401, error: "Please sign in again." };
}

/**
 * For changes outside the account itself that need the same proof, such as where
 * the money goes. With `change`, also writes a line in the account's history.
 */
export function proveOrganizer(
  me: { id: string; email: string },
  proof: OwnerProof,
  change?: Omit<AccountChange, "at">
): Refusal | null {
  const account = findAccount("organizer", me.email, me.id);
  if (!account) return { ok: false, status: 401, error: "Please sign in again." };
  const refused = checkProof(account, proof);
  if (refused || !change) return refused;
  const state = getServerWorkspace();
  const entry: AccountChange = { ...change, at: new Date().toISOString() };
  saveState({
    ...state,
    organizers: state.organizers.map((o) =>
      o.id === account.id ? { ...o, changes: [entry, ...(o.changes || [])].slice(0, MAX_CHANGES) } : o
    ),
  });
  return null;
}

/**
 * Changes one account. Being signed in is not enough: the person also gives the
 * current password, or has just signed in with Google using the same address.
 * The email is never changed here, because passes and squads are found by it.
 */
export function editAccount(
  role: AccountRole,
  me: { id: string; email: string },
  edit: AccountEdit,
  proof: OwnerProof
): AccountEditResult {
  const account = findAccount(role, me.email, me.id);
  if (!account) return { ok: false, status: 401, error: "Please sign in again." };

  const refused = checkProof(account, proof);
  if (refused) return refused;

  const at = new Date().toISOString();
  const changes: AccountChange[] = [];
  let next: Account = account;

  if (edit.action === "updateDetails") {
    if (isVolunteer(account)) {
      return { ok: false, status: 403, error: "Your organiser sets the name on this account." };
    }
    const name = stripControlChars(edit.name, 120).trim();
    const organisation = stripControlChars(edit.organisation, 160).trim();
    if (!name || !organisation) {
      return { ok: false, status: 400, error: "Enter your name and your college." };
    }
    const before = organisationOf(account);
    if (name !== account.name) changes.push({ at, what: "name", from: account.name, to: name });
    if (organisation !== before) {
      changes.push({ at, what: "organisation", from: before, to: organisation });
    }
    next =
      "institution" in account
        ? { ...account, name, institution: organisation }
        : { ...account, name, college: organisation };
  } else {
    if (edit.action === "changePassword") {
      const check = validatePasswordStrength(edit.newPassword, account.email);
      if (!check.valid) {
        return { ok: false, status: 400, error: check.error || "Choose another password." };
      }
      if (account.password && verifyServerPassword(edit.newPassword, account.password)) {
        return { ok: false, status: 400, error: "The new password is the same as the old one." };
      }
      next = {
        ...account,
        password: hashServerPassword(edit.newPassword),
        passwordConfigured: true,
      };
      changes.push({ at, what: "password" });
    } else {
      changes.push({ at, what: "devices" });
    }
    next = { ...next, sessionsValidFrom: Date.now() };
  }

  if (changes.length > 0) {
    next = { ...next, changes: [...changes, ...(account.changes || [])].slice(0, MAX_CHANGES) };
    const state = getServerWorkspace();
    if ("institution" in next) {
      const saved = next;
      saveState({
        ...state,
        organizers: state.organizers.map((o) =>
          o.id === saved.id
            ? saved
            : o.accountRole === "volunteer" &&
              o.parentOrganizerId === saved.id &&
              o.institution !== saved.institution
            ? { ...o, institution: saved.institution }
            : o
        ),
      });
    } else {
      const saved = next;
      saveState({
        ...state,
        participants: state.participants.map((p) => (p.id === saved.id ? saved : p)),
      });
    }
  }

  return {
    ok: true,
    id: next.id,
    email: next.email,
    account: "institution" in next ? sanitizeOrganizer(next) : sanitizeParticipant(next),
    signedOutOthers: edit.action !== "updateDetails",
  };
}
