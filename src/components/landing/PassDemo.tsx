"use client";

import React from "react";
import { PassTear } from "@/components/PassTear";
import { QrMatrix } from "@/components/QrMatrix";
import { DESKS, type useFestRun } from "./useFestRun";

/** A sample pass the visitor can scan at each desk. A second scan is refused, as in the product. */
export const PassDemo: React.FC<{ run: ReturnType<typeof useFestRun> }> = ({ run }) => {
  const { stamped, message, refused, scans, scan, reset } = run;

  return (
    <div className="mx-auto w-full max-w-[26rem] lg:mx-0 lg:justify-self-end">
      <div className="drop-shadow-[0_18px_24px_rgb(87_52_11/0.28)]">
        <div className="overflow-hidden rounded-2xl bg-white">
          <div className="flex items-start justify-between gap-4 p-5 pb-0 sm:p-6 sm:pb-0">
            <div>
              <p className="text-sm text-slate-600">Sample pass</p>
              <p className="mt-1 text-2xl font-bold leading-tight [font-stretch:115%]">Team Kaveri</p>
              <p className="mt-1 text-base text-slate-700">Hack the Monsoon</p>
            </div>
            <div className="relative">
              <QrMatrix value="Feriapass sample pass" size={104} fgColor="#132126" ariaLabel="Sample QR code" />
              {scans > 0 && <span key={scans} aria-hidden="true" className="landing-scan" />}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-4 px-5 pb-7 pt-5 text-base sm:px-6">
            <div>
              <dt className="text-sm text-slate-600">Squad</dt>
              <dd className="font-semibold">4 members</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-600">Venue</dt>
              <dd className="font-semibold">Main auditorium</dd>
            </div>
          </dl>
          <PassTear page="bg-amber-400" />
          <ul className="grid grid-cols-5 gap-1.5 p-5 sm:p-6" aria-label="Desks visited">
            {DESKS.map((desk) => {
              const done = stamped.includes(desk);
              return (
                <li key={desk} className="text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-slate-300">
                    {done && (
                      <span className="festra-stamp flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[3px] border-blue-600 text-blue-600">
                        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                          <path d="m5 12.5 4.5 4.5L19 7.5" />
                        </svg>
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block text-xs text-slate-700">{desk}</span>
                  <span className="sr-only">{done ? "scanned" : "not scanned yet"}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <p className="mt-6 text-base font-semibold">Scan it at a desk</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {DESKS.map((desk) => (
          <button
            key={desk}
            type="button"
            onClick={() => scan(desk)}
            className="h-11 rounded-md border border-slate-900 px-3.5 text-base transition-[background-color,transform] duration-150 hover:bg-amber-300 active:scale-[0.97] active:bg-amber-200"
          >
            {desk}
          </button>
        ))}
      </div>
      <p role="status" className={`mt-3 text-base ${refused ? "font-semibold" : ""}`}>
        {message}
        {stamped.length === DESKS.length && (
          <button type="button" onClick={reset} className="ml-2 underline underline-offset-4 hover:no-underline">
            Try it yourself
          </button>
        )}
      </p>
    </div>
  );
};
