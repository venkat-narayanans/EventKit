"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Check, MapPin } from "lucide-react";
import { WorkspaceMotion } from "./WorkspaceMotion";
import { btn, Count, Empty, field, PageHeader } from "./ui";
import { useStore, getOrganizerEvents } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { computeMentorQueueMetrics, MENTOR_TOPIC_TAGS } from "@/lib/matchmaking";
import type { MentorTicketStatus } from "@/types";

const COLUMNS: Array<{ status: MentorTicketStatus; title: string; none: string; dot: string }> = [
  { status: "OPEN", title: "Waiting", none: "Nobody is waiting.", dot: "bg-amber-400" },
  { status: "CLAIMED", title: "Being helped", none: "Nobody is being helped.", dot: "bg-blue-600" },
  { status: "RESOLVED", title: "Done", none: "Nothing finished yet.", dot: "bg-emerald-500" },
];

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

  const [tagFilter, setTagFilter] = useState<string>("ALL");

  const eventTickets = useMemo(() => {
    if (!currentEvent) return [];
    return mentorTickets.filter((t) => t.eventId === currentEvent.id);
  }, [mentorTickets, currentEvent]);

  const metrics = useMemo(() => computeMentorQueueMetrics(eventTickets), [eventTickets]);

  const filteredTickets = useMemo(() => {
    return eventTickets.filter((t) => {
      if (tagFilter !== "ALL" && t.topicTag !== tagFilter) return false;
      return true;
    });
  }, [eventTickets, tagFilter]);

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

      {metrics.resolvedCount > 0 && metrics.avgResolutionMinutes > 0 && (
        <p className="text-sm text-slate-600">
          It takes {metrics.avgResolutionMinutes} minutes on average to finish a request.
        </p>
      )}

      {eventTickets.length === 0 ? (
        <Empty title="No requests yet" text="Squads can ask for a mentor from the student portal." />
      ) : (
        <WorkspaceMotion>
          <div className="grid items-start gap-4 lg:grid-cols-3">
            {COLUMNS.map((column) => {
              const tickets = filteredTickets.filter((t) => t.status === column.status);
              return (
                <section key={column.status} className="rounded-3xl bg-slate-200/50 p-3">
                  <h2 className="flex items-center gap-2 px-2 pb-3 pt-1 text-sm font-semibold">
                    <span className={`h-2.5 w-2.5 rounded-full ${column.dot}`} aria-hidden="true" />
                    {column.title}
                    <span className="font-normal text-slate-600">
                      <Count id={`${currentEvent.id}/${column.status}/${tagFilter}`} value={tickets.length} />
                    </span>
                  </h2>
                  {tickets.length === 0 && <p className="px-2 pb-3 text-sm text-slate-600">{column.none}</p>}
                  <ul className="space-y-3">
                    {tickets.map((ticket) => (
                      // The same card travels from one column to the next.
                      <motion.li
                        key={ticket.id}
                        layout
                        layoutId={`ticket-${ticket.id}`}
                        className="ws-panel p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="min-w-0 truncate font-semibold">{ticket.teamName}</h3>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
                            {ticket.topicTag}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-900">{ticket.description}</p>
                        <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
                          <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          {ticket.tableLocation}, asked at{" "}
                          {new Date(ticket.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
                        </p>
                        {ticket.claimedByMentorName && (
                          <p className="mt-1 text-sm text-slate-600">
                            {ticket.claimedByMentorName} {ticket.status === "RESOLVED" ? "helped" : "is helping"}.
                          </p>
                        )}
                        {ticket.status !== "RESOLVED" && (
                          <div className="mt-4 flex gap-2">
                            {ticket.status === "OPEN" && (
                              <button
                                type="button"
                                onClick={() => claimMentorTicket(ticket.id, currentUser?.id, currentUser?.name)}
                                className={`${btn.primary} flex-1`}
                              >
                                I can help
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => resolveMentorTicket(ticket.id)}
                              className={`${ticket.status === "OPEN" ? btn.quiet : btn.secondary} flex-1`}
                            >
                              {ticket.status === "CLAIMED" && <Check className="h-4 w-4" />}
                              Mark done
                            </button>
                          </div>
                        )}
                      </motion.li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </WorkspaceMotion>
      )}
    </div>
  );
};
