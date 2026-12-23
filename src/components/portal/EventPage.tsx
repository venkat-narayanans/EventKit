"use client";

import React, { useState } from "react";
import { ArrowLeft, CalendarDays, IndianRupee, MapPin, Share2, Timer, Users } from "lucide-react";
import { getEventPhases } from "@/lib/store";
import { buildAppUrl, type EventTab } from "@/lib/navigation";
import type { Event, ParticipantAccount, RegisteredTeam } from "@/types";
import { eventState } from "./EventTicket";
import { RegisterPanel } from "./RegisterPanel";
import { StudentCommunityHub } from "./StudentCommunityHub";
import { SubmitPanel } from "./SubmitPanel";
import { feeLabel, formatClock, formatDay, pbtn } from "./ui";

interface EventPageProps {
  event: Event;
  orgName: string;
  squads: RegisteredTeam[];
  participant: Omit<ParticipantAccount, "password"> | null;
  tab: EventTab;
  onTab: (tab: EventTab) => void;
  onBack: () => void;
  onSignIn: () => void;
  onRegistered: (teamId: string) => void;
  onShowPass: (team: RegisteredTeam) => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-slate-200 pt-6">
    <h2 className="mb-3 text-xl font-semibold">{title}</h2>
    {children}
  </section>
);

