"use client";

import React, { useEffect, useMemo, useState } from "react";
import { isAdmitted } from "@/lib/eventStage";
import { useStore } from "@/lib/store";
import { MATCHMAKING_SKILL_TAGS, MENTOR_TOPIC_TAGS } from "@/lib/matchmaking";
import type { Event, OpenTeamSummary, RegisteredTeam } from "@/types";
import {
  Building2,
  CheckCircle2,
  Send,
  UserPlus,
} from "lucide-react";

interface StudentCommunityHubProps {
  event: Event;
  enrolledTeams: RegisteredTeam[];
  isSignedIn: boolean;
  onSignIn: () => void;
  defaultName?: string;
  defaultEmail?: string;
  defaultCollege?: string;
}

export const StudentCommunityHub: React.FC<StudentCommunityHubProps> = ({
  event,
  enrolledTeams,
  isSignedIn,
  onSignIn,
  defaultName = "",
  defaultEmail = "",
  defaultCollege = "",
}) => {
  const {
    openTeams,
    mentorTickets,
    createMentorTicket,
    matchmakingProfiles,
    teamJoinRequests,
    upsertMatchmakingProfile,
    sendTeamJoinRequest,
    respondTeamJoinRequest,
    sponsorBounties,
  } = useStore();

  // Mentor Ticket Form
  const [ticketTeamId, setTicketTeamId] = useState(enrolledTeams[0]?.id || "");
  const [tableLocation, setTableLocation] = useState("");
  const [topicTag, setTopicTag] = useState<string>(MENTOR_TOPIC_TAGS[0]);
  const [description, setDescription] = useState("");
  const [ticketSentToast, setTicketSentToast] = useState(false);

  // Matchmaking Profile Form
  const [soloName, setSoloName] = useState(defaultName);
  const [soloEmail, setSoloEmail] = useState(defaultEmail);
  const [soloCollege, setSoloCollege] = useState(defaultCollege);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [soloBio, setSoloBio] = useState("");
  const [lookingForTeam, setLookingForTeam] = useState(true);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [requestToast, setRequestToast] = useState<string | null>(null);

  // Someone who logs in while this page is open finds their card filled in.
  useEffect(() => {
    setSoloName((v) => v || defaultName);
    setSoloEmail((v) => v || defaultEmail);
    setSoloCollege((v) => v || defaultCollege);
  }, [defaultName, defaultEmail, defaultCollege]);

  // Only squads with a place can ask a mentor or take someone in.
  const placedTeams = enrolledTeams.filter(isAdmitted);
  const activeTicketTeam = placedTeams.find((t) => t.id === ticketTeamId) || placedTeams[0];

  const eventTickets = useMemo(() => {
    const teamIds = new Set(enrolledTeams.map((t) => t.id));
    return mentorTickets.filter(
      (t) => t.eventId === event.id && teamIds.has(t.teamId)
    );
  }, [mentorTickets, event.id, enrolledTeams]);

  const eventProfiles = useMemo(
    () =>
      matchmakingProfiles.filter(
        (p) => p.eventId === event.id && p.lookingForTeam
      ),
    [matchmakingProfiles, event.id]
  );

  const teamsWithOpenSlots = useMemo(() => {
    const myIds = new Set(enrolledTeams.map((t) => t.id));
    return openTeams.filter((t) => t.eventId === event.id && !myIds.has(t.id));
  }, [openTeams, event.id, enrolledTeams]);

  const incomingRequests = useMemo(() => {
    const myIds = new Set(enrolledTeams.map((t) => t.id));
    return teamJoinRequests.filter(
      (r) => r.eventId === event.id && myIds.has(r.teamId) && r.status === "PENDING"
    );
  }, [teamJoinRequests, event.id, enrolledTeams]);

  const eventBounties = sponsorBounties.filter((b) => b.eventId === event.id);

  const handleTicketSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicketTeam || !description.trim()) return;
    createMentorTicket({
      eventId: event.id,
      teamId: activeTicketTeam.id,
      teamName: activeTicketTeam.teamName,
      tableLocation,
      topicTag,
      description,
    });
    setDescription("");
    setTicketSentToast(true);
    setTimeout(() => setTicketSentToast(false), 3000);
  };

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    if (!soloName.trim() || !soloEmail.trim()) return;
    upsertMatchmakingProfile({
      eventId: event.id,
      name: soloName,
      email: soloEmail,
      college: soloCollege.trim(),
      skills: selectedSkills,
      bio: soloBio || "",
      lookingForTeam,
    });
    setRequestToast("Your card is up to date.");
    setTimeout(() => setRequestToast(null), 2500);
  };

  const handleRequestJoin = (team: OpenTeamSummary) => {
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    if (!soloName.trim() || !soloEmail.trim()) {
      setJoinError("Add your name and email to your card first.");
      return;
    }
    setJoinError(null);
    sendTeamJoinRequest({
      eventId: event.id,
      teamId: team.id,
      teamName: team.teamName,
      applicantName: soloName.trim(),
      applicantEmail: soloEmail.trim(),
      applicantCollege: soloCollege.trim(),
      skills: selectedSkills,
      note: soloBio.trim() || "",
    });
    setRequestToast(`Request sent to ${team.teamName}.`);
    setTimeout(() => setRequestToast(null), 3000);
  };

  return (
    <div className="space-y-6">
      {/* SPONSOR BOUNTIES */}
      {eventBounties.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
          <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-700" />
            <span>Sponsor prizes ({eventBounties.length})</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {eventBounties.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-blue-700">{b.sponsorName}</span>
                  {b.prizeAmount && (
                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-sm font-semibold text-emerald-700">
                      {b.prizeAmount}
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-slate-900">{b.bountyTitle}</div>
                <p className="text-slate-600">{b.problemStatement}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MENTOR HELPDESK TICKET REQUESTS */}
      <div className="space-y-4">
        <div className="">
          <h3 className="text-2xl font-semibold text-slate-900 flex items-center gap-2">
            <span>Ask a mentor</span>
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Say where you are sitting and a mentor will come to you.
          </p>
        </div>

        {placedTeams.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Register your squad first, then you can ask a mentor.
          </div>
        ) : (
          <form onSubmit={handleTicketSubmit} className="space-y-3 text-sm">
            {ticketSentToast && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>Request sent.</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={activeTicketTeam?.id || ""}
                onChange={(e) => setTicketTeamId(e.target.value)}
                className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
              >
                {placedTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Your table, such as B-12"
                value={tableLocation}
                onChange={(e) => setTableLocation(e.target.value)}
                className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
              />
              <select
                value={topicTag}
                onChange={(e) => setTopicTag(e.target.value)}
                className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
              >
                {MENTOR_TOPIC_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                required
                placeholder="What are you stuck on?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="flex-1 min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 min-h-12 rounded-2xl bg-slate-900 px-5 text-base font-semibold text-white hover:bg-slate-700 transition shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Ask for a mentor</span>
              </button>
            </div>
          </form>
        )}

        {eventTickets.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100 text-sm">
            {eventTickets.map((t) => (
              <div key={t.id} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-slate-900">{t.topicTag}</span>{" "}
                  <span className="text-slate-600">{t.tableLocation}</span>
                  <div className="text-slate-600 truncate">{t.description}</div>
                </div>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-sm font-bold ${
                    t.status === "RESOLVED"
                      ? "bg-emerald-100 text-emerald-700"
                      : t.status === "CLAIMED"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {t.status === "CLAIMED" && t.claimedByMentorName
                    ? `${t.claimedByMentorName} is coming`
                    : { OPEN: "Waiting", CLAIMED: "Mentor coming", RESOLVED: "Done" }[t.status]}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TEAM FORMATION & MATCHMAKING BOARD */}
      <div className="space-y-4 border-t border-slate-200 pt-6">
        <div className="">
          <h3 className="text-2xl font-semibold text-slate-900 flex items-center gap-2">
            <span>Find a squad</span>
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Tell others what you can do, or join a squad with space (up to {event.teamSizeMax} members).
          </p>
        </div>

        {requestToast && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800">
            {requestToast}
          </div>
        )}
        {joinError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-800">
            {joinError}
          </div>
        )}

        {/* Incoming Join Requests for User's Enrolled Teams */}
        {incomingRequests.length > 0 && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5 text-sm">
            <div className="font-bold text-slate-900">
              Requests to join ({incomingRequests.length})
            </div>
            {incomingRequests.map((req) => (
              <div key={req.id} className="rounded-xl bg-white border border-blue-100 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">
                    {req.applicantName}{req.applicantCollege && ` (${req.applicantCollege})`}
                  </div>
                  <div className="text-slate-600">
                    Wants to join <strong>{req.teamName}</strong>. {req.skills.length > 0 && `Skills: ${req.skills.join(", ")}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const res = respondTeamJoinRequest(req.id, "ACCEPTED");
                      if (!res.ok) setJoinError(res.error || "Could not accept request.");
                    }}
                    className="rounded-lg bg-emerald-600 min-h-11 px-4 font-semibold text-white hover:bg-emerald-700"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => respondTeamJoinRequest(req.id, "DECLINED")}
                    className="rounded-lg border border-slate-200 min-h-11 px-4 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Solo "Looking for a squad" Toggle Form */}
        <form onSubmit={handleSaveProfile} className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800">Your card</span>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={lookingForTeam}
                onChange={(e) => setLookingForTeam(e.target.checked)}
                className="h-5 w-5 accent-blue-600"
              />
              <span>Looking for a squad</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Your name"
              value={soloName}
              onChange={(e) => setSoloName(e.target.value)}
              className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
            />
            <input
              type="email"
              required
              placeholder="Email"
              value={soloEmail}
              onChange={(e) => setSoloEmail(e.target.value)}
              className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
            />
            <input
              type="text"
              placeholder="College"
              value={soloCollege}
              onChange={(e) => setSoloCollege(e.target.value)}
              className="min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MATCHMAKING_SKILL_TAGS.map((skill) => {
              const picked = selectedSkills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() => toggleSkill(skill)}
                  className={`min-h-11 rounded-2xl border px-3.5 text-sm font-semibold transition ${
                    picked
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "bg-white text-slate-600 border-slate-200 hover:border-blue-300"
                  }`}
                >
                  {skill}
                </button>
              );
            })}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="One line about you"
              value={soloBio}
              onChange={(e) => setSoloBio(e.target.value)}
              className="flex-1 min-h-12 rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="min-h-12 rounded-2xl bg-slate-900 px-5 text-base font-semibold text-white hover:bg-slate-700 transition shrink-0"
            >
              {isSignedIn ? "Publish" : "Sign in to publish"}
            </button>
          </div>
        </form>

        {/* Open Squads & Solo Builders Lists */}
        <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
            <div className="font-bold text-slate-800">
              Squads with space ({teamsWithOpenSlots.length})
            </div>
            {teamsWithOpenSlots.length === 0 ? (
              <p className="text-slate-600">
                {isSignedIn ? "No open squads yet." : "Sign in to see squads with free places."}
              </p>
            ) : (
              teamsWithOpenSlots.map((tm) => {
                return (
                  <div key={tm.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{tm.teamName}</div>
                      <div className="text-slate-600 tabular-nums">
                        {tm.memberCount} / {event.teamSizeMax} members, {tm.collegeName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRequestJoin(tm)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 border border-blue-200 min-h-11 px-3 font-semibold text-blue-700 hover:bg-blue-100 shrink-0"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Ask to join</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
            <div className="font-bold text-slate-800">
              Students looking for a squad ({eventProfiles.length})
            </div>
            {eventProfiles.length === 0 ? (
              <p className="text-slate-600">Nobody yet.</p>
            ) : (
              eventProfiles.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-200 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{p.name}</span>
                    <span className="text-sm text-slate-600">{p.college}</span>
                  </div>
                  <p className="text-slate-600">{p.bio}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {p.skills.map((s) => (
                      <span key={s} className="rounded-md bg-blue-50 px-2 py-0.5 text-sm font-semibold text-blue-700">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
