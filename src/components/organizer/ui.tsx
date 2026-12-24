"use client";

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/** Shared pieces for the workspace pages, so every page starts and behaves the same way. */
const base =
  "ws-press inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";

export const btn = {
  /** The one thing most people came to the page to do. */
  brand: `${base} bg-amber-400 text-slate-900 shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_1px_2px_rgb(87_52_11/0.25),0_6px_14px_-6px_rgb(242_161_0/0.7)] hover:bg-amber-300`,
  primary: `${base} bg-slate-900 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(19_33_38/0.3)] hover:bg-slate-700`,
  secondary: `${base} border border-slate-300 bg-white text-slate-900 shadow-[0_1px_2px_rgb(19_33_38/0.06)] hover:border-slate-400 hover:bg-slate-50`,
  quiet: `${base} px-3 text-slate-700 hover:bg-slate-200/60 hover:text-slate-900`,
  icon: "ws-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 disabled:opacity-40",
};

export const field =
  "ws-field h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-blue-600";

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

const stillness = () =>
  typeof window === "undefined" ||
  typeof window.matchMedia !== "function" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The last number shown under each name, so a figure moves only when it really changed. */
const lastShown = new Map<string, number>();

/** A number that rolls to its new value. Screen readers get the value at once. */
export const Count: React.FC<{ id: string; value: number; decimals?: number }> = ({ id, value, decimals = 0 }) => {
  const [shown, setShown] = useState(() => lastShown.get(id) ?? value);
  const shownRef = useRef(shown);
  useEffect(() => {
    const from = lastShown.has(id) ? shownRef.current : 0;
    lastShown.set(id, value);
    const put = (n: number) => {
      shownRef.current = n;
      setShown(n);
    };
    if (from === value || stillness()) {
      put(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 600));
      put(t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [id, value]);
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">{shown.toFixed(decimals)}</span>
      <span className="sr-only">{value.toFixed(decimals)}</span>
    </>
  );
};

const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0);

export const Bar: React.FC<{ part: number; whole: number; tone?: string; className?: string }> = ({
  part,
  whole,
  tone = "bg-blue-600",
  className = "h-1.5",
}) => (
  <div className={`overflow-hidden rounded-full bg-slate-200 ${className}`} aria-hidden="true">
    <div className={`ws-bar h-full rounded-full ${tone}`} style={{ width: `${share(part, whole)}%` }} />
  </div>
);

