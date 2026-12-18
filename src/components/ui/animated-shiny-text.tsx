"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface AnimatedShinyTextProps {
  children: React.ReactNode;
  className?: string;
  shimmerWidth?: number;
}

/**
 * Inspired by 21st.dev AnimatedShinyText: glides a subtle translucent specular sheen
 * across editorial badges and labels while keeping foreground typography sharp.
 */
export const AnimatedShinyText: React.FC<AnimatedShinyTextProps> = ({
  children,
  className,
  shimmerWidth = 110,
}) => {
  return (
    <span
      style={
        {
          "--festra-shiny-width": `${shimmerWidth}px`,
        } as React.CSSProperties
      }
      className={cn(
        "animate-festra-shiny-text bg-clip-text bg-no-repeat [background-position:0_0] [background-size:var(--festra-shiny-width)_100%] [transition:background-position_1s_cubic-bezier(.6,.6,0,1)_infinite]",
        "bg-gradient-to-r from-transparent via-blue-700/85 via-50% to-transparent",
        className
      )}
    >
      {children}
    </span>
  );
};
