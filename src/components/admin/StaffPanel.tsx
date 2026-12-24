"use client";

import React, { useCallback, useEffect, useState } from "react";
import { btn, Empty, field } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import { ConfirmDialog, type RiskyAction } from "./ConfirmDialog";
import { callAdmin } from "./useAdmin";

interface StaffRow {
  email: string;
  role: "platform_admin" | "support";
  lastSignInAt: string | null;
  hasSecondStep: boolean;
}
const ROLE = { platform_admin: "Admin", support: "Support" };
const label = "block text-sm font-semibold text-slate-800";

/** Who works on the site, and suspending an account. Each change asks first and is written down. */
export const StaffPanel: React.FC<{ ownEmail: string; onSignedOut: () => Promise<void> }> = ({ ownEmail, onSignedOut }) => {
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [action, setAction] = useState<RiskyAction | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRow["role"]>("support");
  const [userEmail, setUserEmail] = useState("");
  const [status, setStatus] = useState<"suspended" | "active">("suspended");
  const [reason, setReason] = useState("");

  const reload = useCallback(async () => {
    const res = await callAdmin<{ staff: StaffRow[] }>("staff");
    if (res.ok) {
      setStaff(res.staff);
      setError(null);
    } else if (res.code === "signed_out") await onSignedOut();
    else setError(res.error);
  }, [onSignedOut]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const ask = (next: RiskyAction) => {
    setSaved(null);
    setAction(next);
  };

  return (
    <div className="space-y-6">
      {saved && <Notice tone="good">{saved}</Notice>}
      <section className="ws-panel overflow-hidden">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-semibold">People who run the site</h2>
          <p className="text-sm text-slate-600">Admins can do everything. Support can only look and help.</p>
        </div>
        {error ? (
          <div className="space-y-3 p-5">
            <Notice tone="bad">{error}</Notice>
            <button type="button" onClick={() => void reload()} className={btn.secondary}>Try again</button>
          </div>
        ) : !staff ? (
          <p role="status" className="p-5 text-sm text-slate-600">Loading</p>
        ) : staff.length === 0 ? (
          <Empty title="Nobody yet" />
        ) : (
          <ul className="divide-y divide-slate-200">
            {staff.map((person) => (
              <li key={person.email} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold [overflow-wrap:anywhere]">{person.email}</p>
                  <p className="text-sm text-slate-600">
                    {ROLE[person.role]}
                    {person.email === ownEmail ? ", you" : ""}
                    {person.hasSecondStep ? "" : ", has not added an authenticator app yet"}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {(["platform_admin", "support"] as const)
                    .filter((r) => r !== person.role)
                    .map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={btn.secondary}
                        onClick={() =>
                          ask({
                            title: `Make ${person.email} ${r === "support" ? "support" : "an admin"}?`,
                            text:
                              r === "support"
                                ? "They can no longer change roles or suspend people. They are signed out and must sign in again."
                                : "They can change roles, suspend people and manage the whole site. They are signed out and must sign in again.",
                            button: r === "support" ? "Make support" : "Make admin",
                            path: "staff",
                            body: { email: person.email, role: r },
                            done: "The role is changed.",
                          })
                        }
                      >
                        {r === "support" ? "Make support" : "Make admin"}
                      </button>
                    ))}
                  <button
                    type="button"
                    className={btn.secondary}
                    onClick={() =>
                      ask({
                        title: `Remove ${person.email} from the admin panel?`,
                        text: "They are signed out of the panel at once and cannot come back in. Their own events and account stay.",
                        button: "Remove",
                        path: "staff",
                        body: { email: person.email, role: null },
                        done: "They no longer have access.",
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const who = email.trim().toLowerCase();
            ask({
              title: `Add ${who} as ${role === "support" ? "support" : "an admin"}?`,
              text: "They sign in with this Google account at this address, and add an authenticator app the first time. No email is sent, so tell them yourself.",
              button: "Add",
              path: "staff",
              body: { email: who, role },
              done: `${who} is added.`,
            });
          }}
          className="grid gap-3 border-t border-slate-200 bg-slate-50 p-5 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end"
        >
          <label className={label}>
            Google email
            <input type="email" required maxLength={160} value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as StaffRow["role"])} className={`${field} mt-1.5`}>
              <option value="support">Support</option>
              <option value="platform_admin">Admin</option>
            </select>
          </label>
          <button type="submit" className={btn.primary}>Add person</button>
        </form>
      </section>

      <section className="ws-panel p-5">
        <h2 className="font-semibold">Suspend an account</h2>
        <p className="text-sm text-slate-600">
          A suspended person is signed out everywhere and cannot sign in. Nothing of theirs is deleted.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const who = userEmail.trim().toLowerCase();
            const isStop = status === "suspended";
            ask({
              title: isStop ? `Suspend ${who}?` : `Let ${who} back in?`,
              text: isStop
                ? "They are signed out on every device now. Their events and squads stay as they are."
                : "They can sign in again as before.",
              button: isStop ? "Suspend" : "Let back in",
              path: "users",
              body: { email: who, status, reason },
              done: isStop ? `${who} is suspended.` : `${who} can sign in again.`,
            });
          }}
          className="mt-4 grid gap-3 sm:grid-cols-2"
        >
          <label className={label}>
            Account email
            <input type="email" required maxLength={160} value={userEmail} onChange={(e) => setUserEmail(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>
            What to do
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={`${field} mt-1.5`}>
              <option value="suspended">Suspend</option>
              <option value="active">Let back in</option>
            </select>
          </label>
          <label className={`${label} sm:col-span-2`}>
            Reason, for the log
            <input type="text" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={`${field} mt-1.5`} />
          </label>
          <div>
            <button type="submit" className={btn.primary}>Continue</button>
          </div>
        </form>
      </section>

      {action && (
        <ConfirmDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            setSaved(action.done);
            setEmail("");
            setUserEmail("");
            setReason("");
            void reload();
          }}
        />
      )}
    </div>
  );
};