export const Ring: React.FC<{ part: number; whole: number; size?: string; tone?: string; children?: React.ReactNode }> = ({
  part,
  whole,
  size = "h-36 w-36",
  tone = "stroke-emerald-500",
  children,
}) => {
  const filled = share(part, whole);
  return (
    <div className={`relative shrink-0 ${size}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" fill="none" strokeWidth="9" aria-hidden="true">
        <circle cx="50" cy="50" r="44" className="stroke-slate-200" />
        {filled > 0 && (
          <circle
            cx="50"
            cy="50"
            r="44"
            pathLength={100}
            strokeLinecap="round"
            strokeDasharray={`${filled} 100`}
            className={`ws-ring ${tone}`}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
};

interface Figure {
  label: string;
  value: React.ReactNode;
  note?: string;
  /** Draws a bar under the figure: value out of this. */
  of?: number;
}

/** Figures side by side. A figure with a limit also shows how full it is. */
export const Figures: React.FC<{ items: Figure[]; id?: string }> = ({ items, id = "" }) => (
  <dl className="grid grid-cols-2 gap-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
    {items.map((item) => (
      <div key={item.label} className="ws-panel min-w-0 px-5 py-4">
        <dt className="text-sm text-slate-600">{item.label}</dt>
        <dd className="mt-1 text-[1.75rem] font-semibold leading-tight tabular-nums tracking-[-0.02em] text-slate-900 [overflow-wrap:anywhere]">
          {typeof item.value === "number" ? <Count id={`${id}/${item.label}`} value={item.value} /> : item.value}
          {item.note && <span className="ml-1.5 text-sm font-normal tracking-normal text-slate-600">{item.note}</span>}
          {typeof item.of === "number" && typeof item.value === "number" && (
            <Bar part={item.value} whole={item.of} className="mt-3 h-1.5" />
          )}
        </dd>
      </div>
    ))}
  </dl>
);

/**
 * Moves a marker to whichever child has data-current="true". Gives back the marker's box,
 * and whether it should travel there. The first placement does not travel.
 */
export function useMarker<T extends HTMLElement>(current: string, count = 0) {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<React.CSSProperties | null>(null);
  const [travels, setTravels] = useState(false);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const place = () => {
      const el = root.querySelector<HTMLElement>('[data-current="true"]');
      if (!el) return setBox(null);
      let top = 0;
      let left = 0;
      for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null) {
        top += at.offsetTop;
        left += at.offsetLeft;
      }
      setBox({ transform: `translate(${left}px, ${top}px)`, width: el.offsetWidth, height: el.offsetHeight });
    };
    place();
    const frame = requestAnimationFrame(() => setTravels(true));
    const watcher = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    watcher?.observe(root);
    root.querySelectorAll('[data-current]').forEach((el) => watcher?.observe(el));
    return () => {
      cancelAnimationFrame(frame);
      watcher?.disconnect();
    };
  }, [current, count]);
  return {
    ref,
    marker: box && {
      style: box,
      className: `pointer-events-none absolute left-0 top-0 ${
        travels ? "transition-[transform,width,height] duration-300 ease-[cubic-bezier(0.2,0,0,1)]" : ""
      }`,
    },
  };
}

interface TabsProps<T extends string> {
  label: string;
  value: T;
  onChange: (next: T) => void;
  items: Array<{ id: T; label: string; count?: number }>;
}

/** Tabs for switching what a page shows. The white marker slides to the chosen one. */
export function Tabs<T extends string>({ label, value, onChange, items }: TabsProps<T>) {
  const { ref, marker } = useMarker<HTMLDivElement>(value, items.length);
  return (
    <div className="no-scrollbar max-w-full overflow-x-auto rounded-xl">
      <div role="group" aria-label={label} ref={ref} className="relative inline-flex rounded-xl bg-slate-200/70 p-1">
        {marker && (
          <span
            aria-hidden="true"
            style={marker.style}
            className={`${marker.className} rounded-lg bg-white shadow-[0_1px_3px_rgb(19_33_38/0.18)]`}
          />
        )}
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={value === item.id}
            data-current={value === item.id}
            onClick={() => onChange(item.id)}
            className={`relative min-h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-sm font-semibold transition-colors duration-150 ${
              value === item.id ? "text-slate-900" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {item.label}
            {typeof item.count === "number" && (
              <span className="ml-1.5 font-normal tabular-nums text-slate-600">{item.count}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

/** On or off, with a knob that slides. */
export const Switch: React.FC<{ on: boolean; label: string; onChange: () => void }> = ({ on, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    onClick={onChange}
    className="group inline-flex h-10 w-14 shrink-0 items-center justify-center"
  >
    <span
      className={`flex h-6 w-11 items-center rounded-full border p-0.5 transition-colors duration-200 ${
        on ? "border-emerald-600 bg-emerald-600" : "border-slate-500 bg-slate-400"
      }`}
    >
      <span
        className={`h-[18px] w-[18px] rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] ${
          on ? "translate-x-5" : ""
        }`}
      />
    </span>
  </button>
);

const AVATAR_TONES = [
  "bg-amber-200 text-amber-900",
  "bg-blue-100 text-blue-800",
  "bg-emerald-100 text-emerald-800",
  "bg-rose-100 text-rose-800",
  "bg-slate-200 text-slate-800",
];

/** Initials on a colour that stays the same for the same name. */
export const Avatar: React.FC<{ name: string; className?: string }> = ({ name, className = "h-9 w-9 text-xs" }) => {
  const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w[0] ?? ""));
  const initials = ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  const tone = [...name].reduce((sum, ch) => sum + (ch.codePointAt(0) ?? 0), 0) % AVATAR_TONES.length;
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${AVATAR_TONES[tone]} ${className}`}
    >
      {initials}
    </span>
  );
};

export const Tick: React.FC<{ className?: string }> = ({ className = "h-3.5 w-3.5" }) => (
  <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="ws-check" pathLength={1} d="m3 8.5 3.2 3.2L13 4.8" />
  </svg>
);

/** Three empty passes, fanned out. */
const EmptyPasses = () => {
  const cut = useId();
  return (
    <svg viewBox="0 0 120 72" className="mx-auto mb-4 h-[4.5rem]" aria-hidden="true">
      <mask id={cut}>
        <rect x="24" y="14" width="72" height="44" rx="7" fill="#fff" />
        <circle cx="46" cy="14" r="4" />
        <circle cx="46" cy="58" r="4" />
      </mask>
      <g className="ws-open">
        <rect x="24" y="14" width="72" height="44" rx="7" transform="rotate(-13 60 60)" className="fill-blue-200" />
        <rect x="24" y="14" width="72" height="44" rx="7" transform="rotate(11 60 60)" className="fill-slate-300" />
        <rect x="24" y="14" width="72" height="44" mask={`url(#${cut})`} className="fill-amber-400" />
        <path d="M46 21v30" strokeDasharray="3 3" strokeWidth="1.5" className="stroke-amber-700" />
        <path d="M55 29h30M55 37h20" strokeWidth="4" strokeLinecap="round" className="stroke-amber-700/50" />
      </g>
    </svg>
  );
};

export const Empty: React.FC<{ title: string; text?: React.ReactNode; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="ws-panel px-6 py-12 text-center">
    <EmptyPasses />
    <p className="text-base font-semibold text-slate-900">{title}</p>
    {text && <p className="mx-auto mt-1.5 max-w-[46ch] text-sm text-slate-600">{text}</p>}
    {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
);

export const PresentButton: React.FC<{ present: boolean; name: string; isUnpaid?: boolean; onToggle: () => void }> = ({ present, name, isUnpaid, onToggle }) => isUnpaid && !present ? (
  <span className="inline-flex h-9 min-w-[7.75rem] shrink-0 items-center justify-center text-sm font-semibold text-amber-800">Not paid yet</span>
) : (
  <button
    type="button"
    aria-pressed={present}
    onClick={onToggle}
    title={present ? `Mark ${name} as not here` : `Mark ${name} as present`}
    className={`ws-press inline-flex h-9 min-w-[7.75rem] shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${
      present
        ? "border-emerald-200 bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
        : "border-slate-300 bg-white text-slate-700 hover:border-emerald-500 hover:text-emerald-800"
    }`}
  >
    {present && <Tick />}
    {present ? "Present" : "Mark present"}
  </button>
);

/** A range input whose track is filled up to the handle. */
export const Slider: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ style, ...props }) => {
  const min = Number(props.min ?? 0);
  const max = Number(props.max ?? 100);
  const fill = Math.min(100, Math.max(0, ((Number(props.value) - min) / (max - min)) * 100));
  return <input {...props} type="range" style={{ ...style, "--fill": `${fill}%` } as React.CSSProperties} />;
};
