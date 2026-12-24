"use client";

import React, { useState } from "react";
import { CalendarPlus, Link2 } from "lucide-react";
import { Ask } from "@/components/organizer/Ask";
import { saveCalendarFile } from "@/lib/calendarFile";
import { isAdmitted, isTeamLocked } from "@/lib/eventStage";
import { askServer, useStore } from "@/lib/store";
import type { Event, RegisteredTeam } from "@/types";
import { Notice, pbtn } from "./ui";

export const inviteUrl = (eventId: string, code: string) =>
  `${window.location.origin}/?view=portal&event=${encodeURIComponent(eventId)}&join=${encodeURIComponent(code)}`;

const same = (a?: string, b?: string) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/** Members, the invite link, leaving and changing the leader. The server checks every step again. */
export const SquadTools: React.FC<{ team: RegisteredTeam; event: Event }> = ({ team, event }) => {
  const { currentParticipant: me, forgetTeam } = useStore();
  const [asking, setAsking] = useState<Omit<React.ComponentProps<typeof Ask>, "onClose"> | null>(null);
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const isActive = !team.cancelledAt && team.admission !== "declined";
  const isLocked = isTeamLocked(event);
  const isLeader = same(me?.email, team.leaderEmail);
  const canChange = isActive && !isLocked;
  const isFull = team.members.length >= event.teamSizeMax;

  const share = async (renew = false) => {
    const answer = team.inviteCode && !renew ? { ok: true, inviteCode: team.inviteCode } : await askServer({ action: "createInvite", teamId: team.id, renew }, true);
    if (!answer.ok) return setMessage({ tone: "bad", text: String((answer as { error?: string }).error || "") });
    const url = inviteUrl(event.id, String(answer.inviteCode));
    try {
      if (navigator.share && !renew) await navigator.share({ title: `Join ${team.teamName}`, url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage({ tone: "good", text: renew ? "A new link was copied. The old one no longer works." : "Invite link copied. Send it to your teammate." });
      }
    } catch {
      setMessage({ tone: "good", text: `Your invite code is ${answer.inviteCode}.` });
    }
  };

  if (!isActive) return null;
  return (
    <section aria-label="Squad members" className="rounded-3xl border border-slate-300 p-4 print:hidden">
      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
      <h3 className="text-lg font-semibold">Members</h3>
      <ul className="mt-1 divide-y divide-slate-200">
        {team.members.map((m) => {
          const isMe = same(m.email, me?.email);
          const leads = m.role === "lead" || same(m.email, team.leaderEmail);
          return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2.5 text-base">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {m.name}
                <span className="text-sm text-slate-600">{leads && " (leader)"}{isMe && " (you)"}</span>
              </span>
              {canChange && !leads && (
                <span className="flex gap-1">
                  {isLeader && m.email && (
                    <button
                      type="button"
                      className="min-h-11 rounded-xl px-3 text-sm font-semibold text-blue-700 hover:bg-slate-100"
                      onClick={() => setAsking({
                        title: `Make ${m.name} the leader?`,
                        text: `${m.name} can then change the squad and the registration. You stay in the squad, but you cannot take this back yourself.`,
                        button: "Change leader",
                        run: () => askServer({ action: "changeLeader", teamId: team.id, memberId: m.id }, true),
                      })}
                    >
                      Make leader
                    </button>
                  )}
                  {(isLeader || isMe) && (
                    <button
                      type="button"
                      className="min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                      onClick={() => setAsking({
                        title: isMe ? `Leave ${team.teamName}?` : `Remove ${m.name}?`,
                        text: isMe ? "You lose this pass. You can come back only with a new invite." : `${m.name} loses the pass of ${team.teamName}.`,
                        button: isMe ? "Leave squad" : "Remove",
                        run: async () => {
                          const answer = await askServer({ action: "removeMember", teamId: team.id, memberId: m.id }, true);
                          if (answer.ok && isMe) forgetTeam(team.id);
                          return answer;
                        },
                      })}
                    >
                      {isMe ? "Leave" : "Remove"}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {message && <div className="mt-2"><Notice tone={message.tone}>{message.text}</Notice></div>}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {canChange && isLeader && !isFull && (
          <button type="button" onClick={() => void share()} className={pbtn.secondary}>
            <Link2 className="h-5 w-5" />
            Invite a teammate
          </button>
        )}
        {isAdmitted(team) && (
          <button type="button" onClick={() => void saveCalendarFile(event)} className={pbtn.secondary}>
            <CalendarPlus className="h-5 w-5" />
            Add to calendar
          </button>
        )}
      </div>
      {canChange && isLeader && team.inviteCode && !isFull && (
        <p className="mt-3 text-sm text-slate-600">
          Invite code <strong className="text-slate-900">{team.inviteCode}</strong>.{" "}
          <button type="button" onClick={() => void share(true)} className="min-h-11 font-semibold text-blue-700">Make a new one</button>
        </p>
      )}
      {!me && canChange && <p className="mt-3 text-sm text-slate-600">Log in with the leader&apos;s email to invite or change members.</p>}
      {isLocked && <p className="mt-3 text-sm text-slate-600">Squads are fixed now that registration has closed.</p>}
      {canChange && isLeader && (
        <button
          type="button"
          className="mt-2 min-h-11 text-sm font-semibold text-rose-700"
          onClick={() => setAsking({
            title: "Cancel your registration?",
            text: `${team.teamName} loses its place in ${event.title}, and the pass stops working.`,
            button: "Cancel registration",
            run: () => askServer({ action: "cancelRegistration", teamId: team.id }, true),
          })}
        >
          Cancel registration
        </button>
      )}
    </section>
  );
};
