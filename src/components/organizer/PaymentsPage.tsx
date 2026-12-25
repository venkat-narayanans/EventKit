"use client";

import React, { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { useAccountSettings } from "@/components/account/useAccountSettings";
import { Notice } from "@/components/portal/ui";
import { DEFAULT_GATEWAY, GATEWAYS } from "@/lib/gateways/info";
import { pushAppUrl } from "@/lib/navigation";
import { useStore } from "@/lib/store";
import { formatRupees, squadPrice } from "@/lib/teamFee";
import { RefundsPanel } from "./RefundsPanel";
import { StatementCheck } from "./StatementCheck";
import { usePayees } from "./usePayees";
import { btn, field, PageHeader } from "./ui";

const label = "block text-sm font-semibold text-slate-800";
const row = "grid gap-x-10 gap-y-3 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)]";
const METHODS: Record<string, string> = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet" };
const EMPTY = {
  upiId: "", name: "", makeActive: true, keyId: "", keySecret: "",
};

type Form = "addUpi" | "connect" | "disconnect" | `activateUpi:${string}` | `removeUpi:${string}`;

/** Where entry fees go, and what squads paid online. */
export const PaymentsPage: React.FC = () => {
  const { summary, error, reload, send } = usePayees();
  const account = useAccountSettings("organizer");
  const { events, setActiveSection } = useStore();
  const [form, setForm] = useState<Form | null>(null);
  const [values, setValues] = useState(EMPTY);
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const open = (next: Form | null) => {
    setForm(next);
    setPassword("");
    setProblem(null);
    setSaved(null);
    setValues(EMPTY);
  };

  const submit = async (body: Record<string, unknown>, message: string) => {
    setIsBusy(true);
    setProblem(null);
    setSaved(null);
    const failed = await send(body);
    setIsBusy(false);
    setPassword("");
    if (failed) {
      setProblem(failed);
      return;
    }
    setForm(null);
    setValues(EMPTY);
    setSaved(message);
  };

  const text = (key: Exclude<keyof typeof EMPTY, "makeActive">, name: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={label}>
      {name}
      <input
        type="text" required autoComplete="off" spellCheck={false}
        value={values[key]}
        onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
        {...more}
        className={`${field} mt-1.5`}
      />
    </label>
  );

  /** Every form here changes where money goes, so each one ends with the owner's proof. */
  const proveAndSave = (body: Record<string, unknown>, button: string, message: string, children?: React.ReactNode) =>
    account.settings && !account.settings.hasPassword && !account.googleConfirmed ? (
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          First confirm with Google that this is you. On the account page choose Set a password, then Confirm with Google, and come back here within 10 minutes.
        </p>
        <button
          type="button"
          onClick={() => {
            setActiveSection("account");
            pushAppUrl({ view: "dashboard", section: "account" });
          }}
          className={btn.primary}
        >
          Open your account
        </button>
      </div>
    ) : (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit({ ...body, currentPassword: password }, message);
        }}
      >
        {children}
        {!account.googleConfirmed && (
          <label className={label}>
            Your Feztra password
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} mt-1.5`} />
          </label>
        )}
        {problem && <Notice tone="bad">{problem}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={isBusy} className={btn.primary}>
            {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
            {button}
          </button>
          <button type="button" onClick={() => open(null)} className={btn.secondary}>Cancel</button>
        </div>
      </form>
    );

  if (!summary) {
    return (
      <div className="space-y-6">
        <PageHeader title="Payments" />
        {error ? (
          <div className="space-y-3">
            <Notice tone="bad">{error}</Notice>
            <button type="button" onClick={() => void reload()} className={btn.secondary}>Try again</button>
          </div>
        ) : (
          <p role="status" className="text-sm text-slate-600">Loading payments</p>
        )}
      </div>
    );
  }

  const gateway = GATEWAYS[DEFAULT_GATEWAY];
  const upiIds = summary.upiIds || [];
  const payments = summary.payments || [];
  const kept = payments.filter((p) => !p.extra);
  const total = kept.reduce((sum, p) => sum + p.amountPaise, 0);
  const forCollege = kept.reduce((sum, p) => sum + p.collegePaise, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Payments" text="Where squads' entry fees go. Set the fee itself in each event." />
      {saved && <Notice tone="good">{saved}</Notice>}
      {problem && !form && <Notice tone="bad">{problem}</Notice>}

      <div className="ws-panel divide-y divide-slate-200 overflow-hidden">
        <section className={row}>
          <h2 className="text-base font-semibold">UPI IDs</h2>
          <div className="max-w-md space-y-4">
            <p className="text-sm text-slate-600">
              Squads pay the active ID from Google Pay, PhonePe or any UPI app, with no charge. They send the reference number, and you confirm it with your statement. If an ID stops working, switch to another one here.
            </p>
            {upiIds.length > 0 && (
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                {upiIds.map((u) => {
                  const isActive = u.upiId === summary.activeUpi;
                  return (
                    <li key={u.upiId} className="space-y-3 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold [overflow-wrap:anywhere]">{u.upiId}</p>
                          <p className="text-sm text-slate-600">{u.name}</p>
                        </div>
                        {isActive ? (
                          <span className="rounded-lg bg-emerald-100 px-3 py-1.5 text-sm font-semibold text-emerald-800">Active</span>
                        ) : (
                          <div className="flex">
                            <button type="button" onClick={() => open(`activateUpi:${u.upiId}`)} className={btn.secondary}>Use this one</button>
                          </div>
                        )}
                      </div>
                      {form === `activateUpi:${u.upiId}` &&
                        proveAndSave({ action: "activateUpi", upiId: u.upiId }, "Switch", `Squads now pay ${u.upiId}.`)}
                      {form === `removeUpi:${u.upiId}`
                        ? proveAndSave({ action: "removeUpi", upiId: u.upiId }, "Remove", `${u.upiId} is removed.`)
                        : (!isActive || upiIds.length === 1) && form !== `activateUpi:${u.upiId}` && (
                            <button type="button" onClick={() => open(`removeUpi:${u.upiId}`)} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
                              Remove
                            </button>
                          )}
                    </li>
                  );
                })}
              </ul>
            )}
            {form === "addUpi" ? (
              proveAndSave(
                { action: "addUpi", upiId: values.upiId, name: values.name, makeActive: values.makeActive },
                "Add UPI ID",
                values.makeActive || upiIds.length === 0 ? "Added. Squads pay this UPI ID from now on." : "Added. You can switch to it at any time.",
                <>
                  {text("upiId", "UPI ID", { placeholder: "techfest@sbi", inputMode: "email", autoCapitalize: "none" })}
                  {text("name", "Name that UPI apps show for it", { placeholder: "Techfest Committee" })}
                  <p className="text-sm text-slate-600">Check the ID letter by letter. Money sent to a wrong ID cannot be called back.</p>
                  {upiIds.length > 0 && (
                    <label className="flex items-center gap-2.5 text-sm text-slate-800">
                      <input
                        type="checkbox"
                        checked={values.makeActive}
                        onChange={(e) => setValues((v) => ({ ...v, makeActive: e.target.checked }))}
                        className="h-4 w-4 accent-blue-600"
                      />
                      Use it from now on
                    </label>
                  )}
                </>
              )
            ) : (
              <button type="button" onClick={() => open("addUpi")} className={upiIds.length ? btn.secondary : btn.brand}>
                <Plus className="h-4 w-4" />
                Add a UPI ID
              </button>
            )}
          </div>
        </section>

        {upiIds.length > 0 && (
          <section className={row}>
            <h2 className="text-base font-semibold">Confirm payments</h2>
            <StatementCheck upiIds={upiIds} activeUpi={summary.activeUpi} />
          </section>
        )}

        <section className={row}>
          <h2 className="text-base font-semibold">Your {gateway.name} account</h2>
          <div className="max-w-md space-y-4">
            <p className="text-sm text-slate-600">
              Squads pay by card or any UPI app, and their pass opens by itself. The money goes straight into your {gateway.name} account. To give you ₹500, a squad pays ₹{squadPrice(500, summary.chargePercent)}.
            </p>
            {!summary.onlineAvailable && <Notice>Not available on Feztra yet. Use a UPI ID for now.</Notice>}
            {summary.onlineAvailable && summary.mode === "test" && <Notice>Test mode. Only test keys work, and no real money moves.</Notice>}
            {summary.account && form !== "connect" && (
              <div>
                <p className="font-semibold [overflow-wrap:anywhere]">{summary.account.keyId}</p>
                <p className={`text-sm ${summary.account.needsReconnect ? "text-rose-700" : "text-slate-600"}`}>
                  {summary.account.needsReconnect ? "Enter the keys again. Squads cannot pay until then." : "Connected"}
                </p>
              </div>
            )}
            {summary.onlineAvailable && !summary.account && (
              <details className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
                <summary className="cursor-pointer font-semibold text-slate-900">What you need first</summary>
                <ol className="mt-3 list-decimal space-y-2 pl-5">
                  <li>
                    A {gateway.name} account. A college, trust, society or one person can open one, with PAN, address proof and a bank account.
                  </li>
                  <li>
                    {gateway.name}&apos;s approval for this website. Add <strong>https://feztra.online</strong> under Account &amp; Settings, Business website detail. {gateway.name} says this takes 24 to 48 hours. You do it once, not for each payment.
                  </li>
                  <li>Until both are done, use a UPI ID.</li>
                </ol>
              </details>
            )}
            {!summary.onlineAvailable ? null : form === "connect" ? (
              proveAndSave(
                { action: "connect", keyId: values.keyId, keySecret: values.keySecret },
                "Connect",
                "Connected. You can now choose cards and UPI in an event.",
                <>
                  <p className="text-sm text-slate-600">
                    In the{" "}
                    <a href={gateway.dashboardUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-700">
                      {gateway.name} dashboard
                    </a>
                    {summary.mode === "test" ? ", switch to Test mode, then" : ","} open Account &amp; Settings, API Keys, and generate a key.
                  </p>
                  {text("keyId", "Key ID", { placeholder: gateway.keyPrefix[summary.mode], autoCapitalize: "none" })}
                  {text("keySecret", "Key secret", { type: "password", autoComplete: "new-password" })}
                  <p className="text-sm text-slate-600">
                    The secret is stored encrypted and never shown again.
                    {summary.account && " If you change to a different account, payments that squads have open on the old one cannot be confirmed here any more."}
                  </p>
                </>
              )
            ) : form === "disconnect" ? (
              proveAndSave({ action: "disconnect" }, "Disconnect", `${gateway.name} is disconnected. Squads can no longer pay online.`)
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => open("connect")} className={btn.secondary}>
                  {summary.account ? "Change the keys" : `Connect ${gateway.name}`}
                </button>
                {summary.account && (
                  <button type="button" onClick={() => open("disconnect")} className={btn.quiet}>Disconnect</button>
                )}
              </div>
            )}
            {summary.account && !form && (
              <details className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
                <summary className="cursor-pointer font-semibold text-slate-900">
                  Confirm payments even when a student closes the page
                </summary>
                <p className="mt-3">
                  In {gateway.name} open Account &amp; Settings, Webhooks, and add a webhook with these two values. Tick only <strong>payment.captured</strong>.
                </p>
                <dl className="mt-3 space-y-3">
                  {[
                    ["Webhook URL", `${window.location.origin}${summary.account.webhookPath}`],
                    ["Secret", summary.account.webhookSecret],
                  ].map(([name, value]) => (
                    <div key={name}>
                      <dt className="font-semibold">{name}</dt>
                      <dd className="select-all [overflow-wrap:anywhere]">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3">Without it, the pass opens when the student comes back to it, or when you press Check now.</p>
              </details>
            )}
          </div>
        </section>
      </div>

      <RefundsPanel />

      {(summary.account || payments.length > 0) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {payments.length === 0 ? "No online payments yet" : `${formatRupees(total)} paid online, ${formatRupees(forCollege)} for you`}
            </h2>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void submit({ action: "refresh" }, "This page is up to date.")}
              className={btn.secondary}
            >
              {isBusy && !form && <Loader2 className="h-4 w-4 animate-spin" />}
              Check now
            </button>
          </div>
          {Boolean(summary.waiting) && (
            <p className="text-sm text-slate-600">
              {summary.waiting === 1 ? "1 payment was" : `${summary.waiting} payments were`} opened and not finished.
            </p>
          )}
          {payments.length > 0 && (
            <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.teamName}</p>
                    <p className="text-slate-600">
                      {events.find((e) => e.id === p.eventId)?.title || "Deleted event"}
                      {p.paidAt && `, ${new Date(p.paidAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`}
                    </p>
                    {p.extra && (
                      <p className="font-semibold text-rose-700">Paid twice, or the squad cancelled or was removed. Refund payment {p.paymentId} in {gateway.name}.</p>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-semibold">{formatRupees(p.amountPaise)}</p>
                    <p className="text-slate-600">
                      {[p.mode === "test" ? "Test" : null, METHODS[p.method || ""], `${formatRupees(p.collegePaise)} for you`].filter(Boolean).join(", ")}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};
