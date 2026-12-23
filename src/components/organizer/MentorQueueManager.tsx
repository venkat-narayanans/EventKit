"use client";

import React, { useMemo, useState } from "react";
import { btn, Empty, field, PageHeader, Tabs } from "./ui";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { computeMentorQueueMetrics, MENTOR_TOPIC_TAGS } from "@/lib/matchmaking";
import type { MentorTicketStatus } from "@/types";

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
        title="No event yet"
        description="Squads can ask for a mentor once you create an event."
      />
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Mentor help" text="Squads who asked for help, and where they are sitting.">
        <select
          aria-label="Filter by topic"
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className={`${field} !w-auto`}
        >
          <option value="ALL">All topics</option>
          {MENTOR_TOPIC_TAGS.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
      </PageHeader>

      <Tabs
        label="Requests"
        value={statusFilter}
        onChange={setStatusFilter}
        items={[
          { id: "ALL", label: "All", count: eventTickets.length },
          { id: "OPEN", label: "Waiting", count: metrics.openCount },
          { id: "CLAIMED", label: "Being helped", count: metrics.claimedCount },
          { id: "RESOLVED", label: "Done", count: metrics.resolvedCount },
        ]}
      />
      {metrics.resolvedCount > 0 && (
        <p className="text-sm text-slate-600">
          It takes {metrics.avgResolutionMinutes} minutes on average to finish a request.
        </p>
      )}

      {filteredTickets.length === 0 ? (
        <Empty title="No requests here" text="Squads can ask for a mentor from the student portal." />
      ) : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {filteredTickets.map((ticket) => (
            <li key={ticket.id} className="flex flex-col gap-3 py-5 md:flex-row md:items-center md:justify-between md:gap-8">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold leading-snug">
                  {ticket.teamName}
                  <span className="ml-2 text-sm font-normal text-slate-600">{ticket.tableLocation}</span>
                </h2>
                <p className="mt-0.5 max-w-[65ch] text-sm text-slate-900">{ticket.description}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {ticket.topicTag}, asked at{" "}
                  {new Date(ticket.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
                  {ticket.claimedByMentorName &&
                    `. ${ticket.claimedByMentorName} ${ticket.status === "RESOLVED" ? "helped" : "is helping"}.`}
                </p>
              </div>
              {ticket.status === "RESOLVED" ? (
                <span className="shrink-0 text-sm font-semibold text-emerald-700">Done</span>
              ) : (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => resolveMentorTicket(ticket.id)}
                    className={ticket.status === "OPEN" ? btn.quiet : btn.secondary}
                  >
                    Mark done
                  </button>
                  {ticket.status === "OPEN" && (
                    <button
                      type="button"
                      onClick={() => claimMentorTicket(ticket.id, currentUser?.id, currentUser?.name)}
                      className={btn.primary}
                    >
                      I can help
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
