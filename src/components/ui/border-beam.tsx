"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface BorderBeamProps {
  className?: string;
  duration?: number;
  borderWidth?: number;
  colorFrom?: string;
  colorTo?: string;
  delay?: number;
}

/**
 * Inspired by 21st.dev / Magic UI BorderBeam: a whisper-soft cobalt-to-emerald sheen
 * gliding continuously along container edges using cross-browser mask-composite exclusion.
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  className,
  duration = 14,
  borderWidth = 1.5,
  colorFrom = "rgba(29, 78, 216, 0.55)",
  colorTo = "rgba(5, 150, 105, 0.45)",
  delay = 0,
}) => {
  return (
    <div
      aria-hidden="true"
      style={
        {
          "--festra-beam-duration": `${duration}s`,
          "--festra-beam-delay": `-${delay}s`,
          padding: `${borderWidth}px`,
          WebkitMask:
            "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          maskComposite: "exclude",
        } as React.CSSProperties
      }
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden",
        className
      )}
    >
      <div
        className="animate-festra-border-spin absolute left-1/2 top-1/2 aspect-square w-[160%] -translate-x-1/2 -translate-y-1/2"
        style={{
          background: `conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 275deg, ${colorFrom} 315deg, ${colorTo} 345deg, transparent 360deg)`,
          animationDelay: "var(--festra-beam-delay)",
          animationDuration: "var(--festra-beam-duration)",
        }}
      />
    </div>
  );
};
