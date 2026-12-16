"use client";

import React, { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  FileText,
  GitBranch,
  Printer,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

type StageId = "gate" | "judging" | "certs";

const STAGES: Array<{ id: StageId; label: string; badge: string }> = [
  { id: "gate", label: "Gate Check-In", badge: "0.4s QR Scan" },
  { id: "judging", label: "Code & Fair Judging", badge: "Bias Balanced" },
  { id: "certs", label: "Certs & NAAC PDF", badge: "1-Click Export" },
];

export const HeroProductMockup: React.FC<{ onActionClick?: () => void }> = ({
  onActionClick,
}) => {
  const [activeStage, setActiveStage] = useState<StageId>("gate");
  const [isPaused, setIsPaused] = useState(false);

  // Auto-cycle smoothly across the 3 product stages so the console feels alive on arrival
  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      setActiveStage((prev) =>
        prev === "gate" ? "judging" : prev === "judging" ? "certs" : "gate"
      );
    }, 4200);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  return (
    <div
      className="relative mx-auto w-full max-w-5xl text-left select-none"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_24px_60px_-24px_rgba(11,17,32,0.18)]">
        {/* Window Chrome Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/90 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800">
            <span className="h-6 w-6 rounded-md bg-[#0B1120] text-white font-mono text-[11px] inline-flex items-center justify-center">
              FE
            </span>
            <span>Festra Live Workspace</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Preview
            </span>
          </div>

          <div className="hidden md:flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1 text-[11px] text-slate-500">
            <span className="text-emerald-600 font-semibold">https://</span>
            <span className="font-mono font-medium text-slate-700">
              festra.campus.edu/hackcampus-2026
            </span>
          </div>

          <span className="font-mono text-[11px] font-semibold text-slate-500 hidden sm:inline">
            50 Squads Enrolled
          </span>
        </div>

        {/* Clean Single-Focus Stage Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {STAGES.map((stage) => {
              const active = activeStage === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setActiveStage(stage.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all flex items-center gap-2 ${
                    active
                      ? "bg-blue-700 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  {stage.id === "gate" && <ScanLine className="h-3.5 w-3.5" />}
                  {stage.id === "judging" && <TrendingUp className="h-3.5 w-3.5" />}
                  {stage.id === "certs" && <Award className="h-3.5 w-3.5" />}
                  <span>{stage.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onActionClick}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-blue-300 hover:text-blue-700 transition"
          >
            <Printer className="h-3.5 w-3.5 text-blue-700" />
            <span>Launch Full Workspace →</span>
          </button>
        </div>

        {/* Stage Body — Clean 2-Card Layout per Workflow Stage */}
        <div className="p-5 sm:p-7 bg-[#F7F9FC] min-h-[340px] flex items-center">
          {/* STAGE 1: ANIMATED QR GATE CHECK-IN */}
          {activeStage === "gate" && (
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-center animate-in fade-in duration-500">
              {/* Animated Laser Scan Pass */}
              <div className="lg:col-span-6 rounded-xl border border-blue-200/80 bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      Student Digital Admit Pass
                    </div>
                    <div className="text-sm font-bold text-slate-950">
                      Aditya Sharma • Squad Nexus Protocol
                    </div>
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    Verified
                  </span>
                </div>

                {/* Live Scanning QR Box */}
                <div className="flex items-center gap-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4">
                  <div className="relative h-20 w-20 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                    <QrCode className="h-14 w-14 text-slate-900" />
                    {/* Animated sweeping laser beam */}
                    <div className="absolute inset-x-1 h-0.5 bg-blue-600 shadow-[0_0_8px_2px_rgba(37,99,235,0.65)] animate-festra-scanline" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="font-mono text-xs font-bold text-slate-900">
                      CF-TKT-6751-NX
                    </div>
                    <div className="text-xs text-slate-600">
                      Checked in at <strong>Gate B • Mech Block</strong>
                    </div>
                    <div className="font-mono text-[11px] text-emerald-700 font-semibold">
                      ● 4 / 4 Squad Members Marked Present
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Gate Turnout Feed */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono">
                    Auditorium Turnout Meter
                  </div>
                  <span className="font-mono text-xs font-bold text-blue-700">46 / 50 Squads</span>
                </div>

                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full w-[92%] rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-700" />
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between rounded-lg bg-emerald-50/70 border border-emerald-200 px-3 py-2.5">
                    <div className="font-bold text-slate-900">Nexus Protocol</div>
                    <span className="font-mono text-[11px] font-bold text-emerald-700">
                      0.4s scan • Verified
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200/70 px-3 py-2.5">
                    <div className="font-semibold text-slate-700">Aura Vision (3 Members)</div>
                    <span className="font-mono text-[11px] text-slate-500">Checked in 1m ago</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200/70 px-3 py-2.5">
                    <div className="font-semibold text-slate-700">Circuit Breakers</div>
                    <span className="font-mono text-[11px] text-slate-500">Checked in 3m ago</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STAGE 2: CODE MILESTONES & FAIR BALANCED JUDGING */}
          {activeStage === "judging" && (
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-center animate-in fade-in duration-500">
              {/* Git Commit Verification Card */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <GitBranch className="h-4 w-4 text-blue-700" />
                    <span>Git Commit Audit</span>
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    28 Fresh Commits
                  </span>
                </div>

                <div className="rounded-lg bg-[#0B1120] p-3.5 font-mono text-xs text-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-emerald-400 text-[11px]">
                    <span>nexus-protocol / main</span>
                    <span>VERIFIED</span>
                  </div>
                  <div className="truncate">
                    <span className="text-blue-400">commit 8f3c1a</span> &bull; Live demo deployed
                  </div>
                  <div className="truncate text-slate-400 flex items-center gap-1.5">
                    <span className="text-blue-400">commit 4b29df</span> &bull; Prototype milestones
                    <span className="inline-block h-3 w-1.5 bg-emerald-400 animate-pulse" />
                  </div>
                </div>
              </div>

              {/* Intuitive Fair Panel Balancing Bars */}
              <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900">
                    Fair Panel Balancing (Auto-Adjusted)
                  </div>
                  <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-sm">
                    Strict vs Generous
                  </span>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-900">
                        #1 Nexus Protocol <span className="text-slate-500 font-normal">(Strict Panel)</span>
                      </span>
                      <span className="font-mono font-bold text-blue-700">94.6 / 100</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full w-[94%] rounded-full bg-blue-700 transition-all duration-700" />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-800">
                        #2 Aura Vision <span className="text-slate-500 font-normal">(Generous Panel)</span>
                      </span>
                      <span className="font-mono font-bold text-slate-700">91.2 / 100</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full w-[91%] rounded-full bg-emerald-600 transition-all duration-700" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STAGE 3: CERTIFICATES & NAAC A4 DOSSIER */}
          {activeStage === "certs" && (
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-center animate-in fade-in duration-500">
              {/* Winner Certificate Card */}
              <div className="lg:col-span-6 rounded-xl border border-amber-200 bg-white p-5 shadow-xs space-y-3 relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-sm">
                    Verified Certificate
                  </span>
                  <Sparkles className="h-4 w-4 text-amber-500 animate-festra-sparkle" />
                </div>

                <div
                  className="text-lg font-bold text-slate-950"
                  style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
                >
                  Certificate of Excellence
                </div>
                <p className="text-xs text-slate-600">
                  Presented to <strong>Aditya Sharma</strong> for 1st Place in HackCampus 24h AI using your uploaded crest &amp; dean signature.
                </p>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono text-emerald-700 font-semibold">
                  <span>✓ QR /verify/CF-904 Active</span>
                  <ShieldCheck className="h-4 w-4" />
                </div>
              </div>

              {/* Complete NAAC A4 Dossier Card */}
              <div className="lg:col-span-6 rounded-xl border border-slate-300 bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-950">
                    <FileText className="h-4 w-4 text-blue-700" />
                    <span>NAAC Criteria 3.3.2 &amp; 5.3.3 A4 PDF</span>
                  </div>
                  <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-sm">
                    PRINT READY
                  </span>
                </div>

                <div className="space-y-2 text-xs text-slate-700">
                  <div className="flex items-center justify-between">
                    <span>Participating Colleges Breakdown</span>
                    <span className="font-mono font-bold text-emerald-700">14 HEIs ✓</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Verified Attendance Roster</span>
                    <span className="font-mono font-bold text-emerald-700">184 Students ✓</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Coordinator &amp; Dean Signatories</span>
                    <span className="font-mono font-bold text-emerald-700">Formatted ✓</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
