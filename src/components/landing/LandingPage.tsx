"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { canSyncWithServer, useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { startGoogleOAuth } from "@/lib/authClient";
import { EmailCodeSignIn } from "@/components/auth/EmailCodeSignIn";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { FestraWordmark } from "@/components/FestraMark";
import { AnimatePresence, motion } from "framer-motion";
import { PassDemo } from "./PassDemo";
import { useFestRun } from "./useFestRun";
import { WhatItDoes } from "./WhatItDoes";
import { DeskAccess, FestDay } from "./FestDay";

const FAQ_ITEMS = [
  {
    q: "What happens at the gate when the Wi-Fi drops?",
    a: "Scanning keeps working. Each scan is saved on the phone and sent when the connection returns, and a pass scanned twice at the same desk is counted once.",
  },
  {
    q: "Can we print QR posters for campus notice boards?",
    a: "Yes. Every event has an A4 poster with its registration QR code, schedule and venue.",
  },
  {
    q: "How do you handle strict and generous judges?",
    a: "Each judge's marks are compared with that judge's own range before they are combined, so a squad does not lose out because its panel marks hard.",
  },
  {
    q: "Can we use our own certificate design?",
    a: "Yes. Upload your artwork as a PNG or SVG, place the name, team and award fields on it, and issue certificates to everyone who took part.",
  },
  {
    q: "Which NAAC criteria does the report cover?",
    a: "Criteria 3.3.2 and 5.3.3. The report fills in participation, attendance and winners from the event, and you can edit the summary before printing it on A4.",
  },
];

const fieldClass =
  "mt-1.5 h-11 w-full rounded-md border border-slate-400 bg-white px-3 text-base text-slate-900 placeholder:text-slate-500";
