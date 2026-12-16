"use client";

import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { ParticipantAccount, RegisteredTeam, MilestoneSubmission } from "@/types";
import {
  startGoogleOAuth,
  syncSupabaseEmailLogin,
  syncSupabaseEmailSignup,
} from "@/lib/authClient";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { X, User, Building, Mail, Lock, Loader2, ShieldCheck } from "lucide-react";

interface ParticipantAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: "signup" | "login";
}

export const ParticipantAuthModal: React.FC<ParticipantAuthModalProps> = ({
  isOpen,
  onClose,
  defaultTab = "signup",
}) => {
  const { setParticipantSession } = useStore();
  const [tab, setTab] = useState<"signup" | "login">(defaultTab);
  const [name, setName] = useState("");
  const [college, setCollege] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsGoogleLoading(true);
    try {
      const res = await startGoogleOAuth("participant");
      if (!res.ok) {
        setError(res.error || "Could not start Google Sign-In.");
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const payload =
        tab === "signup"
          ? { action: "register", name, college, email, password }
          : { action: "login", email, password };

      const res = await fetch("/api/participants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        participant?: Omit<ParticipantAccount, "password">;
        teams?: RegisteredTeam[];
        submissions?: MilestoneSubmission[];
        error?: string;
      };

      if (!res.ok || !data.ok || !data.participant) {
        setError(data.error || "Authentication failed.");
        return;
      }

      if (tab === "signup") {
        void syncSupabaseEmailSignup({
          email,
          password,
          name,
          institution: college,
          role: "participant",
        });
      } else {
        void syncSupabaseEmailLogin(email, password);
      }

      setParticipantSession(data.participant, data.teams || [], data.submissions || []);
      onClose();
    } catch {
      setError("Network error while connecting to participant auth server.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-blue-100 bg-white p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-100 pb-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
              Free Participant Account
            </div>
            <h2 className="font-extrabold tracking-tight text-2xl text-blue-950 uppercase tracking-wide mt-0.5">
              {tab === "signup" ? "Create Participant Account" : "Participant Log In"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold text-slate-600">
          <button
            type="button"
            onClick={() => {
              setTab("signup");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg transition ${
              tab === "signup" ? "bg-white text-blue-600 shadow-sm" : "hover:text-slate-900"
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg transition ${
              tab === "login" ? "bg-white text-blue-600 shadow-sm" : "hover:text-slate-900"
            }`}
          >
            Log In
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <GoogleSignInButton
            onClick={handleGoogleSignIn}
            disabled={isGoogleLoading || isSubmitting}
            label="Continue with Google"
          />
          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              or with email
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {tab === "signup" && (
            <>
              <div>
                <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-blue-600" />
                  <span>Full Name</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Your Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Building className="h-3.5 w-3.5 text-blue-600" />
                  <span>College / Institution</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Your Institution Name"
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="font-semibold text-slate-700 flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-blue-600" />
              <span>Email Address</span>
            </label>
            <input
              type="email"
              required
              placeholder="you@college.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-blue-600" />
              <span>Password</span>
            </label>
            <input
              type="password"
              required
              minLength={tab === "signup" ? 8 : 6}
              placeholder={
                tab === "signup"
                  ? "Min 8 chars, include letter & number"
                  : "Enter your password"
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>
              {tab === "signup"
                ? "Create Participant Account"
                : "Log In to Submit Phases"}
            </span>
          </button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 pt-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>Submit deliverables &amp; links across every event phase.</span>
          </div>
        </form>
      </div>
    </div>
  );
};
