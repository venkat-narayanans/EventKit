"use client";

import React, { useMemo, useState } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { computeMentorQueueMetrics, MENTOR_TOPIC_TAGS } from "@/lib/matchmaking";
import type { MentorTicketStatus } from "@/types";
import {
  CheckCircle2,
  Clock,
  Hand,
  MapPin,
  MessageSquare,
} from "lucide-react";

export const MentorQueueManager: React.FC = () => {
  const {
    events,
    selectedEventId,
    currentUser,
    mentorTickets,
    claimMentorTicket,
    resolveMentorTicket,
  } = useStore();

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];

  const [statusFilter, setStatusFilter] = useState<"ALL" | MentorTicketStatus>("ALL");
  const [tagFilter, setTagFilter] = useState<string>("ALL");

  const eventTickets = useMemo(() => {
    if (!currentEvent) return [];
    return mentorTickets.filter((t) => t.eventId === currentEvent.id);
  }, [mentorTickets, currentEvent]);

  const metrics = useMemo(() => computeMentorQueueMetrics(eventTickets), [eventTickets]);

  const filteredTickets = useMemo(() => {
    return eventTickets.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (tagFilter !== "ALL" && t.topicTag !== tagFilter) return false;
      return true;
    });
  }, [eventTickets, statusFilter, tagFilter]);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No Active Event Selected"
        description="Create an event first so participating squads can submit Mentor Helpdesk requests."
      />
    );
  }

  return (
    <div className="space-y-6 py-4 sm:py-5">
      <div className="border-b border-slate-200/80 pb-4 space-y-1">
        <div className="text-xs font-semibold text-blue-700">
          Floor Support &middot; {currentEvent.title}
        </div>
        <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1120] flex items-center gap-2.5">
          <span className="h-8 w-8 rounded-lg bg-[#0B1120] text-white inline-flex items-center justify-center shrink-0">
            <MessageSquare className="h-4 w-4" />
          </span>
          <span>Mentor Helpdesk Queue</span>
        </h2>
        <p className="text-xs text-slate-500">
          Track live team support requests by table location &amp; topic tag, claim tickets, and log resolution times.
        </p>
      </div>

      {/* Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Open queue</div>
          <div className="text-2xl font-extrabold text-amber-600 tabular-nums mt-0.5">
            {metrics.openCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Claimed in progress</div>
          <div className="text-2xl font-extrabold text-blue-700 tabular-nums mt-0.5">
            {metrics.claimedCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Resolved tickets</div>
          <div className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5">
            {metrics.resolvedCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Avg resolution</div>
          <div className="text-2xl font-extrabold text-[#0B1120] tabular-nums mt-0.5">
            {metrics.avgResolutionMinutes}
            <span className="text-xs font-medium text-slate-400 ml-1">min</span>
          </div>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs text-xs">
        <div className="flex flex-wrap gap-1.5 font-semibold">
          {(["ALL", "OPEN", "CLAIMED", "RESOLVED"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-lg px-3 py-1.5 transition ${
                statusFilter === status
                  ? "bg-[#0B1120] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {status === "ALL" ? `All (${eventTickets.length})` : status}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter mentor tickets by topic tag"
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">All Topic Tags</option>
          {MENTOR_TOPIC_TAGS.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
      </div>

      {/* Tickets List */}
      {filteredTickets.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-2 shadow-xs">
          <MessageSquare className="h-8 w-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-[#0B1120]">No Mentor Tickets Matching Filter</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Squads enrolled in {currentEvent.title} can raise table helpdesk requests directly from the Student Portal.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-1 md:grid-cols-2">
          {filteredTickets.map((ticket) => (
            <div
              key={ticket.id}
              className={`rounded-xl border p-4 bg-white shadow-xs flex flex-col justify-between gap-3 ${
                ticket.status === "RESOLVED"
                  ? "border-emerald-200 bg-emerald-50/20"
                  : ticket.status === "CLAIMED"
                  ? "border-blue-200 bg-blue-50/20"
                  : "border-amber-200 bg-amber-50/20"
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                    {ticket.topicTag}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      ticket.status === "RESOLVED"
                        ? "bg-emerald-100 text-emerald-800"
                        : ticket.status === "CLAIMED"
                        ? "bg-blue-100 text-blue-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {ticket.status}
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-bold text-[#0B1120]">{ticket.teamName}</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    {ticket.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                    <MapPin className="h-3.5 w-3.5 text-blue-600" />
                    {ticket.tableLocation}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3 w-3" />
                    {new Date(ticket.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {ticket.claimedByMentorName && (
                    <span className="text-blue-700 font-semibold">
                      Mentor: {ticket.claimedByMentorName}
                    </span>
                  )}
                </div>
              </div>

              {ticket.status !== "RESOLVED" && (
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  {ticket.status === "OPEN" && (
                    <button
                      type="button"
                      onClick={() =>
                        claimMentorTicket(ticket.id, currentUser?.id, currentUser?.name)
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-2 px-3 text-xs font-bold text-white hover:bg-blue-700 transition"
                    >
                      <Hand className="h-3.5 w-3.5" />
                      <span>Claim Ticket</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => resolveMentorTicket(ticket.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 px-3 text-xs font-bold text-white hover:bg-emerald-700 transition"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Mark Resolved</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
