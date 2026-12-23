"use client";

import React, { useState } from "react";
import { useStore, getOrganizerEvents, getEventPhases, getNormalizedTeamMembers } from "@/lib/store";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { normalizeJudgeScores, aggregateTeamRankings } from "@/lib/normalization";
import { computeMentorQueueMetrics } from "@/lib/matchmaking";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import {
  GraduationCap,
  Award,
  Printer,
  ShieldCheck,
  FileDown,
  SlidersHorizontal,
} from "lucide-react";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarTrigger,
} from "@/components/ui/menubar";

const CATEGORY_LABELS: Record<string, string> = {
  hackathon: "Hackathon & Engineering Sprint",
  symposium: "Technical Symposium",
  paper_presentation: "Research & Paper Presentation",
  robotics: "Robotics & Hardware Challenge",
  coding_contest: "Competitive Programming Contest",
  project_expo: "Innovation & Project Expo",
  workshop: "Hands-On Technical Workshop",
};

function formatDisplayDate(iso?: string): string {
  if (!iso) return "—";
  try {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return parsed.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export const ComplianceDossier: React.FC = () => {
  const {
    events,
    teams,
    submissions,
    rubrics,
    judgeScores,
    generatedCertificates,
    finalizedLeaderboards,
    checkpoints,
    checkpointScans,
    mentorTickets,
    selectedEventId,
    setSelectedEventId,
    currentUser,
    setActiveSection,
  } = useStore();

  const [showCustomizeDrawer, setShowCustomizeDrawer] = useState(false);
  const [narrativeSummary, setNarrativeSummary] = useState("");
  const [resourcePersonBio, setResourcePersonBio] = useState("");
  const [geoPhotoNote, setGeoPhotoNote] = useState("");
  const [sections, setSections] = useState({
    institutions: true,
    checkpoints: true,
    mentorHelpdesk: true,
    phases: true,
    meritAudit: true,
  });

  const myEvents = getOrganizerEvents(events, currentUser);
  const currentEvent = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const stationRole = loadLocalStationState().role;
  const canCertificates = hasPermission(currentUser, "certificates", stationRole);

  if (!currentEvent) {
    return (
      <EmptyWorkspaceState
        title="No Active Event Selected"
        description="Create an event and track registrations to automatically compile NAAC Criteria 3.3.2 & 5.3.3 IQAC audit dossiers."
      />
    );
  }

  const eventTeams = teams.filter((t) => t.eventId === currentEvent.id);
  const checkedInCount = eventTeams.filter((t) => t.checkedIn).length;
  const totalStudents = eventTeams.reduce(
    (sum, t) => sum + getNormalizedTeamMembers(t).length,
    0
  );
  const presentMembersCount = eventTeams.reduce(
    (sum, t) => sum + getNormalizedTeamMembers(t).filter((m) => m.present).length,
    0
  );
  const squadTurnoutPct =
    eventTeams.length > 0 ? Math.round((checkedInCount / eventTeams.length) * 100) : 0;

  const eventSubmissions = submissions.filter((s) => s.eventId === currentEvent.id);
  const eventRubrics = rubrics.filter((r) => r.eventId === currentEvent.id);
  const eventScores = judgeScores.filter((s) => s.eventId === currentEvent.id);
  const eventCerts = generatedCertificates.filter((c) => c.eventId === currentEvent.id);
  const eventCheckpoints = checkpoints.filter((c) => c.eventId === currentEvent.id);
  const eventScans = checkpointScans.filter((s) => s.eventId === currentEvent.id);
  const eventMentorMetrics = computeMentorQueueMetrics(
    mentorTickets.filter((t) => t.eventId === currentEvent.id)
  );
  const phases = getEventPhases(currentEvent);
  const isFinalized = Boolean(finalizedLeaderboards[currentEvent.id]);

  // Group teams & verified headcount by institution
  const collegeMap = new Map<
    string,
    { college: string; squads: number; checkedIn: number; students: number }
  >();
  for (const team of eventTeams) {
    const college = (team.collegeName || "Unspecified Institution").trim();
    const key = college.toLowerCase();
    const existing = collegeMap.get(key) || {
      college,
      squads: 0,
      checkedIn: 0,
      students: 0,
    };
    existing.squads += 1;
    if (team.checkedIn) existing.checkedIn += 1;
    existing.students += getNormalizedTeamMembers(team).length;
    collegeMap.set(key, existing);
  }
  const collegeBreakdown = Array.from(collegeMap.values()).sort(
    (a, b) => b.squads - a.squads || a.college.localeCompare(b.college)
  );

  // Normalized merit audit table using shared Z-Score engine
  const normalizedEvalInputs = eventScores.map((s) => ({
    id: s.id,
    judgeId: s.judgeName.trim().toLowerCase(),
    judgeName: s.judgeName,
    teamId: s.teamId,
    teamName: s.teamName,
    scores: s.scores,
    totalWeightedScore: s.totalRaw,
    evaluatedAt: s.evaluatedAt,
  }));
  const meritRankings = aggregateTeamRankings(normalizeJudgeScores(normalizedEvalInputs)).slice(
    0,
    10
  );

  const institutionName = currentUser?.institution?.trim() || "Organizing Institution";
  const coordinatorName = currentUser?.name?.trim() || "Faculty Coordinator";
  const dossierRef = `IQAC-${currentEvent.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "AUDIT"}`;
  const auditDateStr = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const academicYear = "2026–2027";
  const categoryLabel =
    CATEGORY_LABELS[currentEvent.category] ||
    currentEvent.category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const handlePrint = () => {
    document.body.classList.add("festra-print-dossier");
    const cleanup = () => {
      document.body.classList.remove("festra-print-dossier");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const handleExportWordDoc = () => {
    const node = document.getElementById("festra-naac-dossier");
    const bodyHtml = node ? node.innerHTML : "";
    const docHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${currentEvent.title} — NAAC & IQAC Report</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.45; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 11px; text-align: left; }
  th { background: #f1f5f9; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
    void saveOrShareGeneratedFile({
      filename: `${dossierRef}_${currentEvent.title.replace(/[^a-zA-Z0-9]+/g, "_")}_Report.doc`,
      textContent: docHtml,
      mimeType: "application/msword",
      shareTitle: `${currentEvent.title} — NAAC Report`,
    });
  };

  return (
    <div className="space-y-4 py-2 sm:py-4 max-w-[920px] mx-auto print:max-w-none print:w-full print:py-0 print:space-y-0">
      {/* Screen Toolbar — Hidden cleanly during Print / PDF Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4 print:hidden">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950">
            <span>Institutional NAAC &amp; IQAC Compliance Dossier</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Publication-ready A4 institutional report formatted for Dean of Student Affairs &amp; IQAC review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {myEvents.length > 1 && (
            <select
              aria-label="Select event for NAAC dossier"
              value={currentEvent.id}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-xs outline-none focus:border-blue-500"
            >
              {myEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          )}

          <Menubar>
            <MenubarMenu>
              <MenubarTrigger className="whitespace-nowrap gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />
                <span>Configure Sections</span>
              </MenubarTrigger>
              <MenubarContent align="end">
                <MenubarItem onSelect={() => setShowCustomizeDrawer((v) => !v)}>
                  <SlidersHorizontal className="h-4 w-4 text-blue-600" />
                  <span>{showCustomizeDrawer ? "Hide Narrative & Toggles" : "Customize Report & Narrative"}</span>
                </MenubarItem>
              </MenubarContent>
            </MenubarMenu>
            <MenubarMenu>
              <MenubarTrigger className="whitespace-nowrap gap-1.5">
                <Printer className="h-3.5 w-3.5 text-blue-600" />
                <span>Print / Export</span>
              </MenubarTrigger>
              <MenubarContent align="end">
                <MenubarItem onSelect={handlePrint}>
                  <Printer className="h-4 w-4 text-blue-600" />
                  <span>Print Complete A4 Report / PDF</span>
                </MenubarItem>
                <MenubarItem onSelect={handleExportWordDoc}>
                  <FileDown className="h-4 w-4 text-emerald-600" />
                  <span>Export Accreditation Report (.doc)</span>
                </MenubarItem>
                {canCertificates && (
                  <>
                    <MenubarSeparator />
                    <MenubarItem onSelect={() => setActiveSection("certificates")}>
                      <Award className="h-4 w-4 text-emerald-600" />
                      <span>Open Cert Studio</span>
                    </MenubarItem>
                  </>
                )}
              </MenubarContent>
            </MenubarMenu>
          </Menubar>
        </div>
      </div>

      {/* Screen-Only Report Customizer & Narrative Panel */}
      {showCustomizeDrawer && (
        <div className="rounded-xl border border-blue-200 bg-white p-4 sm:p-5 space-y-4 shadow-xs text-xs print:hidden">
          <div className="font-bold text-slate-900">
            Toggle Accreditation Sections &amp; Optional Narrative Fields
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["institutions", "Institutions Table"],
                ["checkpoints", "Checkpoint Breakdown"],
                ["mentorHelpdesk", "Mentor Helpdesk Stats"],
                ["phases", "Milestones & Guidelines"],
                ["meritAudit", "Rubric & Merit Audit"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSections((prev) => ({ ...prev, [key]: !prev[key] }))}
                className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
                  sections[key]
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                {sections[key] ? "✓ " : ""}{label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="font-semibold text-slate-700 block">Event Narrative Summary (Optional)</label>
              <textarea
                rows={2}
                value={narrativeSummary}
                onChange={(e) => setNarrativeSummary(e.target.value)}
                placeholder="Objectives, key engineering themes, and student outcomes..."
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block">Resource Person / Chief Guest Bio (Optional)</label>
              <textarea
                rows={2}
                value={resourcePersonBio}
                onChange={(e) => setResourcePersonBio(e.target.value)}
                placeholder="Name, designation, organization of chief guest / jury chair..."
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block">Geo-Tagged Venue Evidence Note (Optional)</label>
              <textarea
                rows={2}
                value={geoPhotoNote}
                onChange={(e) => setGeoPhotoNote(e.target.value)}
                placeholder="e.g. GPS Coordinates & Photo Archive Ref ID..."
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* Official Institutional A4 Report Sheet */}
      <article
        id="festra-naac-dossier"
        className="bg-white border border-slate-300 rounded-xl p-5 sm:p-7 shadow-sm text-slate-900 space-y-3.5 print:border print:border-slate-400 print:rounded-none print:p-5 print:shadow-none print:space-y-3"
        style={{
          fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif',
        }}
      >
        {/* 1. Institutional Masthead */}
        <header className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-600">
            Internal Quality Assurance Cell (IQAC) &bull; Official Event Audit Dossier
          </div>
          <h1
            className="text-xl sm:text-2xl font-bold text-slate-950 tracking-tight"
            style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
          >
            {institutionName}
          </h1>
          <div
            className="text-base sm:text-lg font-semibold text-blue-950"
            style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
          >
            {currentEvent.title}
          </div>
          <p className="text-[11px] text-slate-600">
            {categoryLabel} &bull; Venue: {currentEvent.venue} &bull; Academic Year {academicYear}
          </p>
        </header>

        {/* Reference Ledger Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 border border-slate-300 divide-y sm:divide-y-0 sm:divide-x print:divide-y-0 print:divide-x divide-slate-300 bg-slate-50/70 text-[11px]">
          <div className="px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Dossier Ref</div>
            <div className="font-semibold text-slate-900 tabular-nums mt-0.5">{dossierRef}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">NAAC Criteria</div>
            <div className="font-semibold text-slate-900 mt-0.5">Criteria 3.3.2 &amp; 5.3.3</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Audit Date</div>
            <div className="font-semibold text-slate-900 tabular-nums mt-0.5">{auditDateStr}</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Coordinator</div>
            <div className="font-semibold text-slate-900 truncate mt-0.5">{coordinatorName}</div>
          </div>
        </div>

        {/* 2. Event Specification Profile Table */}
        <section className="space-y-1.5 break-inside-avoid">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
            1. Event Governance &amp; Schedule Specification
          </h3>
          <div className="overflow-x-auto print:overflow-visible"><table className="w-full border-collapse border border-slate-300 text-[11px]">
            <tbody>
              <tr className="border-b border-slate-300">
                <th className="w-[18%] bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Event Title
                </th>
                <td className="w-[32%] px-3 py-1.5 font-medium text-slate-950 border-r border-slate-300">
                  {currentEvent.title}
                </td>
                <th className="w-[18%] bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Event Category
                </th>
                <td className="w-[32%] px-3 py-1.5 font-medium text-slate-950">
                  {categoryLabel}
                </td>
              </tr>
              <tr className="border-b border-slate-300">
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Event Dates
                </th>
                <td className="px-3 py-1.5 text-slate-900 tabular-nums border-r border-slate-300">
                  {formatDisplayDate(currentEvent.startDate)}
                  {currentEvent.endDate && currentEvent.endDate !== currentEvent.startDate
                    ? ` – ${formatDisplayDate(currentEvent.endDate)}`
                    : ""}
                </td>
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Venue
                </th>
                <td className="px-3 py-1.5 text-slate-900">{currentEvent.venue}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Squad Capacity
                </th>
                <td className="px-3 py-1.5 text-slate-900 tabular-nums border-r border-slate-300">
                  {currentEvent.teamSizeMin}–{currentEvent.teamSizeMax} members/team (Max {currentEvent.maxTeams} squads)
                </td>
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Entry Fee
                </th>
                <td className="px-3 py-1.5 text-slate-900 tabular-nums">
                  {currentEvent.isPaid ? `₹${currentEvent.ticketPrice} per squad` : "Free Institutional Entry"}
                </td>
              </tr>
              <tr>
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Prize Pool
                </th>
                <td className="px-3 py-1.5 text-slate-900 border-r border-slate-300">
                  {currentEvent.prizes?.pool || "Certificate of Merit"}
                  {currentEvent.prizes?.first ? ` (1st: ${currentEvent.prizes.first})` : ""}
                </td>
                <th className="bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-600 border-r border-slate-300">
                  Credential Status
                </th>
                <td className="px-3 py-1.5 text-slate-900">
                  {isFinalized ? "Results Finalized & Audited" : "Active Monitoring Record"}
                </td>
              </tr>
            </tbody>
          </table></div>
        </section>

        {/* 3. NAAC / IQAC Parameter Alignment */}
        <section className="space-y-1.5 break-inside-avoid">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
            2. Mandatory NAAC Accreditation Parameters Mapped
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 border border-slate-300 divide-y sm:divide-y-0 sm:divide-x print:divide-y-0 print:divide-x divide-slate-300 text-[11px]">
            <div className="p-3 space-y-1">
              <div className="font-bold text-blue-900 uppercase tracking-wide text-[10px]">
                NAAC Criterion 3.3.2 &mdash; Research &amp; Skill Workshops
              </div>
              <p className="text-slate-700 leading-relaxed">
                Documents structured workshops, seminars, and technical hackathons cultivating applied research methodology, intellectual property awareness, and industry engineering skills.
              </p>
            </div>
            <div className="p-3 space-y-1">
              <div className="font-bold text-emerald-900 uppercase tracking-wide text-[10px]">
                NAAC Criterion 5.3.3 &mdash; Student Participation &amp; Competitions
              </div>
              <p className="text-slate-700 leading-relaxed">
                Audits technical and co-curricular events organized at institutional and inter-collegiate levels, capturing verified turnout, institutional diversity, and merit outcomes.
              </p>
            </div>
          </div>
        </section>

        {/* 4. Audited Participation & Outcome KPI Strip */}
        <section className="space-y-1.5 break-inside-avoid">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
            3. Audited Participation, Attendance &amp; Outcome Metrics
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 border border-slate-300 divide-y sm:divide-y-0 sm:divide-x print:divide-y-0 print:divide-x divide-slate-300">
            <div className="p-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                Registered Squads
              </div>
              <div className="text-xl font-bold text-slate-950 tabular-nums mt-0.5">
                {eventTeams.length}
              </div>
              <div className="text-[10.5px] text-slate-600 tabular-nums">
                {totalStudents} verified participants
              </div>
            </div>
            <div className="p-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                Verified Gate Turnout
              </div>
              <div className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                {checkedInCount} / {eventTeams.length}
              </div>
              <div className="text-[10.5px] text-slate-600 tabular-nums">
                {squadTurnoutPct}% squads &bull; {presentMembersCount}/{totalStudents} members
              </div>
            </div>
            <div className="p-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                Participating HEIs
              </div>
              <div className="text-xl font-bold text-blue-800 tabular-nums mt-0.5">
                {collegeBreakdown.length}
              </div>
              <div className="text-[10.5px] text-slate-600">
                Distinct institutions represented
              </div>
            </div>
            <div className="p-3 text-center">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                Deliverables &amp; Certs
              </div>
              <div className="text-xl font-bold text-slate-950 tabular-nums mt-0.5">
                {eventSubmissions.length} / {eventCerts.length}
              </div>
              <div className="text-[10.5px] text-slate-600 tabular-nums">
                Submissions / Issued certs
              </div>
            </div>
          </div>
        </section>

        {/* Optional Narrative Summary & Guest Bio (renders cleanly even if blank) */}
        {(narrativeSummary.trim() || resourcePersonBio.trim() || geoPhotoNote.trim()) && (
          <section className="space-y-1.5 break-inside-avoid border border-slate-300 bg-slate-50/50 p-3 text-[11px]">
            <div className="font-bold text-slate-900 uppercase tracking-wide text-[10px]">
              Qualitative Summary &amp; Evidence Notes
            </div>
            {narrativeSummary.trim() && (
              <p className="text-slate-700 leading-relaxed">
                <strong>Summary:</strong> {narrativeSummary.trim()}
              </p>
            )}
            {resourcePersonBio.trim() && (
              <p className="text-slate-700 leading-relaxed">
                <strong>Resource Person / Guest:</strong> {resourcePersonBio.trim()}
              </p>
            )}
            {geoPhotoNote.trim() && (
              <p className="text-slate-700 leading-relaxed">
                <strong>Geo-Tagged Event Evidence:</strong> {geoPhotoNote.trim()}
              </p>
            )}
          </section>
        )}

        {/* Checkpoint & Mentor Telemetry Strip (when toggled) */}
        {(sections.checkpoints && eventCheckpoints.length > 0) || sections.mentorHelpdesk ? (
          <section className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 text-[11px] break-inside-avoid">
            {sections.checkpoints && eventCheckpoints.length > 0 && (
              <div className="border border-slate-300 p-3 space-y-1">
                <div className="font-bold text-slate-800 uppercase text-[10px]">
                  Checkpoint Verification Totals
                </div>
                <div className="space-y-0.5 text-slate-700 tabular-nums">
                  {eventCheckpoints.map((cp) => {
                    const count = eventScans.filter((s) => s.checkpointId === cp.id).length;
                    return (
                      <div key={cp.id} className="flex justify-between">
                        <span>{cp.name}</span>
                        <strong>{count} verified claims</strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {sections.mentorHelpdesk && (
              <div className="border border-slate-300 p-3 space-y-1">
                <div className="font-bold text-slate-800 uppercase text-[10px]">
                  Mentor Helpdesk Support Metrics
                </div>
                <div className="space-y-0.5 text-slate-700 tabular-nums">
                  <div className="flex justify-between">
                    <span>Total Helpdesk Tickets</span>
                    <strong>{eventMentorMetrics.total}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Resolved Tickets</span>
                    <strong>{eventMentorMetrics.resolvedCount}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Average Resolution Time</span>
                    <strong>{eventMentorMetrics.avgResolutionMinutes} min</strong>
                  </div>
                </div>
              </div>
            )}
          </section>
        ) : null}

        {/* 5. Participating Higher Education Institutions Table */}
        {sections.institutions && (
        <section className="space-y-1.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
            4. Institution-Wise Participation &amp; Gate Attendance Summary
          </h3>
          <div className="overflow-x-auto print:overflow-visible"><table className="w-full border-collapse border border-slate-300 text-[11px] tabular-nums">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                <th className="w-10 px-2.5 py-1.5 text-center font-bold border-r border-slate-300">#</th>
                <th className="px-3 py-1.5 text-left font-bold border-r border-slate-300">
                  Institution / College Name
                </th>
                <th className="w-24 px-3 py-1.5 text-right font-bold border-r border-slate-300">
                  Squads
                </th>
                <th className="w-24 px-3 py-1.5 text-right font-bold border-r border-slate-300">
                  Checked In
                </th>
                <th className="w-24 px-3 py-1.5 text-right font-bold border-r border-slate-300">
                  Participants
                </th>
                <th className="w-24 px-3 py-1.5 text-right font-bold">
                  Turnout
                </th>
              </tr>
            </thead>
            <tbody>
              {collegeBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-3 text-center text-slate-500 italic">
                    No squads registered yet — institution rows populate automatically as participants enroll.
                  </td>
                </tr>
              ) : (
                collegeBreakdown.map((row, idx) => {
                  const pct = row.squads > 0 ? Math.round((row.checkedIn / row.squads) * 100) : 0;
                  return (
                    <tr
                      key={row.college}
                      className={`border-b border-slate-200 break-inside-avoid ${
                        idx % 2 === 1 ? "bg-slate-50/60" : ""
                      }`}
                    >
                      <td className="px-2.5 py-1.5 text-center text-slate-500 border-r border-slate-200">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-1.5 font-medium text-slate-900 border-r border-slate-200">
                        {row.college}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-800 border-r border-slate-200">
                        {row.squads}
                      </td>
                      <td className="px-3 py-1.5 text-right text-emerald-700 font-semibold border-r border-slate-200">
                        {row.checkedIn}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-800 border-r border-slate-200">
                        {row.students}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-700">{pct}%</td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {collegeBreakdown.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t border-slate-300 font-bold text-slate-900">
                  <td colSpan={2} className="px-3 py-1.5 text-right border-r border-slate-300">
                    Total ({collegeBreakdown.length} Institutions)
                  </td>
                  <td className="px-3 py-1.5 text-right border-r border-slate-300">
                    {eventTeams.length}
                  </td>
                  <td className="px-3 py-1.5 text-right text-emerald-800 border-r border-slate-300">
                    {checkedInCount}
                  </td>
                  <td className="px-3 py-1.5 text-right border-r border-slate-300">
                    {totalStudents}
                  </td>
                  <td className="px-3 py-1.5 text-right">{squadTurnoutPct}%</td>
                </tr>
              </tfoot>
            )}
          </table></div>
        </section>
        )}

        {/* 6. Program Milestones & Evaluation Phases */}
        {sections.phases && (phases.length > 0 || (currentEvent.rules && currentEvent.rules.length > 0)) && (
          <section className="space-y-1.5 break-inside-avoid">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
              5. Program Structure, Milestones &amp; Compliance Guidelines
            </h3>
            {phases.length > 0 ? (
              <div className="overflow-x-auto print:overflow-visible"><table className="w-full border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                    <th className="w-16 px-2.5 py-1.5 text-left font-bold border-r border-slate-300">
                      Phase
                    </th>
                    <th className="w-44 px-3 py-1.5 text-left font-bold border-r border-slate-300">
                      Milestone Title
                    </th>
                    <th className="w-36 px-3 py-1.5 text-left font-bold border-r border-slate-300">
                      Deliverables
                    </th>
                    <th className="px-3 py-1.5 text-left font-bold">Evaluation Instructions</th>
                  </tr>
                </thead>
                <tbody>
                  {phases.map((p, idx) => {
                    const reqs = [
                      p.requireGithub ? "Git Repo" : null,
                      p.requireDemo ? "Live Demo" : null,
                      p.requireDeck ? "Deck / Doc" : null,
                    ].filter(Boolean);
                    return (
                      <tr
                        key={p.id}
                        className={`border-b border-slate-200 ${idx % 2 === 1 ? "bg-slate-50/60" : ""}`}
                      >
                        <td className="px-2.5 py-1.5 font-semibold text-slate-800 border-r border-slate-200">
                          Phase {p.order}
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-900 border-r border-slate-200">
                          {p.title}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700 border-r border-slate-200">
                          {reqs.length > 0 ? reqs.join(", ") : p.deliverablesLabel || "Standard"}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700 leading-snug">
                          {p.instructions || "Standard phase submission."}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            ) : (
              <ol className="list-decimal list-inside border border-slate-300 bg-slate-50/50 px-4 py-2.5 space-y-1 text-[11px] text-slate-700">
                {currentEvent.rules.map((rule, idx) => (
                  <li key={idx}>{rule}</li>
                ))}
              </ol>
            )}
          </section>
        )}

        {/* 7. Jury Rubrics & Merit Audit Summary */}
        {sections.meritAudit && (eventRubrics.length > 0 || meritRankings.length > 0) && (
          <section className="space-y-1.5 break-inside-avoid">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
              6. Rubric Calibration &amp; Normalized Merit Audit (Z-Score Method)
            </h3>

            {eventRubrics.length > 0 && (
              <div className="flex flex-wrap gap-2 text-[10.5px] pb-1">
                {eventRubrics.map((r) => (
                  <span
                    key={r.id}
                    className="border border-slate-300 bg-slate-50 px-2.5 py-1 font-medium text-slate-800 tabular-nums"
                  >
                    {r.name}: <strong>{r.weightPercentage}%</strong> (Max {r.maxPoints} pts)
                  </span>
                ))}
              </div>
            )}

            {meritRankings.length > 0 && (
              <div className="overflow-x-auto print:overflow-visible"><table className="w-full border-collapse border border-slate-300 text-[11px] tabular-nums">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                    <th className="w-14 px-2.5 py-1.5 text-center font-bold border-r border-slate-300">Rank</th>
                    <th className="px-3 py-1.5 text-left font-bold border-r border-slate-300">Squad Name</th>
                    <th className="px-3 py-1.5 text-left font-bold border-r border-slate-300">Institution</th>
                    <th className="w-16 px-2.5 py-1.5 text-right font-bold border-r border-slate-300">Judges</th>
                    <th className="w-24 px-3 py-1.5 text-right font-bold border-r border-slate-300">Raw Avg</th>
                    <th className="w-28 px-3 py-1.5 text-right font-bold">Z-Score Index</th>
                  </tr>
                </thead>
                <tbody>
                  {meritRankings.map((row, idx) => {
                    const team = eventTeams.find((t) => t.id === row.teamId);
                    return (
                      <tr
                        key={row.teamId}
                        className={`border-b border-slate-200 ${idx % 2 === 1 ? "bg-slate-50/60" : ""}`}
                      >
                        <td className="px-2.5 py-1.5 text-center font-bold text-slate-900 border-r border-slate-200">
                          #{row.rank}
                        </td>
                        <td className="px-3 py-1.5 font-semibold text-slate-900 border-r border-slate-200">
                          {row.teamName}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700 border-r border-slate-200">
                          {team?.collegeName || "Participant Institution"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-slate-700 border-r border-slate-200">
                          {row.judgeCount}
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-800 border-r border-slate-200">
                          {row.averageRawScore.toFixed(1)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-bold text-blue-900">
                          {row.averageNormalizedScore.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </section>
        )}

        {/* 8. Digital Validation & Verification (DVV) Attestation */}
        <section className="border border-slate-300 bg-slate-50/70 p-3.5 space-y-1.5 break-inside-avoid">
          <div className="text-[11px] font-bold text-slate-950 uppercase tracking-wide flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            <span>Digital Validation &amp; Verification (DVV) Compliance Statement</span>
          </div>
          <p className="text-[10.5px] text-slate-700 leading-relaxed">
            This institutional compliance record certifies that participant registrations, gate check-ins, project deliverables, and jury evaluations for <strong>{currentEvent.title}</strong> were digitally audited through cryptographic QR admit passes with duplicate-scan prevention. Multi-panel rubric marks undergo automated Z-Score standardization to eliminate evaluator leniency or severity variance, and completion credentials are issued with SHA-256 verification digests under institutional IQAC governance.
          </p>
        </section>

        {/* 9. Official Institutional Signatories */}
        <footer className="grid grid-cols-3 gap-6 pt-6 text-center border-t border-slate-300 break-inside-avoid">
          <div className="space-y-1">
            <div className="mx-auto w-4/5 border-b border-slate-500 h-5" />
            <div className="text-[11px] font-bold text-slate-950 uppercase tracking-wide pt-1">
              {coordinatorName}
            </div>
            <div className="text-[10px] text-slate-600">
              Event / Faculty Coordinator &bull; {institutionName}
            </div>
          </div>
          <div className="space-y-1">
            <div className="mx-auto w-4/5 border-b border-slate-500 h-5" />
            <div className="text-[11px] font-bold text-slate-950 uppercase tracking-wide pt-1">
              IQAC Coordinator
            </div>
            <div className="text-[10px] text-slate-600">
              Internal Quality Assurance Cell &bull; {institutionName}
            </div>
          </div>
          <div className="space-y-1">
            <div className="mx-auto w-4/5 border-b border-slate-500 h-5" />
            <div className="text-[11px] font-bold text-slate-950 uppercase tracking-wide pt-1">
              Head of Department / Dean
            </div>
            <div className="text-[10px] text-slate-600">
              Official Seal &amp; Approval &bull; {institutionName}
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
};
