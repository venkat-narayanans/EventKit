"use client";

import { useCallback, useEffect, useState } from "react";
import type { AccountEdit, AccountRole, AccountSettings } from "@/lib/accountSettings";
import type { DeviceRow } from "@/lib/sessions";
import { useStore } from "@/lib/store";
import type { OrganizerAccount, ParticipantAccount } from "@/types";

const UNREACHABLE = "Festra cannot be reached. Check your internet and try again.";

export type Device = DeviceRow & { current: boolean };

export interface AccountState {
  settings: AccountSettings | null;
  /** Google confirmed this person in the last few minutes, so no password is needed. */
  googleConfirmed: boolean;
  /** Where this account is signed in now. */
  devices: Device[];
  error: string | null;
  reload: () => Promise<void>;
  /** Resolves to an error message, or null once it is saved. */
  save: (edit: AccountEdit, currentPassword: string) => Promise<string | null>;
  signOutDevice: (id: string) => Promise<void>;
}

export function useAccountSettings(role: AccountRole): AccountState {
  const [settings, setSettings] = useState<AccountSettings | null>(null);
  const [googleConfirmed, setGoogleConfirmed] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/account?role=${role}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || UNREACHABLE);
        return;
      }
      setSettings(data.settings);
      setGoogleConfirmed(Boolean(data.googleConfirmed));
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      setError(null);
    } catch {
      setError(UNREACHABLE);
    }
  }, [role]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = async (edit: AccountEdit, currentPassword: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, ...edit, currentPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        // A Google confirmation can run out while the form is open.
        if (data?.code === "confirm") await reload();
        return data?.error || "Your change was not saved. Please try again.";
      }
      if (role === "participant") {
        useStore.setState({
          currentParticipant: data.account as Omit<ParticipantAccount, "password">,
        });
      } else {
        const organizer = data.account as Omit<OrganizerAccount, "password">;
        useStore.getState().setOrganizerSession(organizer, undefined, false);
        // Older versions kept a copy of the password on the device for offline use.
        if (edit.action === "changePassword") {
          useStore.setState((state) => ({
            accounts: state.accounts.map((a) => (a.id === organizer.id ? { ...a, password: "" } : a)),
          }));
        }
      }
      await reload();
      return null;
    } catch {
      return UNREACHABLE;
    }
  };

  const signOutDevice = async (sessionId: string) => {
    try {
      const res = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, action: "signOutDevice", sessionId }),
      });
      if (!res.ok) throw new Error();
      await reload();
    } catch {
      setError("That device was not signed out. Please try again.");
    }
  };

  return { settings, googleConfirmed, devices, error, reload, save, signOutDevice };
}

/** What happened at Google, for someone who has just come back from it. */
export function useConfirmOutcome(): string | null {
  const [outcome, setOutcome] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const value = url.searchParams.get("confirm");
    if (!value) return;
    setOutcome(value);
    url.searchParams.delete("confirm");
    window.history.replaceState({}, "", url.pathname + url.search);
  }, []);
  return outcome;
}
