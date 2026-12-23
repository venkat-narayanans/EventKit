"use client";

import React from "react";
import { AlertCircle, X } from "lucide-react";
import { useStore } from "@/lib/store";

/** Tells the person when the server refused a change, or could not be reached. */
export const SyncNoticeBanner: React.FC = () => {
  const {
    syncNotice,
    dismissSyncNotice,
    syncOfflineWorkspaceOps,
    offlineWorkspaceOps,
    viewMode,
    currentUser,
    logout,
    logoutParticipant,
  } = useStore();
  if (!syncNotice) return null;

  const signInAgain = () => {
    dismissSyncNotice();
    if (viewMode === "dashboard" && currentUser) logout();
    else logoutParticipant();
  };

  return (
    <div
      role="alert"
      className={`fixed inset-x-3 z-50 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 shadow-lg print:hidden ${
        // Above the portal's bottom navigation on phones.
        viewMode === "portal" ? "bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:bottom-3" : "bottom-3"
      }`}
    >
      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
      <span className="min-w-0 flex-1">
        {syncNotice.message}
        {syncNotice.kind !== "refused" && offlineWorkspaceOps.length > 0 && (
          <span className="block text-xs text-amber-800">
            Waiting to be saved: {offlineWorkspaceOps.length}
          </span>
        )}
      </span>
      {syncNotice.kind === "unsaved" && (
        <button
          type="button"
          onClick={() => {
            dismissSyncNotice();
            void syncOfflineWorkspaceOps();
          }}
          className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-900 hover:bg-amber-300 transition"
        >
          Try now
        </button>
      )}
      {syncNotice.kind === "signed_out" && (
        <button
          type="button"
          onClick={signInAgain}
          className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-900 hover:bg-amber-300 transition"
        >
          Sign in again
        </button>
      )}
      <button
        type="button"
        aria-label="Close message"
        onClick={dismissSyncNotice}
        className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
