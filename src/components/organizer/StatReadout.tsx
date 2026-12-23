import React from "react";

interface StatReadoutProps {
  label: string;
  value: React.ReactNode;
  subtitle?: string;
  /** 0 to 100. Leave out when the number is not part of a whole. */
  progress?: number;
}

/** One figure with its label. Sits in a row of others, separated by the parent. */
export const StatReadout: React.FC<StatReadoutProps> = ({ label, value, subtitle, progress }) => (
  <div className="stat-readout min-w-0">
    <div className="text-sm text-slate-600">{label}</div>
    <div className="stat-value mt-1 text-2xl sm:text-3xl font-bold leading-none tabular-nums text-slate-900 [font-stretch:110%] [overflow-wrap:anywhere]">
      {value}
    </div>
    {typeof progress === "number" && (
      <div className="mt-3 h-1.5 rounded-full bg-slate-200" aria-hidden="true">
        <div
          className="h-full rounded-full bg-blue-600"
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      </div>
    )}
    {subtitle && <div className="mt-2 text-xs text-slate-500">{subtitle}</div>}
  </div>
);
