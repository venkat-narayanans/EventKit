"use client";

import React, { useMemo, useState } from "react";
import { FestraMark } from "@/components/FestraMark";
import { btn, field, PageHeader, Tick } from "./ui";
import { useStore, getOrganizerEvents, getEventPhases } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPassed } from "@/lib/eventTime";
import { csvFile } from "@/lib/csv";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import type { AlertChannel, EventAlert } from "@/types";
import { Trash2, Send } from "lucide-react";

export const SponsorAlertsManager: React.FC = () => {
  const {
    events,
    selectedEventId,
    currentUser,
    submissions,
    sponsorBounties,
    eventAlerts,
    upsertSponsorBounty,
    deleteSponsorBounty,
    broadcastEventAlert,
  } = useStore();

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];

  const [sponsorName, setSponsorName] = useState("");
  const [bountyTitle, setBountyTitle] = useState("");
  const [prizeAmount, setPrizeAmount] = useState("");
  const [problemStatement, setProblemStatement] = useState("");

  const [alertTitle, setAlertTitle] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [alertCategory, setAlertCategory] =
    useState<EventAlert["category"]>("phase_deadline");
  const [alertChannel, setAlertChannel] = useState<AlertChannel>("in_app");
  const [alertStatusNotice, setAlertStatusNotice] = useState<string | null>(null);

  const eventPhases = useMemo(
    () => (currentEvent ? getEventPhases(currentEvent) : []),
    [currentEvent]
  );

  const eventBounties = useMemo(
    () =>
      currentEvent ? sponsorBounties.filter((b) => b.eventId === currentEvent.id) : [],
    [sponsorBounties, currentEvent]
  );

  const eventAlertList = useMemo(
    () =>
      currentEvent ? eventAlerts.filter((a) => a.eventId === currentEvent.id) : [],
    [eventAlerts, currentEvent]
  );

  const eventSubmissions = useMemo(
    () =>
      currentEvent ? submissions.filter((s) => s.eventId === currentEvent.id) : [],
    [submissions, currentEvent]
  );

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No event yet"
        description="Create an event first, then add sponsors and send alerts."
      />
    );
  }

  const handleCreateBounty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sponsorName.trim() || !bountyTitle.trim()) return;
    upsertSponsorBounty({
      eventId: currentEvent.id,
      sponsorName: sponsorName.trim(),
      bountyTitle: bountyTitle.trim(),
      prizeAmount: prizeAmount.trim(),
      problemStatement: problemStatement.trim() || bountyTitle.trim(),
      contactEmail: currentUser?.email,
    });
    setSponsorName("");
    setBountyTitle("");
    setPrizeAmount("");
    setProblemStatement("");
  };

  const applyAlertPreset = (
    preset: "lunch" | "phase_deadline" | "judging" | "stage"
  ) => {
    setAlertStatusNotice(null);
    if (preset === "lunch") {
      setAlertCategory("meal_announcement");
      setAlertTitle("Lunch is ready");
      setAlertMessage(
        "Lunch is being served now. Show your QR pass at the counter."
      );
      return;
    }
    if (preset === "phase_deadline") {
      setAlertCategory("phase_deadline");
      const firstPhase = eventPhases.find((p) => !hasPassed(p.deadline, currentEvent.timezoneOffsetMinutes)) || eventPhases[0];
      const deadlineLabel = firstPhase?.deadline
        ? new Date(firstPhase.deadline).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
        : "the deadline";
      setAlertTitle(
        firstPhase
          ? `${firstPhase.title} is due soon`
          : "Submissions are due soon"
      );
      setAlertMessage(
        `Send your links in the student portal before ${deadlineLabel}.`
      );
      return;
    }
    if (preset === "judging") {
      setAlertCategory("judging_callout");
      setAlertTitle("Judging starts soon");
      setAlertMessage(
        "Please go to your table and have your project ready to show."
      );
      return;
    }
    setAlertCategory("general");
    setAlertTitle("Come to the stage");
    setAlertMessage(
      "Team leads, please come to the stage in 10 minutes."
    );
  };

  const handleSendAlert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertTitle.trim() || !alertMessage.trim()) return;
    broadcastEventAlert({
      eventId: currentEvent.id,
      title: alertTitle.trim(),
      message: alertMessage.trim(),
      category: alertCategory,
      channel: alertChannel,
      createdBy: currentUser?.name || "Organizer Desk",
    });
    setAlertTitle("");
    setAlertMessage("");
    setAlertStatusNotice(
      alertChannel === "email"
        ? "Alert sent to the student portal. Emails go out once email is set up."
        : alertChannel === "webhook"
        ? "Alert sent to the student portal and your webhook."
        : "Alert sent."
    );
    window.setTimeout(() => setAlertStatusNotice(null), 5000);
  };

  const handleExportSponsorCsv = () => {
    const rows = eventBounties.map((b) => {
        const matches = eventSubmissions.filter((s) =>
          `${s.problemStatement} ${s.submissionNotes || ""}`
            .toLowerCase()
            .includes(b.sponsorName.toLowerCase())
        ).length;
        return [b.sponsorName, b.bountyTitle, b.prizeAmount, matches];
      });
    void saveOrShareGeneratedFile({
      filename: `${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, "_")}_Sponsor_Metrics.csv`,
      textContent: csvFile([["Sponsor", "Prize title", "Prize", "Projects that name the sponsor"], ...rows]),
      mimeType: "text/csv;charset=utf-8",
      shareTitle: `${currentEvent.title} Sponsor Track Metrics`,
    });
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Sponsors and alerts" text="List sponsor prizes and send messages to students." />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="ws-panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Send an alert</h2>
          <p className="text-sm text-slate-600">
            Students see it in the portal, and on their phone if they turned alerts on.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                ["lunch", "Lunch is ready"],
                ["phase_deadline", "Deadline"],
                ["judging", "Judging starts"],
                ["stage", "Come to the stage"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyAlertPreset(id)}
                className="ws-press min-h-9 rounded-full border border-slate-300 px-3.5 text-sm text-slate-900 hover:border-blue-600 hover:bg-blue-50 hover:text-blue-800"
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSendAlert} className="mt-4 space-y-3">
            <input
              type="text"
              required
              aria-label="Alert title"
              placeholder="Title"
              value={alertTitle}
              onChange={(e) => setAlertTitle(e.target.value)}
              className={field}
            />
            <textarea
              rows={3}
              required
              aria-label="Alert message"
              placeholder="Message"
              value={alertMessage}
              onChange={(e) => setAlertMessage(e.target.value)}
              className={`${field} h-auto py-2.5`}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                aria-label="Kind of alert"
                value={alertCategory}
                onChange={(e) => setAlertCategory(e.target.value as EventAlert["category"])}
                className={field}
              >
                <option value="phase_deadline">Deadline</option>
                <option value="judging_callout">Judging</option>
                <option value="meal_announcement">Meal</option>
                <option value="general">General</option>
              </select>
              <select
                aria-label="Where to send it"
                value={alertChannel}
                onChange={(e) => setAlertChannel(e.target.value as AlertChannel)}
                className={field}
              >
                <option value="in_app">Student portal</option>
                <option value="email">Portal and email to team leads</option>
                <option value="webhook">Portal and webhook</option>
              </select>
            </div>
            {(alertTitle.trim() || alertMessage.trim()) && (
              <div className="ws-open rounded-2xl bg-blue-900 p-4">
                <p className="mb-3 text-sm text-blue-100">On a student&rsquo;s phone</p>
                <div className="flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lg">
                  <FestraMark className="h-9 w-9 shrink-0" />
                  <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    <p className="font-semibold text-slate-900">{alertTitle.trim() || "Title"}</p>
                    <p className="text-slate-700">{alertMessage.trim() || "Message"}</p>
                  </div>
                </div>
              </div>
            )}
            <button type="submit" className={btn.brand}>
              <Send className="h-4 w-4" strokeWidth={2} />
              Send alert
            </button>
            {alertStatusNotice && (
              <p role="status" className="ws-open flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <Tick />
                {alertStatusNotice}
              </p>
            )}
          </form>

          {eventAlertList.length > 0 && (
            <>
              <h3 className="mt-8 text-sm text-slate-600">Sent</h3>
              <ul className="mt-1 divide-y divide-slate-200 border-y border-slate-200">
                {eventAlertList.slice(0, 6).map((a) => (
                  <li key={a.id} className="py-3 text-sm">
                    <p className="font-semibold text-slate-900">{a.title}</p>
                    <p className="text-slate-600">{a.message}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="ws-panel p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">Sponsor prizes</h2>
              <p className="text-sm text-slate-600">Students see these when they register and submit.</p>
            </div>
            {eventBounties.length > 0 && (
              <button type="button" onClick={handleExportSponsorCsv} className={btn.quiet}>
                Export CSV
              </button>
            )}
          </div>

          {eventBounties.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
              {eventBounties.map((b) => (
                <li key={b.id} className="flex items-start justify-between gap-4 py-4 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{b.bountyTitle}</p>
                    <p className="text-slate-900">
                      {b.sponsorName}
                      {b.prizeAmount && `, ${b.prizeAmount}`}
                    </p>
                    <p className="text-slate-600">{b.problemStatement}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSponsorBounty(b.id)}
                    aria-label={`Delete ${b.bountyTitle}`}
                    title="Delete"
                    className={`${btn.icon} hover:bg-rose-50 hover:text-rose-700`}
                  >
                    <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleCreateBounty} className="mt-4 space-y-3">
            <input
              type="text"
              required
              aria-label="Prize name"
              placeholder="Prize name, such as Best design"
              value={bountyTitle}
              onChange={(e) => setBountyTitle(e.target.value)}
              className={field}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                aria-label="Sponsor"
                placeholder="Sponsor"
                value={sponsorName}
                onChange={(e) => setSponsorName(e.target.value)}
                className={field}
              />
              <input
                type="text"
                aria-label="Amount"
                placeholder="Amount, such as ₹25,000"
                value={prizeAmount}
                onChange={(e) => setPrizeAmount(e.target.value)}
                className={field}
              />
            </div>
            <textarea
              rows={3}
              aria-label="What squads need to do"
              placeholder="What squads need to do"
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
              className={`${field} h-auto py-2.5`}
            />
            <button type="submit" className={btn.secondary}>
              Add prize
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
