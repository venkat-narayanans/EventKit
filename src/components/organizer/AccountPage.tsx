"use client";

import React, { useState } from "react";
import { AccountForm, AccountHistory, ConfirmNotice, DeviceList, type AccountTask } from "@/components/account/AccountForm";
import { useAccountSettings, useConfirmOutcome } from "@/components/account/useAccountSettings";
import { Notice } from "@/components/portal/ui";
import { Avatar, btn, PageHeader } from "./ui";

const Row: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="grid gap-x-10 gap-y-3 border-t border-slate-200 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)]">
    <h2 className="text-base font-semibold text-slate-900">{title}</h2>
    <div className="max-w-md">{children}</div>
  </section>
);

/** An organizer's or volunteer's own account. */
export const AccountPage: React.FC = () => {
  const state = useAccountSettings("organizer");
  const outcome = useConfirmOutcome();
  const [task, setTask] = useState<AccountTask | null>(null);
  // Undefined until the first change is opened, so that Google's answer shows only once.
  const [saved, setSaved] = useState<string | null | undefined>();
  const { settings } = state;

  const open = (next: AccountTask) => {
    setSaved(null);
    setTask(next);
  };
  const form = (own: AccountTask) => (
    <AccountForm
      key={own}
      role="organizer"
      task={own}
      state={state}
      onCancel={() => setTask(null)}
      onSaved={(message) => {
        setTask(null);
        setSaved(message);
      }}
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Your account" text="Every change needs your password or your Google account." />
      {saved && <Notice tone="good">{saved}</Notice>}
      {saved === undefined && <ConfirmNotice outcome={outcome} confirmed={state.googleConfirmed} />}
      {state.error && (
        <div className="space-y-3">
          <Notice tone="bad">{state.error}</Notice>
          <button type="button" onClick={() => void state.reload()} className={btn.secondary}>
            Try again
          </button>
        </div>
      )}
      {!settings ? (
        !state.error && <p role="status" className="text-sm text-slate-600">Loading your account</p>
      ) : (
        <div className="ws-panel overflow-hidden">
          <div className="flex items-center gap-4 bg-slate-50 p-5 sm:p-7">
            <Avatar name={settings.name || settings.email} className="h-16 w-16 text-xl" />
            <div className="min-w-0">
              <p className="truncate text-xl font-semibold tracking-[-0.02em]">{settings.name}</p>
              <p className="truncate text-sm text-slate-600">{settings.organisation}</p>
            </div>
          </div>
          <Row title="Details">
            {task === "details" ? (
              form("details")
            ) : (
              <>
                <dl className="space-y-3 text-sm">
                  {[
                    ["Name", settings.name],
                    ["College or organisation", settings.organisation],
                    ["Email", settings.email],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-slate-600">{label}</dt>
                      <dd className="text-base text-slate-900 [overflow-wrap:anywhere]">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-sm text-slate-600">
                  {settings.canEditDetails
                    ? "You sign in with this email, so it cannot be changed."
                    : "Your organiser sets these details. You can change your password."}
                </p>
                {settings.canEditDetails && (
                  <button type="button" onClick={() => open("details")} className={`${btn.secondary} mt-4`}>
                    Edit details
                  </button>
                )}
              </>
            )}
          </Row>
          <Row title="Password">
            {task === "password" ? (
              form("password")
            ) : (
              <>
                <p className="text-sm text-slate-600">A new password signs out your other devices.</p>
                <button type="button" onClick={() => open("password")} className={`${btn.secondary} mt-4`}>
                  {settings.hasPassword ? "Change password" : "Set a password"}
                </button>
              </>
            )}
          </Row>
          <Row title="Signed-in devices">
            {task === "devices" ? (
              form("devices")
            ) : (
              <>
                <DeviceList state={state} />
                <p className="mt-2 text-sm text-slate-600">For a phone or computer you lost, lent or forgot to sign out of.</p>
                <button type="button" onClick={() => open("devices")} className={`${btn.secondary} mt-4`}>
                  Sign out other devices
                </button>
              </>
            )}
          </Row>
          <Row title="Your data">
            {task === "download" || task === "delete" ? (
              form(task)
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => open("download")} className={btn.secondary}>Download my data</button>
                {settings.canEditDetails && (
                  <button type="button" onClick={() => open("delete")} className={btn.quiet}>Delete my account</button>
                )}
              </div>
            )}
          </Row>
          {settings.changes.length > 0 && (
            <Row title="Recent changes">
              <AccountHistory changes={settings.changes} />
              <p className="mt-4 text-sm text-slate-600">If one of these was not you, change your password now.</p>
            </Row>
          )}
        </div>
      )}
    </div>
  );
};
