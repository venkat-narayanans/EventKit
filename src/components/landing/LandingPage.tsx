"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { canSyncWithServer, useStore } from "@/lib/store";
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
import { BlurText } from "@/components/ui/blur-text";
import { DotGridBackdrop } from "@/components/ui/dot-grid-backdrop";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";
import { BorderBeam } from "@/components/ui/border-beam";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { Magnet } from "@/components/ui/magnet";
import { FadeContent } from "@/components/ui/fade-content";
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
  const prefersReducedMotion = useReducedMotion();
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
      // An account made only on this device would not work anywhere else.
      if (canSyncWithServer()) {
        setAuthError("The server cannot be reached. Check your connection and try again.");
        return;
      }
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

      // An account that older versions created only on this device: move it to the server.
      const isLocalOnly = res.status === 401 && loginAccount(loginEmail, loginPassword).ok;
      const localUser = isLocalOnly ? useStore.getState().currentUser : null;
      if (localUser && localUser.accountRole !== "volunteer") {
        const moved = await fetch("/api/auth/organizer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register",
            email: localUser.email,
            password: loginPassword,
            name: localUser.name,
            institution: localUser.institution,
          }),
        });
        const movedData = await moved.json();
        if (moved.ok && movedData.ok && movedData.organizer) {
          setOrganizerSession(movedData.organizer);
          return;
        }
      }
      if (isLocalOnly) useStore.setState({ currentUser: null, viewMode: "landing" });

      setAuthError(data.error || "Invalid email or password.");
    } catch {
      // Offline: allow the account saved on this device, so the gate can keep working.
      const localRes = loginAccount(loginEmail, loginPassword);
      if (!localRes.ok) {
        setAuthError(
          canSyncWithServer()
            ? "The server cannot be reached. Check your connection and try again."
            : localRes.error || "Invalid email or password."
        );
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
      <header className="sticky top-0 z-50 w-full bg-[#FCFCFA]/90 backdrop-blur-md border-b border-slate-200/80 shadow-[0_1px_0_rgba(15,23,42,0.03)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => window.scrollTo?.({ top: 0, behavior: "smooth" })}
            className="flex items-center gap-2.5 group shrink-0"
          >
            <div className="h-8 w-8 rounded-lg bg-[#0B1120] flex items-center justify-center text-white text-sm font-bold tracking-tight group-hover:bg-blue-700 transition-colors">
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
              className="relative py-1 hover:text-[#0B1120] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:origin-left after:scale-x-0 after:bg-blue-700 after:transition-transform after:duration-300 hover:after:scale-x-100"
            >
              Outcomes
            </a>
            <a
              href="#showcase"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection("showcase");
              }}
              className="relative py-1 hover:text-[#0B1120] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:origin-left after:scale-x-0 after:bg-blue-700 after:transition-transform after:duration-300 hover:after:scale-x-100"
            >
              Workflows
            </a>
            <a
              href="#roles"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection("roles");
              }}
              className="relative py-1 hover:text-[#0B1120] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:origin-left after:scale-x-0 after:bg-blue-700 after:transition-transform after:duration-300 hover:after:scale-x-100"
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
            <Magnet strength={0.12} maxOffset={4}>
              <button
                type="button"
                onClick={() => goToAuth("signup")}
                className="rounded-lg bg-[#0B1120] px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors shadow-xs"
              >
                Host an Event
              </button>
            </Magnet>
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

        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="md:hidden overflow-hidden border-t border-slate-200 bg-[#FCFCFA] px-5 py-5 space-y-4 shadow-lg"
            >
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
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* 2. SCROLL-DRIVEN EDITORIAL HERO (STICKY PINNED 3-STEP TEXT REVEAL) */}
      <div
        ref={heroRunwayRef}
        className="relative h-auto md:h-[215vh]"
      >
        <section className="md:sticky md:top-20 md:min-h-[calc(100vh-5rem)] flex flex-col justify-center px-4 sm:px-6 pt-12 pb-14 md:py-10 max-w-6xl mx-auto text-center relative overflow-hidden">
          {/* Interactive subtle React Bits DotGrid backdrop */}
          <DotGridBackdrop className="-z-10" />

          {/* Subtle breathing architectural blueprint corner markers */}
          <svg
            className="pointer-events-none hidden lg:block absolute top-12 left-4 text-blue-700/20 animate-festra-float"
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
            className="pointer-events-none hidden lg:block absolute bottom-12 right-4 text-slate-900/15 animate-festra-float-reverse"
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
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white/85 backdrop-blur-sm px-3.5 py-1 shadow-xs"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <AnimatedShinyText className="text-xs font-semibold text-blue-700">
                Campus Hackathon &amp; Technical Fest Platform
              </AnimatedShinyText>
            </motion.div>

            <h1 className="text-[26px] sm:text-5xl md:text-[58px] font-extrabold tracking-[-0.03em] text-[#0B1120] leading-[1.18] sm:leading-[1.14]">
              <BlurText
                text="Run every campus hackathon"
                className="text-slate-500 font-semibold block"
              />
              <span className="grid place-items-center mt-1.5 overflow-hidden py-1">
                {HERO_SCROLL_STEPS.map((step, idx) => {
                  const isActive = idx === heroStepIdx;
                  return (
                    <motion.span
                      key={step.code}
                      aria-hidden={!isActive}
                      initial={false}
                      animate={{
                        opacity: isActive ? 1 : 0,
                        y: isActive ? 0 : idx < heroStepIdx ? -14 : 14,
                        filter: isActive ? "blur(0px)" : "blur(3px)",
                      }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.48,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className={`col-start-1 row-start-1 relative inline-block text-[#0B1120] whitespace-nowrap sm:whitespace-normal ${
                        isActive ? "" : "pointer-events-none"
                      }`}
                    >
                      <span className="relative z-10">{step.phrase}</span>
                      <motion.span
                        aria-hidden="true"
                        initial={false}
                        animate={{ scaleX: isActive ? 1 : 0.4, opacity: isActive ? 1 : 0 }}
                        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute left-0 right-0 bottom-0.5 sm:bottom-1 h-2 sm:h-2.5 origin-left bg-blue-600/20 rounded-full"
                      />
                    </motion.span>
                  );
                })}
              </span>
            </h1>

            <div className="grid place-items-center max-w-xl mx-auto min-h-[3.2rem]">
              {HERO_SCROLL_STEPS.map((step, idx) => {
                const isActive = idx === heroStepIdx;
                return (
                  <motion.p
                    key={step.code}
                    aria-hidden={!isActive}
                    initial={false}
                    animate={{
                      opacity: isActive ? 1 : 0,
                      y: isActive ? 0 : 8,
                    }}
                    transition={{
                      duration: prefersReducedMotion ? 0 : 0.42,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={`col-start-1 row-start-1 text-base sm:text-lg text-slate-600 leading-relaxed ${
                      isActive ? "" : "pointer-events-none"
                    }`}
                  >
                    {step.detail}
                  </motion.p>
                );
              })}
            </div>

            {/* Subtle visual hairline step indicator */}
            <div aria-hidden="true" className="hidden md:flex items-center justify-center gap-1.5 pt-0.5">
              {HERO_SCROLL_STEPS.map((step, idx) => {
                const isActive = idx === heroStepIdx;
                return (
                  <span
                    key={step.code}
                    className={`h-1 rounded-full transition-all duration-500 ${
                      isActive ? "w-8 bg-blue-700/80" : "w-2 bg-slate-300"
                    }`}
                  />
                );
              })}
            </div>

            {/* Single Clean Coordinator Quick-Start Bar */}
            <motion.form
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              onSubmit={handleHeroQuickSubmit}
              className="mx-auto max-w-lg pt-2 space-y-2 text-left"
            >
              <label
                htmlFor="hero-coordinator-email"
                className="block text-xs font-semibold text-slate-500 pl-1 sm:pl-2"
              >
                Coordinator or Institutional Email
              </label>
              <div className="flex items-center gap-1.5 sm:gap-2 rounded-xl border border-slate-300 bg-white/95 backdrop-blur-sm p-1.5 shadow-[0_18px_40px_-20px_rgba(11,17,32,0.2)] focus-within:border-blue-700 focus-within:ring-4 focus-within:ring-blue-600/10 transition-all">
                <input
                  id="hero-coordinator-email"
                  type="email"
                  placeholder="coordinator@college.edu"
                  value={heroQuickEmail}
                  onChange={(e) => setHeroQuickEmail(e.target.value)}
                  className="flex-1 min-w-0 bg-transparent px-2.5 sm:px-3.5 py-2 sm:py-2.5 text-[13px] sm:text-sm text-[#0B1120] placeholder:text-slate-400 focus:outline-none"
                />
                <Magnet strength={0.14} maxOffset={4}>
                  <button
                    type="submit"
                    aria-label="Start Organizer Setup"
                    className="group h-10 sm:h-11 px-3.5 sm:px-5 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-bold hover:bg-blue-800 transition-colors inline-flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap"
                  >
                    <span>Start Free</span>
                    <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </button>
                </Magnet>
              </div>
            </motion.form>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5, delay: 0.22 }}
              className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-6 pt-1 text-xs font-semibold text-slate-500"
            >
              <button
                type="button"
                onClick={() => scrollToSection("showcase")}
                className="hover:text-blue-700 transition-colors underline underline-offset-4"
              >
                Explore interactive workflows ↓
              </button>
              <span className="hidden sm:inline text-slate-300">•</span>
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
            </motion.div>
          </div>
        </section>
      </div>

      {/* 3. CONCISE OUTCOMES, COORDINATOR STORIES & EVENT FORMATS */}
      <OutcomeSummaryBand onSetup={() => goToAuth("signup")} />

      {/* 5. INTERACTIVE MODULE SANDBOX (ALL 5 TOOLS IN ONE PLACE) */}
      <FadeContent>
        <section id="showcase" className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto space-y-6">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-semibold text-blue-700">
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
      </FadeContent>

      {/* 6. ROLE-SCOPED VOLUNTEER DESKS (HIGH-CONTRAST OBSIDIAN BAND) */}
      <VolunteerRolesBand onGoToAuth={goToAuth} />

      {/* 7. ACCOUNT ONBOARDING & AUTHENTICATION (#auth) */}
      <FadeContent>
        <section id="auth" className="px-4 py-20 sm:py-24 max-w-xl mx-auto">
          <SpotlightCard
            spotlightColor="rgba(29, 78, 216, 0.055)"
            spotlightSize={420}
            className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-[0_24px_48px_-24px_rgba(11,17,32,0.16)]"
          >
            <BorderBeam
              duration={16}
              borderWidth={1.5}
              colorFrom="rgba(29, 78, 216, 0.48)"
              colorTo="rgba(5, 150, 105, 0.4)"
            />
            <div className="space-y-6">
              <div className="text-center space-y-1.5">
                <div className="text-xs font-semibold text-blue-700">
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
                  className={`relative flex-1 py-2 rounded-lg transition-colors ${
                    authRole === "organizer"
                      ? "text-white"
                      : "hover:text-slate-950"
                  }`}
                >
                  {authRole === "organizer" && (
                    <motion.span
                      layoutId="auth-role-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[#0B1120] shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Organizer / College</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthRole("participant");
                    setAuthError(null);
                  }}
                  className={`relative flex-1 py-2 rounded-lg transition-colors ${
                    authRole === "participant"
                      ? "text-white"
                      : "hover:text-slate-950"
                  }`}
                >
                  {authRole === "participant" && (
                    <motion.span
                      layoutId="auth-role-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[#0B1120] shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Participant / Student (Free)</span>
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
                  className={`relative flex-1 py-2 rounded-lg transition-colors ${
                    authTab === "signup"
                      ? "text-blue-700"
                      : "hover:text-slate-900"
                  }`}
                >
                  {authTab === "signup" && (
                    <motion.span
                      layoutId="auth-tab-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Create Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab("login");
                    setAuthError(null);
                  }}
                  className={`relative flex-1 py-2 rounded-lg transition-colors ${
                    authTab === "login"
                      ? "text-blue-700"
                      : "hover:text-slate-900"
                  }`}
                >
                  {authTab === "login" && (
                    <motion.span
                      layoutId="auth-tab-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">Log In</span>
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
          </SpotlightCard>
        </section>
      </FadeContent>

      {/* 8. MINIMAL FAQ ACCORDION */}
      <FadeContent>
        <section id="faq" className="px-4 pb-20 max-w-3xl mx-auto space-y-6">
          <div className="space-y-1.5 text-center sm:text-left">
            <div className="text-xs font-semibold text-slate-500">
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
                  className={`rounded-xl border bg-white overflow-hidden transition-colors duration-200 ${
                    isOpen ? "border-blue-200 shadow-xs" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between p-4 sm:p-5 text-left text-sm font-bold text-slate-900 hover:text-blue-700 transition"
                    aria-expanded={isOpen}
                  >
                    <span className="pr-4">{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 flex-shrink-0 transition-transform duration-300 ${
                        isOpen ? "rotate-180 text-blue-700" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 sm:px-5 pb-5 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                          {item.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>
      </FadeContent>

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
                <div className="h-8 w-8 rounded-lg bg-[#0B1120] flex items-center justify-center text-white text-xs font-bold">
                  FE
                </div>
                <span className="text-lg font-extrabold tracking-tight text-[#0B1120]">
                  FESTRA<span className="text-blue-700">.</span>
                </span>
              </div>
              <p className="text-lg font-bold text-slate-900 max-w-sm leading-snug">
                Precision operations for campus hackathons, technical symposiums, and IQAC teams.
              </p>
              <div className="inline-flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>Verified Attendance • Fair Judging • NAAC A4 PDF</span>
              </div>
            </div>

            <div className="md:col-span-2 space-y-3">
              <div className="text-xs font-semibold text-slate-500">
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
              <div className="text-xs font-semibold text-slate-500">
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
              <div className="text-xs font-semibold text-slate-500">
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
