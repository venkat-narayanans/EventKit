import React from "react";

/** Shared pieces of the student portal. Everything a thumb presses is at least 44px high. */
const button =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 text-base font-semibold transition-[background-color,transform] duration-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

export const pbtn = {
  primary: `${button} bg-slate-900 text-white hover:bg-slate-700`,
  brand: `${button} bg-amber-400 text-slate-900 hover:bg-amber-300`,
  secondary: `${button} border border-slate-300 bg-white text-slate-900 hover:bg-slate-100`,
};

export const pfield =
  "mt-1.5 h-12 w-full rounded-2xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-blue-600";

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-sm font-semibold text-slate-800">
    {label}
    {children}
  </label>
);

export const Notice: React.FC<{ tone?: "warn" | "bad" | "good"; children: React.ReactNode }> = ({
  tone = "warn",
  children,
}) => (
  <p
    role={tone === "bad" ? "alert" : "status"}
    className={`rounded-2xl px-4 py-3 text-sm ${
      { warn: "bg-amber-50 text-amber-900", bad: "bg-rose-50 text-rose-800", good: "bg-emerald-50 text-emerald-800" }[tone]
    }`}
  >
    {children}
  </p>
);

export const Blank: React.FC<{ title: string; text: string; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="py-10 text-center">
    <h2 className="text-xl font-semibold">{title}</h2>
    <p className="mx-auto mt-2 max-w-[38ch] text-base text-slate-600">{text}</p>
    {children && <div className="mx-auto mt-6 flex max-w-xs flex-col gap-3">{children}</div>}
  </div>
);

export function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

export const feeLabel = (event: { isPaid: boolean; ticketPrice: number }) =>
  event.isPaid ? `₹${event.ticketPrice} per squad` : "Free";
