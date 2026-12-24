"use client";

import React, { useEffect, useRef, useState } from "react";
import type { MilestoneSubmission, OrganizerAccount, ParticipantAccount, RegisteredTeam } from "@/types";
import { CodeBoxes } from "./CodeBoxes";

export interface CodeSignInData {
  organizer?: Omit<OrganizerAccount, "password">;
  workspace?: Record<string, unknown>;
  participant?: Omit<ParticipantAccount, "password">;
  teams?: RegisteredTeam[];
  submissions?: MilestoneSubmission[];
}

interface EmailCodeSignInProps {
  role: "organizer" | "participant";
  onSignedIn: (data: CodeSignInData) => void;
}

const UNREACHABLE = "The server cannot be reached. Please try again.";
const dark =
  "h-12 w-full rounded-md bg-slate-900 px-4 text-base font-semibold text-white hover:bg-slate-700 disabled:opacity-60";
const link = "min-h-11 text-base font-semibold text-blue-700 disabled:font-normal disabled:text-slate-600";

/** Sign-in with a code by email. It shows nothing until the site can send emails. */
export const EmailCodeSignIn: React.FC<EmailCodeSignInProps> = ({ role, onSignedIn }) => {
  const [isEnabled, setIsEnabled] = useState(false);
  const [step, setStep] = useState<"closed" | "email" | "code">("closed");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const isSending = useRef(false);

  useEffect(() => {
    let isHere = true;
    void (async () => {
      try {
        const res = await fetch("/api/auth/code");
        const data = await res.json();
        if (isHere) setIsEnabled(data?.enabled === true);
      } catch {
        // The other ways to sign in stay.
      }
    })();
    return () => {
      isHere = false;
    };
  }, []);

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const timer = setTimeout(() => setWaitSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  if (!isEnabled) return null;

  const post = async (body: Record<string, unknown>) => {
    if (isSending.current) return null;
    isSending.current = true;
    setIsBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, ...body }),
      });
      const data = await res.json();
      if (data?.retryAfterSeconds) setWaitSeconds(Number(data.retryAfterSeconds));
      if (!res.ok || !data?.ok) {
        setError(data?.error || UNREACHABLE);
        return null;
      }
      return data;
    } catch {
      setError(UNREACHABLE);
      return null;
    } finally {
      isSending.current = false;
      setIsBusy(false);
    }
  };

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const data = await post({ action: "send" });
    if (!data) return;
    setCode("");
    setNotice(data.message);
    setStep("code");
  };

  const verify = async (digits: string) => {
    const data = await post({ action: "verify", role, code: digits });
    if (data) onSignedIn(data);
    else setCode("");
  };

  if (step === "closed") {
    return (
      <button
        type="button"
        onClick={() => setStep("email")}
        className="h-12 w-full rounded-md border border-slate-400 bg-white px-4 text-base font-semibold text-slate-900 hover:bg-slate-100"
      >
        Email me a code
      </button>
    );
  }

  const problem = error && (
    <p id="email-code-error" role="alert" className="rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-800">
      {error}
    </p>
  );

  if (step === "email") {
    return (
      <form onSubmit={send} className="space-y-3 rounded-xl border border-slate-300 p-4">
        {problem}
        <label htmlFor="code-email" className="block text-sm font-semibold text-slate-800">
          Email for your code
          <input
            id="code-email"
            type="email"
            required
            autoFocus
            autoComplete="email"
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-md border border-slate-400 bg-white px-3.5 text-base font-normal"
          />
        </label>
        <button type="submit" disabled={isBusy || waitSeconds > 0} className={dark}>
          {waitSeconds > 0 ? `Try again in ${waitSeconds} seconds` : "Send code"}
        </button>
        <button type="button" onClick={() => setStep("closed")} className={link}>
          Cancel
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
      className="space-y-3 rounded-xl border border-slate-300 p-4"
    >
      <p role="status" className="text-sm text-slate-700 [overflow-wrap:anywhere]">
        {notice} It works for 10 minutes. Address: {email}
      </p>
      {problem}
      <CodeBoxes
        id="email-code"
        label="6-digit code"
        fromMessage
        value={code}
        onChange={(digits) => {
          setCode(digits);
          if (digits) setError(null);
        }}
        onFull={verify}
        errorId={error ? "email-code-error" : undefined}
        disabled={isBusy}
      />
      <button type="submit" disabled={isBusy || code.length < 6} className={dark}>
        {isBusy ? "Checking" : "Sign in"}
      </button>
      <div className="flex flex-wrap justify-between gap-x-4">
        {/* The countdown is not read out every second. */}
        <button type="button" disabled={isBusy || waitSeconds > 0} onClick={() => void send()} className={link}>
          {waitSeconds > 0 ? `Send a new code in ${waitSeconds} s` : "Send a new code"}
        </button>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setStep("email");
          }}
          className={link}
        >
          Use another email
        </button>
      </div>
    </form>
  );
};
