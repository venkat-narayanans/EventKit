"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { btn, PageHeader } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import type { Overview } from "@/lib/admin/overview";
import { when } from "./cells";
import { AdminFigures } from "./Figures";
import { callAdmin } from "./useAdmin";

/** One bar for each day. The report by day holds the same numbers as a table. */
const DayBars: React.FC<{ days: Overview["days"] }> = ({ days }) => {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(1, ...days.map((d) => d.count));
  const shown = at === null ? null : days[at];
  return (
    <div>
      <p className="h-5 text-sm tabular-nums text-slate-600" aria-live="polite">
        {shown ? `${when(shown.day)}: ${shown.count}` : `${days.reduce((n, d) => n + d.count, 0)} in 14 days, at most ${Math.max(...days.map((d) => d.count))} in a day`}
      </p>
      <div className="mt-3 flex h-32 items-end border-b border-slate-300" onMouseLeave={() => setAt(null)}>
        {days.map((d, i) => (
          <button
            key={d.day}
            type="button"
            aria-label={`${when(d.day)}: ${d.count} registrations`}
            onMouseEnter={() => setAt(i)}
            onFocus={() => setAt(i)}
            onBlur={() => setAt(null)}
            onClick={() => setAt(i)}
            className="flex h-full flex-1 items-end justify-center px-px"
          >
            <span
              className={`w-full max-w-6 rounded-t ${at === i ? "bg-blue-800" : "bg-blue-600"}`}
              style={{ height: d.count ? `${Math.max(3, (d.count / top) * 100)}%` : "0" }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-slate-600">
        <span>{when(days[0].day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
};

export const OverviewView: React.FC<{ isAdmin: boolean; onSignedOut: () => void }> = ({ isAdmin, onSignedOut }) => {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await callAdmin<{ overview: Overview }>("overview");
    if (res.ok) {
      setData(res.overview);
      setError(null);
    } else if (res.code === "signed_out" || res.code === "second_step") onSignedOut();
    else setError(res.error);
  }, [onSignedOut]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" text="Choose a number to see the records behind it." />
      {error && (
        <div className="space-y-3">
          <Notice tone="bad">{error}</Notice>
          <button type="button" onClick={() => void load()} className={btn.secondary}>Try again</button>
        </div>
      )}
      {!data && !error && <p role="status" className="text-sm text-slate-600">Loading</p>}
      {data && (
        <>
          <AdminFigures items={data.figures} />
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="ws-panel overflow-hidden">
              <h2 className="px-5 pb-3 pt-5 font-semibold">Needs your attention</h2>
              {data.attention.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-slate-600">Nothing right now.</p>
              ) : (
                <ul className="divide-y divide-slate-100 border-t border-slate-200">
                  {data.attention.map((a) => (
                    <li key={a.href + a.text}>
                      <Link href={a.href} className="flex min-h-12 items-center gap-3 px-5 py-3 text-sm hover:bg-slate-50">
                        <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${a.tone === "bad" ? "bg-rose-600" : "bg-amber-400"}`} />
                        <span className="min-w-0 flex-1">{a.text}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="ws-panel p-5">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">Registrations by day</h2>
                {isAdmin && <Link href="/admin/report-days" className="text-sm font-semibold text-blue-700 underline underline-offset-4">As a table</Link>}
              </div>
              <DayBars days={data.days} />
            </section>
          </div>
        </>
      )}
    </div>
  );
};
