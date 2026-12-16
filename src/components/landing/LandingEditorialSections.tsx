"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Award,
  FileCheck2,
  GitBranch,
  QrCode,
  ScanLine,
  ShieldCheck,
} from "lucide-react";

const COORDINATOR_QUOTES = [
  {
    quoteLead: "Our 40-team hackathon finished gate check-in in 11 minutes",
    quoteRest: "— and the NAAC Criteria 3.3.2 PDF was ready right after prizes.",
    role: "Faculty IQAC & Technical Coordinator",
    context: "Accreditation & Audit Governance",
  },
  {
    quoteLead: "Giving Gate Staff scanner-only logins kept event settings safe",
    quoteRest: "while three registration desks checked in squads simultaneously.",
    role: "Chief Student Convenor",
    context: "Annual Inter-Collegiate Technical Fest",
  },
  {
    quoteLead: "Strict and generous judging rooms balanced automatically",
    quoteRest: "so winners reflected true build quality rather than room luck.",
    role: "External Jury Chair",
    context: "24-Hour AI & Systems Buildathon",
  },
];

export const OutcomeSummaryBand: React.FC<{ onSetup: () => void }> = ({ onSetup }) => {
  const [quoteIdx, setQuoteIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setQuoteIdx((prev) => (prev + 1) % COORDINATOR_QUOTES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, []);

  const quote = COORDINATOR_QUOTES[quoteIdx];

  return (
    <section id="outcomes" className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto border-y border-slate-200/80">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
        {/* Left: 3 Staggered Capsule Proof Metrics */}
        <div className="lg:col-span-5 space-y-3.5">
          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-blue-700 pb-1">
            Built for high-turnout campus fests
          </div>

          <div className="w-full rounded-full border border-blue-200 bg-blue-700 text-white px-6 py-4 flex items-center justify-between gap-4 shadow-sm">
            <span className="text-2xl font-extrabold tracking-tight tabular-nums">&lt; 0.8s</span>
            <span className="text-xs font-medium text-blue-100 text-right">
              Offline QR gate check-in per squad
            </span>
          </div>

          <div className="w-full sm:w-[90%] rounded-full border border-slate-800 bg-[#0B1120] text-white px-6 py-4 flex items-center justify-between gap-4 shadow-sm">
            <span className="text-2xl font-extrabold tracking-tight">Balanced</span>
            <span className="text-xs font-medium text-slate-300 text-right">
              Fair panel scoring across strict &amp; generous rooms
            </span>
          </div>

          <div className="w-full sm:w-[82%] rounded-full border border-emerald-200 bg-emerald-50 text-emerald-950 px-6 py-4 flex items-center justify-between gap-4">
            <span className="text-2xl font-extrabold tracking-tight text-emerald-800 whitespace-nowrap shrink-0">
              1-Click
            </span>
            <span className="text-xs font-semibold text-emerald-800 text-right">
              Batch certificates &amp; NAAC 3.3.2 A4 PDF
            </span>
          </div>
        </div>

        {/* Right: Dual-Tone Georgia Serif Quote + Campus Formats */}
        <div className="lg:col-span-7 space-y-6">
          <blockquote
            className="text-2xl sm:text-3xl font-bold leading-[1.28] tracking-tight text-slate-950"
            style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
          >
            &ldquo;{quote.quoteLead}{" "}
            <span className="text-slate-500 font-normal">{quote.quoteRest}</span>&rdquo;
          </blockquote>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-slate-950">{quote.role}</div>
              <div className="text-xs text-slate-500">{quote.context}</div>
            </div>

            <div className="flex items-center gap-2">
              {COORDINATOR_QUOTES.map((q, idx) => (
                <button
                  key={q.role}
                  type="button"
                  onClick={() => setQuoteIdx(idx)}
                  aria-label={`View coordinator story ${idx + 1}`}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === quoteIdx
                      ? "w-8 bg-blue-700"
                      : "w-2.5 bg-slate-300 hover:bg-slate-400"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-700">
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
                24h / 36h Hackathons
              </span>
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
                Paper &amp; Project Expos
              </span>
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1">
                College Tech Councils
              </span>
            </div>
            <button
              type="button"
              onClick={onSetup}
              className="text-xs font-bold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1"
            >
              <span>Configure your format</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

const VOLUNTEER_ROLES_PREVIEW = [
  {
    id: "registration_desk",
    label: "Registration Desk",
    access: "Gate Scanner + On-Spot Registration + Name List",
    restricted: "Hides Rubric Judging, Cert Studio & Team Roles",
    ring: "ring-blue-500 bg-blue-950/90 text-blue-300",
    icon: QrCode,
  },
  {
    id: "gate_only",
    label: "Gate Security",
    access: "QR Ticket Scanner Only (Team & Member Check-In)",
    restricted: "Hides Event Editing, Submissions & Leaderboards",
    ring: "ring-emerald-500 bg-emerald-950/90 text-emerald-300",
    icon: ScanLine,
  },
  {
    id: "submissions_desk",
    label: "Submissions Desk",
    access: "Git Commit Checks + Phase Links + Name List",
    restricted: "Hides Judging Scores & Deleting Events",
    ring: "ring-indigo-400 bg-indigo-950/90 text-indigo-300",
    icon: GitBranch,
  },
  {
    id: "judging_panel",
    label: "Judging Panel",
    access: "Assigned Rubric Evaluation + Balanced Standings",
    restricted: "Hides Gate Check-In & NAAC Dossier Export",
    ring: "ring-amber-400 bg-amber-950/90 text-amber-300",
    icon: FileCheck2,
  },
  {
    id: "certificate_desk",
    label: "Cert & NAAC",
    access: "Certificate Studio + Bulk Dispatch + IQAC A4 Report",
    restricted: "Hides Modifying Gate Attendance & Judge Scores",
    ring: "ring-slate-300 bg-slate-800 text-white",
    icon: Award,
  },
];

export const VolunteerRolesBand: React.FC<{ onGoToAuth: (tab?: "signup" | "login") => void }> = ({
  onGoToAuth,
}) => {
  const [selectedRoleIdx, setSelectedRoleIdx] = useState(0);
  const activeRole = VOLUNTEER_ROLES_PREVIEW[selectedRoleIdx];

  return (
    <section
      id="roles"
      className="relative bg-[#0B1120] text-white py-20 sm:py-24 px-4 sm:px-6 overflow-hidden"
    >
      {/* Subtle architectural grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <div className="relative max-w-5xl mx-auto text-center space-y-8">
        <div className="space-y-3 max-w-2xl mx-auto">
          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-blue-400">
            Role-Scoped Floor Accounts
          </div>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
            Give volunteers only the desk they work
          </h2>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Create separate volunteer logins in seconds. Gate volunteers only see the scanner; judges only see assigned rubrics—no shared organizer passwords.
          </p>
        </div>

        {/* Interactive 5-Role Selector Strip */}
        <div className="pt-2 space-y-5">
          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-7">
            {VOLUNTEER_ROLES_PREVIEW.map((r, idx) => {
              const Icon = r.icon;
              const isSelected = idx === selectedRoleIdx;
              return (
                <button
                  key={r.id}
                  type="button"
                  onMouseEnter={() => setSelectedRoleIdx(idx)}
                  onClick={() => setSelectedRoleIdx(idx)}
                  className="group flex flex-col items-center gap-2 focus:outline-none"
                >
                  <div
                    className={`h-16 w-16 sm:h-20 sm:w-20 rounded-full flex items-center justify-center transition-all ${
                      isSelected
                        ? `ring-4 ${r.ring} scale-105 shadow-lg`
                        : "ring-1 ring-slate-700 bg-slate-900 text-slate-400 hover:ring-slate-500 hover:text-white"
                    }`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      isSelected ? "text-white" : "text-slate-400"
                    }`}
                  >
                    {r.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mx-auto max-w-2xl rounded-xl border border-slate-700/90 bg-slate-900/90 px-5 py-4 text-xs sm:text-sm text-slate-200 shadow-xl flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                <strong className="text-white">Allowed:</strong> {activeRole.access}
              </span>
            </div>
            <span className="hidden sm:inline text-slate-600">•</span>
            <span className="text-slate-400 text-xs">{activeRole.restricted}</span>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => onGoToAuth("signup")}
            className="rounded-lg bg-blue-600 px-6 py-3.5 text-sm font-bold text-white hover:bg-blue-500 transition inline-flex items-center gap-2 shadow-sm"
          >
            <span>Set Up Your Organizer Desk</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