export const EventPage: React.FC<EventPageProps> = ({
  event,
  orgName,
  squads,
  participant,
  tab,
  onTab,
  onBack,
  onSignIn,
  onRegistered,
  onShowPass,
}) => {
  const [shared, setShared] = useState(false);
  const { label, isClosed, placesLeft } = eventState(event);
  const phases = getEventPhases(event);
  const squad = squads[0];
  const canRegister = !isClosed && placesLeft > 0;

  const share = async () => {
    const url = `${window.location.origin}${buildAppUrl({ view: "portal", eventId: event.id })}`;
    try {
      if (navigator.share) await navigator.share({ title: event.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
      }
    } catch {
      // The person closed the share panel.
    }
  };

  const tabs: Array<{ id: EventTab; label: string }> = [
    { id: "about", label: "Details" },
    { id: "register", label: squad ? "Your squad" : "Register" },
    { id: "submit", label: "Hand in" },
    { id: "help", label: "Help" },
  ];

  const prizes = [
    ["First", event.prizes.first],
    ["Second", event.prizes.second],
    ["Third", event.prizes.third],
  ].filter(([, value]) => value?.trim());

  const facts = [
    {
      icon: CalendarDays,
      label: "When",
      value: `${formatDay(event.startDate)}, ${formatClock(event.startDate)}`,
      note: `Ends ${formatDay(event.endDate)}, ${formatClock(event.endDate)}`,
    },
    { icon: MapPin, label: "Where", value: event.venue },
    {
      icon: Users,
      label: "Squad",
      value: event.teamSizeMax === 1 ? "One person" : event.teamSizeMin === event.teamSizeMax ? `${event.teamSizeMax} people` : `${event.teamSizeMin} to ${event.teamSizeMax} people`,
    },
    { icon: IndianRupee, label: "Entry", value: feeLabel(event) },
    {
      icon: Timer,
      label: isClosed ? "Registration closed" : "Register by",
      value: `${formatDay(event.registrationDeadline)}, ${formatClock(event.registrationDeadline)}`,
      note: isClosed ? undefined : label,
    },
  ];

  const action = squad ? (
    <button type="button" onClick={() => onShowPass(squad)} className={`${pbtn.brand} w-full`}>
      Show pass
    </button>
  ) : (
    <button type="button" disabled={!canRegister} onClick={() => onTab("register")} className={`${pbtn.primary} w-full`}>
      {canRegister ? "Register squad" : label}
    </button>
  );
  const showBar = tab === "about" || tab === "help";

  return (
    <>
      <div className="bg-amber-400 pt-[env(safe-area-inset-top)] print:hidden">
        <div className="mx-auto max-w-5xl px-4 pb-6 pt-2 sm:px-6">
          <div className="-mx-2 flex items-center justify-between">
            <button type="button" onClick={onBack} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-2xl px-2 text-base font-semibold hover:bg-amber-300">
              <ArrowLeft className="h-5 w-5 shrink-0" />
              <span className="truncate">{orgName || "Events"}</span>
            </button>
            <button type="button" onClick={() => void share()} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-2xl px-3 text-base font-semibold hover:bg-amber-300">
              <Share2 className="h-5 w-5" />
              {shared ? "Link copied" : "Share"}
            </button>
          </div>
          <h1 className="type-display mt-4 text-[2.25rem] [overflow-wrap:anywhere] sm:text-5xl">{event.title}</h1>
          <p className="mt-3 max-w-[56ch] text-base">{event.tagline}</p>
        </div>
      </div>

      <nav aria-label="Event" className="sticky top-0 z-30 border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)] print:hidden">
        <div className="mx-auto grid max-w-5xl grid-cols-4 px-2 sm:flex sm:gap-6 sm:px-6">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => onTab(t.id)}
              className={`-mb-px min-h-12 whitespace-nowrap border-b-[3px] px-1 text-[0.9375rem] ${
                tab === t.id ? "border-slate-900 font-semibold" : "border-transparent text-slate-600"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      <div className="mx-auto grid max-w-5xl gap-10 px-4 pb-32 pt-6 sm:px-6 lg:grid-cols-[1fr_20rem] lg:pb-16">
        <div className="min-w-0">
          {tab === "about" && (
            <div className="space-y-6">
              <dl className="space-y-4">
                {facts.map(({ icon: Icon, label: name, value, note }) => (
                  <div key={name} className="grid grid-cols-[1.5rem_1fr] gap-x-3.5">
                    <Icon className="mt-0.5 h-5 w-5 text-blue-600" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-sm text-slate-600">{name}</dt>
                      <dd className="text-base font-semibold [overflow-wrap:anywhere]">
                        {value}
                        {note && <span className="block text-sm font-normal text-slate-600">{note}</span>}
                      </dd>
                    </div>
                  </div>
                ))}
              </dl>
              {event.description && (
                <Section title="About">
                  <p className="max-w-[65ch] whitespace-pre-line text-base text-slate-800">{event.description}</p>
                </Section>
              )}
              {(prizes.length > 0 || event.prizes.pool) && (
                <Section title="Prizes">
                  <dl className="divide-y divide-slate-200">
                    {[...prizes, ["Total", event.prizes.pool]]
                      .filter(([, value]) => value)
                      .map(([place, value]) => (
                        <div key={place} className="flex items-baseline justify-between gap-4 py-2.5 text-base">
                          <dt className="text-slate-600">{place}</dt>
                          <dd className="text-right font-semibold tabular-nums">{value}</dd>
                        </div>
                      ))}
                  </dl>
                </Section>
              )}
              {event.rules?.length > 0 && (
                <Section title="Rules">
                  <ul className="max-w-[65ch] list-disc space-y-2 pl-5 text-base text-slate-800 marker:text-blue-600">
                    {event.rules.map((rule, i) => (
                      <li key={i}>{rule}</li>
                    ))}
                  </ul>
                </Section>
              )}
              {phases.length > 0 && (
                <Section title="What you hand in">
                  <ul className="divide-y divide-slate-200">
                    {phases.map((p) => (
                      <li key={p.id} className="py-2.5 text-base">
                        <span className="font-semibold">{p.title}</span>
                        {p.deadline && <span className="block text-sm text-slate-600">Due {formatDay(p.deadline)}</span>}
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </div>
          )}
          {/* Kept in the page, so a half-filled form survives a look at the details. */}
          <div hidden={tab !== "register"}>
            <RegisterPanel event={event} squads={squads} onRegistered={onRegistered} onShowPass={onShowPass} />
          </div>
          <div hidden={tab !== "submit"}>
            <SubmitPanel
              event={event}
              squads={squads}
              isSignedIn={Boolean(participant)}
              onSignIn={onSignIn}
              onRegister={() => onTab("register")}
            />
          </div>
          {tab === "help" && (
            <StudentCommunityHub
              event={event}
              enrolledTeams={squads}
              isSignedIn={Boolean(participant)}
              onSignIn={onSignIn}
              defaultName={participant?.name}
              defaultEmail={participant?.email}
              defaultCollege={participant?.college}
            />
          )}
        </div>

        <aside className="hidden lg:block print:hidden">
          <div className="sticky top-20 space-y-3 rounded-3xl border border-slate-300 p-5">
            <p className="text-xl font-semibold">{feeLabel(event)}</p>
            <p className="text-base text-slate-600">{squad ? squad.teamName : label}</p>
            {tab === "register" && !squad ? null : action}
          </div>
        </aside>
      </div>

      {showBar && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:hidden print:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-4">
            <p className="min-w-0 shrink-0 text-sm leading-snug">
              <span className="block text-base font-semibold">{squad ? "Registered" : feeLabel(event)}</span>
              <span className="block max-w-[9rem] truncate text-slate-600">{squad ? squad.teamName : label}</span>
            </p>
            <div className="flex-1">{action}</div>
          </div>
        </div>
      )}
    </>
  );
};
