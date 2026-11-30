"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import {
  ShieldCheck,
  QrCode,
  GitBranch,
  Award,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  Lock,
  Mail,
  User,
  Building,
  Layers,
  Sparkles,
  Menu,
  X,
  ChevronDown,
  HelpCircle,
  FileCheck2,
  Clock,
  ExternalLink,
  ChevronRight,
  Code2,
} from "lucide-react";
import {
  Card1QrPassSvg,
  Card2GitRadarSvg,
  Card3ZScoreSvg,
  Card4CertificateSvg,
  EventPipelineSvg,
} from "./LandingSvgAnimations";
import { HeroProductMockup } from "./HeroProductMockup";
import { LandingInteractiveShowcase } from "./LandingInteractiveShowcase";

export const LandingPage: React.FC = () => {
  const { setViewMode, currentUser, registerAccount, loginAccount, logout } = useStore();

  // Mobile Menu State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // How It Works Perspective Tab: "organizer" | "student"
  const [howItWorksRole, setHowItWorksRole] = useState<"organizer" | "student">(
    "organizer"
  );

  // FAQ Accordion Open State (index of open item or null)
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Auth Section State ("signup" | "login") & Selected Plan
  const [authTab, setAuthTab] = useState<"signup" | "login">("signup");
  const [selectedPlan, setSelectedPlan] = useState<"single" | "pro" | "enterprise">("pro");

  // Create Account Form State
  const [signupOrg, setSignupOrg] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");

  // Log In Form State
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const goToAuth = (tab: "signup" | "login", plan?: "single" | "pro" | "enterprise") => {
    setAuthTab(tab);
    setAuthError(null);
    if (plan) setSelectedPlan(plan);
    setIsMobileMenuOpen(false);
    const el = document.getElementById("auth");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const scrollToPricing = () => {
    setIsMobileMenuOpen(false);
    const el = document.getElementById("pricing");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleCreateAccount = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!signupOrg.trim() || !signupName.trim() || !signupEmail.trim()) {
      setAuthError("Please fill in your institution, name, and email address.");
      return;
    }
    if (signupPassword.length < 6) {
      setAuthError("Password must be at least 6 characters.");
      return;
    }
    const res = registerAccount({
      email: signupEmail,
      password: signupPassword,
      name: signupName,
      institution: signupOrg,
      plan: selectedPlan,
    });
    if (!res.ok) {
      setAuthError(res.error || "Could not create account.");
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!loginEmail.trim() || loginPassword.length < 6) {
      setAuthError("Please enter a valid email and password (min 6 characters).");
      return;
    }
    const res = loginAccount(loginEmail, loginPassword);
    if (!res.ok) {
      setAuthError(res.error || "Invalid email or password.");
    }
  };

  const handleQuickTestLogin = () => {
    setAuthError(null);
    setLoginEmail("test@festra.app");
    setLoginPassword("Test@123");
    const res = loginAccount("test@festra.app", "Test@123");
    if (!res.ok) {
      setAuthError(res.error || "Test login failed.");
    }
  };

  const faqItems = [
    {
      q: "Can we print physical flyers and standees for campus notice boards?",
      a: "Yes! Festra features a built-in A4 Notice Board Poster and Desk Standee generator. With one click, organizers generate high-resolution, print-ready posters displaying a scannable QR code, track schedule, venue, and cash prizes. Students scan with their phone camera to instantly view tracks and register.",
    },
    {
      q: "How does the Gaussian Z-score calculation eliminate judge bias?",
      a: "Different judges naturally have different grading thresholds—some are strict (averaging 5.5/10) while others are lenient (averaging 8.5/10). Festra uses the statistical Gaussian formula Z = (X - μ) / σ to calculate how far each team's score is from their specific judge's average. This neutralizes rating skew and ensures genuine technical merit wins.",
    },
    {
      q: "Can we upload our own custom certificate designs from Canva or Figma?",
      a: "Absolutely. The Certificate Studio allows you to upload any custom background image (PNG, SVG, or JPG) designed in Canva or Figma. You can freely position college logos, signature blocks, and dynamic placeholders like {{student_name}}, {{team_name}}, and {{place_label}}.",
    },
    {
      q: "How does the Git Commit Radar prevent pre-built code dumping?",
      a: "Festra enforces 3 progressive milestone checkpoints (Abstract Architecture, Working Deployed Prototype, and Code Freeze). During the hackathon window, Festra audits commit velocity and commit author timestamps to verify that software was built live rather than dumped from a pre-existing GitHub tutorial.",
    },
    {
      q: "Does this generate compliant reports for NAAC and NIRF accreditation?",
      a: "Yes. Festra compiles verified participant demographics, institutional diversity ratios, gender distribution, statistical judge distributions, and faculty signatures into structured IQAC audit reports directly mapped to NAAC Criteria 3.3.2 (Workshops/Seminars) and 5.3.3 (Sports/Cultural Events).",
    },
    {
      q: "Can Festra be used for free events as well as paid hackathons?",
      a: "Yes. Every event track can be configured as 100% Free Entry or Paid Entry with custom squad pricing. For paid events, Festra verifies student 12-digit Bank UTR / UPI reference IDs before issuing digital admit passes.",
    },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans selection:bg-blue-600 selection:text-white overflow-x-clip">
      {/* 1. TOP APPLICATION NAVIGATION (APPLE GLASSMORPHISM THEME) */}
      <header className="fixed top-0 inset-x-0 z-50 w-full apple-glass transition-all duration-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="flex items-center gap-2.5 cursor-pointer group"
            >
              <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 flex items-center justify-center text-white font-fortnite text-xl shadow-[0_2px_8px_rgba(37,99,235,0.32),inset_0_1px_0_rgba(255,255,255,0.4)] transition-transform duration-200 group-hover:scale-105">
                F
              </div>
              <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
                FESTRA<span className="text-blue-600">.</span>
              </span>
            </div>
          </div>

          {/* Desktop Navigation Links - Apple Title Case with Frosted Hover */}
          <nav className="hidden md:flex items-center gap-1 lg:gap-1.5 text-[13px] font-medium text-slate-600 whitespace-nowrap">
            <a
              href="#features"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Features
            </a>
            <a
              href="#showcase"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Live Showcase
            </a>
            <a
              href="#how-it-works"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              How It Works
            </a>
            <a
              href="#comparison"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Comparison
            </a>
            <a
              href="#pricing"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="px-2.5 lg:px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              FAQ
            </a>
          </nav>

          {/* Header Action Buttons - Apple Frosted & Vibrant Blue Pills */}
          <div className="hidden sm:flex items-center gap-2 shrink-0 whitespace-nowrap">
            {currentUser ? (
              <>
                <button
                  onClick={() => setViewMode("dashboard")}
                  className="rounded-full bg-gradient-to-b from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_10px_rgba(37,99,235,0.32),inset_0_1px_0_rgba(255,255,255,0.35)] hover:shadow-[0_4px_16px_rgba(37,99,235,0.42)] active:scale-95 transition-all duration-150 flex items-center gap-1.5 group whitespace-nowrap"
                >
                  <span>Dashboard ({currentUser.name})</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                </button>
                <button
                  onClick={logout}
                  className="rounded-full apple-glass-pill px-4 py-1.5 text-[13px] font-medium text-rose-600 hover:text-rose-700 hover:bg-rose-50/80 shadow-[0_1px_2px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.95)] active:scale-95 transition-all duration-150 whitespace-nowrap"
                >
                  Log Out
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => goToAuth("login")}
                  className="rounded-full apple-glass-pill px-4 py-1.5 text-[13px] font-medium text-slate-700 hover:text-slate-950 hover:bg-white/85 shadow-[0_1px_2px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.95)] active:scale-95 transition-all duration-150 whitespace-nowrap"
                >
                  Log In
                </button>
                <button
                  onClick={() => goToAuth("signup")}
                  className="rounded-full bg-gradient-to-b from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_10px_rgba(37,99,235,0.32),inset_0_1px_0_rgba(255,255,255,0.35)] hover:shadow-[0_4px_16px_rgba(37,99,235,0.42)] active:scale-95 transition-all duration-150 flex items-center gap-1.5 group whitespace-nowrap"
                >
                  <span>Create Account</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
                </button>
              </>
            )}
          </div>

          {/* Mobile Menu Hamburger Toggle */}
          <div className="flex sm:hidden items-center gap-2">
            <button
              onClick={() => goToAuth("signup")}
              className="rounded-full bg-blue-600 px-3.5 py-1 text-xs font-semibold text-white shadow-sm"
            >
              Get Started
            </button>
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-2 rounded-full apple-glass-pill text-slate-700 hover:bg-white/80 active:scale-95 transition-all"
              aria-label="Toggle Navigation Menu"
            >
              {isMobileMenuOpen ? (
                <X className="h-4.5 w-4.5" />
              ) : (
                <Menu className="h-4.5 w-4.5" />
              )}
            </button>
          </div>
        </div>

        {/* Responsive Mobile Drawer - Apple Glass Sheet */}
        {isMobileMenuOpen && (
          <div className="sm:hidden border-t border-black/[0.06] bg-white/85 backdrop-blur-2xl px-5 py-4 space-y-3 shadow-2xl">
            <nav className="flex flex-col gap-1 text-[14px] font-medium text-slate-700">
              <a
                href="#features"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                Features
              </a>
              <a
                href="#showcase"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                Live Interactive Showcase
              </a>
              <a
                href="#how-it-works"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                How It Works
              </a>
              <a
                href="#comparison"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                Comparison
              </a>
              <a
                href="#pricing"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                Pricing
              </a>
              <a
                href="#faq"
                onClick={() => setIsMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl hover:bg-slate-900/[0.04] transition"
              >
                FAQ
              </a>
            </nav>
            <div className="pt-2 border-t border-black/[0.06] flex flex-col gap-2">
              <button
                onClick={() => goToAuth("login")}
                className="w-full py-2.5 rounded-full apple-glass-pill text-[13px] font-medium text-slate-800 text-center active:scale-98 transition"
              >
                Log In
              </button>
              <button
                onClick={() => goToAuth("signup")}
                className="w-full py-2.5 rounded-full bg-gradient-to-b from-blue-600 to-blue-700 text-[13px] font-medium text-white text-center shadow-[0_2px_8px_rgba(37,99,235,0.3)] active:scale-98 transition"
              >
                Create Account
              </button>
            </div>
          </div>
        )}
      </header>

      {/* 2. HERO SECTION */}
      <section className="relative px-4 pt-24 sm:pt-28 pb-12 sm:pb-20 max-w-5xl mx-auto text-center space-y-6 overflow-hidden">
        {/* Subtle Ambient Radial Glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-blue-50/60 rounded-full blur-3xl pointer-events-none -z-10" />

        {/* Eyebrow Category Pill */}
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50/90 px-3.5 py-1 text-xs font-semibold text-blue-700 shadow-xs">
          <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
          <span>ACCREDITED EVENT INFRASTRUCTURE FOR COLLEGES & UNIVERSITIES</span>
        </div>

        {/* Headline in authentic Fortnite Typography */}
        <h1 className="font-fortnite text-4xl sm:text-6xl md:text-7xl tracking-tight text-blue-950 uppercase leading-none max-w-4xl mx-auto">
          THE OPERATING SYSTEM FOR COLLEGE HACKATHONS & <span className="text-blue-600">TECH FESTS.</span>
        </h1>

        {/* Concise Value Proposition */}
        <p className="text-sm sm:text-base md:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed">
          Eliminate chaotic Google Forms, Excel judge arguments, Canva certificate copy-pasting, and last-minute NAAC panic.
          One unified platform for printable QR entrance posters, Git commit milestone verification, fair Gaussian Z-score rubrics, and automated IQAC accreditation dossiers.
        </p>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            onClick={() => goToAuth("signup")}
            className="rounded-xl bg-blue-600 px-6 sm:px-7 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-lg shadow-blue-600/25 flex items-center gap-2"
          >
            <span>Get Started — Create Account</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            onClick={scrollToPricing}
            className="rounded-xl border border-slate-300 bg-white px-6 sm:px-7 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 hover:border-slate-400 transition shadow-sm"
          >
            View Plans & Pricing
          </button>
        </div>

        {/* HERO PRODUCT PREVIEW: AUTHENTIC LIVE FESTRA OPERATIONS CONSOLE */}
        <div className="pt-4 sm:pt-6">
          <HeroProductMockup onActionClick={() => goToAuth("signup")} />
        </div>

        {/* Quick Verified Metrics Strip */}
        <div className="pt-8 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center max-w-3xl mx-auto">
          <div>
            <div className="text-2xl sm:text-3xl font-black text-blue-600 font-fortnite">
              100%
            </div>
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mt-0.5">
              Unified Platform
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-blue-600 font-fortnite">
              0.0%
            </div>
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mt-0.5">
              Jury Bias (Z-Score)
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-blue-600 font-fortnite">
              &lt; 1 Sec
            </div>
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mt-0.5">
              QR Gate Scan
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-black text-blue-600 font-fortnite">
              1-Click
            </div>
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mt-0.5">
              NAAC IQAC Dossier
            </div>
          </div>
        </div>
      </section>

      {/* 3. PROBLEM VS SOLUTION: THE GOOGLE FRANKEN-STACK VS FESTRA */}
      <section id="comparison" className="px-4 py-16 max-w-6xl mx-auto space-y-8">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            THE CAMPUS PARADIGM SHIFT
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            THE GOOGLE FRANKEN-STACK VS FESTRA
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Every semester, college coordinators suffer through the same fragmented tools. Here is how Festra transforms your fest.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* Left: The Old Way (Franken-stack) */}
          <div className="rounded-3xl border border-rose-200 bg-rose-50/40 p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between border-b border-rose-200 pb-3">
              <div className="font-fortnite text-xl text-rose-950 uppercase tracking-wide">
                THE GOOGLE FRANKEN-STACK
              </div>
              <span className="rounded-full bg-rose-100 text-rose-700 font-bold px-2.5 py-0.5 text-[10px] uppercase">
                Fragmented & Manual
              </span>
            </div>

            <div className="space-y-3 text-xs text-rose-950/80">
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>5 Disjointed Google Forms</strong> with duplicate team names, unverified UPI payment screenshots, and messy spreadsheets.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>45-Minute Door Bottlenecks</strong> with students waiting in long lines while volunteers cross off names on paper clipboards.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>Plagiarized Zip Code Dumps</strong> submitted 10 minutes before code freeze with no proof of authoring during the sprint.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>Judge Grading Drama</strong> where a strict professor giving 6/10 unfairly penalizes the best team against an easy judge giving 10/10.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>3:00 AM Canva Hell</strong> manually re-typing 500 participant names one by one on certificate templates.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-rose-500 font-bold text-sm">✕</span>
                <span>
                  <strong>Accreditation Panic</strong> months later when the IQAC cell demands attendance sheets and jury rubrics for NAAC Criterion 3.3.2.
                </span>
              </div>
            </div>
          </div>

          {/* Right: The Festra Way */}
          <div className="rounded-3xl border-2 border-blue-600 bg-white p-6 sm:p-8 space-y-4 shadow-xl shadow-blue-500/5 relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-blue-600 via-sky-400 to-indigo-600" />

            <div className="flex items-center justify-between border-b border-blue-100 pb-3">
              <div className="font-fortnite text-xl text-blue-950 uppercase tracking-wide">
                THE FESTRA ENGINE
              </div>
              <span className="rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold px-2.5 py-0.5 text-[10px] uppercase">
                Unified SaaS
              </span>
            </div>

            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>Printable A4 QR Standees</strong> for campus notice boards; students scan with their phone camera to claim encrypted admit passes.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>Sub-Second Gate Kiosk Scan</strong> verifying Admit Tokens, payment UTRs, and assigning hackathon booth numbers instantly.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>3-Milestone Git Radar</strong> analyzing commit cadence, commit freeze hashes, and anti-plagiarism thresholds automatically.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>Gaussian Z-Score Fair Normalization</strong> statistically equalizing judge grading curves so true merit always wins.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>1-Click 50+ Bulk Certificate Engine</strong> auto-generating participation batches and winner awards in under 2 seconds.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-blue-600 font-bold text-sm">✓</span>
                <span>
                  <strong>1-Click NAAC & NIRF IQAC Dossier</strong> auto-exporting formatted PDF compliance reports with demographic & jury analytics.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. INTERACTIVE LIVE PRODUCT SHOWCASE (TABBED PLAYGROUND) */}
      <section id="showcase" className="px-4 py-16 max-w-6xl mx-auto space-y-6">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            TEST DRIVE THE ENGINE
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            EXPLORE THE CORE WORKSPACE LIVE
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Click through the interactive tabs below to experience the real workflows engineered into Festra.
          </p>
        </div>

        <LandingInteractiveShowcase
          onLaunchOrganizer={() => goToAuth("signup")}
          onOpenStudentPortal={() => goToAuth("signup")}
        />
      </section>

      {/* 5. END-TO-END EVENT AUTOMATION PIPELINE (VISUAL SVG TRACK) */}
      <section id="pipeline" className="px-4 py-12 max-w-6xl mx-auto space-y-4 overflow-hidden">
        <div className="text-center space-y-1.5">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            CONTINUOUS WORKFLOW
          </span>
          <h2 className="font-fortnite text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
            FROM QR GATE PASS TO VICTORY CEREMONY
          </h2>
          <p className="text-xs text-slate-500 max-w-xl mx-auto">
            Real-time synchronization across gate check-ins, automated code freeze checks, and verified credentials.
          </p>
        </div>
        <EventPipelineSvg />
      </section>

      {/* 6. FOUR CORE CAPABILITIES (CARDS WITH ANIMATED MICRO-SVGS) */}
      <section id="features" className="px-4 py-12 max-w-6xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-blue-600">
            Engineered For Higher Education
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            FOUR CORE CAPABILITIES IN ONE WORKSPACE
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1 */}
          <div className="group rounded-2xl border border-blue-100 bg-white p-5 space-y-3 shadow-sm hover:shadow-md hover:border-blue-300 transition flex flex-col justify-between">
            <div className="space-y-3">
              <div className="h-24 w-full flex items-center justify-center p-1 rounded-xl bg-blue-50/50 border border-blue-100/60 overflow-hidden">
                <Card1QrPassSvg />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">
                Registrations & Digital Wallet Passes
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Instant squad ticketing with Apple Wallet-grade passes, encrypted QR codes, and bank UTR verification. Zero entrance gate bottlenecks.
              </p>
            </div>
            <div className="text-[11px] font-bold text-blue-600 pt-1">
              Fast Track Entrance →
            </div>
          </div>

          {/* Card 2 */}
          <div className="group rounded-2xl border border-blue-100 bg-white p-5 space-y-3 shadow-sm hover:shadow-md hover:border-blue-300 transition flex flex-col justify-between">
            <div className="space-y-3">
              <div className="h-24 w-full flex items-center justify-center p-1 rounded-xl bg-blue-50/50 border border-blue-100/60 overflow-hidden">
                <Card2GitRadarSvg />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">
                Git Commit Radar & Milestone Auditing
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enforce 3-stage hackathon progress (Abstract, Prototype, Final Freeze). Analyzes commit cadence to eliminate pre-built zip code dumping.
              </p>
            </div>
            <div className="text-[11px] font-bold text-blue-600 pt-1">
              Anti-Plagiarism Audit →
            </div>
          </div>

          {/* Card 3 */}
          <div className="group rounded-2xl border border-blue-100 bg-white p-5 space-y-3 shadow-sm hover:shadow-md hover:border-blue-300 transition flex flex-col justify-between">
            <div className="space-y-3">
              <div className="h-24 w-full flex items-center justify-center p-1 rounded-xl bg-blue-50/50 border border-blue-100/60 overflow-hidden">
                <Card3ZScoreSvg />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">
                Custom Rubrics & Z-Score Normalization
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Design event-specific evaluation criteria. Automated Gaussian Z-score normalization neutralizes harsh vs lenient judge grading curves.
              </p>
            </div>
            <div className="text-[11px] font-bold text-blue-600 pt-1">
              Zero Judge Bias →
            </div>
          </div>

          {/* Card 4 */}
          <div className="group rounded-2xl border border-blue-100 bg-white p-5 space-y-3 shadow-sm hover:shadow-md hover:border-blue-300 transition flex flex-col justify-between">
            <div className="space-y-3">
              <div className="h-24 w-full flex items-center justify-center p-1 rounded-xl bg-blue-50/50 border border-blue-100/60 overflow-hidden">
                <Card4CertificateSvg />
              </div>
              <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">
                BYOD Certificates & NAAC Compliance
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Upload custom Canva/Figma art with auto-scaling recipient names and LinkedIn proofs. Export IQAC dossiers mapping NAAC Criteria 3.3.2 & 5.3.3.
              </p>
            </div>
            <div className="text-[11px] font-bold text-blue-600 pt-1">
              Accreditation Ready →
            </div>
          </div>
        </div>
      </section>

      {/* 7. HOW IT WORKS (DUAL PERSPECTIVE: ORGANIZERS VS STUDENTS) */}
      <section id="how-it-works" className="px-4 py-16 max-w-6xl mx-auto space-y-8">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            SIMPLE, INTENTIONAL WORKFLOWS
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            HOW FESTRA WORKS IN FOUR SIMPLE STEPS
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Select your role to see how simple campus event operations become.
          </p>

          {/* Role Toggle */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold pt-2">
            <button
              onClick={() => setHowItWorksRole("organizer")}
              className={`px-4 py-2 rounded-lg transition ${
                howItWorksRole === "organizer"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              For College Organizers & Faculty
            </button>
            <button
              onClick={() => setHowItWorksRole("student")}
              className={`px-4 py-2 rounded-lg transition ${
                howItWorksRole === "student"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              For Student Participants
            </button>
          </div>
        </div>

        {/* 4-Step Cards */}
        {howItWorksRole === "organizer" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                1
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Create Tracks & Print Standees
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Set up hackathons, paper symposiums, or coding contests in 60 seconds. Download print-ready A4 QR flyers for campus notice boards.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                2
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Kiosk Check-In & Verification
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Scan students' Apple Wallet QR passes at the entrance kiosk in under 1 second. Verify payment UTRs and assign booth numbers automatically.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                3
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Audit Git & Fair Z-Score
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enforce 3-stage milestone checkpoints. Review code velocity and let the Gaussian Z-score engine normalize judge rating curves.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                4
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                1-Click Certs & NAAC Dossier
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Generate 50+ participation certificates and automatic winner medals from the leaderboard, then export the ready-to-file NAAC audit PDF.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                1
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Scan QR On Campus Notice Board
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Point any smartphone camera, Google Lens, or WhatsApp scanner at the event standee to open the mobile registration portal.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                2
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Browse Tracks & Squad Register
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Inspect rules, venues, deadlines, and prize pools. Enter your squad name and teammate details in under 2 minutes.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                3
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Claim Apple Wallet Admit Pass
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Receive an encrypted admit card with your unique Admit Token. Flash your phone at the security kiosk for fast-track entry.
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm relative">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-fortnite text-sm">
                4
              </span>
              <h3 className="font-fortnite text-lg text-blue-950 uppercase">
                Submit Code & Claim Certificates
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Push code milestones, pitch to juries, track live leaderboard rankings, and download verified digital certificates directly.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 8. TRANSPARENT INSTITUTIONAL PRICING */}
      <section id="pricing" className="px-4 py-16 max-w-6xl mx-auto space-y-10">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            SIMPLE, TRANSPARENT PRICING
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            PAY PER FEST OR LICENSE YOUR CAMPUS
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            No hidden per-student fees. Create an organizer account, choose your plan, and launch your entire technical fest in minutes.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {/* Plan 1: Single Event Pass */}
          <div className="rounded-3xl border border-slate-200 bg-white p-7 space-y-6 flex flex-col justify-between shadow-sm hover:shadow-md transition">
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Single Event Pass
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-fortnite text-4xl text-slate-900">₹2,999</span>
                  <span className="text-xs font-medium text-slate-500">/ event</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Ideal for standalone department hackathons, coding sprints, or paper symposiums.
                </p>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>1 Event Track (up to 150 squads)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Printable A4 Notice Board QR Poster</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Digital Admit Passes &amp; Gate Scanner</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Custom Canva Certificate Studio</span>
                </li>
              </ul>
            </div>
            <button
              onClick={() => goToAuth("signup", "single")}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition"
            >
              Get Single Event Pass
            </button>
          </div>

          {/* Plan 2: Campus Pro (Most Popular) */}
          <div className="rounded-3xl border-2 border-blue-600 bg-white p-7 space-y-6 flex flex-col justify-between shadow-xl shadow-blue-600/10 relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-blue-600 text-white font-fortnite text-[10px] uppercase px-4 py-1 rounded-bl-xl tracking-wider">
              MOST POPULAR
            </div>
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Campus Pro
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-fortnite text-4xl text-blue-950">₹9,999</span>
                  <span className="text-xs font-medium text-slate-500">/ semester</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Full operating system for annual college tech fests, IEEE branches, and technical councils.
                </p>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700 pt-2 border-t border-blue-100">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span><strong>Unlimited</strong> Event Tracks &amp; Squads</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Git Commit Radar &amp; 3-Stage Checkpoints</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Gaussian Z-Score Fair Judging Engine</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>1-Click Bulk Winner Certs &amp; Email Dispatch</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Automated NAAC 3.3.2 &amp; 5.3.3 IQAC Dossier</span>
                </li>
              </ul>
            </div>
            <button
              onClick={() => goToAuth("signup", "pro")}
              className="w-full rounded-xl bg-blue-600 py-3 text-xs font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 flex items-center justify-center gap-1.5"
            >
              <span>Create Account &amp; Subscribe</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Plan 3: University Enterprise */}
          <div className="rounded-3xl border border-slate-200 bg-white p-7 space-y-6 flex flex-col justify-between shadow-sm hover:shadow-md transition">
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  University License
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-fortnite text-4xl text-slate-900">Custom</span>
                  <span className="text-xs font-medium text-slate-500">/ year</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Multi-campus &amp; multi-department deployment with dedicated IQAC compliance onboarding.
                </p>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Everything in Campus Pro</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Unlimited Faculty &amp; Judge Seats</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Custom College Domain &amp; Branding</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>Dedicated Fest-Day Priority Support</span>
                </li>
              </ul>
            </div>
            <button
              onClick={() => goToAuth("signup", "enterprise")}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100 hover:border-slate-400 transition"
            >
              Request Institutional License
            </button>
          </div>
        </div>
      </section>

      {/* 9. CREATE ACCOUNT & LOG IN */}
      <section id="auth" className="px-4 py-16 max-w-xl mx-auto">
        <div className="rounded-3xl border border-blue-200 bg-white p-6 sm:p-8 shadow-xl shadow-blue-500/5 space-y-6">
          {/* Section Header */}
          <div className="text-center space-y-1">
            <h2 className="font-fortnite text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
              {authTab === "signup" ? "CREATE YOUR FESTRA ACCOUNT" : "SIGN IN TO YOUR ACCOUNT"}
            </h2>
            <p className="text-xs text-slate-500">
              {authTab === "signup"
                ? "Set up your institution account and select your plan to begin."
                : "Welcome back. Enter your credentials to access your events."}
            </p>
          </div>

          {/* Clean Segmented Tab Switcher */}
          <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => {
                setAuthTab("signup");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authTab === "signup"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "hover:text-slate-900"
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab("login");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authTab === "login"
                  ? "bg-white text-blue-600 shadow-sm"
                  : "hover:text-slate-900"
              }`}
            >
              Log In
            </button>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {authError}
            </div>
          )}

          {/* TAB 1: CREATE ACCOUNT */}
          {authTab === "signup" && (
            <form onSubmit={handleCreateAccount} className="space-y-4 text-xs">
              <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">
                    Selected Plan
                  </span>
                  <span className="font-bold text-slate-900">
                    {selectedPlan === "single"
                      ? "Single Event Pass — ₹2,999 / event"
                      : selectedPlan === "enterprise"
                      ? "University License — Custom"
                      : "Campus Pro — ₹9,999 / semester"}
                  </span>
                </div>
                <a
                  href="#pricing"
                  className="text-[11px] font-bold text-blue-600 hover:underline"
                >
                  Change
                </a>
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Building className="h-3.5 w-3.5 text-blue-600" />
                  <span>College / Institution / Organization</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. National Institute of Technology"
                  value={signupOrg}
                  onChange={(e) => setSignupOrg(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-blue-600" />
                  <span>Organizer Full Name</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Priya Nair"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-blue-600" />
                  <span>Official Email Address</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="coordinator@college.edu"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-blue-600" />
                  <span>Password</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 mt-2"
              >
                Create Account &amp; Continue
              </button>
            </form>
          )}

          {/* TAB 2: LOG IN */}
          {authTab === "login" && (
            <form onSubmit={handleLogin} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-blue-600" />
                  <span>Email Address</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="you@college.edu"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-blue-600" />
                  <span>Password</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Enter your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 mt-2"
              >
                Log In
              </button>

              {/* Quick Test Account Helper */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-600">
                  <div className="font-bold text-slate-800">Test Account</div>
                  <div className="font-mono text-[10px] text-slate-500">
                    test@festra.app • Test@123
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleQuickTestLogin}
                  className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 transition"
                >
                  Quick Test Login
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* 10. COMPREHENSIVE FAQ ACCORDION */}
      <section id="faq" className="px-4 py-16 max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <span className="text-[11px] font-fortnite uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            COMMON INQUIRIES
          </span>
          <h2 className="font-fortnite text-3xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            FREQUENTLY ASKED QUESTIONS
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Everything faculty coordinators and technical councils need to know about deploying Festra.
          </p>
        </div>

        <div className="space-y-3">
          {faqItems.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden transition"
              >
                <button
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between p-4 sm:p-5 text-left text-xs sm:text-sm font-bold text-slate-900 hover:text-blue-600 transition"
                  aria-expanded={isOpen}
                >
                  <span className="pr-4">{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-blue-600" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-5 pb-5 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 11. HIGH-CONVERTING CLOSING HERO CTA */}
      <section className="px-4 py-16 max-w-5xl mx-auto">
        <div className="rounded-3xl border-2 border-blue-600 bg-gradient-to-br from-blue-950 via-slate-900 to-blue-900 p-8 sm:p-12 text-center text-white space-y-6 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-400 via-sky-300 to-indigo-400" />

          <div className="space-y-2 max-w-2xl mx-auto">
            <span className="inline-block rounded-full px-3 py-1 text-[10px] font-fortnite uppercase tracking-wider bg-white/10 text-blue-300 border border-white/20">
              CAMPUS FEST 2026 READY
            </span>
            <h2 className="font-fortnite text-3xl sm:text-5xl uppercase tracking-wide leading-tight">
              READY TO RUN YOUR CLEANEST CAMPUS HACKATHON EVER?
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Join engineering colleges, student technical councils, and IEEE student branches running seamless, anti-plagiarism audited, NAAC-accredited events.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => goToAuth("signup")}
              className="rounded-xl bg-blue-600 px-7 py-3.5 text-sm font-bold text-white hover:bg-blue-500 transition shadow-lg shadow-blue-500/30 flex items-center gap-2"
            >
              <span>Create Account &amp; Get Started</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={scrollToPricing}
              className="rounded-xl border border-white/20 bg-white/10 backdrop-blur-sm px-6 py-3.5 text-sm font-bold text-white hover:bg-white/20 transition"
            >
              View Plans &amp; Pricing
            </button>
          </div>
        </div>
      </section>

      {/* 12. ENTERPRISE FOOTER */}
      <footer className="border-t border-slate-200 bg-slate-50 py-12 px-4 sm:px-6 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            {/* Brand column */}
            <div className="md:col-span-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="h-7 w-7 rounded-lg bg-blue-600 flex items-center justify-center text-white font-fortnite text-lg">
                  F
                </div>
                <span className="font-fortnite text-xl text-blue-950 uppercase tracking-wide">
                  FESTRA<span className="text-blue-600">.</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
                The unified operating system for college hackathons, technical symposiums, and paper presentations. Built for student councils and faculty coordinators.
              </p>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>All systems operational • Festra Engine v2.4</span>
              </div>
            </div>

            {/* Links column 1 */}
            <div className="md:col-span-2 space-y-2.5">
              <div className="font-bold uppercase tracking-wider text-slate-900 text-[11px]">
                Product
              </div>
              <ul className="space-y-1.5 text-slate-600">
                <li>
                  <a href="#showcase" className="hover:text-blue-600 transition">
                    QR Passes
                  </a>
                </li>
                <li>
                  <a href="#showcase" className="hover:text-blue-600 transition">
                    Git Radar
                  </a>
                </li>
                <li>
                  <a href="#showcase" className="hover:text-blue-600 transition">
                    Z-Score Judging
                  </a>
                </li>
                <li>
                  <a href="#showcase" className="hover:text-blue-600 transition">
                    Certificate Studio
                  </a>
                </li>
              </ul>
            </div>

            {/* Links column 2 */}
            <div className="md:col-span-2 space-y-2.5">
              <div className="font-bold uppercase tracking-wider text-slate-900 text-[11px]">
                Resources &amp; Legal
              </div>
              <ul className="space-y-1.5 text-slate-600">
                <li>
                  <Link href="/verify/LOOKUP" className="hover:text-blue-600 transition">
                    Verify Certificate
                  </Link>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-blue-600 transition">
                    Campus Pricing
                  </a>
                </li>
                <li>
                  <Link href="/contact" className="hover:text-blue-600 transition">
                    Contact Support
                  </Link>
                </li>
                <li>
                  <Link href="/privacy" className="hover:text-blue-600 transition">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link href="/terms" className="hover:text-blue-600 transition">
                    Terms of Service
                  </Link>
                </li>
              </ul>
            </div>

            {/* Links column 3 */}
            <div className="md:col-span-3 space-y-2.5">
              <div className="font-bold uppercase tracking-wider text-slate-900 text-[11px]">
                Campus Access
              </div>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                Engineered for college technical fest coordinators, club leads, and academic institutions across India.
              </p>
              <div className="pt-1 flex items-center gap-2">
                <button
                  onClick={() => goToAuth("signup")}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition"
                >
                  Create Account →
                </button>
                <button
                  onClick={() => goToAuth("login")}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                >
                  Log In
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
            <div>
              © 2026 FESTRA Campus Event Engine. All rights reserved.
            </div>
            <div className="flex items-center gap-4">
              <Link href="/privacy" className="hover:text-blue-600 transition">
                Privacy Policy
              </Link>
              <Link href="/terms" className="hover:text-blue-600 transition">
                Terms of Service
              </Link>
              <Link href="/contact" className="hover:text-blue-600 transition">
                Contact
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