const labelClass = "block text-sm font-semibold text-slate-900";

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

  const [heroQuickEmail, setHeroQuickEmail] = useState("");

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

  const run = useFestRun();
  const asParticipant = authRole === "participant";
  const chooseRole = (role: "organizer" | "participant") => {
    setAuthRole(role);
    setAuthError(null);
  };
  const openPortal = () => {
    setViewMode("portal");
    pushAppUrl({ view: "portal" });
  };

  return (
    <div className="landing min-h-screen overflow-x-clip bg-white text-slate-900">
      <div className="bg-amber-400">
        <header className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-8">
          <button
            type="button"
            aria-label="Feztra, back to top"
            onClick={() => window.scrollTo?.({ top: 0, behavior: "smooth" })}
          >
            <FestraWordmark />
          </button>
          <nav aria-label="Main" className="flex items-center gap-1 text-base sm:gap-2">
            <a href="#what" className="hidden rounded-md px-3 py-2 hover:bg-amber-300 lg:block">
              What it does
            </a>
            <a href="#fest-day" className="hidden rounded-md px-3 py-2 hover:bg-amber-300 lg:block">
              The fest day
            </a>
            <a href="#roles" className="hidden rounded-md px-3 py-2 hover:bg-amber-300 lg:block">
              Volunteer desks
            </a>
            <a href="#faq" className="hidden rounded-md px-3 py-2 hover:bg-amber-300 lg:block">
              Questions
            </a>
            <button type="button" onClick={openPortal} className="hidden rounded-md px-3 py-2 hover:bg-amber-300 sm:block">
              Student portal
            </button>
            <button
              type="button"
              onClick={() => goToAuth("login")}
              className="h-11 rounded-md bg-slate-900 px-4 font-semibold text-white hover:bg-slate-700"
            >
              Sign in
            </button>
          </nav>
        </header>

        <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-16 lg:pb-24 lg:pt-12">
          <div>
            <h1 className="type-display text-[clamp(2.75rem,7.2vw,6.25rem)]">
              <span className="sr-only">One pass runs the whole fest</span>
              <span aria-hidden="true">
                <span className="block">One pass</span>
                <span className="block">runs the</span>
                <span className="landing-line block">
                  <AnimatePresence initial={false} mode="popLayout">
                    <motion.span
                      key={run.word}
                      className="block whitespace-nowrap"
                      initial={{ y: "105%" }}
                      animate={{ y: 0 }}
                      exit={{ y: "-105%" }}
                      transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                    >
                      {run.word}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </span>
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed sm:text-xl">
              Feztra is event software for colleges. Students register and get a QR pass, volunteers scan it
              at every desk, and your results, certificates and NAAC report come from the same record.
            </p>

            <form onSubmit={handleHeroQuickSubmit} className="mt-8 max-w-[34rem]">
              <label htmlFor="hero-email" className="text-base font-semibold">
                Coordinator or institutional email
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="hero-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="coordinator@college.edu"
                  value={heroQuickEmail}
                  onChange={(e) => setHeroQuickEmail(e.target.value)}
                  className="h-12 min-w-0 rounded-md border border-slate-900 sm:flex-1 bg-white px-4 text-base placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  className="h-12 rounded-md bg-slate-900 px-6 text-base font-semibold text-white hover:bg-slate-700"
                >
                  Set up an event
                </button>
              </div>
            </form>
            <button type="button" onClick={openPortal} className="mt-5 text-base underline underline-offset-4 hover:no-underline">
              I am a student looking for my event
            </button>
          </div>

          <PassDemo run={run} />
        </section>
      </div>

      <WhatItDoes />
      <FestDay />
      <DeskAccess />

      <section id="auth" className="scroll-mt-6 bg-slate-100">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16">
          <div>
            <h2 className="type-display text-4xl sm:text-5xl">
              {authTab === "signup" ? "Create your account" : "Sign in"}
            </h2>
            <p className="mt-5 max-w-md text-lg text-slate-700">
              {asParticipant
                ? "Students keep their passes, project links and event alerts in one place. It is free."
                : authTab === "signup"
                ? "Add your college, create an event and share its registration QR code."
                : "Organisers and volunteers sign in here. Volunteers use the login their organiser made for them."}
            </p>
          </div>

          <div className="rounded-2xl bg-white p-5 sm:p-8">
            <fieldset>
              <legend className={labelClass}>I am</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ["organizer", "An organiser"],
                    ["participant", "A student"],
                  ] as const
                ).map(([role, label]) => (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={authRole === role}
                    onClick={() => chooseRole(role)}
                    className={`h-11 rounded-md border text-base ${
                      authRole === role
                        ? "border-blue-600 bg-blue-600 font-semibold text-white"
                        : "border-slate-400 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            {currentParticipant && asParticipant && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <span>
                  Signed in as <strong>{currentParticipant.name}</strong>
                </span>
                <span className="flex gap-4">
                  <button type="button" onClick={openPortal} className="font-semibold underline underline-offset-2">
                    Open portal
                  </button>
                  <button type="button" onClick={logoutParticipant} className="underline underline-offset-2">
                    Log out
                  </button>
                </span>
              </div>
            )}

            {authError && (
              <div role="alert" className="mt-5 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {authError}
              </div>
            )}

            <div className="mt-6 space-y-3">
              <GoogleSignInButton
                onClick={handleGoogleSignIn}
                disabled={isGoogleAuthLoading || isParticipantAuthLoading}
                label="Continue with Google"
              />
              <EmailCodeSignIn
                key={authRole}
                role={authRole}
                onSignedIn={(data) => {
                  if (data.participant) {
                    setParticipantSession(data.participant, data.teams || [], data.submissions || []);
                    setViewMode("portal");
                    pushAppUrl({ view: "portal" });
                  } else if (data.organizer) {
                    setOrganizerSession(data.organizer, data.workspace);
                  }
                }}
              />
            </div>
            <p className="my-5 text-sm text-slate-600">Or use your email and a password:</p>

            {authTab === "signup" ? (
              <form onSubmit={handleCreateAccount} className="space-y-4">
                <div>
                  <label htmlFor="signup-org" className={labelClass}>College or organisation</label>
                  <input id="signup-org" type="text" required autoComplete="organization" value={signupOrg} onChange={(e) => setSignupOrg(e.target.value)} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="signup-name" className={labelClass}>Your full name</label>
                  <input id="signup-name" type="text" required autoComplete="name" value={signupName} onChange={(e) => setSignupName(e.target.value)} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="signup-email" className={labelClass}>Email</label>
                  <input id="signup-email" type="email" required autoComplete="email" value={signupEmail} onChange={(e) => setSignupEmail(e.target.value)} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="signup-password" className={labelClass}>Password</label>
                  <input id="signup-password" type="password" required minLength={8} autoComplete="new-password" aria-describedby="signup-password-hint" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} className={fieldClass} />
                  <p id="signup-password-hint" className="mt-1.5 text-sm text-slate-600">
                    At least 8 characters, with a letter and a number.
                  </p>
                </div>
                <button type="submit" disabled={isParticipantAuthLoading} className="h-12 w-full rounded-md bg-slate-900 text-base font-semibold text-white hover:bg-slate-700 disabled:opacity-60">
                  Create account
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className={labelClass}>Email</label>
                  <input id="login-email" type="email" required autoComplete="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="login-password" className={labelClass}>Password</label>
                  <input id="login-password" type="password" required minLength={6} autoComplete="current-password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} className={fieldClass} />
                </div>
                <button type="submit" disabled={isParticipantAuthLoading} className="h-12 w-full rounded-md bg-slate-900 text-base font-semibold text-white hover:bg-slate-700 disabled:opacity-60">
                  Sign in
                </button>
              </form>
            )}

            <p className="mt-6 text-base text-slate-700">
              {authTab === "signup" ? "Already have an account?" : "New to Feztra?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setAuthTab(authTab === "signup" ? "login" : "signup");
                  setAuthError(null);
                }}
                className="font-semibold text-blue-600 underline underline-offset-4 hover:no-underline"
              >
                {authTab === "signup" ? "Sign in instead" : "Create an account"}
              </button>
            </p>
          </div>
        </div>
      </section>

      <section id="faq" className="mx-auto grid max-w-7xl scroll-mt-6 gap-8 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
        <h2 className="type-display text-4xl sm:text-5xl">Questions organisers ask</h2>
        <div className="divide-y divide-slate-300 border-y border-slate-300">
          {FAQ_ITEMS.map((item) => (
            <details key={item.q} className="landing-faq group">
              <summary className="flex cursor-pointer list-none items-baseline justify-between gap-6 py-5 text-lg font-semibold hover:text-blue-600 [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden="true" className="text-2xl font-normal leading-none text-blue-600 transition-transform duration-200 group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="max-w-[62ch] pb-6 text-base text-slate-700">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="bg-blue-900 text-blue-100">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-12 sm:px-8 md:flex-row md:items-end md:justify-between">
          <p className="type-display text-4xl text-white sm:text-5xl">Feztra</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-3 text-base">
            <li><Link href="/verify/LOOKUP" className="hover:text-white hover:underline">Verify a certificate</Link></li>
            <li><Link href="/contact" className="hover:text-white hover:underline">Contact</Link></li>
            <li><Link href="/privacy" className="hover:text-white hover:underline">Privacy</Link></li>
            <li><Link href="/terms" className="hover:text-white hover:underline">Terms</Link></li>
          </ul>
        </div>
      </footer>
    </div>
  );
};
