"use client";

import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { PLAN_CATALOG, PlanTier } from "@/lib/payments";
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
    currentUser?.institution === "Campus Organizer"
      ? ""
      : currentUser?.institution || ""
  );
  const [plan, setPlan] = useState<PlanTier>(currentUser?.plan || "pro");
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
          plan,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok || !data.organizer) {
        setErrorMsg(data.error || "Unable to complete organizer account setup.");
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
      setErrorMsg("Network error while saving your organizer account.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <header className="sticky top-0 z-40 w-full apple-glass">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 text-white font-fortnite text-lg shadow-sm">
              F
            </div>
            <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode("landing");
                pushAppUrl({ view: "landing" });
              }}
              className="inline-flex items-center gap-1.5 rounded-full apple-glass-pill px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 transition"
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
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              <span>Google Identity Verified</span>
            </div>
            <h1 className="font-fortnite text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
              Complete Organizer Account Setup
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Set your institution details and create an account password so you can sign in anytime with either Google or Email + Password.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-700">
            <Mail className="h-4 w-4 text-blue-600 shrink-0" />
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
                <Building className="h-3.5 w-3.5 text-blue-600" />
                <span>College / Institution / Organization</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. National Institute of Technology"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-blue-600" />
                <span>Organizer Full Name</span>
              </label>
              <input
                type="text"
                required
                placeholder="Your Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 block">
                Selected Plan
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(PLAN_CATALOG) as PlanTier[]).map((tierKey) => {
                  const spec = PLAN_CATALOG[tierKey];
                  const active = plan === tierKey;
                  return (
                    <button
                      key={tierKey}
                      type="button"
                      onClick={() => setPlan(tierKey)}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        active
                          ? "border-blue-600 bg-blue-50 text-blue-950"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300"
                      }`}
                    >
                      <div className="font-bold text-[11px] truncate">{spec.name}</div>
                      <div className="text-[11px] text-blue-600 font-semibold">{spec.displayPrice}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-blue-600" />
                <span>Create Account Password</span>
              </label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="Min 8 chars, include letter & number"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-blue-600" />
                <span>Confirm Password</span>
              </label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/20 disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>Save Password &amp; Continue</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
