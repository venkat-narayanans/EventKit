"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { btn, field } from "@/components/organizer/ui";
import { Notice, pbtn, pfield } from "@/components/portal/ui";
import type { AccountRole } from "@/lib/accountSettings";
import type { AccountChange } from "@/types";
import { startGoogleOAuth } from "@/lib/authClient";
import type { AccountState } from "./useAccountSettings";

export type AccountTask = "details" | "password" | "devices" | "download" | "delete";

interface AccountFormProps {
  role: AccountRole;
  task: AccountTask;
  state: AccountState;
  onSaved: (message: string) => void;
  onCancel: () => void;
}

/** Changes one thing about an account, once the person has shown that it is theirs. */
export const AccountForm: React.FC<AccountFormProps> = ({ role, task, state, onSaved, onCancel }) => {
  const { settings, googleConfirmed, save, ownData } = state;
  const isPortal = role === "participant";
  const [name, setName] = useState(settings?.name || "");
  const [organisation, setOrganisation] = useState(settings?.organisation || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [again, setAgain] = useState("");
  const [useGoogle, setUseGoogle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  if (!settings) return null;

  const fieldClass = isPortal ? pfield : `${field} mt-1.5`;
  const labelClass = `block font-semibold text-slate-800 ${isPortal ? "text-base" : "text-sm"}`;
  const buttons = isPortal ? pbtn : btn;
  const text = `${isPortal ? "text-base" : "text-sm"} text-slate-600`;
  const linkClass = `font-semibold text-blue-700 ${isPortal ? "min-h-11 text-base" : "min-h-9 text-sm"}`;

  const confirmWithGoogle = async () => {
    setError(null);
    setIsBusy(true);
    const res = await startGoogleOAuth(role, "pro", settings.email).catch(() => ({
      ok: false,
      error: undefined,
    }));
    setIsBusy(false);
    if (!res.ok) setError(res.error || "Google did not open. Please try again.");
  };

  if (!googleConfirmed && (useGoogle || !settings.hasPassword)) {
    return (
      <div className="space-y-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <p className={text}>
          First confirm that this is your account. Choose {settings.email} at Google. You then have 10 minutes to make
          changes.
        </p>
        <GoogleSignInButton onClick={confirmWithGoogle} disabled={isBusy} label="Confirm with Google" />
        <button
          type="button"
          onClick={() => (useGoogle ? setUseGoogle(false) : onCancel())}
          className={linkClass}
        >
          {useGoogle ? "Use my password" : "Cancel"}
        </button>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (task === "password" && newPassword !== again) {
      setError("The two new passwords are not the same.");
      return;
    }
    setIsBusy(true);
    const problem =
      task === "download" || task === "delete"
        ? await ownData(task === "download" ? "downloadData" : "deleteAccount", currentPassword)
        : await save(
      task === "details"
        ? { action: "updateDetails", name, organisation }
        : task === "password"
        ? { action: "changePassword", newPassword }
        : { action: "signOutOthers" },
      currentPassword
    );
    setIsBusy(false);
    if (problem) {
      setError(problem);
      setCurrentPassword("");
      return;
    }
    onSaved(
      {
        details: "Your details are saved.",
        password: "Your new password is saved. Your other devices are signed out.",
        devices: "Your other devices are signed out.",
        download: "The file with your data is saved on this device.",
        delete: "Your account is deleted.",
      }[task]
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Notice tone="bad">{error}</Notice>}
      {/* Lets password managers store the new password for the right account. */}
      <input type="email" name="email" autoComplete="username" value={settings.email} readOnly hidden />

      {task === "details" && (
        <>
          <label className={labelClass}>
            Name
            <input type="text" required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            {isPortal ? "College" : "College or organisation"}
            <input type="text" required maxLength={160} autoComplete="organization" value={organisation} onChange={(e) => setOrganisation(e.target.value)} className={fieldClass} />
          </label>
          <p className={text}>
            {isPortal
              ? "Passes and certificates you already have keep the name you registered with. Ask the organiser to correct those."
              : "Students see the new college name on your events. Certificates you already issued do not change."}
          </p>
        </>
      )}

      {task === "password" && (
        <>
          <label className={labelClass}>
            New password, at least 8 characters with a number
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            New password again
            <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={fieldClass} />
          </label>
        </>
      )}

      {task === "devices" && (
        <p className={text}>Every other phone and computer has to sign in again. This one stays signed in.</p>
      )}

      {task === "download" && (
        <p className={text}>
          One file with your account{isPortal ? ", squads, projects and emails" : ", events and payment details"}. Keep it somewhere safe.
        </p>
      )}

      {task === "delete" && (
        <p className={text}>
          {isPortal
            ? "Your account is deleted and your name and email are taken out of old squads. This cannot be undone. Certificates you received keep your name, so that the people you showed them to can still check them."
            : "Your account, the logins of your volunteers and your events without squads are deleted. This cannot be undone."}
        </p>
      )}

      {!googleConfirmed && (
        <div>
          <label className={labelClass}>
            Current password
            <input type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={fieldClass} />
          </label>
          <button type="button" onClick={() => setUseGoogle(true)} className={linkClass}>
            I forgot it. Confirm with Google
          </button>
        </div>
      )}

      <div className={isPortal ? "grid gap-3" : "flex flex-wrap gap-2"}>
        <button type="submit" disabled={isBusy} className={buttons.primary}>
          {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
          {{ details: "Save", password: "Save new password", devices: "Sign out other devices", download: "Download my data", delete: "Delete my account" }[task]}
        </button>
        <button type="button" onClick={onCancel} className={buttons.secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
};

export const ConfirmNotice: React.FC<{ outcome: string | null; confirmed: boolean }> = ({ outcome, confirmed }) => {
  if (outcome === "done" && confirmed) {
    return <Notice tone="good">Google confirmed that this is you. You can make changes for 10 minutes.</Notice>;
  }
  if (outcome === "other") {
    return <Notice tone="bad">That was a different Google account. Choose the one with the email of this account.</Notice>;
  }
  if (outcome === "failed") {
    return <Notice tone="bad">Google did not confirm that this is you. Please try again.</Notice>;
  }
  return null;
};

/** The account's own history, so that a change by someone else does not go unnoticed. */
export const AccountHistory: React.FC<{ changes: AccountChange[]; className?: string }> = ({ changes, className = "text-sm" }) => (
  <ul className={`divide-y divide-slate-200 ${className}`}>
    {changes.map((c) => (
      <li key={`${c.at}-${c.what}`} className="py-3 first:pt-0 last:pb-0">
        <p className="text-slate-900 [overflow-wrap:anywhere]">
          {c.what === "password"
            ? "Password changed"
            : c.what === "devices"
            ? "Other devices signed out"
            : c.what === "payments"
            ? c.from && c.to
              ? `Payments switched from ${c.from} to ${c.to}`
              : c.to
              ? `Payments: added ${c.to}`
              : `Payments: removed ${c.from}`
            : `${c.what === "name" ? "Name" : "College"} changed from ${c.from || "nothing"} to ${c.to}`}
        </p>
        <p className="text-sm text-slate-600">
          {new Date(c.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
        </p>
      </li>
    ))}
  </ul>
);

/** Every phone and computer signed in to this account, each with its own way out. */
export const DeviceList: React.FC<{ state: AccountState; className?: string }> = ({ state, className = "text-sm" }) => (
  <ul className={`divide-y divide-slate-200 ${className}`}>
    {state.devices.map((d) => (
      <li key={d.id} className="flex items-center justify-between gap-4 py-3 first:pt-0">
        <div className="min-w-0">
          <p className="text-slate-900">{d.device}</p>
          <p className="text-sm text-slate-600">
            {d.current
              ? "This device"
              : `Last used ${new Date(d.lastUsedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`}
          </p>
        </div>
        {!d.current && (
          <button
            type="button"
            onClick={() => void state.signOutDevice(d.id)}
            aria-label={`Sign out ${d.device}`}
            className="min-h-11 shrink-0 font-semibold text-blue-700"
          >
            Sign out
          </button>
        )}
      </li>
    ))}
  </ul>
);
