"use client";

import React, { useEffect } from "react";
import { RotateCcw, Home, AlertTriangle } from "lucide-react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const msg = error?.message || "";
    const isChunkMismatch =
      error?.name === "ChunkLoadError" ||
      /Loading chunk|ChunkLoadError|Failed to fetch dynamically imported module/i.test(msg);

    if (isChunkMismatch && typeof window !== "undefined") {
      const key = "festra-chunk-reload-attempted";
      if (!window.sessionStorage.getItem(key)) {
        window.sessionStorage.setItem(key, "1");
        window.location.reload();
        return;
      }
    }
    console.error("FESTRA client recovery boundary caught:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 shadow-xl space-y-5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 border border-amber-200 text-amber-600">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-extrabold tracking-tight text-2xl text-blue-950 uppercase tracking-wide">
            Page Needs Refresh
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            A newer version of the app was deployed or a view failed to load. Refreshing loads the latest version cleanly.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.sessionStorage.removeItem("festra-chunk-reload-attempted");
                window.location.reload();
              } else {
                reset();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition shadow-sm"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reload Page</span>
          </button>
          {/* A full page load on purpose: it drops the outdated or broken version. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Go Home</span>
          </a>
        </div>
      </div>
    </div>
  );
}
