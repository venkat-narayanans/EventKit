"use client";

import React, { useRef } from "react";
import { motion, useScroll } from "framer-motion";
import { CountTo, useReducedMotion, useSeen } from "./motion";
import { VOLUNTEER_ROLE_PRESETS } from "@/lib/permissions";
import type { VolunteerPermission, VolunteerRoleId } from "@/types";

const Step: React.FC<{ title: string; text: string; children: (seen: boolean) => React.ReactNode }> = ({ title, text, children }) => {
  const [ref, seen] = useSeen<HTMLLIElement>(0.45);
  return (
    <li ref={ref} className="relative grid gap-6 pb-16 pl-7 last:pb-0 sm:pl-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:pb-24">
      <span
        aria-hidden="true"
        className={`absolute -left-[10px] top-1.5 h-5 w-5 rounded-full border-2 border-slate-900 transition-colors duration-300 ${
          seen ? "bg-amber-400" : "bg-white"
        }`}
      />
      <div>
        <h3 className="text-2xl font-bold leading-tight sm:text-3xl">{title}</h3>
        <p className="mt-3 max-w-[46ch] text-lg text-slate-700">{text}</p>
      </div>
      <div className="min-w-0">{children(seen)}</div>
    </li>
  );
};

/** The dashed route is always there. The solid line follows the reader down it. */
const Route: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLOListElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.6", "end 0.6"] });
  return (
    <div className="relative mt-14 ml-3 sm:mt-20">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 border-l-2 border-dashed border-slate-400" />
      <motion.span
        aria-hidden="true"
        style={{ scaleY: still ? 1 : scrollYProgress }}
        className="absolute inset-y-0 left-0 w-[2px] origin-top bg-slate-900"
      />
      <ol ref={ref} className="relative">
        {children}
      </ol>
    </div>
  );
};

const SQUADS = [
  { name: "Team Kaveri", college: "Civil block", present: "4 of 4" },
  { name: "Null Pointers", college: "ECE block", present: "3 of 4" },
  { name: "Team Vaigai", college: "Guest college", present: "2 of 3" },
];

/** Two judges with different habits. "Balanced" is each mark placed in that judge's own range. */
const MARKS = [
  { squad: "Team Kaveri", judge: "Strict judge", raw: 7, low: 4, high: 7 },
  { squad: "Null Pointers", judge: "Strict judge", raw: 5.5, low: 4, high: 7 },
  { squad: "Team Vaigai", judge: "Generous judge", raw: 8, low: 7, high: 9 },
].map((m) => ({ ...m, balanced: Math.round(((m.raw - m.low) / (m.high - m.low)) * 100) }));

