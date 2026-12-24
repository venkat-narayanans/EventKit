"use client";

import React, { useEffect, useRef, useState } from "react";
import { CodeBoxes } from "@/components/auth/CodeBoxes";
import { btn, field } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import { QrMatrix } from "@/components/QrMatrix";
import { callAdmin } from "./useAdmin";

const text = "text-sm text-slate-600";

/** Asks for the 6 digits from the authenticator app, or for a recovery code. */
export const EnterCode: React.FC<{ onDone: () => void; submitLabel?: string }> = ({
  onDone,
  submitLabel = "Continue",
}) => {
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const isSending = useRef(false);

  const submit = async (value: string) => {
    if (isSending.current) return;
    isSending.current = true;
    setIsBusy(true);
    setError(null);
    const res = await callAdmin("session", { action: useRecovery ? "recovery" : "code", code: value });
    isSending.current = false;
    setIsBusy(false);
    setCode("");
    if (res.ok) onDone();
    else setError(res.error);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit(code);
      }}
      className="space-y-4"
    >
      {error && (
        <div id="step-error">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {useRecovery ? (
        <label className="block text-sm font-semibold text-slate-800">
          Recovery code
          <input
            type="text"
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={40}
            placeholder="abcd-efgh-jkmn"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${field} mt-1.5 !h-12 !text-base`}
          />
        </label>
      ) : (
        <CodeBoxes
          id="staff-code"
          label="Code from your authenticator app"
          value={code}
          onChange={setCode}
          onFull={submit}
          errorId={error ? "step-error" : undefined}
          disabled={isBusy}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={isBusy || (!useRecovery && code.length < 6)} className={btn.primary}>
          {isBusy ? "Checking" : submitLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v);
            setCode("");
            setError(null);
          }}
          className={btn.quiet}
        >
          {useRecovery ? "Use the app" : "I lost my phone"}
        </button>
      </div>
    </form>
  );
};

/** Adds an authenticator app and shows the recovery codes once. */
export const SetUpAuthenticator: React.FC<{ onDone: () => void; onCancel?: () => void }> = ({ onDone, onCancel }) => {
  const [secret, setSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const hasStarted = useRef(false);

  const begin = async () => {
    setError(null);
    const res = await callAdmin<{ secret: string; uri: string }>("session", { action: "enrol" });
    if (res.ok) setSecret(res);
    else setError(res.error);
  };
  useEffect(() => {
    // Every start makes a new secret, so it must happen only once.
    if (hasStarted.current) return;
    hasStarted.current = true;
    void begin();
  }, []);

  const confirm = async (digits: string) => {
    setIsBusy(true);
    setError(null);
    const res = await callAdmin<{ recoveryCodes: string[] }>("session", { action: "confirmEnrolment", code: digits });
    setIsBusy(false);
    setCode("");
    if (res.ok) setRecoveryCodes(res.recoveryCodes);
    else setError(res.error);
  };

  if (recoveryCodes) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Save your recovery codes</h2>
        <p className={text}>
          If you lose your phone, one of these codes lets you in. Each works once. They are shown only now, so print them
          or keep them in a password manager.
        </p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl bg-slate-100 p-4 text-base tabular-nums">
          {recoveryCodes.map((c) => (
            <li key={c} className="select-all whitespace-nowrap">{c}</li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(recoveryCodes.join("\n"))}
          className={btn.secondary}
        >
          Copy all
        </button>
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={isSaved} onChange={(e) => setIsSaved(e.target.checked)} className="h-5 w-5" />
          I have saved these codes
        </label>
        <button type="button" disabled={!isSaved} onClick={onDone} className={btn.brand}>
          Open the admin panel
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Add your authenticator app</h2>
      {error && (
        <div id="enrol-error">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      {!secret ? (
        error ? (
          <button type="button" onClick={() => void begin()} className={btn.secondary}>Try again</button>
        ) : (
          <p role="status" className={text}>Preparing</p>
        )
      ) : (
        <>
          <p className={text}>
            Scan this with Google Authenticator, Microsoft Authenticator or a similar app. Then type the 6 digits it shows.
          </p>
          <QrMatrix value={secret.uri} size={192} ariaLabel="QR code for your authenticator app" className="rounded-xl border border-slate-200 p-2" />
          <details className={text}>
            <summary className="cursor-pointer py-2 font-semibold text-slate-800">I cannot scan it</summary>
            <p>
              Type this key into the app: <span className="select-all font-semibold text-slate-900 [overflow-wrap:anywhere]">{secret.secret}</span>
            </p>
          </details>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirm(code);
            }}
            className="space-y-4"
          >
            <CodeBoxes
              id="enrol-code"
              label="6 digits from the app"
              value={code}
              onChange={setCode}
              errorId={error ? "enrol-error" : undefined}
              disabled={isBusy}
            />
            <button type="submit" disabled={isBusy || code.length < 6} className={btn.primary}>
              {isBusy ? "Checking" : "Confirm"}
            </button>
          </form>
        </>
      )}
      {onCancel && (
        <button type="button" onClick={onCancel} className={btn.quiet}>Cancel</button>
      )}
    </div>
  );
};
