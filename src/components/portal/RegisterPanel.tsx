"use client";

import React, { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { ADMISSION_LABELS, admissionOf, isAdmitted, whyClosed } from "@/lib/eventStage";
import { askServer, useStore, waitForRegistration } from "@/lib/store";
import { isValidEmail } from "@/lib/security";
import { mayEnter, owesFee, paysOnline } from "@/lib/teamFee";
import type { Event, RegisteredTeam, TeamMember } from "@/types";
import { eventState } from "./EventTicket";
import { PayPanel } from "./PayPanel";
import { ADMISSION_TEXT, PassActions, PassCard } from "./PassCard";
import { SquadTools } from "./SquadTools";
import { Field, Notice, pbtn, pfield } from "./ui";

interface RegisterPanelProps {
  event: Event;
  /** The student's squads for this event, newest first. */
  squads: RegisteredTeam[];
  onRegistered: (teamId: string) => void;
  onShowPass: (team: RegisteredTeam) => void;
  /** Opens the form for an invite code. */
  onJoin?: () => void;
}

export const RegisterPanel: React.FC<RegisterPanelProps> = ({ event, squads, onRegistered, onShowPass, onJoin }) => {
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
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [trackId, setTrackId] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; price: number; eventFee: number } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [newTeamId, setNewTeamId] = useState<string | null>(null);
  const [addingAnother, setAddingAnother] = useState(false);

  useEffect(() => {
    if (!currentParticipant) return;
    setLeaderName((prev) => prev || currentParticipant.name);
    setLeaderEmail((prev) => prev || currentParticipant.email);
    setCollegeName((prev) => prev || currentParticipant.college);
  }, [currentParticipant]);

  const { isClosed, placesLeft, canWait, canRegister } = eventState(event);
  const base = paysOnline(event) ? event.feeReceives || event.ticketPrice : event.ticketPrice;
  const price = coupon && coupon.eventFee === base ? coupon.price : event.ticketPrice;
  const paysNow = event.isPaid && !event.needsApproval && !canWait && price > 0;

  const checkCoupon = async () => {
    if (!couponCode.trim()) return;
    const answer = await askServer({ action: "checkCoupon", eventId: event.id, couponCode }, true);
    setCoupon(answer.ok ? { code: couponCode.trim().toUpperCase(), price: Number(answer.price), eventFee: base } : null);
    setCouponError(answer.ok ? null : answer.error || "This coupon does not work.");
  };
  const update = (id: string, change: { name?: string; email?: string }) =>
    setTeammates((list) => list.map((tm) => (tm.id === id ? { ...tm, ...change } : tm)));

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering || !teamName.trim() || !leaderEmail.trim()) return;
    if (teammates.some((tm) => tm.email.trim() && !tm.name.trim())) {
      setError("One of your teammates has an email but no name. Add the name, or empty the email.");
      return;
    }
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
      ...(Object.keys(answers).length > 0 ? { answers } : {}),
      ...(trackId ? { trackId } : {}),
      ...(coupon ? { couponCode: coupon.code } : {}),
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
    onRegistered(created.id);
  };

  // While a new squad is being sent it is already in the list, but not accepted yet.
  if (squads.length > 0 && !addingAnother && !isRegistering) {
    const squad = squads.find((t) => t.id === newTeamId) || squads.find((t) => !t.cancelledAt) || squads[0];
    const others = squads.filter((t) => t.id !== squad.id);
    const isQueued = offlineWorkspaceOps.some((c) => c.action === "registerTeam");
    const owes = owesFee(squad, event);
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-semibold">
            {!isAdmitted(squad) ? ADMISSION_LABELS[admissionOf(squad)] : owes ? "One step left" : newTeamId === squad.id ? "Your squad is registered" : "Your squad"}
          </h2>
          {!owes && (
            <p className="mt-1 text-base text-slate-600">
              {!isAdmitted(squad)
                ? ADMISSION_TEXT[admissionOf(squad)]
                : squad.paymentCheck
                ? "There is a problem with your payment. You get your entry QR when it is solved."
                : squad.paymentStatus === "pending"
                ? "Your place is kept. You get your entry QR when the payment is confirmed."
                : "Show this pass at the gate. One scan checks in the whole squad."}
            </p>
          )}
        </div>
        {!owes && isAdmitted(squad) && <PayPanel key={squad.id} team={squad} event={event} />}
        {isQueued && (
          <Notice>Saved on this phone. It is sent to the organiser when you are back online.</Notice>
        )}
        {owes ? (
          !isQueued && <PayPanel key={squad.id} team={squad} event={event} startNow={newTeamId === squad.id} />
        ) : (
          <>
            <PassCard team={squad} event={event} />
            <PassActions team={squad} />
            {mayEnter(squad) && (
              <button type="button" onClick={() => onShowPass(squad)} className={`${pbtn.brand} w-full print:hidden`}>
                Full screen
              </button>
            )}
          </>
        )}
        {!isQueued && <SquadTools team={squad} event={event} />}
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
        <h2 className="text-2xl font-semibold">{canWait ? "Join the waitlist" : "Register your squad"}</h2>
        <p className="mt-1 text-base text-slate-600">
          {event.teamSizeMax === 1
            ? "This event is for one person."
            : event.teamSizeMin === event.teamSizeMax
            ? `${event.teamSizeMax} people, you included.`
            : `${event.teamSizeMin} to ${event.teamSizeMax} people, you included.`}
        </p>
        {onJoin && event.teamSizeMax > 1 && (
          <button type="button" onClick={onJoin} className="min-h-11 text-base font-semibold text-blue-700">
            Join a squad with a code
          </button>
        )}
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

      {Boolean(event.tracks?.length) && (
        <Field label="Track">
          <select required value={trackId} onChange={(e) => setTrackId(e.target.value)} className={pfield}>
            <option value="">Choose a track</option>
            {event.tracks!.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      )}
      {(event.questions || []).map((q) => {
        const props = {
          required: Boolean(q.required),
          value: answers[q.id] || "",
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAnswers((a) => ({ ...a, [q.id]: e.target.value })),
          className: pfield,
        };
        return (
          <Field key={q.id} label={q.required ? q.label : `${q.label} (optional)`}>
            {q.kind === "text" ? (
              <input type="text" maxLength={500} {...props} />
            ) : (
              <select {...props}>
                <option value="">Choose</option>
                {(q.kind === "yes_no" ? ["Yes", "No"] : q.options || []).map((o) => <option key={o}>{o}</option>)}
              </select>
            )}
          </Field>
        );
      })}

      {event.isPaid && (
        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label="Coupon (optional)">
                <input
                  type="text" autoComplete="off" autoCapitalize="characters" value={couponCode}
                  onChange={(e) => { setCouponCode(e.target.value); setCoupon(null); setCouponError(null); }}
                  className={pfield}
                />
              </Field>
            </div>
            <button type="button" disabled={!couponCode.trim()} onClick={() => void checkCoupon()} className={pbtn.secondary}>Use</button>
          </div>
          {coupon && <Notice tone="good">{coupon.code} works. You pay ₹{coupon.price} instead of ₹{event.ticketPrice}.</Notice>}
          {couponError && <Notice tone="bad">{couponError}</Notice>}
        </div>
      )}
      {event.isPaid && (
        <p className="rounded-3xl border border-slate-300 p-4 text-base">
          <span className="block text-lg font-semibold">Entry fee ₹{price}</span>
          {event.needsApproval || canWait ? "You pay only after your squad gets a place." : price === 0 ? "Nothing to pay." : paysOnline(event) ? "The same price for UPI and cards. You pay on the next screen." : "You pay with a UPI app on the next screen."}
        </p>
      )}

      <p className="text-base text-slate-600">
        The organiser sees what you enter here. If you are under 18, ask a parent or guardian before you register.
      </p>
      {error && <Notice tone="bad">{error}</Notice>}

      <button type="submit" disabled={isRegistering || !canRegister} className={`${pbtn.primary} w-full`}>
        {isClosed
          ? whyClosed(event) || "Registration is closed"
          : canWait
          ? "Join the waitlist"
          : placesLeft === 0
          ? "No places left"
          : isRegistering
          ? "Registering"
          : event.needsApproval
          ? "Ask for a place"
          : paysNow
          ? `Continue to pay ₹${price}`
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
