"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { fetchStudentWorkspaceFromServer, useStore } from "@/lib/store";
import { formatRupees, paysOnline } from "@/lib/teamFee";
import type { Event, RegisteredTeam } from "@/types";
import { loadCheckout, openCheckout, type CheckoutAnswer, type CheckoutDetails } from "./checkout";
import { Notice, pbtn } from "./ui";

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

export const owesOnline = (team: RegisteredTeam, event: Event | undefined) =>
  team.paymentStatus === "pending" && paysOnline(event);

/** Pays a squad's entry fee. Draws nothing once it is paid, or when there is nothing to pay online. */
export const PayPanel: React.FC<{ team: RegisteredTeam; event?: Event; startNow?: boolean }> = ({ team, event, startNow }) => {
  const [step, setStep] = useState<"idle" | "opening" | "confirming" | "waiting">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isTest, setIsTest] = useState(false);
  const started = useRef(false);
  const due = owesOnline(team, event);
  const { id: teamId, ticketId } = team;

  const done = useCallback(() => {
    useStore.setState((state) => ({
      teams: state.teams.map((t) => (t.id === teamId ? { ...t, paymentStatus: "verified", paidOnline: true } : t)),
    }));
    void fetchStudentWorkspaceFromServer();
  }, [teamId]);

  const check = useCallback(
    async (answer?: CheckoutAnswer): Promise<boolean> => {
      const data = await ask({
        action: "check",
        teamId,
        ticketId,
        ...answer,
      });
      if (data.paid) done();
      return Boolean(data.paid);
    },
    [teamId, ticketId, done]
  );

  const confirm = async (answer: CheckoutAnswer) => {
    setStep("confirming");
    for (let i = 0; i < 6; i++) {
      try {
        if (await check(answer)) return;
      } catch {
        // Paid but not confirmed yet. Trying again is safe, paying again is not.
      }
      await wait(2500);
    }
    setStep("waiting");
  };

  const pay = async () => {
    setError(null);
    setStep("opening");
    try {
      const data = await ask({ action: "start", teamId, ticketId });
      if (data.paid) {
        done();
        return;
      }
      const details = data as CheckoutDetails;
      setIsTest(details.mode === "test");
      await loadCheckout(details.gateway);
      openCheckout(details, {
        title: event?.title || "Festra",
        note: `Entry fee for ${team.teamName}`,
        name: team.leaderName,
        email: team.leaderEmail,
        onPaid: (answer) => void confirm(answer),
        onClosed: () => {
          setStep("idle");
          // The money may have moved in the UPI app before the window was closed.
          void check().catch(() => {});
        },
      });
    } catch (err) {
      setStep("idle");
      setError(err instanceof Error ? err.message : UNREACHABLE);
    }
  };

  useEffect(() => {
    if (!due || started.current) return;
    started.current = true;
    if (startNow) void pay();
    // Someone who paid and then lost the page comes back here.
    else void check().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, startNow]);

  if (!due || !event) return null;
  const price = formatRupees(event.ticketPrice * 100);
  return (
    <section className="space-y-4 rounded-3xl border border-slate-300 bg-white p-5 print:hidden">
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
          <Notice>Your payment is still being confirmed. Do not pay again.</Notice>
          <button
            type="button"
            onClick={() => void check().catch((err: Error) => setError(err.message))}
            className={`${pbtn.secondary} w-full`}
          >
            Check again
          </button>
        </>
      ) : (
        <button type="button" onClick={() => void pay()} disabled={step !== "idle"} className={`${pbtn.primary} w-full`}>
          {step !== "idle" && <Loader2 className="h-5 w-5 animate-spin" />}
          {step === "confirming" ? "Confirming your payment" : step === "opening" ? "Opening the payment" : `Pay ${price}`}
        </button>
      )}
    </section>
  );
};
