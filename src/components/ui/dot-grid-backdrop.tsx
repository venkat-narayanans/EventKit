"use client";

import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface DotGridBackdropProps {
  className?: string;
}

/**
 * Inspired by React Bits DotGrid & 21st.dev interactive dot patterns: renders a soft,
 * radial-masked architectural grid behind the hero with whisper-subtle pointer illumination.
 */
export const DotGridBackdrop: React.FC<DotGridBackdropProps> = ({ className }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const node = containerRef.current;
    if (!node) return;
    let rafId = 0;

    const handleMove = (e: PointerEvent) => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const rect = node.getBoundingClientRect();
        node.style.setProperty("--dot-x", `${e.clientX - rect.left}px`);
        node.style.setProperty("--dot-y", `${e.clientY - rect.top}px`);
      });
    };

    window.addEventListener("pointermove", handleMove, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", handleMove);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        className
      )}
      style={
        {
          "--dot-x": "50%",
          "--dot-y": "38%",
        } as React.CSSProperties
      }
    >
      {/* Base faint structural dot matrix with radial edge fade */}
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(148, 163, 184, 0.42) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          WebkitMaskImage:
            "radial-gradient(ellipse 72% 64% at 50% 42%, #000 35%, transparent 100%)",
          maskImage:
            "radial-gradient(ellipse 72% 64% at 50% 42%, #000 35%, transparent 100%)",
        }}
      />

      {/* Pointer-following cobalt highlight layer */}
      <div
        className="absolute inset-0 transition-opacity duration-500 motion-reduce:hidden"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(29, 78, 216, 0.55) 1.25px, transparent 1.25px)",
          backgroundSize: "24px 24px",
          WebkitMaskImage:
            "radial-gradient(240px circle at var(--dot-x) var(--dot-y), #000 0%, transparent 100%)",
          maskImage:
            "radial-gradient(240px circle at var(--dot-x) var(--dot-y), #000 0%, transparent 100%)",
        }}
      />

      {/* Subtle top paper luminance wash */}
      <div
        className="absolute -top-24 left-1/2 -translate-x-1/2 h-[320px] w-[min(920px,95vw)] rounded-full blur-3xl opacity-45"
        style={{
          background:
            "radial-gradient(circle at 50% 50%, rgba(219, 234, 254, 0.72), rgba(236, 253, 245, 0.36) 55%, transparent 80%)",
        }}
      />
    </div>
  );
};
