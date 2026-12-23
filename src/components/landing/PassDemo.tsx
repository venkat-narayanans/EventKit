"use client";

import React, { useState } from "react";
import { PassTear } from "@/components/PassTear";
import { QrMatrix } from "@/components/QrMatrix";

const DESKS = ["Gate", "Lunch", "Swag kit", "Judging", "Certificate"] as const;
type Desk = (typeof DESKS)[number];

/** A sample pass the visitor can scan at each desk. A second scan is refused, as in the product. */
export const PassDemo: React.FC = () => {
  const [stamped, setStamped] = useState<Desk[]>(["Gate"]);
  const [message, setMessage] = useState("Squad of 4 checked in at the gate.");
  const [refused, setRefused] = useState(false);

  const scan = (desk: Desk) => {
    if (stamped.includes(desk)) {
      setRefused(true);
      setMessage(`Already used at ${desk.toLowerCase()}. It counts once.`);
      return;
    }
    setRefused(false);
    setStamped((prev) => [...prev, desk]);
    setMessage(`${desk} recorded for the squad.`);
  };

  return (
    <div className="rounded-3xl bg-amber-400 p-4 sm:p-10">
      <div className="mx-auto w-full max-w-[26rem]">
      <div className="drop-shadow-[0_8px_16px_rgb(87_52_11/0.16)]">
        <div className="overflow-hidden rounded-2xl bg-white">
          <div className="flex items-start justify-between gap-4 p-5 pb-0 sm:p-6 sm:pb-0">
            <div>
              <p className="text-sm text-slate-600">Sample pass</p>
              <p className="mt-1 text-2xl font-bold leading-tight">Team Kaveri</p>
              <p className="mt-1 text-base text-slate-700">Hack the Monsoon</p>
            </div>
            <QrMatrix value="FESTRA sample pass" size={104} fgColor="#132126" ariaLabel="Sample QR code" />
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
            className="h-11 rounded-md border border-slate-900 px-3.5 text-base hover:bg-amber-300 active:bg-amber-200"
          >
            {desk}
          </button>
        ))}
      </div>
      <p role="status" className={`mt-3 text-base ${refused ? "font-semibold" : ""}`}>
        {message}
      </p>
      </div>
    </div>
  );
};
