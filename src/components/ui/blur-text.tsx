"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface BlurTextProps {
  text: string;
  className?: string;
  delayStep?: number;
  duration?: number;
  yOffset?: number;
}

/**
 * Inspired by React Bits BlurText: resolves words smoothly from a soft focus blur into sharp typography,
 * with SSR-identical initial markup to prevent hydration mismatches.
 */
export const BlurText: React.FC<BlurTextProps> = ({
  text,
  className,
  delayStep = 0.045,
  duration = 0.5,
  yOffset = 8,
}) => {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  const words = text.split(" ");

  return (
    <span className={cn("inline-block", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, index) => (
          <motion.span
            key={`${word}-${index}`}
            initial={{ opacity: 0, y: yOffset, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{
              duration: reducedMotion ? 0 : duration,
              delay: reducedMotion ? 0 : index * delayStep,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="inline-block mr-[0.26em] last:mr-0 will-change-[transform,opacity,filter]"
          >
            {word}
          </motion.span>
        ))}
      </span>
    </span>
  );
};
