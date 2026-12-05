"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import {
  startGoogleOAuth,
  syncSupabaseEmailLogin,
  syncSupabaseEmailSignup,
} from "@/lib/authClient";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import {
  ShieldCheck,
  QrCode,
  GitBranch,
  Award,
  ArrowRight,
  CheckCircle2,
  Lock,
  Mail,
  User,
  Building,
  Menu,
  X,
  ChevronDown,
  FileCheck2,
} from "lucide-react";
import { HeroProductMockup } from "./HeroProductMockup";
import { LandingInteractiveShowcase } from "./LandingInteractiveShowcase";

export const LandingPage: React.FC = () => {
  const {
    setViewMode,
    currentUser,
    registerAccount,
    loginAccount,
    setOrganizerSession,
    logout,
    currentParticipant,
    setParticipantSession,
    logoutParticipant,
  } = useStore();

  // Mobile Menu State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // FAQ Accordion Open State (index of open item or null)
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Auth Section State ("signup" | "login") & Role ("organizer" | "participant")
  const [authRole, setAuthRole] = useState<"organizer" | "participant">("organizer");
  const [authTab, setAuthTab] = useState<"signup" | "login">("signup");
  const [selectedPlan, setSelectedPlan] = useState<"single" | "pro" | "enterprise">("pro");
  const [isParticipantAuthLoading, setIsParticipantAuthLoading] = useState(false);
  const [isGoogleAuthLoading, setIsGoogleAuthLoading] = useState(false);

  // Create Account Form State
  const [signupOrg, setSignupOrg] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");

  // Log In Form State
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const err = params.get("auth_error");
    if (err) {
      setAuthError(err);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("auth_error");
      window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
      const authEl = document.getElementById("auth");
      if (authEl) authEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsGoogleAuthLoading(true);
    try {
      const res = await startGoogleOAuth(authRole, selectedPlan);
      if (!res.ok) {
        setAuthError(res.error || "Could not start Google Sign-In.");
      }
    } finally {
      setIsGoogleAuthLoading(false);
    }
  };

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

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!signupOrg.trim() || !signupName.trim() || !signupEmail.trim()) {
      setAuthError("Please fill in your institution, name, and email address.");
      return;
    }
    if (
      signupPassword.length < 8 ||
      !/[a-zA-Z]/.test(signupPassword) ||
      !/[0-9]/.test(signupPassword)
    ) {
      setAuthError("Password must be at least 8 characters and include a letter and a number.");
      return;
    }

    if (authRole === "participant") {
      setIsParticipantAuthLoading(true);
      try {
        const res = await fetch("/api/participants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register",
            name: signupName,
            college: signupOrg,
            email: signupEmail,
            password: signupPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.participant) {
          setAuthError(data.error || "Could not create participant account.");
          return;
        }
        void syncSupabaseEmailSignup({
          email: signupEmail,
          password: signupPassword,
          name: signupName,
          institution: signupOrg,
          role: "participant",
        });
        setParticipantSession(data.participant, data.teams || [], data.submissions || []);
        setViewMode("portal");
        pushAppUrl({ view: "portal" });
      } catch {
        setAuthError("Network error creating participant account.");
      } finally {
        setIsParticipantAuthLoading(false);
      }
      return;
    }

    setIsParticipantAuthLoading(true);
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          email: signupEmail,
          password: signupPassword,
          name: signupName,
          institution: signupOrg,
          plan: selectedPlan,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.organizer) {
        setAuthError(data.error || "Could not create account.");
        return;
      }
      void syncSupabaseEmailSignup({
        email: signupEmail,
        password: signupPassword,
        name: signupName,
        institution: signupOrg,
        role: "organizer",
      });
      setOrganizerSession(data.organizer);
    } catch {
      const localRes = registerAccount({
        email: signupEmail,
        password: signupPassword,
        name: signupName,
        institution: signupOrg,
        plan: selectedPlan,
      });
      if (!localRes.ok) {
        setAuthError(localRes.error || "Could not create account.");
      }
    } finally {
      setIsParticipantAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!loginEmail.trim() || loginPassword.length < 6) {
      setAuthError("Please enter a valid email and password (min 6 characters).");
      return;
    }

    if (authRole === "participant") {
      setIsParticipantAuthLoading(true);
      try {
        const res = await fetch("/api/participants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "login",
            email: loginEmail,
            password: loginPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.participant) {
          setAuthError(data.error || "Invalid participant email or password.");
          return;
        }
        void syncSupabaseEmailLogin(loginEmail, loginPassword);
        setParticipantSession(data.participant, data.teams || [], data.submissions || []);
        setViewMode("portal");
        pushAppUrl({ view: "portal" });
      } catch {
        setAuthError("Network error signing into participant account.");
      } finally {
        setIsParticipantAuthLoading(false);
      }
      return;
    }

    setIsParticipantAuthLoading(true);
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: loginEmail,
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.organizer) {
        void syncSupabaseEmailLogin(loginEmail, loginPassword);
        setOrganizerSession(data.organizer, data.workspace);
        return;
      }

      // Fallback for legacy browser-only accounts created before server sync
      const localRes = loginAccount(loginEmail, loginPassword);
      if (localRes.ok) {
        const loggedUser = useStore.getState().currentUser;
        if (loggedUser) {
          void fetch("/api/auth/organizer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "register",
              id: loggedUser.id,
              email: loggedUser.email,
              password: loginPassword,
              name: loggedUser.name,
              institution: loggedUser.institution,
              plan: loggedUser.plan,
            }),
          }).catch(() => {});
        }
        return;
      }

      setAuthError(data.error || "Invalid email or password.");
    } catch {
      const localRes = loginAccount(loginEmail, loginPassword);
      if (!localRes.ok) {
        setAuthError(localRes.error || "Invalid email or password.");
      }
    } finally {
      setIsParticipantAuthLoading(false);
    }
  };

  const faqItems = [
    {
      q: "Can we print physical QR posters for campus notice boards?",
      a: "Yes. Every event generates a high-resolution A4 notice board poster with a scannable registration QR code, schedule, and venue details.",
    },
    {
      q: "How does Gaussian Z-score judging eliminate grading bias?",
      a: "Harsh judges average around 5.5/10 while lenient judges average 8.5/10. Festra normalizes raw scores using Z = (X - μ) / σ per judge panel so fair merit always wins.",
    },
    {
      q: "Can we upload custom certificate templates from Canva or Figma?",
      a: "Yes. Upload any PNG or SVG template, map dynamic fields like student name and rank, and batch-export verified certificates in one click.",
    },
    {
      q: "Does Festra generate NAAC and IQAC compliance dossiers?",
      a: "Yes. Participant demographics, institutional diversity, gate attendance, and jury analytics export into ready-to-file PDF dossiers for NAAC Criteria 3.3.2 & 5.3.3.",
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
              className="px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Features
            </a>
            <a
              href="#showcase"
              className="px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Live Demo
            </a>
            <a
              href="#pricing"
              className="px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="px-3 py-1.5 rounded-full hover:text-slate-950 hover:bg-slate-900/[0.04] active:scale-95 transition-all duration-150 whitespace-nowrap"
            >
              FAQ
            </a>
          </nav>

          {/* Header Action Buttons - Apple Frosted & Vibrant Blue Pills */}
          <div className="hidden sm:flex items-center gap-2 shrink-0 whitespace-nowrap">
            {currentUser ? (
              <>
                <button
                  onClick={() => {
                    setViewMode("dashboard");
                    pushAppUrl({ view: "dashboard", section: "events" });
                  }}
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
                Live Demo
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
      <section className="relative px-4 pt-24 sm:pt-28 pb-12 sm:pb-16 max-w-5xl mx-auto text-center space-y-6 overflow-hidden">
        {/* Subtle Ambient Radial Glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-blue-50/60 rounded-full blur-3xl pointer-events-none -z-10" />

        {/* Eyebrow Category Pill */}
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50/90 px-3.5 py-1 text-xs font-semibold text-blue-700 shadow-xs">
          <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
          <span>Campus Hackathons &amp; Technical Fests</span>
        </div>

        {/* Clean High-Contrast Display Headline */}
        <h1 className="text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-slate-950 leading-[1.08] max-w-3xl mx-auto">
          Campus Hackathons,{" "}
          <span className="text-blue-600">Without the Chaos.</span>
        </h1>

        {/* Concise 1-Line Value Proposition */}
        <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed">
          QR check-ins, Git milestone audits, fair Z-score judging, bulk certificates, and NAAC reports—unified in one workspace.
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
            View Plans &amp; Pricing
          </button>
        </div>

        {/* HERO PRODUCT PREVIEW: AUTHENTIC LIVE FESTRA OPERATIONS CONSOLE */}
        <div className="pt-4 sm:pt-6">
          <HeroProductMockup onActionClick={() => goToAuth("signup")} />
        </div>
      </section>

      {/* 3. CORE PLATFORM PILLARS (MINIMAL, ZERO REPETITION) */}
      <section id="features" className="px-4 py-14 max-w-6xl mx-auto space-y-8">
        <div className="text-center space-y-2 max-w-xl mx-auto">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            Built For Campus Councils
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
            Everything Your Fest Needs
          </h2>
          <p className="text-sm text-slate-600">
            Replace fragmented forms, spreadsheets, and last-minute certificate formatting with four connected tools.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-xs hover:border-blue-300 hover:shadow-md transition">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <QrCode className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              QR Passes &amp; Gate Check-In
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Generate printable A4 QR standees, verify payment UTRs, and scan squads at the door in under a second.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-xs hover:border-blue-300 hover:shadow-md transition">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <GitBranch className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              Git Milestone Auditing
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Track commit velocity across Abstract, Prototype, and Code Freeze checkpoints to block pre-built code dumps.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-xs hover:border-blue-300 hover:shadow-md transition">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              Fair Z-Score Judging
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Normalize harsh and lenient judge panels mathematically so leaderboard rankings reflect true project merit.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-xs hover:border-blue-300 hover:shadow-md transition">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Award className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              Certificates &amp; NAAC Reports
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Batch-issue custom certificates from Canva/Figma art and export IQAC-compliant PDF reports in one click.
            </p>
          </div>
        </div>
      </section>

      {/* 4. INTERACTIVE LIVE PRODUCT SHOWCASE */}
      <section id="showcase" className="px-4 py-14 max-w-6xl mx-auto space-y-6">
        <div className="text-center space-y-2 max-w-xl mx-auto">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            Interactive Tour
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
            Explore Each Workflow
          </h2>
          <p className="text-sm text-slate-600">
            Switch tabs to try the QR pass viewer, Git audit terminal, Z-score slider, certificate studio, and NAAC summary.
          </p>
        </div>

        <LandingInteractiveShowcase
          onLaunchOrganizer={() => goToAuth("signup")}
          onOpenStudentPortal={() => goToAuth("signup")}
        />
      </section>

      {/* 5. TRANSPARENT INSTITUTIONAL PRICING */}
      <section id="pricing" className="px-4 py-14 max-w-6xl mx-auto space-y-10">
        <div className="text-center space-y-2 max-w-xl mx-auto">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            Pricing
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
            Simple, Campus-Friendly Plans
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            No hidden per-student fees. Pay per fest or license your institution.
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
                  <span className="font-extrabold text-4xl tracking-tight text-slate-950 tabular-nums">₹2,999</span>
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
            <div className="absolute top-0 right-0 bg-blue-600 text-white font-bold text-[11px] uppercase px-4 py-1 rounded-bl-xl tracking-wider">
              Most Popular
            </div>
            <div className="space-y-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Campus Pro
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-extrabold text-4xl tracking-tight text-slate-950 tabular-nums">₹9,999</span>
                  <span className="text-xs font-medium text-slate-500">/ semester</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Complete workspace for annual college tech fests, IEEE branches, and technical councils.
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
                  <span className="font-extrabold text-4xl tracking-tight text-slate-950">Custom</span>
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

      {/* 6. CREATE ACCOUNT & LOG IN */}
      <section id="auth" className="px-4 py-14 max-w-xl mx-auto">
        <div className="rounded-3xl border border-blue-200 bg-white p-6 sm:p-8 shadow-xl shadow-blue-500/5 space-y-6">
          {/* Section Header */}
          <div className="text-center space-y-1">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
              {authTab === "signup" ? "Create Your Festra Account" : "Sign In to Festra"}
            </h2>
            <p className="text-xs text-slate-500">
              {authTab === "signup"
                ? "Set up your institution account and select your plan to begin."
                : "Welcome back. Enter your credentials to access your events."}
            </p>
          </div>

          {/* Account Type Role Toggle (Organizer vs Participant) */}
          <div className="flex rounded-xl border border-blue-100 bg-blue-50/50 p-1 text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => {
                setAuthRole("organizer");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authRole === "organizer"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "hover:text-slate-900"
              }`}
            >
              Organizer / College
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthRole("participant");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authRole === "participant"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "hover:text-slate-900"
              }`}
            >
              Participant / Student (Free)
            </button>
          </div>

          {currentParticipant && authRole === "participant" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-emerald-900 font-medium">
                Signed in as <strong>{currentParticipant.name}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("portal");
                    pushAppUrl({ view: "portal" });
                  }}
                  className="font-bold text-blue-700 hover:underline"
                >
                  Open Portal →
                </button>
                <button
                  type="button"
                  onClick={logoutParticipant}
                  className="font-semibold text-slate-500 hover:text-slate-800"
                >
                  Log Out
                </button>
              </div>
            </div>
          )}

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

          <div className="space-y-3">
            <GoogleSignInButton
              onClick={handleGoogleSignIn}
              disabled={isGoogleAuthLoading || isParticipantAuthLoading}
              label={
                authRole === "participant"
                  ? "Continue with Google as Participant"
                  : "Continue with Google as Organizer"
              }
            />
            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200" />
              <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                or with email
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>
          </div>

          {/* TAB 1: CREATE ACCOUNT */}
          {authTab === "signup" && (
            <form onSubmit={handleCreateAccount} className="space-y-4 text-xs">
              {authRole === "organizer" && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 block">
                      Selected Plan
                    </span>
                    <span className="font-bold text-slate-900">
                      {selectedPlan === "single"
                        ? "Single Event Pass — ₹2,999 / event"
                        : selectedPlan === "enterprise"
                        ? "University License — ₹24,999 / year"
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
              )}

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
                  <span>
                    {authRole === "participant"
                      ? "Participant Full Name"
                      : "Organizer Full Name"}
                  </span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={authRole === "participant" ? "Full Name" : "e.g. Priya Nair"}
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-blue-600" />
                  <span>
                    {authRole === "participant"
                      ? "Student Email Address"
                      : "Official Email Address"}
                  </span>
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
                  minLength={8}
                  placeholder="Min 8 chars, include letter & number"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isParticipantAuthLoading}
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 mt-2 disabled:opacity-60"
              >
                {authRole === "participant"
                  ? "Create Free Participant Account"
                  : "Create Account & Continue"}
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
                disabled={isParticipantAuthLoading}
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 mt-2 disabled:opacity-60"
              >
                {authRole === "participant"
                  ? "Log In as Participant"
                  : "Log In"}
              </button>
            </form>
          )}
        </div>
      </section>

      {/* 7. FAQ ACCORDION */}
      <section id="faq" className="px-4 py-14 max-w-3xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 px-3 py-1 rounded-full border border-blue-200">
            FAQ
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
            Common Questions
          </h2>
          <p className="text-sm text-slate-600">
            Quick answers for faculty coordinators and technical councils.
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
                  className="w-full flex items-center justify-between p-4 sm:p-5 text-left text-sm font-bold text-slate-900 hover:text-blue-600 transition"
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
                  <div className="px-4 sm:px-5 pb-5 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 8. ENTERPRISE FOOTER */}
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
                Campus hackathon &amp; technical fest operations—from QR gate check-in to NAAC accreditation. Built for student councils and faculty coordinators.
              </p>
              <div className="text-[11px] font-medium text-slate-500">
                Trusted by college technical councils &amp; IQAC cells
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
              © 2026 FESTRA. All rights reserved.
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
