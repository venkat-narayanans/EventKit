"use client";

import { FestraWordmark } from "@/components/FestraMark";
import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  ShieldCheck,
  Building,
  User,
  Lock,
  ArrowLeft,
  LogOut,
  Loader2,
  CheckCircle2,
  Mail,
} from "lucide-react";

export const OrganizerAccountSetupScreen: React.FC = () => {
  const { currentUser, setOrganizerSession, logout, setViewMode } = useStore();
  const [name, setName] = useState(currentUser?.name || "");
  const [institution, setInstitution] = useState(
    currentUser?.institution === "Organiser"
      ? ""
      : currentUser?.institution || ""
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  if (!currentUser) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!institution.trim() || !name.trim()) {
      setErrorMsg("Please enter your full name and institution name.");
      return;
    }
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setErrorMsg("Password must be at least 8 characters and include a letter and a number.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "completeSetup",
          name: name.trim(),
          institution: institution.trim(),
          password,
          plan: currentUser.plan || "pro",
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok || !data.organizer) {
        setErrorMsg(data.error || "Your account was not saved. Please try again.");
        return;
      }

      // Sync password with Supabase Auth user so both email+password and Google login work seamlessly
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        void supabase.auth
          .updateUser({
            password,
            data: {
              full_name: name.trim(),
              institution: institution.trim(),
              festra_role: "organizer",
            },
          })
          .catch(() => {});
      }

      setOrganizerSession(data.organizer, undefined, true);
    } catch {
      setErrorMsg("The server cannot be reached. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <header className="sticky top-0 z-40 w-full apple-glass">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <FestraWordmark />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode("landing");
                pushAppUrl({ view: "landing" });
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-white border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Home</span>
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                pushAppUrl({ view: "landing" });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
              <span>Signed in with Google</span>
            </div>
            <h1 className="font-semibold tracking-tight text-2xl sm:text-3xl text-slate-900">
              Finish your account
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Add your college and a password, so you can also sign in with your email.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-700">
            <Mail className="h-4 w-4 text-slate-500 shrink-0" />
            <span className="font-semibold">{currentUser.email}</span>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Building className="h-3.5 w-3.5 text-slate-500" />
                <span>College or organisation</span>
              </label>
              <input
                type="text"
                required
                placeholder="Government College of Technology"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-500" />
                <span>Your name</span>
              </label>
              <input
                type="text"
                required
                placeholder="Meera Krishnan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                <span>Password</span>
              </label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="At least 8 characters, with a number"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                <span>Password again</span>
              </label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="Type it again"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-700 transition disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>Continue</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
