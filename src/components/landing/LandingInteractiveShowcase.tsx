"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  QrCode,
  GitBranch,
  FileCheck2,
  Award,
  GraduationCap,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  Printer,
  ChevronRight,
  ExternalLink,
  Code2,
  Trophy,
} from "lucide-react";
import { BorderBeam } from "@/components/ui/border-beam";
import { CountUp } from "@/components/ui/count-up";
import { SpotlightCard } from "@/components/ui/spotlight-card";

export const LandingInteractiveShowcase: React.FC<{
  onLaunchOrganizer: () => void;
  onOpenStudentPortal: () => void;
}> = ({ onLaunchOrganizer, onOpenStudentPortal }) => {
  const [activeTab, setActiveTab] = useState<
    "qr" | "git" | "judging" | "certs" | "naac"
  >("qr");

  // Tab 1: QR Pass View state
  const [qrPassMode, setQrPassMode] = useState<"wallet" | "standee">("wallet");

  // Tab 3: Z-Score demo state
  const [judgeScore, setJudgeScore] = useState<number>(8);
  const [judgeType, setJudgeType] = useState<"strict" | "lenient">("strict");

  // Calculate live z-score
  // Strict judge: mean = 5.5, sd = 1.2
  // Lenient judge: mean = 8.5, sd = 1.0
  const mean = judgeType === "strict" ? 5.5 : 8.5;
  const sd = judgeType === "strict" ? 1.2 : 1.0;
  const zScore = ((judgeScore - mean) / sd).toFixed(2);
  const normalizedOutOf100 = Math.min(
    100,
    Math.max(0, Math.round(50 + Number(zScore) * 18))
  );

  // Tab 4: Certificate preview recipient
  const [certRecipient, setCertRecipient] = useState<
    "Aditya Krishnan" | "Karthik Raja" | "Sneha Roy"
  >("Aditya Krishnan");
  const [certType, setCertType] = useState<"participation" | "winner">("winner");
  const prefersReducedMotion = useReducedMotion();

  const tabs = [
    { id: "qr" as const, label: "1. QR Admit Passes", icon: QrCode },
    { id: "git" as const, label: "2. Git Commit Radar", icon: GitBranch },
    { id: "judging" as const, label: "3. Fair Panel Judging", icon: FileCheck2 },
    { id: "certs" as const, label: "4. Certificate Studio", icon: Award },
    { id: "naac" as const, label: "5. NAAC IQAC Dossier", icon: GraduationCap },
  ];

  return (
    <SpotlightCard
      spotlightColor="rgba(29, 78, 216, 0.045)"
      spotlightSize={480}
      className="rounded-3xl border border-slate-200 bg-white shadow-sm"
    >
      <BorderBeam
        duration={18}
        borderWidth={1.5}
        colorFrom="rgba(29, 78, 216, 0.4)"
        colorTo="rgba(5, 150, 105, 0.35)"
      />
      {/* Top Interactive Tab Bar */}
      <div className="border-b border-slate-200 bg-slate-50/80 px-3 sm:px-5 py-2.5">
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1 sm:gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                  active
                    ? "text-blue-700"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="showcase-tab-pill"
                    transition={{ type: "spring", stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-xl bg-white shadow-sm border border-slate-200"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Interactive Stage */}
      <div className="p-5 sm:p-8 overflow-hidden">
        <motion.div
          key={activeTab}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8, filter: "blur(3px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
        {/* TAB 1: QR PASSES */}
        {activeTab === "qr" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <QrCode className="h-3.5 w-3.5 text-blue-600" />
                Zero Gate Bottlenecks
              </span>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 leading-tight">
                Encrypted QR Passes &amp; Printable Standees
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Print A4 posters for notice boards. Students scan on mobile to claim verified Admit Tokens.
              </p>

              {/* Mode Toggle */}
              <div className="flex items-center gap-2 pt-2">
                <button
                  onClick={() => setQrPassMode("wallet")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    qrPassMode === "wallet"
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Mobile Wallet Pass</span>
                </button>
                <button
                  onClick={() => setQrPassMode("standee")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    qrPassMode === "standee"
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>A4 Notice Board Poster</span>
                </button>
              </div>

              <div className="pt-2">
                <button
                  onClick={onLaunchOrganizer}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 transition"
                >
                  <span>Get Started with QR Registration</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Right: Live Interactive Card Render */}
            <div className="lg:col-span-7 flex justify-center">
              {qrPassMode === "wallet" ? (
                <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-slate-900 p-5 text-white shadow-xl space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <div className="h-6 w-6 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-xs text-white">
                        F
                      </div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-slate-300">
                        FESTRA Wallet Pass
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase">
                      Verified Admit
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-400">
                      24h AI Systems Hackathon
                    </div>
                    <div className="font-extrabold text-xl tracking-tight">
                      Team Nexus Protocol
                    </div>
                    <div className="text-xs text-slate-400">
                      Aditya Krishnan • NIT Trichy
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white p-3.5 flex items-center justify-between gap-3 text-slate-900">
                    <div className="relative h-16 w-16 bg-slate-900 rounded-xl p-1 flex items-center justify-center flex-shrink-0 overflow-hidden">
                      <QrCode className="h-14 w-14 text-white" />
                      <div className="pointer-events-none absolute inset-x-1 h-0.5 bg-blue-400 shadow-[0_0_8px_2px_rgba(96,165,250,0.75)] animate-festra-scanline" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-slate-500">Admit Token</div>
                      <div className="font-bold text-base text-blue-600 tabular-nums">CF-TKT-6751</div>
                      <div className="text-[11px] text-slate-500">Ready for Gate Check-In</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full max-w-sm rounded-3xl border-2 border-blue-600 bg-white p-5 text-center space-y-3 shadow-lg">
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="font-bold text-sm text-slate-900">FESTRA 2026</span>
                    <span className="text-[11px] font-semibold text-blue-700 uppercase bg-blue-50 px-2.5 py-0.5 rounded-full">
                      Campus Flyer
                    </span>
                  </div>
                  <h4 className="font-extrabold text-lg text-slate-950 tracking-tight">
                    HackCampus 24h Sprint
                  </h4>
                  <div className="rounded-2xl border-2 border-dashed border-blue-300 p-3 mx-auto w-fit">
                    <QrCode className="h-28 w-28 text-slate-900" />
                  </div>
                  <div className="text-xs font-bold text-blue-600 uppercase">
                    Scan with any phone to register
                  </div>
                  <div className="text-[11px] text-slate-500">
                    festra.io/?view=portal&amp;event=hack-ai-2026
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: GIT COMMIT RADAR */}
        {activeTab === "git" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <Code2 className="h-3.5 w-3.5 text-blue-600" />
                Anti-Plagiarism Engine
              </span>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 leading-tight">
                Live Commit Velocity &amp; Milestone Audits
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Verify real sprint progress across Abstract, Prototype, and Code Freeze checkpoints—blocking last-minute pre-built uploads.
              </p>

              <div className="space-y-2 pt-2 text-xs">
                <div className="flex items-center gap-2 text-slate-700 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Phase 1: Abstract &amp; Architecture Lock (Verified)</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Phase 2: Working Deployed Prototype (Audited)</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Phase 3: Code Freeze Checkpoint (#9f2a7bc1 Locked)</span>
                </div>
              </div>
            </div>

            {/* Right: Mock Git Terminal */}
            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5 font-mono text-xs text-slate-300 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-1.5">
                    <Code2 className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-slate-400 text-[11px]">github-repo-check</span>
                  </div>
                  <span className="text-emerald-400 text-[11px] font-bold">VERIFIED</span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="text-slate-500">$ festra audit --repo github.com/squad/nexus --freeze</div>
                  <div className="text-blue-400">✓ Audited 28 git commits authored within 24-hr sprint window.</div>
                  <div className="text-emerald-400">✓ Plagiarism similarity check: 4.2% (Passed threshold &lt; 15%).</div>
                  <div className="text-amber-400">✓ No 11th-hour zip code injection detected. Cadence normal.</div>
                  <div className="text-slate-400">Commit Freeze Hash: <span className="text-white">#c41f9a88</span> [Frozen for Jury]</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FAIR PANEL BALANCING */}
        {activeTab === "judging" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                Zero Judging Bias
              </span>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 leading-tight">
                Fair Panel Score Balancing
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Automatically balances strict and generous judging panels so strong teams win on real quality—never luck of room assignment.
              </p>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 shrink-0">Judge Panel Type:</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setJudgeType("strict")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                        judgeType === "strict"
                          ? "bg-rose-600 text-white"
                          : "bg-white text-slate-600"
                      }`}
                    >
                      Strict Judge (Avg 5.5)
                    </button>
                    <button
                      onClick={() => setJudgeType("lenient")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                        judgeType === "lenient"
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-600"
                      }`}
                    >
                      Generous Judge (Avg 8.5)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold">
                    <span>Raw Score Given:</span>
                    <span className="font-bold text-sm text-blue-600 tabular-nums">{judgeScore} / 10</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={judgeScore}
                    onChange={(e) => setJudgeScore(Number(e.target.value))}
                    className="w-full mt-1 accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Right: Fair Balanced Score Live Output */}
            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 uppercase">
                    Balanced Panel Result
                  </span>
                  <span className="text-xs font-semibold text-emerald-700">
                    Fairness Guaranteed
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-white p-4 border border-blue-100 space-y-1">
                    <div className="text-xs font-medium text-slate-500">Panel Comparison</div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-slate-950 tabular-nums">
                      {judgeScore >= mean ? "Above Avg" : "Below Avg"}
                    </div>
                    <div className="text-[11px] text-slate-500">Compared to this room&apos;s {mean}/10 average</div>
                  </div>

                  <div className="rounded-xl bg-white p-4 border border-blue-100 space-y-1">
                    <div className="text-xs font-medium text-slate-500">Final Balanced Rating</div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-emerald-600 tabular-nums">
                      {normalizedOutOf100} / 100
                    </div>
                    <div className="text-[11px] text-slate-500">Fair rank score across every panel</div>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  An 8/10 from a <strong>Strict Judge</strong> scales up to <strong>88 / 100</strong> (top contender), while an 8/10 from a <strong>Generous Judge</strong> adjusts to <strong>41 / 100</strong> so panels stay comparable.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CERTIFICATE STUDIO */}
        {activeTab === "certs" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <Award className="h-3.5 w-3.5 text-blue-600" />
                1-Click Bulk Generator
              </span>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 leading-tight">
                Instant Custom Certificates &amp; Winner Medals
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Upload Canva or Figma templates once and batch-issue verifiable participation and winner certificates straight from the leaderboard.
              </p>

              {/* Recipient Switcher */}
              <div className="space-y-2 pt-1 text-xs">
                <div className="flex gap-2">
                  <button
                    onClick={() => setCertType("winner")}
                    className={`px-3 py-1.5 rounded-xl font-bold transition ${
                      certType === "winner"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    1st Prize Winner Pass
                  </button>
                  <button
                    onClick={() => setCertType("participation")}
                    className={`px-3 py-1.5 rounded-xl font-bold transition ${
                      certType === "participation"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    Uniform Participation Pass
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">Test Recipient:</span>
                  {(["Aditya Krishnan", "Karthik Raja", "Sneha Roy"] as const).map((name) => (
                    <button
                      key={name}
                      onClick={() => setCertRecipient(name)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                        certRecipient === name
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {name.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Live Certificate Graphic Preview */}
            <div className="lg:col-span-7 flex justify-center">
              <div className="w-full max-w-md rounded-2xl border-4 border-blue-600 bg-white p-6 shadow-xl relative overflow-hidden text-center space-y-3">
                <div className="text-[11px] uppercase font-semibold tracking-widest text-slate-500">
                  National Institute of Technology • FESTRA 2026
                </div>
                <div className="font-extrabold text-xl tracking-tight text-slate-950">
                  {certType === "winner" ? "Certificate of Excellence" : "Certificate of Participation"}
                </div>
                <div className="text-xs text-slate-500">This credential is proud to verify that</div>
                <div className="font-extrabold text-2xl text-blue-600 tracking-tight border-b-2 border-dashed border-slate-200 pb-1 mx-8">
                  {certRecipient}
                </div>
                <div className="text-xs text-slate-600">
                  {certType === "winner"
                    ? "Secured 1st Place Champions in HackCampus 24h AI Systems Hackathon with Project Nexus."
                    : "Actively participated in the HackCampus 24h AI Systems Sprint at NIT Trichy."}
                </div>

                <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100">
                  <span>ID: CERT-2026-8842</span>
                  <span className="text-emerald-600 font-bold">✓ Cryptographically Verified</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: NAAC DOSSIER */}
        {activeTab === "naac" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                <GraduationCap className="h-3.5 w-3.5 text-blue-600" />
                Accreditation Ready
              </span>
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 leading-tight">
                1-Click NAAC IQAC 3.3.2 &amp; 5.3.3 Reports
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Export structured PDF compliance dossiers with verified attendance counts, institutional diversity, and jury distributions in seconds.
              </p>

              <button
                onClick={onLaunchOrganizer}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition shadow-sm"
              >
                <span>Create Account to Export Dossiers</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Right: Mock NAAC Report Summary */}
            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm space-y-3 text-xs">
                <div className="flex items-center justify-between border-b pb-2">
                  <div className="font-bold text-base text-slate-950">IQAC Compliance Dossier</div>
                  <span className="rounded-full bg-blue-50 text-blue-700 font-semibold px-2.5 py-0.5 text-[11px]">
                    Criterion 3.3.2
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500 font-semibold">Total Participants</div>
                    <div className="font-extrabold text-xl text-slate-950 tabular-nums">
                      <CountUp to={142} durationMs={750} />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500 font-semibold">Outside Colleges</div>
                    <div className="font-extrabold text-xl text-blue-600 tabular-nums">
                      <CountUp to={18} durationMs={750} />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] text-slate-500 font-semibold">Gender Diversity</div>
                    <div className="font-extrabold text-xl text-emerald-600 tabular-nums">
                      <CountUp to={38} durationMs={750} suffix="% F" />
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200">
                  ✓ Verified Attendee Signatures Attached<br />
                  ✓ Statistical Score Distributions Graph Included<br />
                  ✓ Signed by Faculty Coordinator &amp; Technical Council President
                </div>
              </div>
            </div>
          </div>
        )}
        </motion.div>
      </div>
    </SpotlightCard>
  );
};
