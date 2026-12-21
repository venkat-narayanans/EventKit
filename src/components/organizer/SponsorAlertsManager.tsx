"use client";

import React, { useMemo, useState } from "react";
import { useStore, getOrganizerEvents, getEventPhases } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import type { AlertChannel, EventAlert } from "@/types";
import {
  Bell,
  Building2,
  CheckCircle2,
  Download,
  Megaphone,
  Plus,
  Send,
  Trash2,
} from "lucide-react";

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
        title="No Active Event Selected"
        description="Create an event first to add Sponsor Bounties and broadcast automated alerts."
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
      prizeAmount: prizeAmount.trim() || "Special Bounty Prize",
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
      setAlertTitle("Lunch Counter Now Open");
      setAlertMessage(
        "Meals and refreshments are being served now. Present your digital QR pass at the dining checkpoint."
      );
      return;
    }
    if (preset === "phase_deadline") {
      setAlertCategory("phase_deadline");
      const firstPhase = eventPhases[0];
      const deadlineLabel = firstPhase?.deadline
        ? new Date(firstPhase.deadline).toLocaleString()
        : "the cutoff time";
      setAlertTitle(
        firstPhase
          ? `Phase ${firstPhase.order} (${firstPhase.title}) Deadline Reminder`
          : "Phase 1 Submission Deadline Reminder"
      );
      setAlertMessage(
        `Submit your GitHub repository, live demo, and deck in the Student Portal before ${deadlineLabel}.`
      );
      return;
    }
    if (preset === "judging") {
      setAlertCategory("judging_callout");
      setAlertTitle("Judging Rounds Starting Shortly");
      setAlertMessage(
        "Please be seated at your assigned table with your prototype open. Jury panels are beginning evaluations."
      );
      return;
    }
    setAlertCategory("general");
    setAlertTitle("Important Stage Announcement");
    setAlertMessage(
      "All squad leads are requested to gather near the main auditorium stage in 10 minutes."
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
        ? "Alert live in Student Portal & App + email dispatch queued (requires RESEND_API_KEY in production)."
        : alertChannel === "webhook"
        ? "Alert live in Student Portal & App + webhook event dispatched."
        : "Alert broadcast live! Students see it immediately in their Student Portal & installed mobile app."
    );
    window.setTimeout(() => setAlertStatusNotice(null), 5000);
  };

  const handleExportSponsorCsv = () => {
    const header = "Sponsor,Bounty Title,Prize,Matching Submissions\n";
    const rows = eventBounties
      .map((b) => {
        const matches = eventSubmissions.filter((s) =>
          `${s.problemStatement} ${s.submissionNotes || ""}`
            .toLowerCase()
            .includes(b.sponsorName.toLowerCase())
        ).length;
        return `"${b.sponsorName}","${b.bountyTitle}","${b.prizeAmount}",${matches}`;
      })
      .join("\n");
    void saveOrShareGeneratedFile({
      filename: `${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, "_")}_Sponsor_Metrics.csv`,
      textContent: header + rows,
      mimeType: "text/csv;charset=utf-8",
      shareTitle: `${currentEvent.title} Sponsor Track Metrics`,
    });
  };

  return (
    <div className="space-y-6 py-4 sm:py-5">
      <div className="border-b border-slate-200/80 pb-4 space-y-1">
        <div className="text-xs font-semibold text-blue-700">
          Partners &amp; Broadcasts &middot; {currentEvent.title}
        </div>
        <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1120] flex items-center gap-2.5">
          <span className="h-8 w-8 rounded-lg bg-[#0B1120] text-white inline-flex items-center justify-center shrink-0">
            <Building2 className="h-4 w-4" />
          </span>
          <span>Sponsor Bounties &amp; Automated Alerts</span>
        </h2>
        <p className="text-xs text-slate-500">
          Publish industry partner problem statements, track sponsor submissions, and dispatch real-time floor alerts.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* SPONSOR BOUNTIES */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#0B1120]">
                Sponsor Bounties &amp; Partner Tracks ({eventBounties.length})
              </h3>
              <p className="text-xs text-slate-500">
                Visible to participants during registration and milestone submissions.
              </p>
            </div>
            {eventBounties.length > 0 && (
              <button
                type="button"
                onClick={handleExportSponsorCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Metrics CSV</span>
              </button>
            )}
          </div>

          <form onSubmit={handleCreateBounty} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <input
              type="text"
              required
              placeholder="Sponsor Name (e.g. CloudScale AI)"
              value={sponsorName}
              onChange={(e) => setSponsorName(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              required
              placeholder="Bounty Title (e.g. Best Edge Inference App)"
              value={bountyTitle}
              onChange={(e) => setBountyTitle(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              placeholder="Prize Amount (e.g. ₹25,000 + Internships)"
              value={prizeAmount}
              onChange={(e) => setPrizeAmount(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1120] px-4 py-2 font-bold text-white hover:bg-blue-700 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Sponsor Track</span>
            </button>
            <textarea
              rows={2}
              placeholder="Problem statement / evaluation expectations..."
              value={problemStatement}
              onChange={(e) => setProblemStatement(e.target.value)}
              className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </form>

          {eventBounties.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-2">
              No sponsor bounties published for this event yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {eventBounties.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="h-6 w-6 rounded-md bg-blue-700 text-white text-[10px] font-bold inline-flex items-center justify-center">
                        {b.logoText}
                      </span>
                      <span className="text-xs font-bold text-[#0B1120]">{b.sponsorName}</span>
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        {b.prizeAmount}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-blue-950">{b.bountyTitle}</div>
                    <p className="text-xs text-slate-600">{b.problemStatement}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSponsorBounty(b.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 transition"
                    title="Delete bounty"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AUTOMATED ALERTS BROADCASTER */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-[#0B1120] flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-blue-700" />
              <span>Dispatch Floor &amp; Deadline Alerts ({eventAlertList.length})</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Delivers live notifications directly to students&apos; portals and installed mobile apps without needing WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => applyAlertPreset("lunch")}
              className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100 transition"
            >
              Lunch Ready
            </button>
            <button
              type="button"
              onClick={() => applyAlertPreset("phase_deadline")}
              className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100 transition"
            >
              Phase Deadline
            </button>
            <button
              type="button"
              onClick={() => applyAlertPreset("judging")}
              className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100 transition"
            >
              Judging Starting
            </button>
            <button
              type="button"
              onClick={() => applyAlertPreset("stage")}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              Stage Notice
            </button>
          </div>

          {alertStatusNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-start gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{alertStatusNotice}</span>
            </div>
          )}

          <form onSubmit={handleSendAlert} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={alertCategory}
                onChange={(e) => setAlertCategory(e.target.value as EventAlert["category"])}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-800"
              >
                <option value="phase_deadline">Phase Deadline</option>
                <option value="judging_callout">Judging Callout</option>
                <option value="meal_announcement">Meal Announcement</option>
                <option value="general">General Notice</option>
              </select>
              <select
                value={alertChannel}
                onChange={(e) => setAlertChannel(e.target.value as AlertChannel)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-800"
              >
                <option value="in_app">Student Portal &amp; App (Live)</option>
                <option value="email">Portal + Squad Lead Emails</option>
                <option value="webhook">Portal + Webhook</option>
              </select>
            </div>
            <input
              type="text"
              required
              placeholder="Alert Title (e.g. Lunch Counter Open at Block B)"
              value={alertTitle}
              onChange={(e) => setAlertTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <textarea
              rows={2}
              required
              placeholder="Broadcast message to all squad portals..."
              value={alertMessage}
              onChange={(e) => setAlertMessage(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send Event Alert</span>
            </button>
          </form>

          {eventAlertList.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3 max-h-60 overflow-y-auto">
              {eventAlertList.slice(0, 6).map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Bell className="h-3 w-3 text-blue-600" />
                      {a.title}
                    </span>
                    <span className="text-[10px] font-semibold text-blue-700 uppercase">
                      {a.channel}
                    </span>
                  </div>
                  <p className="text-slate-600">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
