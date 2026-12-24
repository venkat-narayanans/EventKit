"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { QrMatrix } from "@/components/QrMatrix";
import { fetchStudentWorkspaceFromServer, useStore } from "@/lib/store";
import { feeOf, formatRupees, paysOnline, readUpiReference, upiPaymentLink } from "@/lib/teamFee";
import type { CheckoutDetails, UpiDetails } from "@/lib/teamPayments";
import type { Event, PaymentCheck, RegisteredTeam } from "@/types";
import { openCheckout } from "./checkout";
import { Field, Notice, pbtn, pfield } from "./ui";

const UNREACHABLE = "Festra cannot be reached. Check your internet and try again.";

async function ask(body: Record<string, unknown>) {
  let res: Response;
  let data;
  try {
    res = await fetch("/api/payments/team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (!res.ok || !data?.ok) throw new Error(data?.error || UNREACHABLE);
  return data;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const messageOf = (err: unknown) => (err instanceof Error ? err.message : UNREACHABLE);

const changeTeam = (teamId: string, change: Partial<RegisteredTeam>) =>
  useStore.setState((state) => ({
    teams: state.teams.map((t) => (t.id === teamId ? { ...t, ...change } : t)),
  }));

const panel = "space-y-4 rounded-3xl border border-slate-300 bg-white p-5 print:hidden";

interface PanelProps {
  team: RegisteredTeam;
  event: Event;
  startNow?: boolean;
}

/** Pays a squad's entry fee. Draws nothing once it is paid, or when there is nothing to pay. */
export const PayPanel: React.FC<{ team: RegisteredTeam; event?: Event; startNow?: boolean }> = ({ team, event, startNow }) => {
  if (team.paymentStatus !== "pending" || !event?.isPaid) return null;
  return paysOnline(event) && !team.utrNumber ? (
    <OnlinePay team={team} event={event} />
  ) : (
    <UpiPay team={team} event={event} startNow={startNow} />
  );
};

/** What the organiser's statement said, and what the squad can do about it. */
const CHECKS: Record<PaymentCheck["result"], { title: string; text: (received: string, due: string) => string }> = {
  not_found: {
    title: "Your payment was not found",
    text: () => "This number is not in the organiser's statement. Compare it with your UPI app and correct it. If it is right, show the payment to the organiser. Do not pay again. Your place is kept for one day.",
  },
  amount: {
    title: "The amount is not right",
    text: (received, due) => `The organiser received ${received}, and the fee is ${due}. Ask the organiser how to settle the difference.`,
  },
  taken: {
    title: "This number belongs to another squad",
    text: () => "Send the number of your own payment. If this one is yours, show it to the organiser.",
  },
  too_old: {
    title: "This payment is too old",
    text: () => "It was made before your squad registered. Send the number of the payment for this event.",
  },
  returned: { title: "Your payment was sent back", text: () => "Pay again, then send the new number." },
};

/** The squad pays the organiser's UPI ID in its own UPI app and sends the reference number. */
const UpiPay: React.FC<PanelProps> = ({ team, event, startNow }) => {
  const [details, setDetails] = useState<UpiDetails | null>(null);
  const [reference, setReference] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The number was wrong and nothing was paid yet. */
  const [isPaying, setIsPaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const { id: teamId, ticketId } = team;
  const price = formatRupees(feeOf(team, event) * 100);

  const start = async () => {
    setError(null);
    setIsBusy(true);
    try {
      const data = await ask({ action: "start", teamId, ticketId });
      if (data.paid) changeTeam(teamId, { paymentStatus: "verified" });
      else if (data.way === "upi") setDetails(data as UpiDetails);
      // The organiser changed how this event is paid. The new event brings the other panel.
      else await fetchStudentWorkspaceFromServer();
    } catch (err) {
      setError(messageOf(err));
    }
    setIsBusy(false);
  };

  useEffect(() => {
    if (!startNow || started.current || team.utrNumber) return;
    started.current = true;
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNow]);

  const sendReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readUpiReference(reference)) {
      setError("The reference number has 12 digits. Find it in your UPI app, in the details of this payment.");
      return;
    }
    setError(null);
    setIsBusy(true);
    try {
      const data = await ask({ action: "reference", teamId, ticketId, reference });
      changeTeam(teamId, { utrNumber: data.reference, paymentRejectedAt: undefined, paymentCheck: undefined });
      setIsEditing(false);
      setIsPaying(false);
      setDetails(null);
    } catch (err) {
      setError(messageOf(err));
    }
    setIsBusy(false);
  };

  const referenceForm = (
    <form onSubmit={sendReference} className="space-y-3">
      <Field label="12-digit reference number from your UPI app">
        <input
          type="text"
          required
          inputMode="numeric"
          autoComplete="off"
          maxLength={300}
          placeholder="432190887123"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          className={`${pfield} tabular-nums`}
        />
      </Field>
      <p className="text-sm text-slate-600">
        Open this payment in your UPI app. The number is called UTR or UPI transaction ID. You can paste the whole message.
      </p>
      {error && <Notice tone="bad">{error}</Notice>}
      <button type="submit" disabled={isBusy} className={`${pbtn.primary} w-full`}>
        {isBusy && <Loader2 className="h-5 w-5 animate-spin" />}
        Send the number
      </button>
    </form>
  );

  const check = team.paymentCheck;
  if (team.utrNumber && !isPaying) {
    return (
      <section className={panel}>
        <div>
          <h3 className="text-xl font-semibold">{check ? CHECKS[check.result].title : "The organiser is checking your payment"}</h3>
          <p className="mt-1 text-base text-slate-600">
            Reference <span className="tabular-nums text-slate-900">{team.utrNumber}</span>. {check ? "" : "You get your entry QR once they confirm it. You do not have to stay on this page."}
          </p>
          {check && (
            <p className="mt-2 text-base text-slate-700">
              {CHECKS[check.result].text(formatRupees(check.receivedPaise || 0), formatRupees((team.feeDue ?? feeOf(team, event)) * 100))}
            </p>
          )}
        </div>
        {isEditing ? (
          referenceForm
        ) : (
          <div className="flex flex-wrap gap-x-6">
            <button type="button" onClick={() => setIsEditing(true)} className="min-h-11 text-sm font-semibold text-blue-700">
              Correct the number
            </button>
            {check && check.result !== "amount" && (
              <button
                type="button"
                onClick={() => {
                  setIsPaying(true);
                  void start();
                }}
                className="min-h-11 text-sm font-semibold text-blue-700"
              >
                I have not paid yet
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  const link = details && upiPaymentLink({ ...details, note: `${details.code} ${team.teamName}` });
  return (
    <section className={panel}>
      <div>
        <h3 className="text-xl font-semibold">Pay {details ? formatRupees(details.amountPaise) : price} to get your pass</h3>
        <p className="mt-1 text-base text-slate-600">
          For {team.teamName}. Use Google Pay, PhonePe or any other UPI app.
        </p>
        {event.maxTeams > 0 && !team.paymentRejectedAt && (
          <p className="mt-1 text-sm text-slate-600">Your place is kept for 30 minutes.</p>
        )}
      </div>
      {team.paymentRejectedAt && (
        <Notice tone="bad">
          {check?.result === "returned"
            ? "Your payment was sent back to you, so the fee is still open. Look at your bank account, then pay again."
            : "The organiser could not find your payment. If you paid, send the reference number again. If money left your account, do not pay twice."}
        </Notice>
      )}
      {/* With the form open, the message is next to its button. */}
      {error && !details && !isEditing && <Notice tone="bad">{error}</Notice>}
      {details && link ? (
        <>
          <a href={link} className={`${pbtn.brand} w-full md:hidden`}>
            Open my UPI app
          </a>
          <div className="flex flex-col items-center gap-2 text-center">
            <QrMatrix value={link} size={208} fgColor="#132126" ariaLabel={`QR code to pay ${details.upiId}`} />
            <p className="text-sm text-slate-600">
              Scan it with a UPI app. On this phone, take a screenshot and open it in the app&apos;s scanner.
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <p className="min-w-0 text-base">
              <span className="block text-sm text-slate-600">Or pay this UPI ID</span>
              <span className="block font-semibold [overflow-wrap:anywhere]">{details.upiId}</span>
              <span className="block text-sm text-slate-600">{details.name}</span>
              <span className="mt-1 block text-sm text-slate-600">
                Write <strong className="text-slate-900">{details.code}</strong> as the note.
              </span>
            </p>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(details.upiId).then(() => setCopied(true)).catch(() => {})}
              className={`${pbtn.secondary} shrink-0 !px-4 text-sm`}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="border-t border-slate-200 pt-4">{referenceForm}</div>
        </>
      ) : (
        <>
          <button type="button" onClick={() => void start()} disabled={isBusy} className={`${pbtn.primary} w-full`}>
            {isBusy && !isEditing && <Loader2 className="h-5 w-5 animate-spin" />}
            Pay {price}
          </button>
          {isEditing ? (
            referenceForm
          ) : (
            <button type="button" onClick={() => setIsEditing(true)} className="min-h-11 w-full text-sm font-semibold text-blue-700">
              I have already paid
            </button>
          )}
        </>
      )}
    </section>
  );
};

/** UPI apps and cards through the payment window. The gateway confirms it, so nobody has to check. */
const OnlinePay: React.FC<PanelProps> = ({ team, event }) => {
  const [step, setStep] = useState<"idle" | "opening" | "confirming" | "waiting">("idle");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isTest, setIsTest] = useState(false);
  const { id: teamId, ticketId } = team;

  const done = useCallback(() => {
    changeTeam(teamId, { paymentStatus: "verified", paidOnline: true });
    void fetchStudentWorkspaceFromServer();
  }, [teamId]);

  const check = useCallback(
    async (justPaid = false): Promise<boolean> => {
      const data = await ask({ action: "check", teamId, ticketId, justPaid });
      if (data.paid) done();
      return Boolean(data.paid);
    },
    [teamId, ticketId, done]
  );

  // Someone who paid and then lost the page comes back here.
  useEffect(() => {
    void check().catch(() => {});
  }, [check]);

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStep("opening");
    try {
      const data = await ask({ action: "start", teamId, ticketId, phone });
      if (data.paid) return done();
      if (data.way !== "online") {
        await fetchStudentWorkspaceFromServer();
        setStep("idle");
        return;
      }
      const details = data as CheckoutDetails;
      setIsTest(details.mode === "test");
      const finished = await openCheckout(details);
      if (!finished) {
        setStep("idle");
        // The money may have moved in the UPI app before the window was closed.
        void check(true).catch(() => {});
        return;
      }
    } catch (err) {
      setStep("idle");
      setError(messageOf(err));
      return;
    }
    setStep("confirming");
    for (let i = 0; i < 6; i++) {
      try {
        if (await check(true)) return;
      } catch {
        // Paid but not confirmed yet. Trying again is safe, paying again is not.
      }
      await wait(2500);
    }
    setStep("waiting");
  };

  const price = formatRupees(feeOf(team, event) * 100);
  return (
    <section className={panel}>
      <div>
        <h3 className="text-xl font-semibold">Pay {price} to get your pass</h3>
        <p className="mt-1 text-base text-slate-600">
          For {team.teamName}. Pay with Google Pay, PhonePe, any UPI app or a card.
        </p>
        {event.maxTeams > 0 && step !== "waiting" && (
          <p className="mt-1 text-sm text-slate-600">Your place is kept for 30 minutes.</p>
        )}
      </div>
      {isTest && <Notice>This is a test payment. No real money moves.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      {step === "waiting" ? (
        <>
          <Notice>
            Your payment is not confirmed yet. If money left your account, do not pay again. If the payment failed, you can try again.
          </Notice>
          <button
            type="button"
            onClick={() => void check(true).catch((err: Error) => setError(err.message))}
            className={`${pbtn.secondary} w-full`}
          >
            Check again
          </button>
          <button type="button" onClick={() => setStep("idle")} className="min-h-11 w-full text-sm font-semibold text-blue-700">
            The payment failed, try again
          </button>
        </>
      ) : (
        <form onSubmit={(e) => void pay(e)} className="space-y-4">
          <Field label="Your mobile number">
            <input
              type="tel"
              required
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="98765 43210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={`${pfield} tabular-nums`}
            />
          </Field>
          <p className="text-sm text-slate-600">The payment company needs it. Festra does not keep it.</p>
          <button type="submit" disabled={step !== "idle"} className={`${pbtn.primary} w-full`}>
            {step !== "idle" && <Loader2 className="h-5 w-5 animate-spin" />}
            {step === "confirming" ? "Confirming your payment" : step === "opening" ? "Opening the payment" : `Pay ${price}`}
          </button>
        </form>
      )}
    </section>
  );
};
