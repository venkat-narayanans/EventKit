"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Plus, X } from "lucide-react";
import { useStore, waitForRegistration } from "@/lib/store";
import { isValidEmail } from "@/lib/security";
import { paysOnline } from "@/lib/teamFee";
import type { Event, RegisteredTeam, TeamMember } from "@/types";
import { eventState } from "./EventTicket";
import { owesOnline, PayPanel } from "./PayPanel";
import { PassActions, PassCard } from "./PassCard";
import { Field, Notice, pbtn, pfield } from "./ui";

interface RegisterPanelProps {
  event: Event;
  /** The student's squads for this event, newest first. */
  squads: RegisteredTeam[];
  onRegistered: (teamId: string) => void;
  onShowPass: (team: RegisteredTeam) => void;
}

export const RegisterPanel: React.FC<RegisterPanelProps> = ({ event, squads, onRegistered, onShowPass }) => {
  const { registerTeam, currentParticipant, offlineWorkspaceOps } = useStore();
  const needed = Math.max(0, event.teamSizeMin - 1);
  const [teamName, setTeamName] = useState("");
  const [leaderName, setLeaderName] = useState("");
  const [leaderEmail, setLeaderEmail] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [teammates, setTeammates] = useState(() =>
    Array.from({ length: Math.min(Math.max(1, needed), Math.max(0, event.teamSizeMax - 1)) }, (_, i) => ({
      id: `m${i + 2}`,
      name: "",
      email: "",
    }))
  );
  const [utrNumber, setUtrNumber] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTeamId, setNewTeamId] = useState<string | null>(null);
  const [addingAnother, setAddingAnother] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  useEffect(() => {
    if (!currentParticipant) return;
    setLeaderName((prev) => prev || currentParticipant.name);
    setLeaderEmail((prev) => prev || currentParticipant.email);
    setCollegeName((prev) => prev || currentParticipant.college);
  }, [currentParticipant]);

  const online = paysOnline(event);
  const { isClosed, placesLeft } = eventState(event);
  const update = (id: string, change: { name?: string; email?: string }) =>
    setTeammates((list) => list.map((tm) => (tm.id === id ? { ...tm, ...change } : tm)));

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering || !teamName.trim() || !leaderEmail.trim()) return;
    const named = teammates.filter((tm) => tm.name.trim());
    if (named.some((tm) => tm.email.trim() && !isValidEmail(tm.email.trim()))) {
      setError("One of the teammate emails is not valid.");
      return;
    }
    setError(null);
    setIsRegistering(true);
    const college = collegeName.trim();
    const members: TeamMember[] = [
      { id: "m1", name: leaderName.trim() || "Lead", email: leaderEmail.trim(), college, role: "lead" },
      ...named.map((tm): TeamMember => ({
        id: tm.id,
        name: tm.name.trim(),
        email: tm.email.trim(),
        college,
        role: "member",
      })),
    ];
    const created = registerTeam({
      eventId: event.id,
      participantId: currentParticipant?.id,
      registrationSource: "portal",
      teamName: teamName.trim(),
      leaderName: leaderName.trim() || "Team Lead",
      leaderEmail: leaderEmail.trim(),
      collegeName: college,
      members,
      paymentStatus: event.isPaid ? "pending" : "free",
      utrNumber: event.isPaid && !online ? utrNumber.trim() : undefined,
    });
    const outcome = await waitForRegistration(created.id);
    setIsRegistering(false);
    if (outcome.status === "refused") {
      setError(outcome.error || "The registration was not accepted. Please try again.");
      return;
    }
    setNewTeamId(created.id);
    setAddingAnother(false);
    setTeamName("");
    setUtrNumber("");
    onRegistered(created.id);
  };

  // While a new squad is being sent it is already in the list, but not accepted yet.
  if (squads.length > 0 && !addingAnother && !isRegistering) {
    const squad = squads.find((t) => t.id === newTeamId) || squads[0];
    const others = squads.filter((t) => t.id !== squad.id);
    const isQueued = offlineWorkspaceOps.some((c) => c.action === "registerTeam");
    const owes = owesOnline(squad, event);
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-semibold">
            {owes ? "One step left" : newTeamId === squad.id ? "Your squad is registered" : "Your squad"}
          </h2>
          {!owes && (
            <p className="mt-1 text-base text-slate-600">Show this pass at the gate. One scan checks in the whole squad.</p>
          )}
        </div>
        {squad.paymentStatus === "pending" && !owes && (
          <Notice>The organiser still has to confirm your payment. The pass works at the gate after that.</Notice>
        )}
        {isQueued && (
          <Notice>Saved on this phone. It is sent to the organiser when you are back online.</Notice>
        )}
        {owes ? (
          !isQueued && <PayPanel key={squad.id} team={squad} event={event} startNow={newTeamId === squad.id} />
        ) : (
          <>
            <PassCard team={squad} event={event} />
            <PassActions team={squad} />
            <button type="button" onClick={() => onShowPass(squad)} className={`${pbtn.brand} w-full print:hidden`}>
              Full screen
            </button>
          </>
        )}
        {others.map((t) => (
          <button key={t.id} type="button" onClick={() => onShowPass(t)} className={`${pbtn.secondary} w-full print:hidden`}>
            Show pass for {t.teamName}
          </button>
        ))}
        {!isClosed && (
          <button
            type="button"
            onClick={() => setAddingAnother(true)}
            className="min-h-11 w-full text-sm font-semibold text-blue-700 print:hidden"
          >
            Register another squad
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleRegister} className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Register your squad</h2>
        <p className="mt-1 text-base text-slate-600">
          {event.teamSizeMax === 1
            ? "This event is for one person."
            : event.teamSizeMin === event.teamSizeMax
            ? `${event.teamSizeMax} people, you included.`
            : `${event.teamSizeMin} to ${event.teamSizeMax} people, you included.`}
        </p>
      </div>

      <Field label="Squad name">
        <input type="text" required placeholder="Team Kaveri" value={teamName} onChange={(e) => setTeamName(e.target.value)} className={pfield} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name">
          <input type="text" required autoComplete="name" placeholder="Your name" value={leaderName} onChange={(e) => setLeaderName(e.target.value)} className={pfield} />
        </Field>
        <Field label="Your email">
          <input type="email" required autoComplete="email" placeholder="lead@college.edu" value={leaderEmail} onChange={(e) => setLeaderEmail(e.target.value)} className={pfield} />
        </Field>
      </div>
      <Field label="Your college">
        <input type="text" required autoComplete="organization" value={collegeName} onChange={(e) => setCollegeName(e.target.value)} className={pfield} />
      </Field>

      {event.teamSizeMax > 1 && (
        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">Teammates</legend>
          {teammates.map((tm, idx) => (
            <div key={tm.id} className="relative rounded-3xl border border-slate-200 bg-slate-50 p-3 pt-2.5">
              <p className="text-sm font-semibold text-slate-800">
                Person {idx + 2}
                {idx >= needed && <span className="font-normal text-slate-600"> (optional)</span>}
              </p>
              <div className="grid gap-x-3 sm:grid-cols-2">
                <input
                  type="text"
                  required={idx < needed}
                  aria-label={`Teammate ${idx + 2} name`}
                  placeholder="Name"
                  value={tm.name}
                  onChange={(e) => update(tm.id, { name: e.target.value })}
                  className={pfield}
                />
                <input
                  type="email"
                  aria-label={`Teammate ${idx + 2} email`}
                  placeholder="Email, so they see the pass too"
                  value={tm.email}
                  onChange={(e) => update(tm.id, { email: e.target.value })}
                  className={pfield}
                />
              </div>
              {idx >= needed && (
                <button
                  type="button"
                  aria-label={`Remove teammate ${idx + 2}`}
                  onClick={() => setTeammates((list) => list.filter((x) => x.id !== tm.id))}
                  className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {teammates.length < event.teamSizeMax - 1 && (
            <button
              type="button"
              onClick={() => setTeammates((list) => [...list, { id: `m-${Date.now()}`, name: "", email: "" }])}
              className={`${pbtn.secondary} w-full`}
            >
              <Plus className="h-5 w-5" />
              Add a teammate
            </button>
          )}
        </fieldset>
      )}

      {online && (
        <p className="rounded-3xl border border-slate-300 p-4 text-base">
          <span className="block text-lg font-semibold">Entry fee ₹{event.ticketPrice}</span>
          The same price for UPI and cards. You pay on the next screen.
        </p>
      )}

      {event.isPaid && !online && (
        <fieldset className="space-y-4 rounded-3xl border border-slate-300 p-4">
          <legend className="px-1 text-lg font-semibold">Pay ₹{event.ticketPrice}</legend>
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-base">
              <span className="block text-sm text-slate-600">UPI ID</span>
              <span className="font-semibold [overflow-wrap:anywhere]">{event.upiId || "Ask the organiser for the UPI ID"}</span>
            </p>
            {event.upiId && (
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(event.upiId || "")
                    .then(() => setCopiedUpi(true))
                    .catch(() => {})
                }
                className={`${pbtn.secondary} shrink-0 !px-4 text-sm`}
              >
                {copiedUpi ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedUpi ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <Field label="Reference number from your UPI app">
            <input
              type="text"
              required
              minLength={6}
              inputMode="numeric"
              placeholder="432190887123"
              value={utrNumber}
              onChange={(e) => setUtrNumber(e.target.value)}
              className={`${pfield} tabular-nums`}
            />
          </Field>
        </fieldset>
      )}

      {error && <Notice tone="bad">{error}</Notice>}

      <button type="submit" disabled={isRegistering || isClosed || placesLeft === 0} className={`${pbtn.primary} w-full`}>
        {isClosed
          ? "Registration is closed"
          : placesLeft === 0
          ? "No places left"
          : isRegistering
          ? "Registering"
          : online
          ? `Continue to pay ₹${event.ticketPrice}`
          : "Register and get pass"}
      </button>
      {addingAnother && (
        <button type="button" onClick={() => setAddingAnother(false)} className="min-h-11 w-full text-sm font-semibold text-blue-700">
          Back to my pass
        </button>
      )}
    </form>
  );
};
