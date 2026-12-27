"use client";

import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { AccountForm, AccountHistory, ConfirmNotice, DeviceList, type AccountTask } from "@/components/account/AccountForm";
import { useAccountSettings, useConfirmOutcome } from "@/components/account/useAccountSettings";
import type { ParticipantAccount } from "@/types";
import { Sheet } from "./Sheet";
import { Notice, pbtn } from "./ui";

interface StudentAccountProps {
  account: Omit<ParticipantAccount, "password">;
  onLogOut: () => void;
}

/** A student's own account. Each change opens in a sheet. */
export const StudentAccount: React.FC<StudentAccountProps> = ({ account, onLogOut }) => {
  const state = useAccountSettings("participant");
  const outcome = useConfirmOutcome();
  const [open, setOpen] = useState<AccountTask | "history" | null>(null);
  // Undefined until the first change is opened, so that Google's answer shows only once.
  const [saved, setSaved] = useState<string | null | undefined>();
  const { settings } = state;
  const close = () => setOpen(null);

  const rows: Array<{ id: AccountTask | "history"; label: string }> = [
    { id: "details", label: "Edit details" },
    { id: "password", label: settings?.hasPassword === false ? "Set a password" : "Change password" },
    { id: "devices", label: "Signed-in devices" },
    { id: "download", label: "Download my data" },
    { id: "delete", label: "Delete my account" },
    ...(settings?.changes.length ? [{ id: "history" as const, label: "Recent changes" }] : []),
  ];
  const title = rows.find((r) => r.id === open)?.label || "";

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5">
      <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{account.name}</h2>
      <p className="text-base text-slate-600 [overflow-wrap:anywhere]">{account.email}</p>
      {account.college && <p className="text-base text-slate-600 [overflow-wrap:anywhere]">{account.college}</p>}

      <div className="mt-4 space-y-3 empty:hidden">
        {saved && <Notice tone="good">{saved}</Notice>}
      {saved === undefined && <ConfirmNotice outcome={outcome} confirmed={state.googleConfirmed} />}
        {state.error && (
          <>
            <Notice tone="bad">{state.error}</Notice>
            <button type="button" onClick={() => void state.reload()} className={`${pbtn.secondary} w-full`}>
              Try again
            </button>
          </>
        )}
      </div>

      <ul className="mt-3 divide-y divide-slate-200">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              disabled={!settings}
              onClick={() => {
                setSaved(null);
                setOpen(row.id);
              }}
              className="flex min-h-[3.25rem] w-full items-center justify-between gap-3 text-left text-base font-semibold disabled:text-slate-500"
            >
              {row.label}
              <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onLogOut} className={`${pbtn.secondary} mt-3 w-full`}>
        Log out
      </button>

      {open && settings && (
        <Sheet title={title} onClose={close}>
          {open === "history" ? (
            <div className="space-y-4">
              <AccountHistory changes={settings.changes} className="text-base" />
              <p className="text-base text-slate-600">If one of these was not you, change your password now.</p>
            </div>
          ) : (
            <>
              {open === "devices" && <DeviceList state={state} className="mb-5 text-base" />}
              {open === "details" && (
                <p className="mb-4 text-base text-slate-600 [overflow-wrap:anywhere]">
                  You sign in with {settings.email}, so the email cannot be changed.
                </p>
              )}
              <AccountForm
                role="participant"
                task={open}
                state={state}
                onCancel={close}
                onSaved={(message) => {
                  close();
                  setSaved(message);
                }}
              />
            </>
          )}
        </Sheet>
      )}
    </section>
  );
};
