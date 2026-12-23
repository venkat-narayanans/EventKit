"use client";

import React, { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { MATCHMAKING_SKILL_TAGS, MENTOR_TOPIC_TAGS } from "@/lib/matchmaking";
import type { Event, OpenTeamSummary, RegisteredTeam } from "@/types";
import {
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  MessageSquare,
  Send,
  UserPlus,
  Users,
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
    eventAlerts,
  } = useStore();

  // Mentor Ticket Form
  const [ticketTeamId, setTicketTeamId] = useState(enrolledTeams[0]?.id || "");
  const [tableLocation, setTableLocation] = useState("Table A-1");
  const [topicTag, setTopicTag] = useState<string>(MENTOR_TOPIC_TAGS[0]);
  const [description, setDescription] = useState("");
  const [ticketSentToast, setTicketSentToast] = useState(false);

  // Matchmaking Profile Form
  const [soloName, setSoloName] = useState(defaultName);
  const [soloEmail, setSoloEmail] = useState(defaultEmail);
  const [soloCollege, setSoloCollege] = useState(defaultCollege);
  const [selectedSkills, setSelectedSkills] = useState<string[]>(["React / Next.js"]);
  const [soloBio, setSoloBio] = useState("");
  const [lookingForTeam, setLookingForTeam] = useState(true);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [requestToast, setRequestToast] = useState<string | null>(null);

  const activeTicketTeam =
    enrolledTeams.find((t) => t.id === ticketTeamId) || enrolledTeams[0];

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
  const alerts = eventAlerts.filter((a) => a.eventId === event.id);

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
      college: soloCollege || "Campus Participant",
      skills: selectedSkills,
      bio: soloBio || "Ready to build and collaborate.",
      lookingForTeam,
    });
    setRequestToast("Matchmaking profile updated!");
    setTimeout(() => setRequestToast(null), 2500);
  };

  const handleRequestJoin = (team: OpenTeamSummary) => {
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    if (!soloName.trim() || !soloEmail.trim()) {
      setJoinError("Enter your name & email above before sending a join request.");
      return;
    }
    setJoinError(null);
    sendTeamJoinRequest({
      eventId: event.id,
      teamId: team.id,
      teamName: team.teamName,
      applicantName: soloName.trim(),
      applicantEmail: soloEmail.trim(),
      applicantCollege: soloCollege.trim() || "Campus Participant",
      skills: selectedSkills,
      note: soloBio.trim() || "Looking to join your squad!",
    });
    setRequestToast(`Join request sent to ${team.teamName}!`);
    setTimeout(() => setRequestToast(null), 3000);
  };

  return (
    <div className="space-y-6">
      {/* LIVE EVENT ALERTS */}
      {alerts.length > 0 && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 space-y-2">
          <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
            <Bell className="h-3.5 w-3.5 text-blue-600" />
            <span>Live Announcements ({alerts.length})</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {alerts.slice(0, 4).map((al) => (
              <div key={al.id} className="rounded-xl bg-white border border-blue-100 px-3 py-2 text-xs">
                <div className="font-bold text-slate-900">{al.title}</div>
                <div className="text-slate-600">{al.message}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SPONSOR BOUNTIES */}
      {eventBounties.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
          <div className="text-sm font-bold text-[#0B1120] flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-700" />
            <span>Sponsor Bounties &amp; Special Prizes ({eventBounties.length})</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {eventBounties.map((b) => (
              <div key={b.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-blue-700">{b.sponsorName}</span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    {b.prizeAmount}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{b.bountyTitle}</div>
                <p className="text-slate-600">{b.problemStatement}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MENTOR HELPDESK TICKET REQUESTS */}
      <div className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-lg font-extrabold text-blue-950 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-blue-600" />
            <span>Mentor Helpdesk &amp; Table Support</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Stuck on an architecture bug or pitch? Raise a table ticket for a floor mentor to claim.
          </p>
        </div>

        {enrolledTeams.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            Register a squad first under <strong>1. Register Squad</strong> to submit Mentor Helpdesk tickets.
          </div>
        ) : (
          <form onSubmit={handleTicketSubmit} className="space-y-3 text-xs">
            {ticketSentToast && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>Mentor ticket queued! Track live mentor assignment below.</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={activeTicketTeam?.id || ""}
                onChange={(e) => setTicketTeamId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900"
              >
                {enrolledTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Table / Booth (e.g. Table B-12)"
                value={tableLocation}
                onChange={(e) => setTableLocation(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900"
              />
              <select
                value={topicTag}
                onChange={(e) => setTopicTag(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900"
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
                placeholder="Describe what you need mentor help with..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 font-bold text-white hover:bg-blue-700 transition shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Request Mentor</span>
              </button>
            </div>
          </form>
        )}

        {eventTickets.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
            {eventTickets.map((t) => (
              <div key={t.id} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-slate-900">{t.topicTag}</span>{" "}
                  <span className="text-slate-500">&middot; {t.tableLocation}</span>
                  <div className="text-slate-600 truncate">{t.description}</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    t.status === "RESOLVED"
                      ? "bg-emerald-100 text-emerald-700"
                      : t.status === "CLAIMED"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {t.status === "CLAIMED" && t.claimedByMentorName
                    ? `Claimed by ${t.claimedByMentorName}`
                    : t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TEAM FORMATION & MATCHMAKING BOARD */}
      <div className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-6 space-y-5 shadow-sm">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-lg font-extrabold text-blue-950 flex items-center gap-2">
            <Users className="h-4 w-4 text-blue-600" />
            <span>Team Formation &amp; Matchmaking Board</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Solo builders can advertise skills; teams with open slots (max {event.teamSizeMax} members) can accept join requests directly.
          </p>
        </div>

        {requestToast && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
            {requestToast}
          </div>
        )}
        {joinError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
            {joinError}
          </div>
        )}

        {/* Incoming Join Requests for User's Enrolled Teams */}
        {incomingRequests.length > 0 && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5 text-xs">
            <div className="font-bold text-blue-950">
              Incoming Squad Join Requests ({incomingRequests.length})
            </div>
            {incomingRequests.map((req) => (
              <div key={req.id} className="rounded-xl bg-white border border-blue-100 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">
                    {req.applicantName} ({req.applicantCollege})
                  </div>
                  <div className="text-slate-600">
                    Wants to join <strong>{req.teamName}</strong> &middot; {req.skills.join(", ")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const res = respondTeamJoinRequest(req.id, "ACCEPTED");
                      if (!res.ok) setJoinError(res.error || "Could not accept request.");
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => respondTeamJoinRequest(req.id, "DECLINED")}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Solo "Looking for a Team" Toggle Form */}
        <form onSubmit={handleSaveProfile} className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800">Solo Participant Matchmaking Card</span>
            <label className="inline-flex items-center gap-2 font-semibold text-blue-700 cursor-pointer">
              <input
                type="checkbox"
                checked={lookingForTeam}
                onChange={(e) => setLookingForTeam(e.target.checked)}
                className="rounded accent-blue-600"
              />
              <span>Looking for a Team</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Your Name"
              value={soloName}
              onChange={(e) => setSoloName(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900"
            />
            <input
              type="email"
              required
              placeholder="Email Address"
              value={soloEmail}
              onChange={(e) => setSoloEmail(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900"
            />
            <input
              type="text"
              placeholder="College Name"
              value={soloCollege}
              onChange={(e) => setSoloCollege(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900"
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
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                    picked
                      ? "bg-blue-600 text-white border-blue-600"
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
              placeholder="1-line intro (e.g. Full-stack Next.js builder, 3 hackathons won)"
              value={soloBio}
              onChange={(e) => setSoloBio(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#0B1120] px-4 py-2 font-bold text-white hover:bg-blue-700 transition shrink-0"
            >
              {isSignedIn ? "Publish Card" : "Sign In to Publish"}
            </button>
          </div>
        </form>

        {/* Open Squads & Solo Builders Lists */}
        <div className="grid gap-4 sm:grid-cols-2 text-xs">
          <div className="space-y-2">
            <div className="font-bold text-slate-800">
              Squads With Open Slots ({teamsWithOpenSlots.length})
            </div>
            {teamsWithOpenSlots.length === 0 ? (
              <p className="text-slate-400 italic">
                {isSignedIn ? "No open squads yet." : "Sign in to see squads with free places."}
              </p>
            ) : (
              teamsWithOpenSlots.map((tm) => {
                return (
                  <div key={tm.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{tm.teamName}</div>
                      <div className="text-slate-500 tabular-nums">
                        {tm.memberCount} / {event.teamSizeMax} members &middot; {tm.collegeName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRequestJoin(tm)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1.5 font-bold text-blue-700 hover:bg-blue-100 shrink-0"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Request Join</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-2">
            <div className="font-bold text-slate-800">
              Builders Looking for a Team ({eventProfiles.length})
            </div>
            {eventProfiles.length === 0 ? (
              <p className="text-slate-400 italic">No solo builders listed yet.</p>
            ) : (
              eventProfiles.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-200 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{p.name}</span>
                    <span className="text-[11px] text-slate-500">{p.college}</span>
                  </div>
                  <p className="text-slate-600">{p.bio}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {p.skills.map((s) => (
                      <span key={s} className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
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
