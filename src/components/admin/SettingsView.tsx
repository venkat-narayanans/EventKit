"use client";

import React, { useCallback, useEffect, useState } from "react";
import { btn, field, PageHeader } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { SiteSettings } from "@/lib/siteSettings";
import { Pill } from "./cells";
import { ConfirmDialog, type RiskyAction } from "./ConfirmDialog";
import { StaffPanel } from "./StaffPanel";
import { callAdmin } from "./useAdmin";

interface Answer {
  siteName: string;
  settings: SiteSettings;
  connected: Array<{ name: string; isOn: boolean; missing: string }>;
  warnings: string[];
}
const SWITCHES: Array<{ name: "registrations" | "uploads" | "emails"; label: string; text: string; on: string; off: string }> = [
  {
    name: "registrations", label: "Registration", text: "New squads on every event of the site.",
    on: "Students can register again wherever an event is open.",
    off: "Nobody can register for any event until you switch it on again. Squads that are registered keep their place.",
  },
  {
    name: "uploads", label: "File uploads", text: "Files that squads hand in with their project.",
    on: "Squads can upload files again.", off: "Squads cannot upload files. Files that are already there stay.",
  },
  {
    name: "emails", label: "Emails", text: "Confirmations, messages from organisers and alerts to admins.",
    on: "The site starts to email real people: students, organisers and admins. It works only once the email service is connected.",
    off: "No email leaves the site. New ones are held back and can be sent later.",
  },
];

export const SettingsView: React.FC<{ ownEmail: string; onSignedOut: () => Promise<void>; onNewPhone: () => void; recoveryCodesLeft: number }> = ({
  ownEmail,
  onSignedOut,
  onNewPhone,
  recoveryCodesLeft,
}) => {
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [action, setAction] = useState<RiskyAction | null>(null);
  const [support, setSupport] = useState("");
  const load = useCallback(async () => {
    const res = await callAdmin<Answer>("settings");
    if (res.ok) {
      setData(res);
      setSupport(res.settings.supportEmail);
      setError(null);
    } else if (res.code === "signed_out" || res.code === "second_step") await onSignedOut();
    else setError(res.error);
  }, [onSignedOut]);
  useEffect(() => {
    void load();
  }, [load]);
  const ask = (next: RiskyAction) => {
    setSaved(null);
    setAction(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" text="Every change is written to the audit log. Keys are never shown here." />
      {saved && <Notice tone="good">{saved}</Notice>}
      {error && (
        <div className="space-y-3">
          <Notice tone="bad">{error}</Notice>
          <button type="button" onClick={() => void load()} className={btn.secondary}>Try again</button>
        </div>
      )}
      {data?.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
      {data && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <section className="ws-panel overflow-hidden">
            <h2 className="px-5 pb-3 pt-5 font-semibold">What is switched on</h2>
            <ul className="divide-y divide-slate-100 border-t border-slate-200">
              {SWITCHES.map((s) => {
                const isOn = data.settings[s.name];
                return (
                  <li key={s.name} className="flex items-center gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-semibold">{s.label} <Pill tone={isOn ? "good" : "warn"}>{isOn ? "On" : "Off"}</Pill></p>
                      <p className="mt-0.5 text-slate-600">{s.text}</p>
                    </div>
                    <button
                      type="button"
                      className={`${btn.secondary} shrink-0`}
                      aria-label={`${isOn ? "Switch off" : "Switch on"}: ${s.label}`}
                      onClick={() =>
                        ask({
                          title: `${isOn ? "Switch off" : "Switch on"} ${s.label.toLowerCase()}?`,
                          text: isOn ? s.off : s.on,
                          button: isOn ? "Switch off" : "Switch on",
                          path: "action",
                          body: { name: "settings.set", target: s.name, values: { value: isOn ? "off" : "on" } },
                          done: `${s.label}: ${isOn ? "off" : "on"}.`,
                        })
                      }
                    >
                      {isOn ? "Switch off" : "Switch on"}
                    </button>
                  </li>
                );
              })}
            </ul>
            <form
              className="border-t border-slate-200 bg-slate-50 p-5"
              onSubmit={(e) => {
                e.preventDefault();
                ask({
                  title: support ? `Send contact messages to ${support}?` : "Remove the contact address?",
                  text: support ? "Messages from the contact form go to this address, once the email service is connected." : "The contact form then uses the address from the server's settings.",
                  button: "Save",
                  path: "action",
                  body: { name: "settings.set", target: "supportEmail", values: { value: support } },
                  done: "The contact address is saved.",
                });
              }}
            >
              <label className="block text-sm font-semibold text-slate-800">
                Address for contact messages
                <span className="mt-1.5 flex gap-2">
                  <input type="email" value={support} maxLength={160} onChange={(e) => setSupport(e.target.value)} className={field} />
                  <button type="submit" className={btn.secondary}>Save</button>
                </span>
              </label>
            </form>
          </section>
          <section className="ws-panel overflow-hidden">
            <h2 className="px-5 pb-1 pt-5 font-semibold">Connected services</h2>
            <p className="px-5 pb-3 text-sm text-slate-600">Keys are set on the host, never here.</p>
            <ul className="divide-y divide-slate-100 border-t border-slate-200">
              {data.connected.map((c) => (
                <li key={c.name} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold">{c.name}</p>
                    {!c.isOn && <p className="text-slate-600 [overflow-wrap:anywhere]">Needs {c.missing}</p>}
                  </div>
                  <Pill tone={c.isOn ? "good" : "plain"}>{c.isOn ? "Set" : "Not set"}</Pill>
                </li>
              ))}
            </ul>
            <div className="border-t border-slate-200 bg-slate-50 p-5">
              <button
                type="button"
                className={btn.secondary}
                onClick={() =>
                  ask({
                    title: "Run the daily jobs now?",
                    text: "This copies all records and tests the copy, compares payments, sends planned messages that are due and clears old logins. Nothing of yours is deleted.",
                    button: "Run now",
                    path: "action",
                    body: { name: "daily.run", target: "daily", values: {} },
                    done: "The daily jobs are done.",
                  })
                }
              >
                Run the daily jobs now
              </button>
            </div>
          </section>
        </div>
      )}
      <StaffPanel ownEmail={ownEmail} onSignedOut={onSignedOut} />
      <section className="ws-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">Your authenticator app</h2>
          <p className="text-sm text-slate-600">
            Moving to a new phone? Add it here. The old app and old recovery codes then stop working. You have {recoveryCodesLeft} recovery codes left.
          </p>
        </div>
        <button type="button" onClick={onNewPhone} className={`${btn.secondary} shrink-0`}>Use a new phone</button>
      </section>
      {action && (
        <ConfirmDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={(message) => {
            setAction(null);
            setSaved(message);
            void load();
          }}
        />
      )}
    </div>
  );
};
