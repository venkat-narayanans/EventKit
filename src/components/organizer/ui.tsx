import React from "react";

/** Shared pieces for the workspace pages, so every page starts and behaves the same way. */
const base =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-50";

export const btn = {
  primary: `${base} bg-slate-900 text-white hover:bg-slate-700`,
  secondary: `${base} border border-slate-300 bg-white text-slate-900 hover:bg-slate-100`,
  quiet: `${base} px-3 text-slate-700 hover:bg-slate-100 hover:text-slate-900`,
  icon: "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors duration-100 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40",
};

export const field =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600";

interface PageHeaderProps {
  title: string;
  text?: React.ReactNode;
  children?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, text, children }) => (
  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between print:hidden">
    <div className="min-w-0">
      <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-slate-900">{title}</h1>
      {text && <p className="mt-1.5 max-w-[60ch] text-sm text-slate-600">{text}</p>}
    </div>
    {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/** A row of figures split by hairlines. */
export const Figures: React.FC<{ items: Array<{ label: string; value: React.ReactNode; note?: string }> }> = ({ items }) => (
  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
    {items.map((item) => (
      <div key={item.label} className="min-w-0 bg-white px-5 py-4">
        <dt className="text-sm text-slate-600">{item.label}</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] text-slate-900 [overflow-wrap:anywhere]">
          {item.value}
          {item.note && <span className="ml-1.5 text-sm font-normal tracking-normal text-slate-600">{item.note}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

interface TabsProps<T extends string> {
  label: string;
  value: T;
  onChange: (next: T) => void;
  items: Array<{ id: T; label: string; count?: number }>;
}

/** Underlined tabs for switching what a page shows. */
export function Tabs<T extends string>({ label, value, onChange, items }: TabsProps<T>) {
  return (
    <div role="group" aria-label={label} className="no-scrollbar flex gap-6 overflow-x-auto border-b border-slate-200">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={value === item.id}
          onClick={() => onChange(item.id)}
          className={`-mb-px shrink-0 whitespace-nowrap border-b-2 pb-2.5 pt-1 text-sm transition-colors duration-100 ${
            value === item.id
              ? "border-slate-900 font-semibold text-slate-900"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          {item.label}
          {typeof item.count === "number" && (
            <span className="ml-1.5 font-normal tabular-nums text-slate-600">{item.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export const Empty: React.FC<{ title: string; text?: React.ReactNode; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="rounded-2xl border border-dashed border-slate-300 px-6 py-14 text-center">
    <p className="text-base font-semibold text-slate-900">{title}</p>
    {text && <p className="mx-auto mt-1.5 max-w-[46ch] text-sm text-slate-600">{text}</p>}
    {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
);

export const PresentButton: React.FC<{ present: boolean; name: string; onToggle: () => void }> = ({ present, name, onToggle }) => (
  <button
    type="button"
    aria-pressed={present}
    onClick={onToggle}
    title={present ? `Mark ${name} as not here` : `Mark ${name} as present`}
    className={`inline-flex h-9 min-w-[7.75rem] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-100 ${
      present ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
    }`}
  >
    {present && (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.25" aria-hidden="true">
        <path d="m3 8.5 3.2 3.2L13 4.8" />
      </svg>
    )}
    {present ? "Present" : "Mark present"}
  </button>
);
