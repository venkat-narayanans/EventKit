"use client";

import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { ParticipantAccount, RegisteredTeam, MilestoneSubmission } from "@/types";
import { startGoogleOAuth } from "@/lib/authClient";
import { EmailCodeSignIn } from "@/components/auth/EmailCodeSignIn";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { Loader2 } from "lucide-react";
import { Sheet } from "./Sheet";
import { Field, Notice, pbtn, pfield } from "./ui";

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
        setError(res.error || "Google sign-in did not open. Please try again.");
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
        setError(data.error || "That did not work. Check your email and password.");
        return;
      }

      setParticipantSession(data.participant, data.teams || [], data.submissions || []);
      onClose();
    } catch {
      setError("The server cannot be reached. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchTo = (next: "signup" | "login") => {
    setTab(next);
    setError(null);
  };

  return (
    <Sheet title={tab === "signup" ? "Create your account" : "Log in"} onClose={onClose}>
      <div className="space-y-5">
        {error && <Notice tone="bad">{error}</Notice>}
        <GoogleSignInButton
          onClick={handleGoogleSignIn}
          disabled={isGoogleLoading || isSubmitting}
          label="Continue with Google"
        />
        <EmailCodeSignIn
          role="participant"
          onSignedIn={(data) => {
            if (!data.participant) return;
            setParticipantSession(data.participant, data.teams || [], data.submissions || []);
            onClose();
          }}
        />
        <p className="flex items-center gap-3 text-sm text-slate-600 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">
          or with email
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === "signup" && (
            <>
              <Field label="Name">
                <input type="text" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={pfield} />
              </Field>
              <Field label="College">
                <input type="text" required autoComplete="organization" value={college} onChange={(e) => setCollege(e.target.value)} className={pfield} />
              </Field>
            </>
          )}
          <Field label="Email">
            <input type="email" required autoComplete="email" placeholder="you@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} className={pfield} />
          </Field>
          <Field label={tab === "signup" ? "Password, at least 8 characters with a number" : "Password"}>
            <input
              type="password"
              required
              autoComplete={tab === "signup" ? "new-password" : "current-password"}
              minLength={tab === "signup" ? 8 : 6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={pfield}
            />
          </Field>
          <button type="submit" disabled={isSubmitting} className={`${pbtn.primary} w-full`}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {tab === "signup" ? "Create account" : "Log in"}
          </button>
        </form>
        <button
          type="button"
          onClick={() => switchTo(tab === "signup" ? "login" : "signup")}
          className="min-h-11 w-full text-base font-semibold text-blue-700"
        >
          {tab === "signup" ? "I already have an account" : "I need an account"}
        </button>
      </div>
    </Sheet>
  );
};
