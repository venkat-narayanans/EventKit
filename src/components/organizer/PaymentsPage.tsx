"use client";

import React, { useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { useAccountSettings } from "@/components/account/useAccountSettings";
import { Notice } from "@/components/portal/ui";
import { DEFAULT_GATEWAY, GATEWAYS } from "@/lib/gateways/info";
import { pushAppUrl } from "@/lib/navigation";
import { useStore } from "@/lib/store";
import { formatRupees, gatewayChargePaise, squadPrice } from "@/lib/teamFee";
import { usePayouts } from "./usePayouts";
import { btn, field, PageHeader } from "./ui";

const label = "block text-sm font-semibold text-slate-800";
const METHODS: Record<string, string> = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet" };

/** Where the college connects its own payment account and sees what squads paid. */
export const PaymentsPage: React.FC = () => {
  const { summary, error, reload, send } = usePayouts();
  const account = useAccountSettings("organizer");
  const { events, setActiveSection } = useStore();
  const [form, setForm] = useState<"connect" | "disconnect" | null>(null);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [password, setPassword] = useState("");
  const [charge, setCharge] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
    setKeySecret("");
    setForm(null);
    setCharge(null);
    setSaved(message);
  };

  const mustUseGoogle = account.settings && !account.settings.hasPassword && !account.googleConfirmed;
  const proof = account.googleConfirmed ? null : (
    <label className={label}>
      Your Festra password
      <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} mt-1.5`} />
    </label>
  );
  const googleFirst = (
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

  const gateway = GATEWAYS[summary.gateway || DEFAULT_GATEWAY];
  const wantedMode = summary.realPaymentsAllowed ? "live" : "test";
  const percent = summary.chargePercent;
  const example = squadPrice(500, percent);
  const payments = summary.payments || [];
  const kept = payments.filter((p) => !p.extra);
  const total = kept.reduce((sum, p) => sum + p.amountPaise, 0);
  const net = kept.reduce((sum, p) => sum + p.amountPaise - (p.chargePaise ?? gatewayChargePaise(p.amountPaise, percent)), 0);
  const webhookUrl = `${typeof window === "undefined" ? "" : window.location.origin}/api/payments/team/webhook`;

  return (
    <div className="space-y-6">
      <PageHeader title="Payments" text="Squads pay their entry fee straight into your college's own account.">
        {summary.connected && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void submit({ action: "refresh" }, "This list is up to date.")}
            className={btn.secondary}
          >
            {isBusy && !form && <Loader2 className="h-4 w-4 animate-spin" />}
            Check for payments
          </button>
        )}
      </PageHeader>
      {saved && <Notice tone="good">{saved}</Notice>}
      {problem && <Notice tone="bad">{problem}</Notice>}
      {summary.needsReconnect && <Notice tone="bad">Festra can no longer read your keys. Connect the account again.</Notice>}
      {summary.mode === "test" && <Notice>Test mode. Students can try the payment, but no real money moves.</Notice>}

      <div className="ws-panel divide-y divide-slate-200 overflow-hidden">
        <section className="grid gap-x-10 gap-y-3 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)]">
          <h2 className="text-base font-semibold">{gateway.name} account</h2>
          <div className="max-w-md">
            {form && mustUseGoogle ? (
              googleFirst
            ) : form === "connect" ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(
                    { action: "connect", gateway: gateway.id, keyId, keySecret, currentPassword: password, chargePercent: percent },
                    `${gateway.name} is connected. Now turn on the entry fee in an event.`
                  );
                }}
              >
                <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                  <li>
                    Sign in at{" "}
                    <a href={gateway.dashboardUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-700">
                      {gateway.dashboardUrl.replace("https://", "")}
                    </a>{" "}
                    with the college&apos;s account.
                  </li>
                  {gateway.keySteps[wantedMode].map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                  <li>Copy both values into the two boxes below.</li>
                </ol>
                <label className={label}>
                  {gateway.idLabel}
                  <input type="text" required autoComplete="off" spellCheck={false} placeholder={gateway.idPlaceholder[wantedMode]} value={keyId} onChange={(e) => setKeyId(e.target.value)} className={`${field} mt-1.5`} />
                </label>
                <label className={label}>
                  {gateway.secretLabel}
                  <input type="password" required autoComplete="off" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} className={`${field} mt-1.5`} />
                </label>
                <p className="text-sm text-slate-600">The secret is stored encrypted and is never shown again, not even to you.</p>
                {proof}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={isBusy} className={btn.primary}>
                    {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Connect
                  </button>
                  <button type="button" onClick={() => setForm(null)} className={btn.secondary}>Cancel</button>
                </div>
              </form>
            ) : form === "disconnect" ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit({ action: "disconnect", currentPassword: password }, `${gateway.name} is disconnected.`);
                }}
              >
                <p className="text-sm text-slate-700">
                  Squads can no longer pay online. Check for payments first, because Festra cannot look up unfinished ones afterwards.
                </p>
                {proof}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={isBusy} className={btn.primary}>Disconnect</button>
                  <button type="button" onClick={() => setForm(null)} className={btn.secondary}>Cancel</button>
                </div>
              </form>
            ) : summary.connected ? (
              <>
                <p className="text-sm text-slate-600">Connected with key</p>
                <p className="text-base [overflow-wrap:anywhere]">{summary.keyId}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setForm("connect")} className={btn.secondary}>Use other keys</button>
                  <button type="button" onClick={() => setForm("disconnect")} className={btn.quiet}>Disconnect</button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-700">
                  Your college needs its own {gateway.name} account. You connect it once and it works for every event. Students can then pay with Google Pay, PhonePe, any UPI app or a card.
                </p>
                <button type="button" onClick={() => setForm("connect")} className={`${btn.brand} mt-4`}>Connect {gateway.name}</button>
              </>
            )}
          </div>
        </section>

        {summary.connected && (
          <details>
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-slate-700 sm:px-7">More settings</summary>
            <section className="grid gap-x-10 gap-y-3 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)]">
              <h2 className="text-base font-semibold">Charge per payment</h2>
              <form
                className="max-w-md"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit({ action: "setCharge", chargePercent: Number(charge) }, "Saved. Prices of your online events are updated.");
                }}
              >
                <label className={label}>
                  Percent, before GST
                  <input
                    type="number" required min={0} max={10} step="0.01"
                    value={charge ?? String(percent)}
                    onChange={(e) => setCharge(e.target.value)}
                    className={`${field} mt-1.5 !w-32 tabular-nums`}
                  />
                </label>
                <p className="mt-3 text-sm text-slate-600">
                  To give you ₹500, a squad pays ₹{example}. {gateway.name} publishes {gateway.chargePercent}% for UPI and cards. Change
                  this only if your college has another rate. A few cards, such as company cards, are charged more, so those can leave
                  you slightly short.
                </p>
                {charge !== null && Number(charge) !== percent && (
                  <button type="submit" disabled={isBusy} className={`${btn.primary} mt-4`}>Save charge</button>
                )}
              </form>
            </section>
            <section className="grid gap-x-10 gap-y-3 p-5 sm:p-7 md:grid-cols-[13rem_minmax(0,1fr)]">
              <h2 className="text-base font-semibold">Instant updates</h2>
              <div className="max-w-md">
                <p className="text-sm text-slate-600">
                  Optional. {gateway.webhookSteps} Squads are then marked paid even if their phone goes offline.
                </p>
                <p className="mt-3 text-sm [overflow-wrap:anywhere]">{webhookUrl}</p>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(webhookUrl).then(() => setCopied(true)).catch(() => {})}
                  className={`${btn.secondary} mt-3`}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Copied" : "Copy address"}
                </button>
              </div>
            </section>
          </details>
        )}
      </div>

      {(summary.connected || payments.length > 0) && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            {payments.length === 0
              ? "No payments yet"
              : `${formatRupees(total)} paid, about ${formatRupees(net)} for your college`}
          </h2>
          {Boolean(summary.waiting) && (
            <p className="text-sm text-slate-600">
              {summary.waiting === 1 ? "1 squad opened" : `${summary.waiting} squads opened`} the payment and did not finish.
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
                      <p className="font-semibold text-rose-700">Paid twice or squad removed. Refund {p.paymentId} in your {gateway.name} dashboard.</p>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-semibold">{formatRupees(p.amountPaise)}</p>
                    <p className="text-slate-600">
                      {[p.mode === "test" ? "Test" : null, METHODS[p.method || ""], p.chargePaise !== undefined ? `charge ${formatRupees(p.chargePaise)}` : null].filter(Boolean).join(", ")}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {payments.length > 0 && (
            <p className="text-sm text-slate-600">{gateway.name} sends the money to your bank. Refunds are made in its dashboard.</p>
          )}
        </section>
      )}
    </div>
  );
};
