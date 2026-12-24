"use client";

import React from "react";
import type { Cell, CellKind, Tone } from "@/lib/admin/table";

const TONES: Record<Tone, string> = {
  good: "bg-emerald-50 text-emerald-800",
  warn: "bg-amber-50 text-amber-900",
  bad: "bg-rose-50 text-rose-800",
  plain: "bg-slate-100 text-slate-700",
};
export const Pill: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = "plain", children }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>
);

export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Moments are shown in India's time. An event's own dates are already local and stay as typed. */
export function when(value: string): string {
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const isExact = /(z|[+-]\d{2}:?\d{2})$/i.test(value) && value.includes("T");
  const date = new Date(isExact ? value : isDay ? `${value}T00:00:00Z` : `${value}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-IN", {
    timeZone: isExact ? "Asia/Kolkata" : "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(isDay ? {} : { hour: "numeric", minute: "2-digit" }),
  });
}

export function showCell(value: Cell, kind: CellKind | undefined, tone?: Tone): React.ReactNode {
  if (value === null || value === undefined || value === "") return <span className="text-slate-500">–</span>;
  if (kind === "status") return <Pill tone={tone}>{String(value)}</Pill>;
  if (kind === "money") return rupees(Number(value));
  if (kind === "percent") return `${value}%`;
  if (kind === "number") return Number(value).toLocaleString("en-IN");
  if (kind === "date") return <time dateTime={String(value)}>{when(String(value))}</time>;
  return String(value);
}
export const isRight = (kind?: CellKind) => kind === "number" || kind === "money" || kind === "percent";
