"use client";

import React, { useState } from "react";
import { Notice } from "@/components/portal/ui";
import { askServer, getOrganizerEvents, useStore } from "@/lib/store";
import { formatRupees } from "@/lib/teamFee";
import type { Refund } from "@/types";
import { btn, field } from "./ui";

const label = "block text-sm font-semibold text-slate-800";

const SendRefund: React.FC<{ refund: Refund }> = ({ refund }) => {
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        setIsBusy(true);
        void askServer({ action: "markRefundSent", refundId: refund.id, reference }).then((answer) => {
          setIsBusy(false);
          setProblem(answer.ok ? "" : answer.error || "");
        });
      }}
    >
      <label className={label}>
        UPI reference of the payment you sent back
        <span className="mt-1.5 flex gap-2">
          <input required inputMode="numeric" value={reference} placeholder="12 digits" onChange={(e) => setReference(e.target.value)} className={field} />
          <button type="submit" disabled={isBusy} className={`${btn.primary} shrink-0 whitespace-nowrap`}>Mark as sent</button>
        </span>
      </label>
      {problem && <Notice tone="bad">{problem}</Notice>}
    </form>
  );
};

/** Money that must go back. The organiser sends it from their own UPI app. */
export const RefundsPanel: React.FC = () => {
  const { refunds, teams, events, currentUser } = useStore();
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState({ teamId: "", rupees: "", reason: "" });
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const own = new Map(getOrganizerEvents(events, currentUser).map((e) => [e.id, e]));
  const paid = teams.filter((t) => own.has(t.eventId) && t.paymentStatus === "verified");
  if (paid.length === 0 && refunds.length === 0) return null;
  const sorted = [...refunds].sort((a, b) => Number(a.status === "sent") - Number(b.status === "sent") || b.requestedAt.localeCompare(a.requestedAt));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Refunds</h2>
        {paid.length > 0 && <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={btn.secondary}>{isOpen ? "Close form" : "Refund a squad"}</button>}
      </div>
      <p className="max-w-[65ch] text-sm text-slate-600">Feztra never holds this money. Send it back from your UPI app, or in Razorpay if they paid there, then write down the payment number, so the squad can check it.</p>
      {isOpen && (
        <form
          className="ws-panel grid gap-4 p-5 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            setIsBusy(true);
            void askServer({ action: "recordRefund", teamId: form.teamId, amountPaise: Math.round(Number(form.rupees) * 100), reason: form.reason }).then((answer) => {
              setIsBusy(false);
              setProblem(answer.ok ? "" : answer.error || "");
              if (!answer.ok) return;
              setForm({ teamId: "", rupees: "", reason: "" });
              setIsOpen(false);
            });
          }}
        >
          <label className={label}>
            Squad
            <select required value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className={`${field} mt-1.5`}>
              <option value="">Choose a squad</option>
              {paid.map((t) => <option key={t.id} value={t.id}>{t.teamName}, {own.get(t.eventId)!.title}</option>)}
            </select>
          </label>
          <label className={label}>
            Amount in rupees
            <input required type="number" min={1} step="0.01" value={form.rupees} onChange={(e) => setForm({ ...form, rupees: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          <label className={`${label} sm:col-span-2`}>
            Reason
            <input required maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          {problem && <div className="sm:col-span-2"><Notice tone="bad">{problem}</Notice></div>}
          <div><button type="submit" disabled={isBusy} className={btn.primary}>Write down the refund</button></div>
        </form>
      )}
      {sorted.length > 0 && (
        <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
          {sorted.map((r) => (
            <li key={r.id} className="px-5 py-4 text-sm">
              <div className="flex flex-wrap justify-between gap-x-6">
                <div className="min-w-0">
                  <p className="font-semibold">{r.teamName}</p>
                  <p className="text-slate-600 [overflow-wrap:anywhere]">{r.reason}</p>
                </div>
                <div className="tabular-nums sm:text-right">
                  <p className="font-semibold">{formatRupees(r.amountPaise)}</p>
                  <p className={r.status === "sent" ? "text-slate-600" : "font-semibold text-amber-800"}>{r.status === "sent" ? `Sent, ${r.reference}` : "Not sent yet"}</p>
                </div>
              </div>
              {r.status === "to_send" && <SendRefund refund={r} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
