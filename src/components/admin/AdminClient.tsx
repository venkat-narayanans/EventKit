"use client";

import React, { useEffect, useState } from "react";
import { FestraWordmark } from "@/components/FestraMark";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { btn } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import { startGoogleOAuth } from "@/lib/authClient";
import { AdminShell } from "./AdminShell";
import { EnterCode, SetUpAuthenticator } from "./SecondStep";
import { callAdmin, useAdminState } from "./useAdmin";

/** The admin panel's door. Behind it is AdminShell. */
export const AdminClient: React.FC = () => {
  const { state, error, reload } = useAdminState();
  const [isAdding, setIsAdding] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const message = url.searchParams.get("auth_error");
    if (!message) return;
    setSignInError(message);
    window.history.replaceState({}, "", url.pathname);
  }, []);

  const google = async () => {
    setSignInError(null);
    setIsLeaving(true);
    const res = await startGoogleOAuth("staff").catch(() => ({ ok: false, error: undefined }));
    setIsLeaving(false);
    if (!res.ok) setSignInError(res.error || "Google did not open. Please try again.");
  };
  const signOut = async () => {
    await callAdmin("session", undefined, "DELETE");
    await reload();
  };

  if (state?.step === "open" && !isAdding) {
    return <AdminShell state={state} onReload={reload} onSignOut={() => void signOut()} onNewPhone={() => setIsAdding(true)} />;
  }

  return (
    <div className="workspace flex min-h-screen flex-col items-center bg-slate-100 px-4 py-10 sm:justify-center">
      <FestraWordmark />
      <main className="ws-panel mt-6 w-full max-w-md space-y-5 p-6 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Admin sign-in</h1>
        {state?.email && <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{state.email}</p>}
        {error && (
          <>
            <Notice tone="bad">{error}</Notice>
            <button type="button" onClick={() => void reload()} className={btn.secondary}>Try again</button>
          </>
        )}
        {signInError && <Notice tone="bad">{signInError}</Notice>}
        {!state && !error && <p role="status" className="text-sm text-slate-600">Loading</p>}
        {state?.step === "google" && (
          <>
            <p className="text-sm text-slate-600">For people who run this site. You need your phone with an authenticator app.</p>
            <GoogleSignInButton onClick={() => void google()} disabled={isLeaving} />
          </>
        )}
        {state?.step === "enrol" && <SetUpAuthenticator onDone={() => void reload()} />}
        {state?.step === "code" && <EnterCode onDone={() => void reload()} submitLabel="Sign in" />}
        {state?.step === "open" &&
          (state.isFresh ? (
            <SetUpAuthenticator
              onDone={() => {
                setIsAdding(false);
                void reload();
              }}
              onCancel={() => setIsAdding(false)}
            />
          ) : (
            <>
              <p className="text-sm text-slate-600">First enter a code from your current app, or a recovery code.</p>
              <EnterCode onDone={() => void reload()} />
              <button type="button" onClick={() => setIsAdding(false)} className={btn.quiet}>Cancel</button>
            </>
          ))}
        {(state?.step === "enrol" || state?.step === "code") && (
          <button type="button" onClick={() => void signOut()} className={btn.quiet}>
            Use another account
          </button>
        )}
      </main>
    </div>
  );
};
