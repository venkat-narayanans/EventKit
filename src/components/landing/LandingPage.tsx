"use client";

import React, { useEffect, useRef, useState } from "react";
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
  ArrowRight,
  Lock,
  Mail,
  User,
  Building,
  Menu,
  X,
  ChevronDown,
  ShieldCheck,
} from "lucide-react";
import { LandingInteractiveShowcase } from "./LandingInteractiveShowcase";
import { OutcomeSummaryBand, VolunteerRolesBand } from "./LandingEditorialSections";

const HERO_SCROLL_STEPS = [
  {
    code: "01",
    phrase: "from QR gate check-ins.",
    detail: "Printable notice-board posters, offline-safe squad scans, and instant attendance rosters.",
  },
  {
    code: "02",
    phrase: "to fair, balanced judging.",
    detail: "Collect Git milestones and automatically balance strict and generous judge panels.",
  },
  {
    code: "03",
    phrase: "to audit-ready NAAC reports.",
    detail: "Batch-generate verified certificates and print complete A4 IQAC compliance dossiers.",
  },
];

export const LandingPage: React.FC = () => {
  const {
    setViewMode,
    registerAccount,
    loginAccount,
    setOrganizerSession,
    currentParticipant,
    setParticipantSession,
    logoutParticipant,
  } = useStore();

  // Sticky Scroll-Driven Hero State
  const heroRunwayRef = useRef<HTMLDivElement>(null);
  const [heroStepIdx, setHeroStepIdx] = useState(0);

  // Mobile Menu & Quick-Start Email State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [heroQuickEmail, setHeroQuickEmail] = useState("");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Auth Section State ("signup" | "login") & Role ("organizer" | "participant")
  const [authRole, setAuthRole] = useState<"organizer" | "participant">("organizer");
  const [authTab, setAuthTab] = useState<"signup" | "login">("signup");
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

  // Smooth requestAnimationFrame scroll-driven animation: advances second hero line cleanly
  useEffect(() => {
    let rafId = 0;
    const computeStep = () => {
      rafId = 0;
      const runway = heroRunwayRef.current;
      if (!runway) return;
      const rect = runway.getBoundingClientRect();
      const scrollableDistance = Math.max(1, runway.offsetHeight - window.innerHeight);
      const rawProgress = Math.min(1, Math.max(0, -rect.top / scrollableDistance));
      const nextIdx = rawProgress < 0.33 ? 0 : rawProgress < 0.67 ? 1 : 2;
      setHeroStepIdx((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(computeStep);
    };

    computeStep();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.startsWith("#") ? window.location.hash.slice(1) : ""
    );
    const err =
      params.get("auth_error") ||
      params.get("error_description") ||
      params.get("error") ||
      hashParams.get("error_description") ||
      hashParams.get("error");
    if (err) {
      setAuthError(err);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("auth_error");
      cleanUrl.searchParams.delete("error_description");
      cleanUrl.searchParams.delete("error");
      window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
      const authEl = document.getElementById("auth");
      authEl?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsGoogleAuthLoading(true);
    try {
      const res = await startGoogleOAuth(authRole, "pro");
      if (!res.ok) {
        setAuthError(res.error || "Could not start Google Sign-In.");
      }
    } finally {
      setIsGoogleAuthLoading(false);
    }
  };

  const goToAuth = (tab: "signup" | "login" = "signup", prefillEmail?: string) => {
    setAuthTab(tab);
    setAuthError(null);
    setIsMobileMenuOpen(false);
    if (prefillEmail && prefillEmail.trim()) {
      if (tab === "signup") setSignupEmail(prefillEmail.trim());
      else setLoginEmail(prefillEmail.trim());
    }
    const el = document.getElementById("auth");
    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };

  const handleHeroQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    goToAuth("signup", heroQuickEmail);
  };

  const scrollToSection = (id: string) => {
    setIsMobileMenuOpen(false);
    const el = document.getElementById(id);
    el?.scrollIntoView?.({ behavior: "smooth" });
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
          plan: "pro",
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
        plan: "pro",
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
      q: "How does Fair Panel Balancing prevent strict vs lenient judge bias?",
      a: "Harsh judges may average 5.5/10 while generous judges average 8.5/10. Festra automatically adjusts scores relative to each panel's average so teams are ranked purely on merit.",
    },
    {
      q: "Can we upload custom certificate templates from Canva or Figma?",
      a: "Yes. Upload any PNG or SVG template, map dynamic fields like student name and rank, and batch-export verified certificates in one click.",
    },
    {
      q: "Does Festra generate NAAC and IQAC compliance dossiers?",
      a: "Yes. Participant demographics, institutional diversity, gate attendance, and jury analytics export into ready-to-file A4 PDF dossiers for NAAC Criteria 3.3.2 & 5.3.3.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#FCFCFA] text-[#0B1120] font-sans selection:bg-blue-700 selection:text-white overflow-x-clip">
      {/* 1. MINIMALIST 3-ZONE STICKY NAVBAR */}
      <header className="sticky top-0 z-50 w-full bg-[#FCFCFA]/92 backdrop-blur-md border-b border-slate-200/70">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo?.({ top: 0, behavior: "smooth" })}
            className="flex items-center gap-2.5 group shrink-0"
          >
            <div className="h-8 w-8 rounded-lg bg-[#0B1120] flex items-center justify-center text-white font-mono text-sm font-bold tracking-tight group-hover:bg-blue-700 transition-colors">
              FE
            </div>
            <span className="text-lg font-extrabold tracking-tight text-[#0B1120]">
              FESTRA<span className="text-blue-700">.</span>
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-9 text-sm font-medium text-slate-600">
            <a
              href="#outcomes"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection("outcomes");
              }}
              className="hover:text-[#0B1120] transition-colors"
            >
              Outcomes
            </a>
            <a
              href="#showcase"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection("showcase");
              }}
              className="hover:text-[#0B1120] transition-colors"
            >
              Workflows
            </a>
            <a
              href="#roles"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection("roles");
              }}
              className="hover:text-[#0B1120] transition-colors"
            >
              Volunteer Roles
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-5">
            <button
              type="button"
              onClick={() => goToAuth("login")}
              className="text-sm font-semibold text-slate-700 hover:text-blue-700 transition-colors"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => goToAuth("signup")}
              className="rounded-lg bg-[#0B1120] px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors shadow-xs"
            >
              Host an Event
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle Menu"
            className="md:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100 transition"
          >
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {isMobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-[#FCFCFA] px-5 py-5 space-y-4 shadow-lg">
            <div className="flex flex-col space-y-3 text-sm font-semibold text-slate-800">
              <button type="button" onClick={() => scrollToSection("outcomes")} className="text-left py-1">
                Outcomes
              </button>
              <button type="button" onClick={() => scrollToSection("showcase")} className="text-left py-1">
                Workflows
              </button>
              <button type="button" onClick={() => scrollToSection("roles")} className="text-left py-1">
                Volunteer Roles
              </button>
            </div>
            <div className="pt-3 border-t border-slate-200 flex items-center gap-3">
              <button
                type="button"
                onClick={() => goToAuth("login")}
                className="flex-1 py-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => goToAuth("signup")}
                className="flex-1 py-2.5 rounded-lg bg-[#0B1120] text-xs font-bold text-white"
              >
                Host an Event
              </button>
            </div>
          </div>
        )}
      </header>

      {/* 2. SCROLL-DRIVEN EDITORIAL HERO (STICKY PINNED 3-STEP TEXT REVEAL) */}
      <div
        ref={heroRunwayRef}
        className="relative h-auto md:h-[215vh]"
      >
        <section className="md:sticky md:top-20 md:min-h-[calc(100vh-5rem)] flex flex-col justify-center px-4 sm:px-6 pt-12 pb-14 md:py-10 max-w-5xl mx-auto text-center relative">
          {/* Subtle architectural blueprint corner markers */}
          <svg
            className="pointer-events-none hidden lg:block absolute top-12 left-0 text-blue-700/20"
            width="64"
            height="64"
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
          >
            <path d="M2 32V2H32" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="48" cy="16" r="5" fill="#059669" fillOpacity="0.35" />
          </svg>
          <svg
            className="pointer-events-none hidden lg:block absolute bottom-12 right-0 text-slate-900/15"
            width="72"
            height="72"
            viewBox="0 0 72 72"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="36" cy="36" r="22" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
            <path d="M62 42V70H34" stroke="#1D4ED8" strokeOpacity="0.35" strokeWidth="2.5" />
          </svg>

          <div className="relative max-w-4xl mx-auto space-y-6">
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-blue-700">
              Campus Hackathon &amp; Technical Fest Platform
            </div>

            <h1 className="text-[31px] sm:text-5xl md:text-[58px] font-extrabold tracking-[-0.03em] text-[#0B1120] leading-[1.14]">
              <span className="text-slate-500 font-semibold block">
                Run every campus hackathon
              </span>
              <span className="grid place-items-center mt-1.5 overflow-hidden py-1">
                {HERO_SCROLL_STEPS.map((step, idx) => {
                  const isActive = idx === heroStepIdx;
                  const stateClass = isActive
                    ? "opacity-100 translate-y-0 blur-0"
                    : idx < heroStepIdx
                    ? "opacity-0 -translate-y-4 blur-[2px] pointer-events-none"
                    : "opacity-0 translate-y-4 blur-[2px] pointer-events-none";
                  return (
                    <span
                      key={step.code}
                      aria-hidden={!isActive}
                      className={`col-start-1 row-start-1 relative inline-block text-[#0B1120] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${stateClass}`}
                    >
                      <span className="relative z-10">{step.phrase}</span>
                      <span className="absolute left-0 right-0 bottom-1 h-2.5 bg-blue-600/20 rounded-full" />
                    </span>
                  );
                })}
              </span>
            </h1>

            <div className="grid place-items-center max-w-xl mx-auto min-h-[3.2rem]">
              {HERO_SCROLL_STEPS.map((step, idx) => {
                const isActive = idx === heroStepIdx;
                return (
                  <p
                    key={step.code}
                    aria-hidden={!isActive}
                    className={`col-start-1 row-start-1 text-base sm:text-lg text-slate-600 leading-relaxed transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isActive
                        ? "opacity-100 translate-y-0"
                        : "opacity-0 translate-y-2 pointer-events-none"
                    }`}
                  >
                    {step.detail}
                  </p>
                );
              })}
            </div>

            {/* Single Clean Coordinator Quick-Start Bar */}
            <form
              onSubmit={handleHeroQuickSubmit}
              className="mx-auto max-w-lg pt-2 space-y-2 text-left"
            >
              <label
                htmlFor="hero-coordinator-email"
                className="block font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 pl-2"
              >
                Coordinator or Institutional Email
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-1.5 shadow-[0_18px_40px_-20px_rgba(11,17,32,0.2)] focus-within:border-blue-700 transition-colors">
                <input
                  id="hero-coordinator-email"
                  type="email"
                  placeholder="coordinator@college.edu"
                  value={heroQuickEmail}
                  onChange={(e) => setHeroQuickEmail(e.target.value)}
                  className="flex-1 min-w-0 bg-transparent px-3.5 py-2.5 text-sm text-[#0B1120] placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Start Organizer Setup"
                  className="h-11 px-5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-bold hover:bg-blue-800 transition-colors inline-flex items-center gap-2 shrink-0"
                >
                  <span>Start Free</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-6 pt-1 text-xs font-semibold text-slate-500">
              <button
                type="button"
                onClick={() => scrollToSection("showcase")}
                className="hover:text-blue-700 transition-colors underline underline-offset-4"
              >
                Explore interactive workflows ↓
              </button>
              <span className="text-slate-300">•</span>
              <button
                type="button"
                onClick={() => {
                  setAuthRole("participant");
                  goToAuth("login");
                }}
                className="hover:text-blue-700 transition-colors"
              >
                Student Portal Sign-In →
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 3. CONCISE OUTCOMES, COORDINATOR STORIES & EVENT FORMATS */}
      <OutcomeSummaryBand onSetup={() => goToAuth("signup")} />

      {/* 5. INTERACTIVE MODULE SANDBOX (ALL 5 TOOLS IN ONE PLACE) */}
      <section id="showcase" className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto space-y-6">
        <div className="max-w-2xl space-y-2">
          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-blue-700">
            Hands-On Sandbox
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950">
            Test every module live
          </h2>
          <p className="text-sm text-slate-600">
            Try the QR pass viewer, Git commit check, Fair Panel Judging slider, Certificate Studio, and NAAC dossier preview directly below.
          </p>
        </div>

        <LandingInteractiveShowcase
          onLaunchOrganizer={() => goToAuth("signup")}
          onOpenStudentPortal={() => {
            setAuthRole("participant");
            goToAuth("signup");
          }}
        />
      </section>

      {/* 6. ROLE-SCOPED VOLUNTEER DESKS (HIGH-CONTRAST OBSIDIAN BAND) */}
      <VolunteerRolesBand onGoToAuth={goToAuth} />

      {/* 7. ACCOUNT ONBOARDING & AUTHENTICATION (#auth) */}
      <section id="auth" className="px-4 py-20 sm:py-24 max-w-xl mx-auto">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-[0_24px_48px_-24px_rgba(11,17,32,0.16)] space-y-6">
          <div className="text-center space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">
              Instant Workspace Access
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
              {authTab === "signup" ? "Create Your Festra Account" : "Sign In to Festra"}
            </h2>
            <p className="text-xs text-slate-500">
              {authTab === "signup"
                ? "Set up your institution account and start organizing events right away."
                : "Enter your credentials to access your events, volunteer stations, and participant rosters."}
            </p>
          </div>

          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => {
                setAuthRole("organizer");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authRole === "organizer"
                  ? "bg-[#0B1120] text-white shadow-xs"
                  : "hover:text-slate-950"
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
                  ? "bg-[#0B1120] text-white shadow-xs"
                  : "hover:text-slate-950"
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

          <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => {
                setAuthTab("signup");
                setAuthError(null);
              }}
              className={`flex-1 py-2 rounded-lg transition ${
                authTab === "signup"
                  ? "bg-white text-blue-700 shadow-xs"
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
                  ? "bg-white text-blue-700 shadow-xs"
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
              <span className="mx-3 shrink-0 text-[11px] font-medium text-slate-500">
                Or continue with email
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>
          </div>

          {authTab === "signup" && (
            <form onSubmit={handleCreateAccount} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label htmlFor="signup-org" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Building className="h-3.5 w-3.5 text-blue-700" />
                  <span>College / Institution / Organization</span>
                </label>
                <input
                  id="signup-org"
                  type="text"
                  required
                  placeholder="e.g. National Institute of Technology"
                  value={signupOrg}
                  onChange={(e) => setSignupOrg(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="signup-name" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-blue-700" />
                  <span>
                    {authRole === "participant"
                      ? "Participant Full Name"
                      : "Organizer Full Name"}
                  </span>
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  placeholder={authRole === "participant" ? "Full Name" : "e.g. Priya Nair"}
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="signup-email" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-blue-700" />
                  <span>
                    {authRole === "participant"
                      ? "Student Email Address"
                      : "Official Email Address"}
                  </span>
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  placeholder="coordinator@college.edu"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="signup-password" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-blue-700" />
                  <span>Password</span>
                </label>
                <input
                  id="signup-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Min 8 chars, include letter & number"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <button
                type="submit"
                disabled={isParticipantAuthLoading}
                className="w-full rounded-xl bg-blue-700 py-3 text-sm font-bold text-white hover:bg-blue-800 transition-colors shadow-sm mt-2 disabled:opacity-60"
              >
                {authRole === "participant"
                  ? "Create Free Participant Account"
                  : "Create Account & Continue"}
              </button>
            </form>
          )}

          {authTab === "login" && (
            <form onSubmit={handleLogin} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label htmlFor="login-email" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-blue-700" />
                  <span>Email Address</span>
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  placeholder="you@college.edu"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="login-password" className="text-slate-700 font-semibold flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-blue-700" />
                  <span>Password</span>
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="Enter your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-700"
                />
              </div>

              <button
                type="submit"
                disabled={isParticipantAuthLoading}
                className="w-full rounded-xl bg-[#0B1120] py-3 text-sm font-bold text-white hover:bg-blue-700 transition-colors shadow-sm mt-2 disabled:opacity-60"
              >
                {authRole === "participant"
                  ? "Log In as Participant"
                  : "Log In (Organizer / Volunteer Staff)"}
              </button>
              {authRole === "organizer" && (
                <p className="text-[11px] text-slate-500 text-center">
                  Organizers and volunteer staff accounts created in <strong>Team &amp; Roles</strong> sign in here.
                </p>
              )}
            </form>
          )}
        </div>
      </section>

      {/* 8. MINIMAL FAQ ACCORDION */}
      <section id="faq" className="px-4 pb-20 max-w-3xl mx-auto space-y-6">
        <div className="space-y-1.5 text-center sm:text-left">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Questions &amp; Compliance
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-950">
            Common Questions
          </h2>
        </div>

        <div className="space-y-2.5">
          {faqItems.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden transition"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between p-4 sm:p-5 text-left text-sm font-bold text-slate-900 hover:text-blue-700 transition"
                  aria-expanded={isOpen}
                >
                  <span className="pr-4">{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-blue-700" : ""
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

      {/* 9. SWEEPING CURVED ARCHITECTURAL TWO-TONE FOOTER */}
      <footer className="relative bg-[#EFF2F7] text-slate-600 pt-16 sm:pt-20 pb-12 px-4 sm:px-6 text-xs overflow-hidden">
        <svg
          viewBox="0 0 1440 90"
          preserveAspectRatio="none"
          className="pointer-events-none absolute top-0 left-0 w-full h-14 sm:h-20"
          aria-hidden="true"
        >
          <path
            d="M0,0 L1440,0 L1440,20 C1080,82 420,10 0,88 Z"
            fill="#FCFCFA"
          />
        </svg>

        <div className="relative max-w-6xl mx-auto space-y-10 pt-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            <div className="md:col-span-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#0B1120] flex items-center justify-center text-white font-mono text-xs font-bold">
                  FE
                </div>
                <span className="text-lg font-extrabold tracking-tight text-[#0B1120]">
                  FESTRA<span className="text-blue-700">.</span>
                </span>
              </div>
              <p className="text-lg font-bold text-slate-900 max-w-sm leading-snug">
                Precision operations for campus hackathons, technical symposiums, and IQAC teams.
              </p>
              <div className="inline-flex items-center gap-2 text-[11px] font-mono text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>Verified Attendance • Fair Judging • NAAC A4 PDF</span>
              </div>
            </div>

            <div className="md:col-span-2 space-y-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Product
              </div>
              <ul className="space-y-2 font-medium text-slate-700">
                <li>
                  <a href="#outcomes" className="hover:text-blue-700 transition">
                    Campus Outcomes
                  </a>
                </li>
                <li>
                  <a href="#showcase" className="hover:text-blue-700 transition">
                    Interactive Sandbox
                  </a>
                </li>
                <li>
                  <a href="#roles" className="hover:text-blue-700 transition">
                    Volunteer Roles
                  </a>
                </li>
                <li>
                  <a href="#faq" className="hover:text-blue-700 transition">
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2 space-y-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Verification
              </div>
              <ul className="space-y-2 font-medium text-slate-700">
                <li>
                  <Link href="/verify/LOOKUP" className="hover:text-blue-700 transition">
                    Verify Certificate
                  </Link>
                </li>
                <li>
                  <Link href="/contact" className="hover:text-blue-700 transition">
                    Contact Support
                  </Link>
                </li>
                <li>
                  <Link href="/privacy" className="hover:text-blue-700 transition">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link href="/terms" className="hover:text-blue-700 transition">
                    Terms of Service
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Get Started
              </div>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                Set up your college fest desk or sign in with your coordinator or volunteer credentials.
              </p>
              <div className="pt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToAuth("signup")}
                  className="px-3.5 py-2 rounded-lg bg-[#0B1120] text-white text-xs font-bold hover:bg-blue-700 transition-colors"
                >
                  Host an Event
                </button>
                <button
                  type="button"
                  onClick={() => goToAuth("login")}
                  className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-bold hover:bg-slate-50 transition"
                >
                  Sign In
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-300/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
            <div>© 2026 FESTRA. Engineered for Campus Technical Councils &amp; IQAC Cells.</div>
            <div className="flex items-center gap-4">
              <Link href="/privacy" className="hover:text-blue-700 transition">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-blue-700 transition">
                Terms
              </Link>
              <Link href="/contact" className="hover:text-blue-700 transition">
                Contact
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
