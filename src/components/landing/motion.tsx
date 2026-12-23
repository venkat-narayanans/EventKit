"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion as useReducedMotionNow, useScroll, useTransform, type MotionValue } from "framer-motion";

/** Same answer on the server and in the first client render, then the visitor's real setting. */
export function useReducedMotion() {
  const now = useReducedMotionNow();
  const [still, setStill] = useState(false);
  useEffect(() => setStill(Boolean(now)), [now]);
  return still;
}

/** True once the element has come into view. Stays true, so nothing replays on the way back up. */
export function useSeen<T extends HTMLElement>(amount = 0.5) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: amount }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [amount]);
  return [ref, seen] as const;
}

const Word: React.FC<{ progress: MotionValue<number>; range: [number, number]; children: string }> = ({
  progress,
  range,
  children,
}) => {
  const opacity = useTransform(progress, range, [0.18, 1]);
  return <motion.span style={{ opacity }}>{children} </motion.span>;
};

/** A paragraph that inks in word by word as it is scrolled through. */
export const InkText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.5"] });
  const words = text.split(" ");
  return (
    <p ref={ref} className={className}>
      {still
        ? text
        : words.map((word, i) => (
            <Word key={i} progress={scrollYProgress} range={[i / words.length, Math.min(1, (i + 3) / words.length)]}>
              {word}
            </Word>
          ))}
    </p>
  );
};

/** Counts up to a number the first time it is seen. */
export const CountTo: React.FC<{ to: number; run: boolean; ms?: number }> = ({ to, run, ms = 900 }) => {
  const still = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (still) {
      setN(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setN(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [run, still, to, ms]);
  return (
    <>
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{to}</span>
    </>
  );
};
