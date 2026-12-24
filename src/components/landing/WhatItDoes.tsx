"use client";

import React from "react";
import { InkText, useSeen } from "./motion";

const REPLACES: Array<[string, string]> = [
  ["Registration forms", "A page for each event, opened from a QR poster"],
  ["Attendance sheets", "One scan marks the whole squad present"],
  ["Lunch coupons", "The same pass, counted once at each desk"],
  ["Score spreadsheets", "Marks from every judge, balanced and ranked"],
  ["Certificate mail merge", "One design, filled in for everyone who took part"],
  ["The NAAC file", "Filled in from the event, ready to check and print"],
];

const Row: React.FC<{ before: string; after: string }> = ({ before, after }) => {
  const [ref, seen] = useSeen<HTMLLIElement>(1);
  return (
    <li ref={ref} className="grid gap-1 border-b border-slate-300 py-5 sm:grid-cols-2 sm:items-baseline sm:gap-10">
      <span className="text-xl text-slate-600 sm:text-2xl">
        <span className={`landing-strike ${seen ? "is-struck" : ""}`}>{before}</span>
      </span>
      <span className="text-lg font-semibold sm:text-xl">{after}</span>
    </li>
  );
};

export const WhatItDoes: React.FC = () => (
  <section id="what" className="mx-auto max-w-7xl scroll-mt-6 px-4 pt-20 sm:px-8 sm:pt-32">
    <InkText
      className="max-w-[24ch] text-[clamp(1.9rem,4.4vw,3.75rem)] font-bold leading-[1.12] tracking-[-0.02em] [font-stretch:112%] lg:max-w-[26ch]"
      text="Feriapass is software for running college hackathons, symposiums and fests. Students register once. Volunteers scan one pass. Judges score on their phones. Nobody types a name twice."
    />
    <div className="mt-20 grid gap-8 sm:mt-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
      <h2 className="type-display text-4xl sm:text-5xl">What it replaces</h2>
      <ul className="border-t border-slate-900">
        {REPLACES.map(([before, after]) => (
          <Row key={before} before={before} after={after} />
        ))}
      </ul>
    </div>
  </section>
);
