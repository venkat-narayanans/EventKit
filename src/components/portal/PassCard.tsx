"use client";

import React, { useState } from "react";
import { Check, Copy, Printer } from "lucide-react";
import { PassTear } from "@/components/PassTear";
import { QrMatrix } from "@/components/QrMatrix";
import { buildTicketQrPayload } from "@/lib/qr";
import type { Event, RegisteredTeam } from "@/types";
import { ADMISSION_LABELS, admissionOf, isAdmitted } from "@/lib/eventStage";
import { mayEnter, owesFee } from "@/lib/teamFee";
import { PayPanel } from "./PayPanel";
import { Sheet } from "./Sheet";
import { formatDay, pbtn } from "./ui";

export const ADMISSION_TEXT: Record<string, string> = {
  waiting: "The organiser looks at every squad. Your entry QR appears here when they approve yours.",
  waitlisted: "The event is full. Your entry QR appears here if a place becomes free.",
  declined: "The organiser could not give your squad a place.",
  cancelled: "This registration was cancelled, so there is no entry QR.",
};

/** The pass a squad shows at the gate. */
export const PassCard: React.FC<{ team: RegisteredTeam; event?: Event }> = ({ team, event }) => (
  <article className="overflow-hidden rounded-3xl border border-slate-300 bg-white text-slate-900">
    <div className="flex items-center justify-between gap-3 bg-amber-400 px-5 py-3">
      <span className="text-sm font-semibold">Feztra admit pass</span>
      <span className="text-sm font-semibold">
        {!isAdmitted(team) ? ADMISSION_LABELS[admissionOf(team)] : team.paymentStatus === "pending" ? "Payment pending" : team.checkedIn ? "Checked in" : "Ready to scan"}
      </span>
    </div>
    <div className="flex flex-col items-center gap-3 px-5 pb-5 pt-6 text-center">
      {mayEnter(team) ? (
        <QrMatrix
          value={buildTicketQrPayload(team.eventId, team.id, team.ticketId)}
          size={216}
          fgColor="#132126"
          ariaLabel={`QR pass for ${team.teamName}`}
        />
      ) : (
        <p className="max-w-[17rem] py-6 text-base text-slate-700">
          {isAdmitted(team)
            ? "Your entry QR appears here when the payment is confirmed. Keep this number to find your squad again."
            : ADMISSION_TEXT[admissionOf(team)]}
        </p>
      )}
      <p className="break-all text-lg font-semibold tabular-nums">{team.ticketId}</p>
    </div>
    <PassTear page="border border-slate-300 bg-slate-50" />
    <div className="px-5 py-5">
      <h3 className="text-2xl font-semibold leading-tight [overflow-wrap:anywhere]">{team.teamName}</h3>
      {event && (
        <p className="mt-1 text-base text-slate-700">
          {event.title}
          <span className="block text-sm text-slate-600">
            {formatDay(event.startDate)}, {event.venue}
          </span>
        </p>
      )}
      <p className="mt-3 text-sm text-slate-600">
        {team.leaderName}, {team.collegeName}
      </p>
    </div>
  </article>
);

export const PassActions: React.FC<{ team: RegisteredTeam }> = ({ team }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(team.ticketId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The number is on the pass, so it can still be read out.
    }
  };
  return (
    <div className="grid grid-cols-2 gap-3 print:hidden">
      <button type="button" onClick={() => void copy()} className={`${pbtn.secondary} !px-3 text-sm`}>
        {copied ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
        {copied ? "Copied" : "Copy number"}
      </button>
      {mayEnter(team) && (
        <button type="button" onClick={() => window.print()} className={`${pbtn.secondary} !px-3 text-sm`}>
          <Printer className="h-4 w-4" />
          Print or save
        </button>
      )}
    </div>
  );
};

export const PassSheet: React.FC<{ team: RegisteredTeam; event?: Event; onClose: () => void }> = ({ team, event, onClose }) => (
  <Sheet title="Your pass" onClose={onClose}>
    <div className="space-y-4">
      <PayPanel team={team} event={event} />
      <PassCard team={team} event={event} />
      <p className="text-center text-sm text-slate-600 print:hidden">
        {owesFee(team, event)
          ? "The pass works at the gate once the fee is paid."
          : !isAdmitted(team)
          ? ""
          : team.paymentStatus === "pending"
          ? "The pass works at the gate after the organiser confirms your payment."
          : "One scan checks in the whole squad."}
      </p>
      <PassActions team={team} />
    </div>
  </Sheet>
);