export const FestDay: React.FC = () => (
  <section id="fest-day" className="mx-auto max-w-7xl scroll-mt-6 px-4 py-16 sm:px-8 sm:py-28">
    <h2 className="type-display max-w-4xl text-4xl sm:text-6xl">Follow the pass through the day</h2>
    <p className="mt-5 max-w-[56ch] text-lg text-slate-700">
      One squad at one fest, from the gate to the paperwork. The names and marks are made up.
    </p>

    <Route>
      <Step
        title="The gate opens"
        text="A volunteer scans one QR code and the whole squad is marked present. If a member is late, take them off the list with a tap."
      >
        {(seen) => (
        <div className="overflow-hidden rounded-2xl border border-slate-300">
          <p className="relative overflow-hidden px-5 py-4 text-lg font-semibold text-white">
              <span aria-hidden="true" className={`landing-wipe absolute inset-0 bg-emerald-600 ${seen ? "is-in" : ""}`} />
              <span className="relative">Team Kaveri, all 4 present</span>
            </p>
          <ul className="divide-y divide-slate-200 px-5">
            {SQUADS.map((s) => (
              <li key={s.name} className="flex items-baseline justify-between gap-4 py-3.5 text-base">
                <span className="font-semibold">{s.name}</span>
                <span className="tabular-nums text-slate-700">{s.present}</span>
              </li>
            ))}
          </ul>
        </div>
        )}
      </Step>

      <Step
        title="Lunch, and the Wi-Fi is gone"
        text="Each desk keeps its own count, so lunch does not depend on the gate. Without a connection, scans wait on the phone and are sent later."
      >
        {(seen) => (
        <div className="rounded-2xl bg-slate-900 p-6 text-white sm:p-8">
          <p className="type-display text-6xl text-amber-400 sm:text-7xl"><CountTo to={14} run={seen} /></p>
          <p className="mt-3 text-xl font-semibold">scans saved on this phone</p>
          <p className="mt-1 text-base text-slate-300">They are sent when the connection returns.</p>
        </div>
        )}
      </Step>

      <Step
        title="Judging, without the luck of the panel"
        text="A 7 from a strict judge can mean more than an 8 from a generous one. Feriapass compares each mark with that judge's own range before it ranks the squads."
      >
        {(seen) => (
        <table className="w-full text-left text-base">
          <thead className="text-sm text-slate-600">
            <tr className="border-b border-slate-900">
              <th scope="col" className="py-2 font-normal">Squad</th>
              <th scope="col" className="py-2 text-right font-normal">Mark given</th>
              <th scope="col" className="py-2 text-right font-normal">After balancing</th>
            </tr>
          </thead>
          <tbody>
            {MARKS.map((m) => (
              <tr key={m.squad} className="border-b border-slate-300">
                <th scope="row" className="py-3.5 font-semibold">
                  {m.squad}
                  <span className="block text-sm font-normal text-slate-600">{m.judge}</span>
                </th>
                <td className="py-3.5 text-right align-top tabular-nums">{m.raw}</td>
                <td className="py-3.5 text-right align-top text-xl font-bold tabular-nums"><CountTo to={m.balanced} run={seen} ms={1100} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </Step>

      <Step
        title="Certificates before everyone leaves"
        text="Issue one to every participant and to the winners. Each has a QR code that opens a public page, so a recruiter can check that it is real."
      >
        {(seen) => (
        <div className="border-[10px] border-blue-600 bg-white p-6 text-center sm:p-10">
          <p className="text-base text-slate-700">This certifies that</p>
          <p className="mt-2 text-4xl text-blue-900 [font-family:'Festra_Certificate'] sm:text-5xl">
              <span className={`landing-write ${seen ? "is-in" : ""}`}>Ananya Iyer</span>
            </p>
          <p className="mx-auto mt-3 max-w-xs text-base text-slate-700">
            took part in Hack the Monsoon with Team Kaveri
          </p>
        </div>
        )}
      </Step>

      <Step
        title="Monday, the NAAC file"
        text="Attendance, colleges, winners and mentor support are already recorded. Feriapass lays them out for Criteria 3.3.2 and 5.3.3, ready to edit, print and sign."
      >
        {(_seen) => (
        <ol className="list-decimal space-y-3 border-t-4 border-slate-900 pl-6 pt-5 text-lg marker:text-slate-500">
          <li>Event details</li>
          <li>NAAC criteria covered</li>
          <li>Participation and attendance</li>
          <li>Participation by college</li>
        </ol>
        )}
      </Step>
    </Route>
  </section>
);

const COLUMNS: Array<[VolunteerPermission, string]> = [
  ["gate_scanner", "Scan passes"],
  ["on_spot_register", "Add walk-ins"],
  ["name_list", "Name list"],
  ["submissions", "Projects"],
  ["judging", "Judging"],
  ["leaderboard", "Results"],
  ["certificates", "Certificates"],
  ["naac_dossier", "NAAC report"],
  ["mentor_queue", "Mentor help"],
];
const ROLES: VolunteerRoleId[] = [
  "registration_desk",
  "gate_only",
  "submissions_desk",
  "judging_panel",
  "certificate_desk",
  "mentor_desk",
];

/** Reads the real role presets, so this table cannot drift from what the product allows. */
export const DeskAccess: React.FC = () => (
  <section id="roles" className="scroll-mt-6 bg-blue-900 text-white">
    <div className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24">
      <h2 className="type-display max-w-3xl text-4xl sm:text-5xl">Volunteers see their own desk</h2>
      <p className="mt-5 max-w-[56ch] text-lg text-blue-100">
        Give each volunteer a login for the desk they work at. You never share the organiser password,
        and you can change what a login opens at any time.
      </p>

      <ul className="mt-10 divide-y divide-blue-700 border-y border-blue-700 lg:hidden">
        {ROLES.map((id) => (
          <li key={id} className="py-4">
            <p className="text-lg font-semibold">{VOLUNTEER_ROLE_PRESETS[id].label}</p>
            <p className="mt-0.5 text-base text-blue-100">
              {COLUMNS.filter(([p]) => VOLUNTEER_ROLE_PRESETS[id].permissions.includes(p))
                .map(([, label]) => label)
                .join(", ")}
            </p>
          </li>
        ))}
      </ul>

      <table className="mt-12 hidden w-full text-base lg:table">
        <thead>
          <tr className="border-b border-blue-400">
            <th scope="col" className="py-3 text-left font-normal text-blue-200">Login</th>
            {COLUMNS.map(([id, label]) => (
              <th key={id} scope="col" className="px-2 py-3 text-center align-bottom font-normal text-blue-200">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROLES.map((id) => (
            <tr key={id} className="border-b border-blue-700">
              <th scope="row" className="py-4 pr-4 text-left font-semibold">{VOLUNTEER_ROLE_PRESETS[id].label}</th>
              {COLUMNS.map(([p]) => {
                const allowed = VOLUNTEER_ROLE_PRESETS[id].permissions.includes(p);
                return (
                  <td key={p} className="px-2 py-4 text-center">
                    {allowed && <span aria-hidden="true" className="inline-block h-5 w-5 rounded-full bg-amber-400 align-middle" />}
                    <span className="sr-only">{allowed ? "Yes" : "No"}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);
