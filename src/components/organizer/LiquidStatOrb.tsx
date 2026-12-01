"use client";

import React from "react";

export type OrbTone = "blue" | "sky" | "emerald" | "amber";

interface LiquidStatOrbProps {
  label: string;
  value: React.ReactNode;
  subtitle?: string;
  progress?: number; // 0 to 100
  tone?: OrbTone;
  size?: "md" | "sm";
}

const TONE_MAP: Record<
  OrbTone,
  {
    glow: string;
    stroke: string;
    valueText: string;
    dot: string;
  }
> = {
  blue: {
    glow: "from-blue-400/30 via-indigo-300/20 to-sky-300/25",
    stroke: "#2563eb",
    valueText: "text-blue-950",
    dot: "bg-blue-600",
  },
  sky: {
    glow: "from-sky-400/30 via-cyan-300/20 to-blue-300/25",
    stroke: "#0284c7",
    valueText: "text-slate-900",
    dot: "bg-sky-500",
  },
  emerald: {
    glow: "from-emerald-400/30 via-teal-300/20 to-emerald-200/25",
    stroke: "#059669",
    valueText: "text-emerald-700",
    dot: "bg-emerald-500",
  },
  amber: {
    glow: "from-amber-400/30 via-orange-300/20 to-yellow-200/25",
    stroke: "#d97706",
    valueText: "text-blue-700",
    dot: "bg-amber-500",
  },
};

export const LiquidStatOrb: React.FC<LiquidStatOrbProps> = ({
  label,
  value,
  subtitle,
  progress = 100,
  tone = "blue",
  size = "md",
}) => {
  const palette = TONE_MAP[tone];
  const clamped = Math.max(0, Math.min(100, progress));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const orbSizeClasses =
    size === "sm"
      ? "h-28 w-28 sm:h-32 sm:w-32"
      : "h-36 w-36 sm:h-40 sm:w-40";

  const valueSizeClasses =
    size === "sm"
      ? "text-xl sm:text-2xl"
      : "text-2xl sm:text-3xl";

  return (
    <div className="group flex flex-col items-center text-center gap-2.5">
      <div className={`relative flex items-center justify-center ${orbSizeClasses}`}>
        {/* Soft liquid ambient aura behind the frosted orb */}
        <div
          className={`pointer-events-none absolute inset-2 rounded-full bg-gradient-to-br ${palette.glow} blur-xl opacity-75 transition-transform duration-500 group-hover:scale-110`}
        />

        {/* Liquid glass spherical body */}
        <div className="liquid-orb relative flex h-full w-full items-center justify-center rounded-full transition-transform duration-300 group-hover:-translate-y-0.5">
          {/* Specular liquid reflection arc */}
          <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 h-[38%] w-[70%] rounded-full bg-gradient-to-b from-white/95 via-white/40 to-transparent" />

          {/* Minimal circular progress halo */}
          <svg
            viewBox="0 0 120 120"
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.16)"
              strokeWidth="4"
            />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={palette.stroke}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: "stroke-dashoffset 500ms ease" }}
            />
          </svg>

          {/* Crisp centered metric readout */}
          <div className="relative z-10 px-3 flex flex-col items-center justify-center">
            <div
              className={`font-extrabold tracking-tight tabular-nums leading-none ${valueSizeClasses} ${palette.valueText}`}
            >
              {value}
            </div>
            <div className="mt-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 max-w-[110px] leading-tight">
              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${palette.dot}`} />
              <span className="truncate">{label}</span>
            </div>
          </div>
        </div>
      </div>

      {subtitle && (
        <div className="text-[11px] font-medium text-slate-500 max-w-[160px] leading-snug">
          {subtitle}
        </div>
      )}
    </div>
  );
};
